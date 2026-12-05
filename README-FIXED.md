# FlowCheck — fixed project package

This archive contains the FlowCheck React/Vite client, Express API, and FastAPI/Playwright browser agent.

## Requirements
- Node.js 20 or newer
- Python 3.10–3.12 recommended
- MongoDB
- Redis (BullMQ queue)
- Playwright Chromium for the Python agent

## 1. Configure environment

Copy the example files:

- `client/.env.example` → `client/.env`
- `server/.env.example` → `server/.env`
- `agent/.env.example` → `agent/.env`

Set real values. At minimum, the server needs `MONGODB_URI`, `REDIS_URL`, `JWT_SECRET`, `ENCRYPTION_KEY`, `AGENT_URL`, and `AGENT_KEY`. The Python agent must use the same `AGENT_KEY`. Set `CLIENT_URL` to the exact frontend origin.

For Google sign-in, use the same Google **Web application** OAuth client ID in `client/.env` (`VITE_GOOGLE_CLIENT_ID`) and `server/.env` (`GOOGLE_CLIENT_ID`). Add the exact frontend origins to Google Cloud Console → Google Auth Platform → Clients → Authorized JavaScript origins. See `GOOGLE-AUTH-FIX.md`.

## 2. Start the Python agent

```powershell
cd agent
py -3.11 -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
python -m playwright install chromium
python -m uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

Set `AGENT_KEY` in `agent/.env` and configure `AGENT_URL=http://127.0.0.1:8000` plus the same `AGENT_KEY` in `server/.env` for local development.

## 3. Start the API

```powershell
cd server
npm install
npm run dev
```

The API listens on port 4000 by default. Check `http://localhost:4000/health` after MongoDB and Redis are running.

## 4. Start the frontend

```powershell
cd client
npm install
npm run dev
```

Open `http://localhost:5173`.

## 5. Production configuration

- Deploy the frontend and API separately.
- Set the production frontend origin in the API's `CLIENT_URL` (include scheme, no path).
- Set the frontend's `VITE_API_URL` to the API base URL ending in `/api`.
- Set the same Google Web client ID on frontend and backend, and register the production frontend origin in Google Cloud Console.
- Ensure the hosting proxy supports WebSocket upgrades for `/ws`.
- Configure Brevo if run-completion email reports are required.
- Rebuild the Vite frontend after changing any `VITE_*` variable.

## Important validation note

The source archive was inspected and the Python agent module was byte-compiled; Node server files passed `node --check`. A full Vite production build could not be completed in this environment because npm registry dependencies were unavailable (`npm ci` timed out and offline cache lacked a package). Run `npm ci && npm run build` in an environment with npm registry access before deployment. Live login, MongoDB, Redis, Google OAuth, email delivery, and Playwright scans also require your own configured credentials and services; they cannot be truthfully marked as end-to-end tested from this source-only archive.
