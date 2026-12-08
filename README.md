# PAO / CAD Insurance Services — Bilingual AI Chatbot, J.A.R.V.I.S. HUD & Channel Studio

Local-first + serverless bilingual (English & Spanish) AI assistant and multi-channel hub built for **PAO Insurance Services / CAD Insurance Services** (George W. Diaz, CA DOI #0B81655).

## Included Modules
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
# Open http://127.0.0.1:8787/jarvis
```
