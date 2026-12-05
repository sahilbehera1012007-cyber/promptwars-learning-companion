# PromptWars: The AI Learning Companion (Teach, Don’t Tell)

Interactive Binary Search tutor. The original PromptWars challenge remains the default (`[3, 8, 12, 17, 23, 31, 38, 42, 56]`, target `31`); a separate practice library contains 12 original guided exercises.

## Architecture & Flow
- **Stack**: Next.js (App Router, TypeScript), React, and Vercel-compatible API routes (`/api/run`, `/api/turn`, `/api/practice`).
- **Practice library**: Search and filter original Binary Search exercises by topic and difficulty; view a problem and a separate example before starting. Guided practice uses deterministic, server-computed traces (not AI grading): each comparison asks for bounds, mid, value and direction, with two hints and a worked solution after a third mistake or an explicit reveal. Absent targets require a final low > high decision. Starting another exercise invalidates the old run. Device-local completion is saved only after a fully completed trace, without an account; clearing browser data removes it. This is a learning library, not a code execution sandbox. The catalogue's metadata supports more topics, but only Binary Search is implemented.
- **Challenge AI Assessment & Server-Owned Templates**: Server-side REST call to Google Gemini (`gemini-3.5-flash-lite` by default) assesses the learner's attempt and identifies the learning gap using a strict JSON schema (`verdict`, `gap`, `recommendedAction`, `evidence`, `nextStep`). During an active run, all clarification, hint, and redirect messages are rendered from vetted, server-owned templates (`src/lib/tutor-templates.ts`) — raw model text is never displayed during an active run, and model verdicts cannot trigger early reveal before Turn 3.
- **Authoritative Shared State & Privacy**:
  - Cookie `pw_sid` stores only a compact, HMAC-SHA256 signed opaque `runId`.
  - Runs use a **fixed 30-minute expiry from creation** (`RUN_TTL_SECONDS = 1800`), preserved across updates and retries.
  - Only compact, bounded derived learning signals and safe retry state are persisted; raw learner text is not persisted in session storage. The current attempt is sent to Gemini for assessment when configured; do not enter sensitive information. Free-tier provider data-use terms apply.
  - The fallback is deliberately conservative and recognizes only a narrow explicit trace format; it may not credit a correct natural-language explanation. A live Gemini assessment still requires validation with real scenarios.
  - Turn updates use a per-run distributed lock and atomic Lua `commitTurn` check (`turnCount`, `status`, `expiresAt`, and revocation key), plus `requestId` idempotency and `expectedTurn` verification.
  - `POST /api/run` atomically invalidates the previous `runId` (`LUA_INVALIDATE_RUN`) against any in-flight turn commits.
  - Local development/tests use `LocalMemoryStateStore` when Redis env vars are unset; production (`NODE_ENV=production` or `VERCEL=1`) refuses to fall back to in-memory state and returns `503` unless shared store credentials and a dedicated `SESSION_SECRET` are configured.

## Environment Variables
Copy `.env.example` to `.env.local`:
- `GEMINI_API_KEY` — Google AI Studio free-tier API key (server-side only; unverified live in offline review).
- `GEMINI_MODEL` — Optional, defaults to `gemini-3.5-flash-lite`.
- `UPSTASH_REDIS_REST_URL` — Required in production (Upstash Redis free tier REST URL; also accepts `KV_REST_API_URL`).
- `UPSTASH_REDIS_REST_TOKEN` — Required in production (Upstash Redis free tier REST token; also accepts `KV_REST_API_TOKEN`).
- `SESSION_SECRET` — Required in production (dedicated secret, at least 16 characters, no `GEMINI_API_KEY` fallback).

## Local Setup & Commands
```bash
npm install
cp .env.example .env.local   # add your GEMINI_API_KEY
npm run dev                  # starts http://localhost:3000
```
Without a Gemini key, the original challenge uses a clearly labelled fallback. Practice checks are deterministic and require no API key. A local development process uses one ephemeral session secret and in-memory store; restarting it clears active sessions. If the page cannot reach the server, restart `npm run dev` and refresh.

## Tests & Verification
```bash
npm run typecheck
npm test
npm run build
```

## Vercel Deployment & Shared Store Setup (Free Tier)
1. Create an Upstash Redis free database only after confirming its plan. As of this review, Upstash documents 500,000 commands/month and one free database; adding a payment method can switch free resources to paid plans. Check current limits and terms before setup.
2. Push this single branch to GitHub (repo is < 10 MB; `node_modules` and `.next` are gitignored).
3. In Vercel Project Settings -> Environment Variables, set `GEMINI_API_KEY`, `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`, and a dedicated `SESSION_SECRET` (>= 16 chars).
4. Deploy and run public smoke checks on the live URL:
   - Verify array `[3, 8, 12, 17, 23, 31, 38, 42, 56]` and target `31` stay visible through Turn 3 on mobile (`371 × 808`).
   - Submit an off-topic message -> Turn increments to `1 / 3`, Hints stay `0 / 2`.
   - Click `Show Solution` -> Worked solution table (`mids: 4, 6, 5`, `index: 5`, `3` inspections) and `Getting Started` summary appear.
   - Click `Start New Run` -> Counters reset to `0 / 3` and `0 / 2`, and the prior run is atomically invalidated.

## Deployment Blockers / Free-Tier Limitations
- **Production Credentials Required**: Deploying to Vercel without `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN` (or `KV_REST_API_URL` + `KV_REST_API_TOKEN`) and a dedicated `SESSION_SECRET` returns `503` on `/api/run` and `/api/turn`.
- **Live Service Checks**: A production smoke test confirmed that session state survived a reload and that starting a new run reset the session. Verify Gemini against the configured live API; on provider failure, the app uses a labelled rule-based fallback and logs only a sanitized category. Automated tests use mocks. Redis reset and concurrency edge cases still need independent verification.
- **Publication**: A GitHub repository or event submission is separate from deployment and must be explicitly approved before publishing.
