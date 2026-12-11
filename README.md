# PAO / CAD Insurance Services — Bilingual AI Chatbot, J.A.R.V.I.S. HUD & Channel Studio

Local-first + serverless bilingual (English & Spanish) AI assistant and multi-channel hub built for **PAO Insurance Services / CAD Insurance Services** (George W. Diaz, CA DOI #0B81655).

## Included Modules
- **Mission Control (`/mission-control`, local Node server only):** Operations overview, saved local activity, runtime pulse, channel configuration, browser-persisted mission board, and launchpad for the existing tools.
- **Live Bilingual Voice & Text Chat (`/`):** English & Spanish COI intake, Zelle instructions, and office Q&A with built-in Web Speech voice input/output.
- **J.A.R.V.I.S. Arc Reactor Voice HUD (`/jarvis`):** Wake-word hands-free voice HUD with local host telemetry and read-only client lookup.
- **Business Channel Studio (`/studio`):** Upload/Go Live/Create Post/Ask Studio controls, compiled multi-channel analytics report (`/api/studio/report`), notifications scaffolding (`/api/notifications`), and YouTube Live Apps Overlay integration.
- **Admin Dashboard & QR Codes (`/admin`):** Instant Q&A trainer, QR codes, and WhatsApp Business webhook setup.
- **Serverless Multi-Channel Worker (`worker.js`):** Ready for Cloudflare Workers (`wrangler.jsonc`) with:
  - `POST /webhook/telegram` — Serverless Telegram Voice-to-Text + Gemini 2.5 Flash AI bot
  - `GET/POST /webhook/whatsapp` — Meta WhatsApp Business Cloud API webhook
  - `POST /alexa` — Custom Amazon Alexa AI Skill (`alexa_interaction_model.json`)
- **Firebase Hosting (`firebase.json` + `public/index.html`):** Static bilingual voice/chat frontend.

## Quick Start (Local)
```bash
node server.mjs
# Open http://127.0.0.1:8787/mission-control
# Voice HUD remains at http://127.0.0.1:8787/jarvis
```

## Mission Control

Use a current Chrome, Edge, Firefox, or Safari browser on the machine running
`server.mjs`. No additional dependencies or API keys are required.

- Status refreshes every 30 seconds while the page is visible; **Refresh status**
  retries immediately. A failed refresh is marked unavailable or stale, never healthy.
- Counts and the latest 12 activity events come from saved `conversations.json`
  and `studio_data.json`. Missing files mean no saved activity; unreadable or
  malformed files produce an explicit error. Studio's unsaved starter data is
  not counted. Conversation totals cover the retained local history (up to 500),
  not lifetime traffic; "today" uses UTC. The feed omits message text, post text,
  notification text, and client identities.
- Channel badges describe local configuration, **not verified connectivity**.
  Cloudflare Worker / Telegram activity and GitHub repositories are not connected.
  The launchpad opens J.A.R.V.I.S., Channel Studio, Admin & QR, and bilingual chat.
- Add a mission, choose its priority, and move it between Queued, In progress,
  and Complete. Tasks persist in this browser's `localStorage` for the same
  origin (hostname and port). They are not synced, backed up, or executed by
  agents. Do not store customer information or secrets. Clearing browser data
  removes tasks; unreadable task data is never silently replaced.
- The new page, assets, and read-only `/api/mission-control` endpoint require a
  direct loopback connection and a localhost/loopback Host. Forwarded requests
  and cross-origin browser requests are rejected. Assets are deliberately
  outside `public/`, so Firebase and the Cloudflare Worker do not publish them.
  Do not put this operator page behind a public proxy. This restriction applies
  only to Mission Control; it does not add authentication to existing routes.

Run the focused tests with Node's built-in runner:

```bash
node --test tests/mission-control.test.mjs
```
