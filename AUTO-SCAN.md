# FlowCheck autonomous deployment scanning

The default scan is launched from a site's **Run automatic scan** button or automatically by the configured deployment webhook. Existing custom flows remain available as an advanced/manual testing option.

## What the automatic scanner currently checks

- Loads and crawls up to 12 same-origin routes discovered from links.
- Records HTTP status, final URL, page title, headings and readable body text.
- Inventories visible buttons, links and form fields without submitting forms.
- Captures screenshots, JavaScript console errors, failed requests and HTTP error responses.
- Uses the saved encrypted test credentials when authentication is enabled.
- Stops reporting a page as trusted if navigation redirects to another origin.

## Safety boundaries

The scanner does not click arbitrary controls, submit forms, delete data, send messages, make purchases, or execute destructive business workflows. Use a staging deployment and a dedicated least-privilege test account. A URL-only scan cannot infer all application-specific business rules; custom flows remain available for those scenarios.

## Setup

Keep the existing Node, MongoDB, Redis and FastAPI environment variables. In particular, configure `AGENT_URL`, `AGENT_KEY`, `ENCRYPTION_KEY`, `JWT_SECRET`, `MONGODB_URI` and `REDIS_URL` as before. The agent's existing `requirements.txt` is sufficient; no additional Python package is required.

Run the services in separate terminals:

```powershell
cd server
npm install
npm run dev
```

```powershell
cd agent
python -m venv venv311
.\venv311\Scripts\Activate.ps1
pip install -r requirements.txt
python -m playwright install chromium
uvicorn app.main:app --host 127.0.0.1 --port 8000
```

```powershell
cd client
npm install
npm run dev
```

After adding a site, optionally save the login details, then click **Run automatic scan**. Deployment webhooks also enqueue an automatic scan when quota permits. Scan results appear under **Run history**.
