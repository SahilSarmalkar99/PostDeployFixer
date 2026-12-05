# FlowCheck: Edit Flow, Live Updates, Run Emails

## Included
- Edit an existing flow's name, description and steps from the Site Details page. The editor uses the existing visual/JSON builder and updates the existing flow rather than creating a duplicate.
- Authenticated WebSocket endpoint at `/ws`. The browser supplies the existing JWT as `?token=...`. Run queued/running/final/error events are sent only to the matching account. Dashboard and Run History subscribe and update without manual refresh.
- Completion/failure email reports sent through the existing Brevo integration. Reports include site URL, flow, trigger, timestamps, duration, step totals/details, failure reason, recent GitHub repository/branch/commit/deployment details when present, and a FlowCheck report URL.

## Install
1. Replace the project source with this archive, preserving your existing `.env` files and encryption key.
2. In `server`, run `npm install` (the new `ws` dependency is required), then `npm run dev`.
3. In `client`, run `npm install`, then `npm run dev`.
4. Set `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, and `CLIENT_URL` in `server/.env` to enable run emails. The recipient is the email address of the FlowCheck account that owns the run.
5. Deploy/restart both server and client after updating.

## Notes
- WebSocket authentication uses the existing JWT. Ensure your reverse proxy/hosting supports WebSocket upgrades on the same backend origin and that `VITE_API_URL` points to that backend (without a trailing `/`).
- The agent currently returns step results as a batch at the end of a browser execution. The WebSocket immediately streams queued/running and final run state; per-step statuses are pushed when the agent response is persisted, not while each individual browser step is running.
- Repository metadata is included when a GitHub webhook has previously populated Activity for that site. Without repository webhook metadata, the email clearly says no repository is linked.
- Email sending is attempted after both successful and failed executions. If Brevo is not configured or rejects the request, the worker logs the delivery error and the run itself remains recorded.
