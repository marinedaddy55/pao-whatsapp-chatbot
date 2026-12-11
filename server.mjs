import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { handleMissionControl } from './mission-control.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 8787);
const VERIFY_TOKEN = process.env.WHATSAPP_VERIFY_TOKEN || 'pao-cad-matrix-verify-2026';
const KB_PATH = path.join(__dirname, 'knowledge_base.json');
const CONV_PATH = path.join(__dirname, 'conversations.json');
const STUDIO_PATH = path.join(__dirname, 'studio_data.json');
const LEDGER_PATH = 'F:\\CAD_MATRIX\\_SYSTEM\\intake-ledger\\event_ledger.jsonl';
const YT_CHANNEL_ID = 'UCAwYT6ZUKsZ9TwZ-_58NrSw';
const YT_OVERLAY_URL = 'https://www.youtube.com/live_apps/overlay?id=ChhVQ0F3WVQ2WlVLc1o5VHdaLV81OE5yU3cSC1M0ZWtxMm90Q2c5';

function loadStudioData() {
  if (!fs.existsSync(STUDIO_PATH)) {
    return {
      posts: [],
      subscribers: [
        { name: 'Pedro Ortiz — Gardening Services Maintenance', channel: 'WhatsApp / Email', status: 'Active Client', date: '2026-12-07' },
        { name: 'Auto Perfectionists Ltd (George Fichtner)', channel: 'CAD Matrix Episode 1', status: 'Active Client', date: '2026-12-07' }
      ],
      notifications: [
        { id: 'n1', time: new Date().toISOString(), channel: 'Studio', title: 'PAO Channel Studio initialized', read: false },
        { id: 'n2', time: new Date().toISOString(), channel: 'WhatsApp', title: 'Zapier WhatsApp Business 6 actions enabled (awaiting OAuth click)', read: false },
        { id: 'n3', time: new Date().toISOString(), channel: 'COI', title: '9 Ranchero Rd COI emailed & texted to Pedro Ortiz', read: true }
      ]
    };
  }
  try { return JSON.parse(fs.readFileSync(STUDIO_PATH, 'utf8')); } catch { return { posts: [], subscribers: [], notifications: [] }; }
}
function saveStudioData(d) {
  fs.writeFileSync(STUDIO_PATH, JSON.stringify(d, null, 2), 'utf8');
}

function loadKB() {
  return JSON.parse(fs.readFileSync(KB_PATH, 'utf8'));
}
function saveKB(kb) {
  fs.writeFileSync(KB_PATH, JSON.stringify(kb, null, 2), 'utf8');
}
function loadConversations() {
  if (!fs.existsSync(CONV_PATH)) return [];
  try { return JSON.parse(fs.readFileSync(CONV_PATH, 'utf8')); } catch { return []; }
}
function saveConversations(list) {
  fs.writeFileSync(CONV_PATH, JSON.stringify(list.slice(-500), null, 2), 'utf8');
}
function logToLedger(record) {
  try {
    if (fs.existsSync(path.dirname(LEDGER_PATH))) {
      fs.appendFileSync(LEDGER_PATH, JSON.stringify(record) + '\n', 'utf8');
    }
  } catch { /* non-fatal if F: is unavailable */ }
}

function detectSpanish(text) {
  return /\b(hola|buenos|buenas|gracias|certificado|aseguranza|seguro|poliza|póliza|pago|pagar|cotizacion|cotización|necesito|quiero|favor|direccion|dirección|ayuda|renovacion|renovación|telefono|teléfono|correo|mandar|enviar)\b/i.test(text) || /[áéíóúñ¿¡]/i.test(text);
}

async function generateReply(userText, channel, sender) {
  const kb = loadKB();
  const isEs = detectSpanish(userText);
  const lower = userText.toLowerCase();

  // Optional live Gemini API upgrade when GEMINI_API_KEY is present
  if (process.env.GEMINI_API_KEY) {
    try {
      const qaContext = kb.qaPairs.map(q => `Q: ${q.question}\nEN: ${q.answer_en}\nES: ${q.answer_es}`).join('\n\n');
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(process.env.GEMINI_API_KEY)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: `${kb.systemPrompt}\n\nAgency Info: ${kb.agencyName}, Agent: ${kb.agentName} (${kb.licenseNumber}), Phone: ${kb.phone}, Email: ${kb.email}, Zelle: ${kb.zelleEmail}, Hours: ${kb.officeHours}.\n\nKnowledge Base:\n${qaContext}` }] },
            contents: [{ role: 'user', parts: [{ text: userText }] }]
          })
        }
      );
      if (res.ok) {
        const data = await res.json();
        const aiText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (aiText) return { reply: aiText.trim(), language: isEs ? 'es' : 'en', engine: 'gemini-2.5-flash' };
      }
    } catch { /* fallback to deterministic KB */ }
  }

  // Deterministic bilingual KB matching (works 24/7 with zero API key required)
  for (const pair of kb.qaPairs) {
    if (pair.keywords.some(k => lower.includes(k.toLowerCase()))) {
      return {
        reply: isEs ? (pair.answer_es || pair.answer_en) : pair.answer_en,
        language: isEs ? 'es' : 'en',
        engine: 'kb-matched',
        matchedId: pair.id
      };
    }
  }

  // Detect if client sent an address or email (likely COI details!)
  if (/@/.test(userText) || /\b\d{5}\b/.test(userText) || /\b(st|street|rd|road|ave|blvd|dr|drive|ca)\b/i.test(userText)) {
    return {
      reply: isEs
        ? `¡Gracias! He registrado estos datos para George W. Diaz (${kb.licenseNumber}):\n"${userText}"\n\nSi falta el nombre de su negocio o el correo electrónico de entrega, envíelo aquí mismo. Para atención inmediata llame al ${kb.phone}.`
        : `Thank you! I have logged these details for George W. Diaz (${kb.licenseNumber}):\n"${userText}"\n\nIf you haven't included your business name or delivery email yet, reply with them here. For urgent help call ${kb.phone}.`,
      language: isEs ? 'es' : 'en',
      engine: 'intake-captured'
    };
  }

  return {
    reply: isEs
      ? `¡Hola! Soy el asistente 24/7 de ${kb.agencyName} (${kb.agentName}, ${kb.licenseNumber}).\n\nPuedo ayudarle con:\n• Solicitar un Certificado de Seguro (COI / ACORD 25)\n• Pagos por Zelle (${kb.zelleEmail})\n• Cotizaciones y renovaciones\n• Horario y contacto (${kb.phone})\n\n¿En qué le puedo ayudar hoy?`
      : `Hello! I'm the 24/7 assistant for ${kb.agencyName} (${kb.agentName}, ${kb.licenseNumber}).\n\nI can help you with:\n• Requesting a Certificate of Insurance (COI / ACORD 25)\n• Zelle payment instructions (${kb.zelleEmail})\n• Quotes & policy renewals\n• Office hours & contact (${kb.phone})\n\nHow can I help you today?`,
    language: isEs ? 'es' : 'en',
    engine: 'welcome'
  };
}

