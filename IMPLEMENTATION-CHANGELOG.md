# Implementation changes

## Authentication and login
- Removed the fake Google OAuth client ID fallback. Google Identity Services is only mounted when a real `VITE_GOOGLE_CLIENT_ID` is configured.
- Added a Google OAuth setup guide documenting the exact Authorized JavaScript Origins and the requirement for matching client IDs in client and server environments.
- Fixed route-guard re-rendering after successful login/logout.
- Added automatic local session cleanup and redirect to `/login` when a protected API call returns HTTP 401.
- Made JWT lifetime configurable with `JWT_EXPIRES_IN` (default `7d`).
- Normalized registration email addresses to lowercase.
- Trimmed and normalized configured CORS origins.

## Auto-scan enhancement
- Network classification now compares full web origins (scheme, host, and effective port), not just hostnames. Requests to another port on the same host are no longer misclassified as same-origin application requests.
- Scanner discovers safe SPA navigation hints from anchors and common router attributes (`data-href`, `data-to`, `routerlink`) and follows only same-origin HTTP(S) destinations.
- Scanner still does not click arbitrary buttons or submit forms, avoiding accidental production mutations.

## Existing FlowCheck functionality retained
- Existing flow editor, live WebSocket updates, and Brevo run email reporting remain part of the project as documented in `FEATURES-EDIT-LIVE-EMAIL.md`.
