import type { ServerRunState } from './types';

export const RUN_TTL_SECONDS = 30 * 60; // Fixed 30 minutes from creation
export const LOCK_TTL_SECONDS = 20;
export const MAX_SESSION_BYTES = 32 * 1024; // 32 KB

export class StateStoreUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StateStoreUnavailableError';
  }
}

export class OversizedSessionError extends Error {
  constructor(bytes: number) {
    super(`Session state (${bytes} bytes) exceeds ${MAX_SESSION_BYTES} byte limit.`);
    this.name = 'OversizedSessionError';
  }
}

export interface CommitResult {
  ok: boolean;
  reason?: 'not_found' | 'conflict' | 'oversized' | 'expired';
}

export interface StateStore {
  get(runId: string): Promise<ServerRunState | null>;
  create(state: ServerRunState): Promise<void>;
  delete(runId: string): Promise<void>;
  acquireLock(runId: string, token: string): Promise<boolean>;
  releaseLock(runId: string, token: string): Promise<void>;
  commitTurn(
    runId: string,
    expectedTurnCount: number,
    nextState: ServerRunState
  ): Promise<CommitResult>;
}

export function serializeAndCheckSize(state: ServerRunState): string {
  const json = JSON.stringify(state);
  const bytes = Buffer.byteLength(json, 'utf8');
  if (bytes > MAX_SESSION_BYTES) {
    throw new OversizedSessionError(bytes);
  }
  return json;
}

export class LocalMemoryStateStore implements StateStore {
  private readonly runs = new Map<string, { json: string; expiresAt: number }>();
  private readonly locks = new Map<string, { token: string; expiresAt: number }>();
  private readonly revoked = new Map<string, number>();

  constructor(private readonly nowFn: () => number = () => Date.now()) {}

  private isRevoked(runId: string): boolean {
    const exp = this.revoked.get(runId);
    if (!exp) return false;
    if (exp <= this.nowFn()) {
      this.revoked.delete(runId);
      return false;
    }
    return true;
  }

  async get(runId: string): Promise<ServerRunState | null> {
    if (this.isRevoked(runId)) {
      this.runs.delete(runId);
      return null;
    }
    const entry = this.runs.get(runId);
    if (!entry) return null;
    if (entry.expiresAt <= this.nowFn()) {
      this.runs.delete(runId);
      return null;
    }
    return JSON.parse(entry.json) as ServerRunState;
  }

  async create(state: ServerRunState): Promise<void> {
    this.revoked.delete(state.runId);
    const fixedExpiry = state.createdAt + RUN_TTL_SECONDS * 1000;
    const boundedState: ServerRunState = {
      ...state,
      expiresAt: fixedExpiry,
    };
    const json = serializeAndCheckSize(boundedState);
    this.runs.set(state.runId, {
      json,
      expiresAt: fixedExpiry,
    });
  }

  async delete(runId: string): Promise<void> {
    this.runs.delete(runId);
    this.locks.delete(runId);
    this.revoked.set(runId, this.nowFn() + RUN_TTL_SECONDS * 1000);
  }

  async acquireLock(runId: string, token: string): Promise<boolean> {
    if (this.isRevoked(runId)) return false;
    const existing = this.locks.get(runId);
    if (existing && existing.expiresAt > this.nowFn()) {
      return false;
    }
    this.locks.set(runId, {
      token,
      expiresAt: this.nowFn() + LOCK_TTL_SECONDS * 1000,
    });
    return true;
  }

  async releaseLock(runId: string, token: string): Promise<void> {
    const existing = this.locks.get(runId);
    if (existing && existing.token === token) {
      this.locks.delete(runId);
    }
  }

  async commitTurn(
    runId: string,
    expectedTurnCount: number,
    nextState: ServerRunState
  ): Promise<CommitResult> {
    if (this.isRevoked(runId)) {
      return { ok: false, reason: 'not_found' };
    }
    const current = await this.get(runId);
    if (!current) return { ok: false, reason: 'not_found' };
    if (current.expiresAt <= this.nowFn()) {
      this.runs.delete(runId);
      return { ok: false, reason: 'expired' };
    }
    if (current.status !== 'active' || current.turnCount !== expectedTurnCount) {
      return { ok: false, reason: 'conflict' };
    }

    // Preserve fixed creation-based expiry across updates and retries
    const preservedState: ServerRunState = {
      ...nextState,
      createdAt: current.createdAt,
      expiresAt: current.expiresAt,
    };

    let json: string;
    try {
      json = serializeAndCheckSize(preservedState);
    } catch (err) {
      if (err instanceof OversizedSessionError) {
        return { ok: false, reason: 'oversized' };
      }
      throw err;
    }

    this.runs.set(runId, {
      json,
      expiresAt: current.expiresAt,
    });
    return { ok: true };
  }
}

const LUA_RELEASE_LOCK = `
if redis.call("GET", KEYS[1]) == ARGV[1] then
  return redis.call("DEL", KEYS[1])
end
return 0
`;

const LUA_INVALIDATE_RUN = `
redis.call("DEL", KEYS[1], KEYS[2])
redis.call("SET", KEYS[3], "1", "EX", tonumber(ARGV[1]))
return 1
`;