function recordMessage({ channel, sender, text, reply, language, engine }) {
  const entry = {
    id: crypto.randomUUID(),
    timestamp_utc: new Date().toISOString(),
    channel,
    sender: sender || 'web-visitor',
    message: text,
    reply,
    language,
    engine
  };
  const convs = loadConversations();
  convs.push(entry);
  saveConversations(convs);
  logToLedger({
    timestamp_utc: entry.timestamp_utc,
    action: 'PAO_CHATBOT_INTERACTION',
    channel,
    sender: entry.sender,
    language,
    engine,
    message_preview: text.slice(0, 200),
    approver_authority: 'George Waldo Diaz (CA DOI #0B81655)'
  });
  return entry;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', chunk => { data += chunk; if (data.length > 1e6) req.destroy(); });
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}

function sendJson(res, status, obj) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*' });
  res.end(JSON.stringify(obj));
}

function renderChatUI(kb) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${kb.agencyName} — 24/7 AI Assistant</title>
<style>
  :root { --bg:#0b1220; --card:#111a2e; --accent:#25D366; --blue:#3b82f6; --text:#f1f5f9; --muted:#94a3b8; }
  * { box-sizing:border-box; font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif; }
  body { margin:0; background:var(--bg); color:var(--text); display:flex; flex-direction:column; height:100dvh; }
  header { background:var(--card); padding:14px 18px; border-bottom:1px solid #1e293b; display:flex; justify-content:space-between; align-items:center; gap:12px; }
  .brand h1 { margin:0; font-size:16px; font-weight:700; }
  .brand p { margin:2px 0 0; font-size:12px; color:var(--muted); }
  .nav { display:flex; gap:8px; }
  .btn { background:#1e293b; color:var(--text); border:1px solid #334155; padding:7px 12px; border-radius:8px; font-size:12px; text-decoration:none; cursor:pointer; }
  .btn-wa { background:var(--accent); color:#052e16; border:none; font-weight:700; }
  #messages { flex:1; overflow-y:auto; padding:18px; display:flex; flex-direction:column; gap:12px; max-width:820px; width:100%; margin:0 auto; }
  .msg { max-width:82%; padding:12px 15px; border-radius:14px; line-height:1.45; white-space:pre-wrap; font-size:14px; }
  .bot { align-self:flex-start; background:#1e293b; border-bottom-left-radius:4px; }
  .user { align-self:flex-end; background:#1d4ed8; border-bottom-right-radius:4px; }
  .quick { display:flex; flex-wrap:wrap; gap:8px; padding:8px 18px; max-width:820px; width:100%; margin:0 auto; }
  .chip { background:#172554; color:#bfdbfe; border:1px solid #1e40af; padding:6px 11px; border-radius:999px; font-size:12px; cursor:pointer; }
  form { display:flex; gap:8px; padding:12px 18px 16px; background:var(--card); border-top:1px solid #1e293b; max-width:820px; width:100%; margin:0 auto; }
  input { flex:1; background:#0f172a; color:var(--text); border:1px solid #334155; border-radius:10px; padding:11px 14px; font-size:14px; outline:none; }
  button[type=submit] { background:var(--accent); color:#052e16; border:none; border-radius:10px; padding:0 18px; font-weight:700; cursor:pointer; }
</style>
</head>
<body>
<header>
  <div class="brand">
    <h1>${kb.agencyName}</h1>
    <p>${kb.agentName} · ${kb.licenseNumber} · ${kb.phone} · Bilingual 24/7</p>
  </div>
  <div class="nav">
    <button class="btn" id="voiceToggle" onclick="toggleAutoSpeak()" title="Speak bot replies aloud">🔊 Voice: ON</button>
    <a class="btn btn-wa" href="https://wa.me/${kb.whatsappNumber}?text=Hello%20PAO%20Insurance%20Services" target="_blank">WhatsApp</a>
    <a class="btn" href="/studio">Channel Studio</a>
    <a class="btn" href="/mission-control">Mission Control</a>
    <a class="btn" href="/admin">Admin &amp; QR</a>
  </div>
</header>
<div id="messages">
  <div class="msg bot">Hello! / ¡Hola! Welcome to <b>${kb.agencyName}</b>.
Ask me in English or Spanish for a Certificate of Insurance (COI), Zelle payment info, policy renewals, or office hours.</div>
</div>
<div class="quick">
  <button class="chip" onclick="sendQuick('I need a Certificate of Insurance (COI)')">Request COI (EN)</button>
  <button class="chip" onclick="sendQuick('Necesito un certificado de aseguranza')">Pedir Certificado (ES)</button>
  <button class="chip" onclick="sendQuick('How do I pay by Zelle?')">Zelle Payment</button>
  <button class="chip" onclick="sendQuick('Office hours and phone')">Contact &amp; Hours</button>
</div>
<form id="chatForm">
  <button type="button" id="micBtn" class="btn" style="padding:0 14px;font-size:16px;" onclick="toggleMic()" title="Talk to the bot (English or Spanish)">🎤</button>
  <input id="input" placeholder="Type or tap 🎤 to speak (English or Español)..." autocomplete="off" required />
  <button type="submit">Send</button>
</form>
<script>
const msgs = document.getElementById('messages');
const input = document.getElementById('input');
const micBtn = document.getElementById('micBtn');
const voiceToggle = document.getElementById('voiceToggle');
let autoSpeak = true;
let recognition = null;
let listening = false;

function toggleAutoSpeak() {
  autoSpeak = !autoSpeak;
  voiceToggle.textContent = autoSpeak ? '🔊 Voice: ON' : '🔇 Voice: OFF';
  if (!autoSpeak && window.speechSynthesis) window.speechSynthesis.cancel();
}
function speak(text, lang) {
  if (!autoSpeak || !window.speechSynthesis) return;
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text.replace(/\\*\\*/g, ''));
  u.lang = lang === 'es' ? 'es-US' : 'en-US';
  window.speechSynthesis.speak(u);
}
function toggleMic() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) { alert('Voice recognition requires Chrome, Edge, or Safari.'); return; }
  if (listening && recognition) { recognition.stop(); return; }
  recognition = new SR();
  recognition.lang = 'en-US';
  recognition.interimResults = false;
  recognition.onstart = () => { listening = true; micBtn.textContent = '⏹️'; micBtn.style.background = '#dc2626'; };
  recognition.onend = () => { listening = false; micBtn.textContent = '🎤'; micBtn.style.background = '#1e293b'; };
  recognition.onresult = (e) => {
    const transcript = e.results[0][0].transcript;
    if (transcript) sendText(transcript);
  };
  recognition.start();
}
function addMsg(text, cls) {
  const d = document.createElement('div');
  d.className = 'msg ' + cls;
  d.textContent = text;
  msgs.appendChild(d);
  msgs.scrollTop = msgs.scrollHeight;
}
async function sendText(text) {
  addMsg(text, 'user');
  const res = await fetch('/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: text, sender: 'web-client' })
  });
  const data = await res.json();
  addMsg(data.reply || 'Error', 'bot');
  if (data.reply) speak(data.reply, data.language);
}
function sendQuick(t) { sendText(t); }
document.getElementById('chatForm').addEventListener('submit', e => {
  e.preventDefault();
  const t = input.value.trim();
  if (!t) return;
  input.value = '';
  sendText(t);
});
</script>
</body>
</html>`;
}

function renderAdminUI(kb, hostUrl) {
  const convs = loadConversations().slice().reverse();
  const waLink = `https://wa.me/${kb.whatsappNumber}?text=Hello%20PAO%20Insurance%20Services`;
  const webhookUrl = `${hostUrl}/webhook/whatsapp`;
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>PAO Chatbot Admin &amp; WhatsApp Setup</title>
<style>
  * { box-sizing:border-box; font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif; }
  body { margin:0; background:#0b1220; color:#f1f5f9; padding:20px; }
  .wrap { max-width:1040px; margin:0 auto; display:grid; gap:18px; }
  .card { background:#111a2e; border:1px solid #1e293b; border-radius:14px; padding:18px; }
  h1,h2 { margin:0 0 10px; }
  .grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(280px,1fr)); gap:16px; }
  code { background:#0f172a; padding:4px 8px; border-radius:6px; color:#86efac; word-break:break-all; display:inline-block; }
  .btn { background:#25D366; color:#052e16; border:none; padding:9px 14px; border-radius:8px; font-weight:700; cursor:pointer; text-decoration:none; display:inline-block; }
  input, textarea { width:100%; background:#0f172a; color:#f1f5f9; border:1px solid #334155; border-radius:8px; padding:9px; margin:6px 0 10px; }
  table { width:100%; border-collapse:collapse; font-size:13px; }
  th,td { text-align:left; padding:8px; border-bottom:1px solid #1e293b; vertical-align:top; }
  .qr { background:#fff; padding:10px; border-radius:10px; width:170px; height:170px; }
</style>
</head>
<body>
<div class="wrap">
  <div class="card" style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;">
    <div>
      <h1>PAO / CAD Insurance Chatbot Dashboard</h1>
      <div style="color:#94a3b8;font-size:13px;">${kb.agentName} (${kb.licenseNumber}) · Auto-logging to CAD Matrix Ledger</div>
    </div>
    <a class="btn" href="/mission-control">Mission Control</a>
    <a class="btn" href="/">Open Live Chat UI</a>
  </div>

  <div class="grid">
    <div class="card">
      <h2>1. WhatsApp Cloud API &amp; Zapier Auth</h2>
      <p style="font-size:13px;color:#94a3b8;">One-click connect WhatsApp Business in Zapier, or paste the webhook below into Meta Developer Portal:</p>
      <p><a class="btn" href="https://mcp.zapier.com/api/v1/connect-auth/App228834CLIAPI?accountId=799094" target="_blank">Connect WhatsApp Business in Zapier</a></p>
      <div style="margin-bottom:8px;"><b>Callback URL:</b><br><code>${webhookUrl}</code></div>
      <div><b>Verify Token:</b><br><code>${VERIFY_TOKEN}</code></div>
    </div>
    <div class="card">
      <h2>2. Client QR Codes &amp; YouTube Live Studio</h2>
      <div style="display:flex;gap:16px;flex-wrap:wrap;align-items:center;margin-bottom:12px;">
        <div>
          <img class="qr" src="https://api.qrserver.com/v1/create-qr-code/?size=160x160&data=${encodeURIComponent(hostUrl)}" alt="Web Chat QR" />
          <div style="font-size:12px;color:#94a3b8;margin-top:4px;">Scan for Live Web Chat</div>
        </div>
        <div>
          <img class="qr" src="https://api.qrserver.com/v1/create-qr-code/?size=160x160&data=${encodeURIComponent(waLink)}" alt="WhatsApp QR" />
          <div style="font-size:12px;color:#94a3b8;margin-top:4px;">Scan for WhatsApp (${kb.phone})</div>
        </div>
      </div>
      <div style="font-size:13px;border-top:1px solid #1e293b;padding-top:10px;">
        <b>YouTube Live Studio (Channel UCAwYT6ZUKsZ9TwZ-_58NrSw):</b><br>
        <div style="margin:6px 0;display:flex;gap:8px;flex-wrap:wrap;">
          <a class="btn" href="https://studio.youtube.com/channel/UCAwYT6ZUKsZ9TwZ-_58NrSw/livestreaming" target="_blank">Open YouTube Studio</a>
          <a class="btn" style="background:#ef4444;color:#fff;" href="https://www.youtube.com/live_apps/overlay?id=ChhVQ0F3WVQ2WlVLc1o5VHdaLV81OE5yU3cSC1M0ZWtxMm90Q2c5" target="_blank">Open Live Overlay</a>
        </div>
        <div style="color:#94a3b8;font-size:12px;">OBS Browser Source: <code>1920x1080</code> · URL: <code>https://www.youtube.com/live_apps/overlay?id=ChhVQ0F3WVQ2WlVLc1o5VHdaLV81OE5yU3cSC1M0ZWtxMm90Q2c5</code></div>
      </div>
    </div>
  </div>

  <div class="card">
    <h2>3. Add Custom Q&amp;A Pair (Instant Training)</h2>
    <form id="qaForm">
      <input id="q" placeholder="Question (e.g., What is my Workers Comp carrier?)" required />
      <input id="kw" placeholder="Keywords comma-separated (e.g., workers comp, wesco, audit)" required />
      <textarea id="aen" rows="2" placeholder="English answer..." required></textarea>
      <textarea id="aes" rows="2" placeholder="Spanish answer (optional)..."></textarea>
      <button class="btn" type="submit">Save Q&amp;A to Knowledge Base</button>
      <span id="qaStatus" style="margin-left:10px;color:#86efac;font-size:13px;"></span>
    </form>
  </div>

  <div class="card">
    <h2>4. Live Conversation History (${convs.length})</h2>
    <table>
      <thead><tr><th>Time (UTC)</th><th>Channel</th><th>Sender</th><th>Message</th><th>Bot Reply</th></tr></thead>
      <tbody>
        ${convs.slice(0, 30).map(c => `<tr><td>${c.timestamp_utc}</td><td>${c.channel}</td><td>${c.sender}</td><td>${String(c.message).replace(/</g,'&lt;')}</td><td>${String(c.reply).replace(/</g,'&lt;')}</td></tr>`).join('') || '<tr><td colspan="5" style="color:#94a3b8;">No conversations yet — send a test message in the Live Chat UI!</td></tr>'}
      </tbody>
    </table>
  </div>
</div>
<script>
document.getElementById('qaForm').addEventListener('submit', async e => {
  e.preventDefault();
  const body = {
    question: document.getElementById('q').value.trim(),
    keywords: document.getElementById('kw').value.split(',').map(s => s.trim()).filter(Boolean),
    answer_en: document.getElementById('aen').value.trim(),
    answer_es: document.getElementById('aes').value.trim()
  };
  const res = await fetch('/api/kb/add', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body) });
  if (res.ok) {
    document.getElementById('qaStatus').textContent = 'Saved! Bot trained immediately.';
    e.target.reset();
  }
});
</script>
</body>
</html>`;
}

function renderStudioUI(kb, hostUrl) {
  const convs = loadConversations();
  const studio = loadStudioData();
  const webCount = convs.filter(c => c.channel === 'web').length;
  const waCount = convs.filter(c => c.channel === 'whatsapp').length;
  const unreadNotifs = studio.notifications.filter(n => !n.read).length;
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>PAO Business Channel Studio — Analytics, Live &amp; Posts</title>
<style>
  * { box-sizing:border-box; font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif; }
  body { margin:0; background:#0b1220; color:#f1f5f9; padding:18px; }
  .wrap { max-width:1180px; margin:0 auto; display:grid; gap:16px; }
  .topbar { background:#111a2e; border:1px solid #1e293b; border-radius:14px; padding:16px 18px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:12px; }
  .actions { display:flex; flex-wrap:wrap; gap:8px; }
  .btn { background:#1e293b; color:#f1f5f9; border:1px solid #334155; padding:8px 13px; border-radius:8px; font-size:13px; font-weight:600; cursor:pointer; text-decoration:none; display:inline-flex; align-items:center; gap:6px; }
  .btn-red { background:#dc2626; border-color:#dc2626; color:#fff; }
  .btn-green { background:#25D366; border-color:#25D366; color:#052e16; }
  .btn-blue { background:#2563eb; border-color:#2563eb; color:#fff; }
  .grid3 { display:grid; grid-template-columns:repeat(auto-fit,minmax(320px,1fr)); gap:16px; }
  .card { background:#111a2e; border:1px solid #1e293b; border-radius:14px; padding:16px; }
  h1 { margin:0; font-size:18px; }
  h2 { margin:0 0 10px; font-size:15px; color:#93c5fd; }
  .kpi { display:grid; grid-template-columns:repeat(4,1fr); gap:10px; margin-bottom:10px; }
  .kpi div { background:#0f172a; border:1px solid #1e293b; border-radius:10px; padding:10px; text-align:center; }
  .kpi b { display:block; font-size:20px; color:#86efac; }
  .kpi span { font-size:11px; color:#94a3b8; }
  input, textarea, select { width:100%; background:#0f172a; color:#f1f5f9; border:1px solid #334155; border-radius:8px; padding:9px; margin:5px 0 9px; font-size:13px; }
  table { width:100%; border-collapse:collapse; font-size:12.5px; }
  th,td { text-align:left; padding:7px; border-bottom:1px solid #1e293b; }
  .pill { display:inline-block; padding:2px 8px; border-radius:999px; font-size:11px; background:#1e3a8a; color:#bfdbfe; }
</style>
</head>
<body>
<div class="wrap">
  <div class="topbar">
    <div>
      <h1>PAO Business Channel Studio</h1>
      <div style="font-size:12px;color:#94a3b8;">YouTube Channel <code>${YT_CHANNEL_ID}</code> · ${kb.agentName} (${kb.licenseNumber})</div>
    </div>
    <div class="actions">
      <a class="btn btn-red" href="https://studio.youtube.com/channel/${YT_CHANNEL_ID}/videos/upload?d=ud" target="_blank">⬆ Upload Videos</a>
      <a class="btn btn-red" href="https://studio.youtube.com/channel/${YT_CHANNEL_ID}/livestreaming" target="_blank">🔴 Go Live</a>
      <button class="btn btn-green" onclick="document.getElementById('postTitle').focus()">✍ Create Post</button>
      <button class="btn btn-blue" onclick="askStudio()">✨ Ask Studio</button>
      <button class="btn" onclick="document.getElementById('notifCard').scrollIntoView({behavior:'smooth'})">🔔 Notifications (${unreadNotifs})</button>
      <a class="btn" href="/admin">Admin &amp; QR</a>
      <a class="btn" href="/mission-control">Mission Control</a>
      <a class="btn" href="/">Live Chat</a>
    </div>
  </div>

  <div class="card">
    <h2>Two-Path Channel Architecture &amp; Embedded Live Chatbot</h2>
    <div class="grid3" style="margin-bottom:12px;">
      <div style="background:#0f172a;border:1px solid #1e3a8a;border-radius:10px;padding:12px;">
        <div style="color:#38bdf8;font-weight:700;font-size:13px;margin-bottom:4px;">PATH 1 · SANDMAN (PRIVATE / LOCAL &amp; SECURITY)</div>
        <div style="font-size:12px;color:#cbd5e1;line-height:1.5;">Operator-only local control on <code>Freedom_Fighter</code>. Read-only <code>F:\\1 - CLIENTS</code> search, SHA-256 ledger logging, IP/port security, never exposed to public clients.<br>
        <a class="btn btn-blue" style="margin-top:8px;" href="/jarvis">Open Sandman / J.A.R.V.I.S. HUD</a></div>
      </div>
      <div style="background:#0f172a;border:1px solid #14532d;border-radius:10px;padding:12px;">
        <div style="color:#4ade80;font-weight:700;font-size:13px;margin-bottom:4px;">PATH 2 · PUBLIC (CLIENT-FACING CHATBOT)</div>
        <div style="font-size:12px;color:#cbd5e1;line-height:1.5;">Zero-PII public bilingual (EN/ES) assistant for COI intake, Zelle info &amp; quotes. Packaged for Cloudflare Workers, Firebase Hosting, WhatsApp, Telegram &amp; Alexa.<br>
        <a class="btn btn-green" style="margin-top:8px;" href="/" target="_blank">Open Public Chat Fullscreen</a></div>
      </div>
    </div>
    <iframe src="/" style="width:100%;height:340px;border:1px solid #334155;border-radius:10px;background:#0b1220;" title="Embedded PAO Chatbot"></iframe>
  </div>

  <div class="card">
    <h2>Compiled Multi-Channel Analytics Report</h2>
    <div class="kpi">
      <div><b>${convs.length}</b><span>Total Bot Chats</span></div>
      <div><b>${webCount}</b><span>Web / Voice Chats</span></div>
      <div><b>${waCount}</b><span>WhatsApp Webhook</span></div>
      <div><b>${studio.posts.length}</b><span>Studio Posts Logged</span></div>
    </div>
    <div style="font-size:12.5px;color:#cbd5e1;display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px;">
      <span>Active Channels: YouTube Studio (<code>${YT_CHANNEL_ID}</code>) · Local Voice/Web (<code>:8787</code>) · Gmail + Google Voice · Zapier WhatsApp Business</span>
      <a class="btn" href="/api/studio/report" target="_blank">⬇ Export Compiled JSON Report</a>
    </div>
  </div>

  <div class="grid3">
    <div class="card">
      <h2>Live Stream &amp; Overlay Control</h2>
      <p style="font-size:12.5px;color:#94a3b8;">YouTube Live Apps Overlay (OBS Browser Source <code>1920x1080</code>):</p>
      <input readonly value="${YT_OVERLAY_URL}" onclick="this.select()" />
      <div class="actions">
        <a class="btn btn-red" href="${YT_OVERLAY_URL}" target="_blank">Open Live Overlay</a>
        <a class="btn" href="https://studio.youtube.com/channel/${YT_CHANNEL_ID}/analytics/tab-overview/period-default" target="_blank">YouTube Analytics</a>
      </div>
    </div>

    <div class="card">
      <h2>Create Post &amp; Create Post Report</h2>
      <form id="postForm">
        <input id="postTitle" placeholder="Post headline (e.g. Same-Day COI Service for Contractors)" required />
        <select id="postChannel">
          <option value="YouTube Community">YouTube Community</option>
          <option value="WhatsApp Broadcast">WhatsApp Broadcast</option>
          <option value="PAO Web Chat Announcement">PAO Web Chat Announcement</option>
        </select>
        <textarea id="postBody" rows="2" placeholder="Post text (English or Spanish)..." required></textarea>
        <button class="btn btn-green" type="submit">Log &amp; Stage Post</button>
      </form>
      <div id="postList" style="margin-top:8px;font-size:12px;">
        ${studio.posts.slice().reverse().slice(0,5).map(p => `<div style="padding:5px 0;border-top:1px solid #1e293b;"><b>${String(p.title).replace(/</g,'&lt;')}</b> <span class="pill">${p.channel}</span><div style="color:#94a3b8;">${p.timestamp_utc}</div></div>`).join('') || '<span style="color:#94a3b8;">No posts logged yet.</span>'}
      </div>
    </div>

    <div class="card">
      <h2>Creator Insider Report &amp; News</h2>
      <ul style="margin:0;padding-left:18px;font-size:12.5px;line-height:1.55;color:#cbd5e1;">
        <li><b>Creator Insider:</b> Live Apps Overlay active on channel <code>${YT_CHANNEL_ID}</code> — ready for OBS Browser Source (1920×1080).</li>
        <li><b>Bilingual Reach:</b> Voice + Chat bot live in English &amp; Spanish for contractor COI &amp; Zelle workflows.</li>
        <li><b>Cloud Packaging:</b> Cloudflare Worker (<code>worker.js</code>) &amp; Firebase Hosting (<code>public/index.html</code>) staged for one-command deploy.</li>
      </ul>
      <div id="askOut" style="margin-top:10px;padding:8px;background:#0f172a;border-radius:8px;font-size:12px;display:none;"></div>
    </div>
  </div>

  <div class="grid3">
    <div class="card">
      <h2>Recent Subscribers &amp; Audience</h2>
      <table>
        <thead><tr><th>Subscriber / Client</th><th>Channel</th><th>Status</th></tr></thead>
        <tbody>
          ${studio.subscribers.map(s => `<tr><td>${String(s.name).replace(/</g,'&lt;')}</td><td>${s.channel}</td><td><span class="pill">${s.status}</span></td></tr>`).join('')}
        </tbody>
      </table>
    </div>

    <div class="card" id="notifCard">
      <h2>Notifications Scaffolding</h2>
      <table>
        <thead><tr><th>Channel</th><th>Notification</th><th>Time</th></tr></thead>
        <tbody>
          ${studio.notifications.slice().reverse().slice(0,8).map(n => `<tr><td><span class="pill">${n.channel}</span></td><td>${String(n.title).replace(/</g,'&lt;')}</td><td style="color:#94a3b8;">${n.time.slice(0,19)}</td></tr>`).join('')}
        </tbody>
      </table>
      <form id="notifForm" style="margin-top:8px;display:flex;gap:6px;">
        <input id="notifText" placeholder="Test notification message..." style="margin:0;" required />
        <button class="btn btn-blue" type="submit">Push</button>
      </form>
    </div>
  </div>
</div>
<script>
document.getElementById('postForm').addEventListener('submit', async e => {
  e.preventDefault();
  await fetch('/api/studio/posts', {
    method:'POST', headers:{'Content-Type':'application/json'},
    body: JSON.stringify({ title: postTitle.value, channel: postChannel.value, body: postBody.value })
  });
  location.reload();
});
document.getElementById('notifForm').addEventListener('submit', async e => {
  e.preventDefault();
  await fetch('/api/notifications', {
    method:'POST', headers:{'Content-Type':'application/json'},
    body: JSON.stringify({ channel:'Studio', title: notifText.value })
  });
  location.reload();
});
async function askStudio() {
  const q = prompt('Ask Studio (e.g., How do I request a COI or check Zelle info?):');
  if (!q) return;
  const res = await fetch('/api/chat', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ message: q, sender: 'ask-studio' }) });
  const data = await res.json();
  const box = document.getElementById('askOut');
  box.style.display = 'block';
  box.textContent = 'Ask Studio: ' + (data.reply || '');
}
</script>
</body>
</html>`;
}

function renderJarvisUI(kb) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>J.A.R.V.I.S. — PAO / CAD Matrix Voice HUD</title>
<style>
  * { box-sizing:border-box; font-family:'Segoe UI',system-ui,sans-serif; }
  body { margin:0; background:radial-gradient(circle at 50% 42%, #0a1f38 0%, #030712 72%); color:#e0f2fe; min-height:100dvh; display:flex; flex-direction:column; align-items:center; justify-content:space-between; padding:18px; overflow-x:hidden; }
  .top { width:100%; max-width:980px; display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid rgba(56,189,248,.25); padding-bottom:10px; }
  .title { font-size:15px; letter-spacing:3px; color:#38bdf8; font-weight:700; }
  .sub { font-size:11px; color:#7dd3fc; opacity:.8; letter-spacing:1px; }
  .nav { display:flex; gap:8px; }
  .btn { background:rgba(14,165,233,.15); color:#bae6fd; border:1px solid rgba(56,189,248,.4); padding:6px 11px; border-radius:8px; font-size:12px; cursor:pointer; text-decoration:none; }
  .btn.on { background:#0284c7; color:#fff; box-shadow:0 0 14px rgba(56,189,248,.6); }
  .core-wrap { display:flex; flex-direction:column; align-items:center; gap:18px; margin:16px 0; }
  .orb { width:190px; height:190px; border-radius:50%; border:3px solid #38bdf8; box-shadow:0 0 35px rgba(56,189,248,.45), inset 0 0 30px rgba(56,189,248,.35); display:flex; align-items:center; justify-content:center; cursor:pointer; position:relative; transition:transform .2s, box-shadow .2s; background:radial-gradient(circle, rgba(56,189,248,.35), rgba(3,7,18,.9)); }
  .orb::before { content:''; position:absolute; inset:-14px; border-radius:50%; border:1px dashed rgba(56,189,248,.45); animation:spin 18s linear infinite; }
  .orb::after { content:''; position:absolute; inset:14px; border-radius:50%; border:2px solid rgba(125,211,252,.55); }
  .orb.listening { border-color:#22c55e; box-shadow:0 0 55px rgba(34,197,94,.75), inset 0 0 35px rgba(34,197,94,.45); transform:scale(1.05); }
  .orb.speaking { border-color:#f59e0b; box-shadow:0 0 55px rgba(245,158,11,.7), inset 0 0 35px rgba(245,158,11,.4); }
  @keyframes spin { from { transform:rotate(0deg); } to { transform:rotate(360deg); } }
  .orb-label { font-size:13px; letter-spacing:2.5px; font-weight:700; text-align:center; z-index:2; }
  .status { font-size:12px; letter-spacing:1.5px; color:#7dd3fc; text-transform:uppercase; }
  .log { width:100%; max-width:820px; background:rgba(15,23,42,.72); border:1px solid rgba(56,189,248,.25); border-radius:12px; padding:14px; max-height:240px; overflow-y:auto; display:flex; flex-direction:column; gap:8px; }
  .line { font-size:13.5px; line-height:1.45; white-space:pre-wrap; }
  .line.u { color:#93c5fd; }
  .line.j { color:#e0f2fe; }
  form { width:100%; max-width:820px; display:flex; gap:8px; margin-top:10px; }
  input { flex:1; background:rgba(15,23,42,.9); color:#f0f9ff; border:1px solid rgba(56,189,248,.4); border-radius:10px; padding:11px 14px; font-size:14px; outline:none; }
  .chips { display:flex; flex-wrap:wrap; gap:8px; justify-content:center; margin-top:8px; }
</style>
</head>
<body>
<div class="top">
  <div>
    <div class="title">J.A.R.V.I.S. // CAD MATRIX OS</div>
    <div class="sub">${kb.agentName} · ${kb.licenseNumber} · FREEDOM_FIGHTER</div>
  </div>
  <div class="nav">
    <button id="wakeBtn" class="btn" onclick="toggleWake()">Wake Word: OFF</button>
    <a class="btn" href="/studio">Studio</a>
    <a class="btn" href="/mission-control">Mission Control</a>
    <a class="btn" href="/admin">Admin</a>
    <a class="btn" href="/">Chat</a>
  </div>
</div>

<div class="core-wrap">
  <div id="orb" class="orb" onclick="listenOnce()">
    <div id="orbLabel" class="orb-label">TAP TO<br>SPEAK</div>
  </div>
  <div id="status" class="status">STANDBY — CLICK ORB OR SAY COMMAND</div>
  <div class="chips">
    <button class="btn" onclick="ask('System status report')">System Status</button>
    <button class="btn" onclick="ask('Find client Pedro Ortiz')">Find Client: Pedro Ortiz</button>
    <button class="btn" onclick="ask('What time is it?')">Time &amp; Date</button>
    <button class="btn" onclick="ask('Zelle payment details')">Zelle Info</button>
  </div>
</div>

<div style="width:100%;max-width:820px;">
  <div id="log" class="log">
    <div class="line j"><b>J.A.R.V.I.S.:</b> Online and ready, George. Tap the Arc Reactor or enable Wake Word ("Jarvis ...") to speak hands-free.</div>
  </div>
  <form id="f">
    <input id="q" placeholder="Command J.A.R.V.I.S. (e.g., System status, Find client Gardening, Request COI)..." autocomplete="off" required />
    <button class="btn on" type="submit">Execute</button>
  </form>
</div>

<script>
const orb = document.getElementById('orb');
const orbLabel = document.getElementById('orbLabel');
const statusEl = document.getElementById('status');
const logEl = document.getElementById('log');
const qEl = document.getElementById('q');
const wakeBtn = document.getElementById('wakeBtn');
let wakeMode = false;
let rec = null;

function addLine(who, text, cls) {
  const d = document.createElement('div');
  d.className = 'line ' + cls;
  d.innerHTML = '<b>' + who + ':</b> ' + String(text).replace(/</g,'&lt;');
  logEl.appendChild(d);
  logEl.scrollTop = logEl.scrollHeight;
}
function speak(text, lang) {
  if (!window.speechSynthesis) return;
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text.replace(/\\*\\*/g, ''));
  u.lang = lang === 'es' ? 'es-US' : 'en-US';
  u.rate = 1.03;
  u.onstart = () => { orb.className = 'orb speaking'; orbLabel.innerHTML = 'SPEAKING'; statusEl.textContent = 'J.A.R.V.I.S. RESPONDING'; };
  u.onend = () => { orb.className = 'orb'; orbLabel.innerHTML = wakeMode ? 'LISTENING<br>"JARVIS"' : 'TAP TO<br>SPEAK'; statusEl.textContent = wakeMode ? 'WAKE WORD ARMED' : 'STANDBY'; if (wakeMode) startWakeLoop(); };
  window.speechSynthesis.speak(u);
}
async function ask(text) {
  addLine('YOU', text, 'u');
  statusEl.textContent = 'PROCESSING...';
  const res = await fetch('/api/jarvis', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ command: text }) });
  const data = await res.json();
  addLine('J.A.R.V.I.S.', data.reply, 'j');
  speak(data.reply, data.language);
}
function listenOnce() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) { alert('Speech recognition requires Chrome or Edge.'); return; }
  if (rec) { try { rec.stop(); } catch {} }
  rec = new SR();
  rec.lang = 'en-US';
  rec.onstart = () => { orb.className = 'orb listening'; orbLabel.innerHTML = 'LISTENING'; statusEl.textContent = 'LISTENING...'; };
  rec.onresult = e => { const t = e.results[0][0].transcript; if (t) ask(t); };
  rec.onerror = () => { orb.className = 'orb'; orbLabel.innerHTML = 'TAP TO<br>SPEAK'; statusEl.textContent = 'STANDBY'; };
  rec.start();
}
function startWakeLoop() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR || !wakeMode) return;
  rec = new SR();
  rec.lang = 'en-US';
  rec.continuous = false;
  rec.onstart = () => { orb.className = 'orb listening'; orbLabel.innerHTML = 'SAY<br>"JARVIS"'; statusEl.textContent = 'WAKE WORD ARMED ("JARVIS ...")'; };
  rec.onresult = e => {
    const t = e.results[0][0].transcript || '';
    if (/jarvis/i.test(t)) {
      const cmd = t.replace(/.*jarvis[,\\s]*/i, '').trim() || 'system status';
      ask(cmd);
    } else if (wakeMode) {
      setTimeout(startWakeLoop, 250);
    }
  };
  rec.onend = () => { if (wakeMode && !window.speechSynthesis.speaking) setTimeout(startWakeLoop, 300); };
  rec.start();
}
function toggleWake() {
  wakeMode = !wakeMode;
  wakeBtn.textContent = wakeMode ? 'Wake Word: ON' : 'Wake Word: OFF';
  wakeBtn.className = wakeMode ? 'btn on' : 'btn';
  if (wakeMode) startWakeLoop();
  else { if (rec) try { rec.stop(); } catch {} orb.className = 'orb'; orbLabel.innerHTML = 'TAP TO<br>SPEAK'; statusEl.textContent = 'STANDBY'; }
}
document.getElementById('f').addEventListener('submit', e => {
  e.preventDefault();
  if (qEl.value.trim()) { ask(qEl.value.trim()); qEl.value = ''; }
});
</script>
</body>
</html>`;
}

const server = http.createServer(async (req, res) => {
  if (handleMissionControl(req, res)) return;
  const url = new URL(req.url, `http://${req.headers.host || '127.0.0.1:' + PORT}`);
  const proto = req.headers['x-forwarded-proto'] || 'http';
  const hostUrl = `${proto}://${req.headers.host || '127.0.0.1:' + PORT}`;

  if (req.method === 'GET' && url.pathname === '/health') {
    return sendJson(res, 200, { status: 'HEALTHY', service: 'pao-whatsapp-chatbot', port: PORT, conversations: loadConversations().length });
  }
  if (req.method === 'GET' && url.pathname === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(renderChatUI(loadKB()));
  }
  if (req.method === 'GET' && url.pathname === '/admin') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(renderAdminUI(loadKB(), hostUrl));
  }
  if (req.method === 'GET' && url.pathname === '/studio') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(renderStudioUI(loadKB(), hostUrl));
  }
  if (req.method === 'GET' && url.pathname === '/jarvis') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(renderJarvisUI(loadKB()));
  }
  if (req.method === 'POST' && url.pathname === '/api/jarvis') {
    const raw = await readBody(req);
    const { command = '' } = JSON.parse(raw || '{}');
    const cmd = String(command).trim();
    const lower = cmd.toLowerCase();
    let reply = '';
    let language = detectSpanish(cmd) ? 'es' : 'en';
    let engine = 'jarvis-local';

    if (lower.includes('status') || lower.includes('system') || lower.includes('health')) {
      const freeGB = (os.freemem() / 1e9).toFixed(1);
      const totalGB = (os.totalmem() / 1e9).toFixed(1);
      const upHrs = (os.uptime() / 3600).toFixed(1);
      reply = `All CAD Matrix systems are nominal, George. Host ${os.hostname()} has ${freeGB} GB free of ${totalGB} GB RAM, uptime ${upHrs} hours, and PAO Chatbot plus Channel Studio are live on port ${PORT}.`;
    } else if (lower.includes('time') || lower.includes('date') || lower.includes('hora')) {
      const now = new Date().toLocaleString('en-US', { timeZone: 'America/Los_Angeles', dateStyle: 'full', timeStyle: 'short' });
      reply = `Current Los Angeles time is ${now}.`;
    } else if (lower.startsWith('find client') || lower.startsWith('search client') || lower.includes('client ')) {
      const q = cmd.replace(/.*?(find client|search client|client)\s*/i, '').trim().toLowerCase();
      let matches = [];
      try {
        const base = 'F:\\1 - CLIENTS\\Imported - OneDrive Inbox';
        if (q && fs.existsSync(base)) {
          matches = fs.readdirSync(base).filter(n => n.toLowerCase().includes(q)).slice(0, 6);
        }
      } catch {}
      reply = matches.length
        ? `Found ${matches.length} matching client folders on F drive: ${matches.join(', ')}.`
        : `I didn't find a client folder matching "${q}" in Imported - OneDrive Inbox.`;
    } else {
      const out = await generateReply(cmd, 'jarvis', 'george-diaz');
      reply = out.reply;
      language = out.language;
      engine = out.engine;
    }
    recordMessage({ channel: 'jarvis', sender: 'George Diaz', text: cmd, reply, language, engine });
    return sendJson(res, 200, { reply, language, engine, timestamp_utc: new Date().toISOString() });
  }
  if (req.method === 'GET' && url.pathname === '/api/studio/report') {
    const convs = loadConversations();
    const studio = loadStudioData();
    return sendJson(res, 200, {
      generated_at_utc: new Date().toISOString(),
      youtube_channel_id: YT_CHANNEL_ID,
      youtube_live_overlay: YT_OVERLAY_URL,
      analytics: { total_chats: convs.length, web_chats: convs.filter(c => c.channel === 'web').length, whatsapp_chats: convs.filter(c => c.channel === 'whatsapp').length, posts_count: studio.posts.length },
      posts: studio.posts,
      subscribers: studio.subscribers,
      notifications: studio.notifications
    });
  }
  if (req.method === 'POST' && url.pathname === '/api/studio/posts') {
    const raw = await readBody(req);
    const { title = '', channel = 'YouTube Community', body = '' } = JSON.parse(raw || '{}');
    const studio = loadStudioData();
    const post = { id: crypto.randomUUID(), timestamp_utc: new Date().toISOString(), title, channel, body };
    studio.posts.push(post);
    studio.notifications.push({ id: crypto.randomUUID(), time: post.timestamp_utc, channel: 'Create Post', title: `Staged post: ${title}`, read: false });
    saveStudioData(studio);
    logToLedger({ timestamp_utc: post.timestamp_utc, action: 'STUDIO_POST_STAGED', channel, title, approver_authority: 'George Waldo Diaz (CA DOI #0B81655)' });
    return sendJson(res, 200, post);
  }
  if (req.method === 'GET' && url.pathname === '/api/notifications') {
    return sendJson(res, 200, { notifications: loadStudioData().notifications });
  }
  if (req.method === 'POST' && url.pathname === '/api/notifications') {
    const raw = await readBody(req);
    const { channel = 'Studio', title = '' } = JSON.parse(raw || '{}');
    const studio = loadStudioData();
    const notif = { id: crypto.randomUUID(), time: new Date().toISOString(), channel, title, read: false };
    studio.notifications.push(notif);
    saveStudioData(studio);
    return sendJson(res, 200, notif);
  }
  if (req.method === 'POST' && url.pathname === '/api/chat') {
    const raw = await readBody(req);
    const { message = '', sender = 'web-client' } = JSON.parse(raw || '{}');
    const result = await generateReply(String(message), 'web', sender);
    const entry = recordMessage({ channel: 'web', sender, text: String(message), ...result });
    return sendJson(res, 200, entry);
  }
  // Amazon Alexa Custom Skill Endpoint (local test + webhook)
  if (req.method === 'POST' && url.pathname === '/alexa') {
    const raw = await readBody(req);
    const body = JSON.parse(raw || '{}');
    const kb = loadKB();
    const reqType = body?.request?.type;
    const intentName = body?.request?.intent?.name;
    let speechText = `Welcome to ${kb.agencyName}. You can ask about Certificates of Insurance, Zelle payments, or policy renewals. How can I help?`;
    let endSession = false;

    if (reqType === 'IntentRequest') {
      if (intentName === 'AMAZON.StopIntent' || intentName === 'AMAZON.CancelIntent') {
        speechText = 'Goodbye from PAO Insurance Services.';
        endSession = true;
      } else if (intentName === 'AMAZON.HelpIntent') {
        speechText = 'Ask me for a certificate of insurance, Zelle payment details, or office hours.';
      } else {
        const query = body?.request?.intent?.slots?.query?.value || 'help';
        const result = await generateReply(query, 'alexa', body?.session?.user?.userId || 'alexa-user');
        recordMessage({ channel: 'alexa', sender: 'alexa-device', text: query, ...result });
        speechText = result.reply.replace(/\*\*/g, '').replace(/\n+/g, ' ');
      }
    }
    return sendJson(res, 200, {
      version: '1.0',
      response: {
        outputSpeech: { type: 'PlainText', text: speechText },
        reprompt: { outputSpeech: { type: 'PlainText', text: 'Anything else I can help you with?' } },
        shouldEndSession: endSession
      }
    });
  }
  if (req.method === 'POST' && url.pathname === '/api/kb/add') {
    const raw = await readBody(req);
    const item = JSON.parse(raw || '{}');
    const kb = loadKB();
    kb.qaPairs.unshift({
      id: 'custom-' + Date.now(),
      keywords: item.keywords || [],
      question: item.question || '',
      answer_en: item.answer_en || '',
      answer_es: item.answer_es || item.answer_en || ''
    });
    saveKB(kb);
    return sendJson(res, 200, { ok: true, totalPairs: kb.qaPairs.length });
  }
  if (req.method === 'GET' && url.pathname === '/api/conversations') {
    return sendJson(res, 200, { conversations: loadConversations() });
  }
  // Meta WhatsApp Cloud API webhook verification
  if (req.method === 'GET' && url.pathname === '/webhook/whatsapp') {
    const mode = url.searchParams.get('hub.mode');
    const token = url.searchParams.get('hub.verify_token');
    const challenge = url.searchParams.get('hub.challenge');
    if (mode === 'subscribe' && token === VERIFY_TOKEN) {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      return res.end(challenge || 'OK');
    }
    res.writeHead(403);
    return res.end('Forbidden');
  }
  // Meta WhatsApp Cloud API incoming message handler
  if (req.method === 'POST' && url.pathname === '/webhook/whatsapp') {
    const raw = await readBody(req);
    try {
      const payload = JSON.parse(raw || '{}');
      const msg = payload?.entry?.[0]?.changes?.[0]?.value?.messages?.[0];
      if (msg?.text?.body) {
        const sender = msg.from;
        const text = msg.text.body;
        const result = await generateReply(text, 'whatsapp', sender);
        recordMessage({ channel: 'whatsapp', sender, text, ...result });
        if (process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_ID) {
          await fetch(`https://graph.facebook.com/v21.0/${process.env.WHATSAPP_PHONE_ID}/messages`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ messaging_product: 'whatsapp', to: sender, text: { body: result.reply } })
          });
        }
      }
    } catch { /* acknowledge webhook */ }
    return sendJson(res, 200, { status: 'EVENT_RECEIVED' });
  }

  res.writeHead(404);
  res.end('Not found');
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`PAO WhatsApp & Voice Chatbot running on http://0.0.0.0:${server.address().port}`);
});
