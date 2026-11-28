# Security Summary

## Reviewed Files

- `server.ts`
- `server/config.ts`
- `server/middleware/auth.ts`
- `server/middleware/rateLimit.ts`
- `server/middleware/errorHandler.ts`
- `server/routes/authRoutes.ts`
- `server/routes/dashboardRoutes.ts`
- `server/routes/healthRoutes.ts`
- `server/routes/projectRoutes.ts`
- `server/routes/transcriptRoutes.ts`
- `server/routes/itemRoutes.ts`
- `server/routes/apiKeyRoutes.ts`
- `server/routes/webhookRoutes.ts`
- `server/routes/publicRoutes.ts`
- `server/repositories/*`
- `server/services/*`
- `server/utils/security.ts`, `server/utils/textProcessing.ts`, `server/utils/webhookSecurity.ts`
- `server/schemas/apiSchemas.ts`
- `src/db/index.ts`, `src/db/schema.ts`, `src/db/drizzle.config.ts`
- `src/lib/firebase.ts`, `src/lib/firebase-admin.ts`, `src/lib/apiClient.ts`

## Issues Resolved

| Risk Area | File & Location | Fix Applied |
| --- | --- | --- |
| Broad `.run.app` CORS matching with credentials enabled | `server.ts` | Replaced `origin.endsWith('.run.app')` with strict URL parsing that allows `.run.app` only when `parsedOrigin.protocol === 'https:'` and `parsedOrigin.hostname === req.hostname`, alongside explicit `allowedOrigins`. |
| Rate-limiter client IP bypass via untrusted `X-Forwarded-For` header | `server/middleware/rateLimit.ts` | Removed direct parsing of raw `req.headers['x-forwarded-for']` and switched to `req.ip` (resolved via Express `trust proxy = 1`), plus automatic pruning of expired buckets when store size exceeds 1,000 entries. |
| Forged `X-Forwarded-Host` consideration in cookie CSRF check | `server/middleware/auth.ts` | Tightened CSRF origin check to match `new URL(origin)` strictly against `req.headers.host`, `config.appUrl` host, or Express-trusted `req.hostname`. |
| Timing difference between nonexistent accounts and invalid passwords during sign-in | `server/routes/authRoutes.ts` | Added a startup dummy `scrypt` hash verification when an email lookup misses or lacks a local password hash so invalid sign-ins perform consistent cryptographic work. |
| Raw database error leakage on concurrent unique key races or malformed UUIDs | `server/middleware/errorHandler.ts` | Added explicit mapping of PostgreSQL error code `23505` to HTTP `409 Conflict` and `22P02` to HTTP `400 Validation Error`. |
| Missing transport security hardening headers | `server.ts` | Added `X-DNS-Prefetch-Control: off` and `Strict-Transport-Security` on HTTPS requests while keeping iframe preview compatibility intact. |

## Safeguards Verified

- **Server-Side Secrets & Key Hygiene**: `GEMINI_API_KEY`, `AUTH_SECRET`, and PostgreSQL credentials stay exclusively in backend environment variables (`server/config.ts`). Personal REST API keys (`rql_live_...`) are stored as SHA-256 hashes and returned only as masked prefixes (`rql_live_••••...`) after creation.
- **Strict Tenant / Ownership Isolation**: All repository queries for projects, transcripts, extracted items, API keys, webhooks, and dashboard metrics filter strictly by `userId = req.authUser.id` via parameterized Drizzle ORM queries.
- **Webhook & Export Safety**: Outbound webhooks enforce `https://`, encrypt credentials with AES-256-GCM, sign payloads with `X-ReqLens-Signature` (HMAC-SHA256), and resolve DNS addresses to block private, loopback, link-local, and cloud metadata IPs. Download filenames are sanitized cleanly.
- **No Raw HTML Injection or Hardcoded Secrets**: Static scans across `src/`, `server/`, `server.ts`, `index.html`, and `vite.config.ts` confirmed zero occurrences of hardcoded API keys, `dangerouslySetInnerHTML`, `innerHTML`, `eval`, or `new Function`.

## PoC Verification

1. **Untrusted Origin CORS Isolation (`tests/reqlens.test.ts`, Test 23)**:
   - Sent an `OPTIONS /api/health` preflight request with `Origin: https://attacker-app.run.app`.
   - Verified the server returns `204 No Content` with `Access-Control-Allow-Origin: null` (omitted), blocking credentialed cross-origin requests from third-party `.run.app` domains, while explicit origin `http://localhost:3000` receives `Access-Control-Allow-Origin: http://localhost:3000` and `Access-Control-Allow-Credentials: true`.
2. **Cookie CSRF Origin Enforcement (`tests/reqlens.test.ts`, Test 23)**:
   - Sent `POST /api/projects` authenticated solely via `Cookie: reqlens_session=...` with `Origin: https://attacker-app.run.app` and no `X-Requested-With` header.
   - Verified the server rejects the request with HTTP `403 Forbidden`.
3. **Rate-Limit IP Spoofing Resistance (`tests/reqlens.test.ts`, Test 24)**:
   - Dispatched repeated failed login requests to `POST /api/auth/login` from the same client socket while rotating `X-Forwarded-For` (`203.0.113.1`, `203.0.113.2`, ...) on every attempt.
   - Verified the rate limiter still tracks the socket IP via `req.ip` and blocks excess attempts with HTTP `429 Too Many Requests`.