const LUA_COMMIT_TURN = `
if redis.call("EXISTS", KEYS[2]) == 1 then
  return "not_found"
end
local raw = redis.call("GET", KEYS[1])
if not raw then
  return "not_found"
end
local cur = cjson.decode(raw)
local nowMs = tonumber(ARGV[3])
local expMs = tonumber(cur["expiresAt"])
if not expMs or expMs <= nowMs then
  redis.call("DEL", KEYS[1])
  return "expired"
end
if cur["status"] ~= "active" or tonumber(cur["turnCount"]) ~= tonumber(ARGV[1]) then
  return "conflict"
end
local remSec = math.max(1, math.floor((expMs - nowMs) / 1000))
redis.call("SET", KEYS[1], ARGV[2], "EX", remSec)
return "ok"
`;

export class UpstashRedisStateStore implements StateStore {
  constructor(
    private readonly baseUrl: string,
    private readonly token: string
  ) {}

  private runKey(runId: string): string {
    return `pw:run:${runId}`;
  }

  private lockKey(runId: string): string {
    return `pw:lock:${runId}`;
  }

  private revokedKey(runId: string): string {
    return `pw:revoked:${runId}`;
  }

  private async cmd<T>(args: (string | number)[]): Promise<T> {
    const res = await fetch(this.baseUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) {
      throw new StateStoreUnavailableError(`Redis HTTP ${res.status}`);
    }
    const data = (await res.json()) as { result?: T; error?: string };
    if (data.error) {
      throw new StateStoreUnavailableError(`Redis error: ${data.error}`);
    }
    return data.result as T;
  }

  async get(runId: string): Promise<ServerRunState | null> {
    const isRevoked = await this.cmd<number>(['EXISTS', this.revokedKey(runId)]);
    if (isRevoked === 1) return null;
    const raw = await this.cmd<string | null>(['GET', this.runKey(runId)]);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ServerRunState;
    if (parsed.expiresAt <= Date.now()) {
      await this.cmd(['DEL', this.runKey(runId)]);
      return null;
    }
    return parsed;
  }

  async create(state: ServerRunState): Promise<void> {
    const fixedExpiry = state.createdAt + RUN_TTL_SECONDS * 1000;
    const bounded: ServerRunState = {
      ...state,
      expiresAt: fixedExpiry,
    };
    const json = serializeAndCheckSize(bounded);
    await this.cmd(['DEL', this.revokedKey(state.runId)]);
    await this.cmd(['SET', this.runKey(state.runId), json, 'EX', RUN_TTL_SECONDS]);
  }

  async delete(runId: string): Promise<void> {
    await this.cmd([
      'EVAL',
      LUA_INVALIDATE_RUN,
      3,
      this.runKey(runId),
      this.lockKey(runId),
      this.revokedKey(runId),
      RUN_TTL_SECONDS,
    ]);
  }

  async acquireLock(runId: string, token: string): Promise<boolean> {
    const isRevoked = await this.cmd<number>(['EXISTS', this.revokedKey(runId)]);
    if (isRevoked === 1) return false;
    const res = await this.cmd<string | null>([
      'SET',
      this.lockKey(runId),
      token,
      'NX',
      'EX',
      LOCK_TTL_SECONDS,
    ]);
    return res === 'OK';
  }

  async releaseLock(runId: string, token: string): Promise<void> {
    await this.cmd(['EVAL', LUA_RELEASE_LOCK, 1, this.lockKey(runId), token]);
  }

  async commitTurn(
    runId: string,
    expectedTurnCount: number,
    nextState: ServerRunState
  ): Promise<CommitResult> {
    let json: string;
    try {
      json = serializeAndCheckSize(nextState);
    } catch (err) {
      if (err instanceof OversizedSessionError) {
        return { ok: false, reason: 'oversized' };
      }
      throw err;
    }

    const res = await this.cmd<string>([
      'EVAL',
      LUA_COMMIT_TURN,
      2,
      this.runKey(runId),
      this.revokedKey(runId),
      expectedTurnCount,
      json,
      Date.now(),
    ]);
    if (res === 'ok') return { ok: true };
    if (res === 'expired') return { ok: false, reason: 'expired' };
    if (res === 'not_found') return { ok: false, reason: 'not_found' };
    return { ok: false, reason: 'conflict' };
  }
}

// Route bundles in the same development process must share a single store.
const storeGlobals = globalThis as typeof globalThis & {
  __promptWarsLocalStore?: LocalMemoryStateStore;
};

export function getStateStore(): StateStore {
  const url =
    process.env.UPSTASH_REDIS_REST_URL?.trim() ||
    process.env.KV_REST_API_URL?.trim();
  const token =
    process.env.UPSTASH_REDIS_REST_TOKEN?.trim() ||
    process.env.KV_REST_API_TOKEN?.trim();

  if (url && token) {
    return new UpstashRedisStateStore(url, token);
  }

  const isProd =
    process.env.NODE_ENV === 'production' || process.env.VERCEL === '1';
  if (isProd) {
    throw new StateStoreUnavailableError(
      'Shared state store is not configured for production. Set UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN.'
    );
  }

  return storeGlobals.__promptWarsLocalStore ??= new LocalMemoryStateStore();
}
