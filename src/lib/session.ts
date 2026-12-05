import crypto from 'node:crypto';
import type { NextRequest, NextResponse } from 'next/server';
import { RUN_TTL_SECONDS, type StateStore } from './state-store';

export const SESSION_COOKIE_NAME = 'pw_sid';

export class SessionConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SessionConfigError';
  }
}

// Next.js can load route modules separately during development. Keep one
// process-local secret so a cookie issued by /api/run is valid at /api/turn.
const devGlobals = globalThis as typeof globalThis & { __promptWarsDevSecret?: string };
const EPHEMERAL_DEV_SECRET =
  devGlobals.__promptWarsDevSecret ??= crypto.randomBytes(32).toString('hex');

export function getSigningSecret(): string {
  const secret = process.env.SESSION_SECRET?.trim();
  const isProd =
    process.env.NODE_ENV === 'production' || process.env.VERCEL === '1';

  if (isProd) {
    if (!secret || secret.length < 16) {
      throw new SessionConfigError(
        'SESSION_SECRET must be configured (at least 16 characters) in production.'
      );
    }
    return secret;
  }

  return secret && secret.length > 0 ? secret : EPHEMERAL_DEV_SECRET;
}

export function signSessionId(runId: string): string {
  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(runId)
    .digest('base64url');
  return `${runId}.${sig}`;
}

export function verifySessionId(token: string | undefined): string | null {
  if (!token) return null;
  const dot = token.indexOf('.');
  if (dot <= 0) return null;
  const runId = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  if (!/^run_[a-z0-9_-]+$/i.test(runId)) return null;

  const expectedSig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(runId)
    .digest('base64url');

  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;

  return runId;
}

export function getSessionIdFromRequest(req: NextRequest): string | null {
  const raw = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  return verifySessionId(raw);
}

export function setSessionCookie(res: NextResponse, runId: string): void {
  res.cookies.set(SESSION_COOKIE_NAME, signSessionId(runId), {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: RUN_TTL_SECONDS,
  });
}

export async function withDistributedRunLock<T>(
  store: StateStore,
  runId: string,
  fn: () => Promise<T>
): Promise<{ locked: true; value: T } | { locked: false }> {
  const token = crypto.randomUUID();
  const acquired = await store.acquireLock(runId, token);
  if (!acquired) {
    return { locked: false };
  }
  try {
    const value = await fn();
    return { locked: true, value };
  } finally {
    await store.releaseLock(runId, token).catch(() => undefined);
  }
}
