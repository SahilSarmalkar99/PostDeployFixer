# Post-Deploy Flow Checker

A responsive SaaS starter for real browser-based post-deployment checks. Monorepo: React/Vite client, Express/MongoDB API + BullMQ worker, and a FastAPI/Playwright agent with optional Groq-powered flow generation.

## Requirements
- Node.js 22+, npm
- Python 3.11+ (local agent only)
- Docker Desktop (recommended for MongoDB + Redis)
- Groq API key for natural-language flow generation (browser execution itself does not require an LLM)

## Quick start (Docker)
1. Copy `server/.env.example` to `server/.env` and `agent/.env.example` to `agent/.env`.
2. Set the same strong random `AGENT_KEY` in both files. Set `JWT_SECRET`, `JWT_REFRESH_SECRET`, and a base64-encoded 32-byte `ENCRYPTION_KEY` in server env. Example key generation: `openssl rand -base64 32`.
3. Add `GROQ_API_KEY` to `agent/.env` if you want AI flow generation.
4. Run `docker compose up --build`.
5. In another terminal: `npm install`, `npm --prefix client install`, `npm --workspace server run seed`.
6. Run frontend: `npm run dev:client`; open http://localhost:5173.

Demo login after seeding: `demo@flowcheck.dev` / `ChangeMe123!`. Change/remove this seed account before public deployment.

## Local development
- Start MongoDB and Redis locally.
- `cp server/.env.example server/.env`; set `MONGODB_URI=mongodb://127.0.0.1:27017/post_deploy_checker` and `REDIS_URL=redis://127.0.0.1:6379`.
- Set `AGENT_URL=http://127.0.0.1:8000`.
- In `agent`: create a venv, `pip install -r requirements.txt`, install browser with `playwright install chromium`, then `uvicorn app.main:app --reload --port 8000`.
- In root: `npm install`; in `server/.env` set `AGENT_KEY` to match agent; run `npm run dev:server` and `npm run dev:client` in separate terminals.

## Deploy
- Client: deploy `client` to Vercel/Netlify; set `VITE_API_URL=https://your-api-domain/api`.
- API: deploy `server` with persistent MongoDB Atlas and Redis-compatible service. Set all server environment variables.
- Agent: deploy `agent` as a Docker service with Playwright browser dependencies and resource limits. Set `AGENT_KEY`, `GROQ_API_KEY`, `GROQ_MODEL`.
- Set `CLIENT_URL` to your exact frontend origin(s). Never expose server secrets or `AGENT_KEY` to the browser.

## Implemented in this starter
- JWT login, user registration, ownership-scoped sites/flows/runs.
- Site registration with basic public URL validation and webhook secret.
- Flow CRUD creation, manual run enqueue, deploy webhook enqueue.
- BullMQ worker calls private FastAPI agent and persists structured results.
- Playwright browser execution, console-error capture, per-step screenshots (base64 in run result), summary and failure status.
- Groq-assisted natural-language flow-to-step generation endpoint.
- Responsive dark dashboard, site management, flow creation, run history.
- Demo seed, Dockerfiles and Compose.

## Important production hardening before accepting customers
This is a runnable foundation, not a completed compliance-certified SaaS. Before production: implement refresh-token rotation in httpOnly cookies, email verification/reset flows, credential vault integration (AES-GCM helper is provided but not yet wired into flow forms), SSRF protection using DNS/IP resolution at every navigation and redirect, webhook HMAC/signature adapters per provider, screenshot object storage, retry policy and idempotency, schedule management, alert delivery/Brevo templates, Razorpay subscriptions/webhook verification, team RBAC, API keys, public status page editor, retention cleanup, observability, tests, and isolated browser containers. Do not run untrusted websites in a shared unrestricted worker. Enforce egress allow-lists and CPU/memory/time limits.

## API overview
- `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`
- `GET/POST /api/sites`, `GET /api/sites/:id`
- `GET/POST /api/sites/:id/flows`, `POST /api/flows/:id/run`, `POST /api/flows/generate`
- `GET /api/runs`
- `POST /api/webhooks/deploy/:siteId` with `X-Webhook-Secret`
- `POST /agent/run-flow`, `POST /agent/generate-flow` (private; `X-Agent-Key`)
