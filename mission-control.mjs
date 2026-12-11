import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const directory = path.dirname(fileURLToPath(import.meta.url));
const assets = new Map([
  ['/mission-control', ['index.html', 'text/html']],
  ['/mission-control/', ['index.html', 'text/html']],
  ['/mission-control/styles.css', ['styles.css', 'text/css']],
  ['/mission-control/app.js', ['app.js', 'text/javascript']]
]);
const loopbackAddresses = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const loopbackHosts = new Set(['localhost', '127.0.0.1', '[::1]']);

function isLocalRequest(req) {
  if (!loopbackAddresses.has(req.socket.remoteAddress)) return false;
  if (['forwarded', 'x-forwarded-for', 'x-forwarded-host', 'x-forwarded-proto']
    .some(header => req.headers[header] !== undefined)) return false;
  try {
    const host = new URL(`http://${req.headers.host}`);
    return loopbackHosts.has(host.hostname)
      && (!req.headers.origin || req.headers.origin === host.origin)
      && req.headers['sec-fetch-site'] !== 'cross-site';
  } catch {
    return false;
  }
}

function readData(filename, empty, validate) {
  let raw;
  try {
    raw = fs.readFileSync(path.join(directory, filename), 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return empty;
    throw new Error(`Cannot read ${filename}.`);
  }
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new Error(`Invalid JSON in ${filename}.`);
  }
  if (!validate(data)) throw new Error(`Invalid data structure in ${filename}.`);
  return data;
}

function isEvent(event, timeKey) {
  return event !== null && typeof event === 'object'
    && typeof event.channel === 'string'
    && typeof event[timeKey] === 'string'
    && Number.isFinite(Date.parse(event[timeKey]));
}

function snapshot() {
  const conversations = readData('conversations.json', [],
    data => Array.isArray(data) && data.every(event => isEvent(event, 'timestamp_utc')));
  // Do not use the Studio's starter notifications as evidence of real activity.
  const studio = readData('studio_data.json', { posts: [], notifications: [] },
    data => data !== null && typeof data === 'object'
      && Array.isArray(data.posts) && data.posts.every(event => isEvent(event, 'timestamp_utc'))
      && Array.isArray(data.notifications) && data.notifications.every(event =>
        isEvent(event, 'time') && typeof event.read === 'boolean'));
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const activity = [
    ...conversations.map(event => ({
      time: event.timestamp_utc, channel: event.channel, title: 'Conversation recorded'
    })),
    ...studio.posts.map(event => ({
      time: event.timestamp_utc, channel: event.channel, title: 'Post staged'
    })),
    ...studio.notifications.map(event => ({
      time: event.time, channel: event.channel, title: 'Notification recorded'
    }))
  ].sort((a, b) => Date.parse(b.time) - Date.parse(a.time)).slice(0, 12);
  return {
    generatedAt: now.toISOString(),
    runtime: {
      nodeVersion: process.version,
      uptimeSeconds: Math.floor(process.uptime()),
      memoryBytes: process.memoryUsage().rss
    },
    counts: {
      conversations: conversations.length,
      today: conversations.filter(event =>
        new Date(event.timestamp_utc).toISOString().slice(0, 10) === today).length,
      posts: studio.posts.length,
      unread: studio.notifications.filter(event => !event.read).length
    },
    integrations: [
      {
        name: 'AI assistant',
        state: process.env.GEMINI_API_KEY ? 'Configured' : 'Local mode',
        detail: process.env.GEMINI_API_KEY
          ? 'Gemini key is present. Provider connectivity is not checked.'
          : 'Uses the local bilingual knowledge base. No API key required.'
      },
      {
        name: 'WhatsApp',
        state: process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_ID ? 'Configured' : 'Setup needed',
        detail: 'Requires WHATSAPP_TOKEN and WHATSAPP_PHONE_ID. Delivery is not checked.'
      },
      {
        name: 'Telegram / cloud',
        state: 'Not monitored',
        detail: 'Runs separately in the Cloudflare Worker, outside this local dashboard.'
      }
    ],
    activity
  };
}

export function handleMissionControl(req, res) {
  const pathname = new URL(req.url, 'http://localhost').pathname;
  if (!assets.has(pathname) && pathname !== '/api/mission-control') return false;
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Content-Security-Policy',
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; "
    + "connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
  const json = (status, body) => {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(body));
  };
  if (!isLocalRequest(req)) {
    json(403, { error: 'Mission Control is local-only. Open it directly on localhost or 127.0.0.1.' });
    return true;
  }
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    json(405, { error: 'Mission Control only accepts GET requests.' });
    return true;
  }
  try {
    if (pathname === '/api/mission-control') {
      json(200, snapshot());
    } else {
      const [filename, contentType] = assets.get(pathname);
      const content = fs.readFileSync(path.join(directory, 'mission-control', filename));
      res.writeHead(200, { 'Content-Type': `${contentType}; charset=utf-8` });
      res.end(content);
    }
  } catch (error) {
    console.error(`[mission-control] ${error.message}`);
    json(503, { error: 'Mission Control data is unavailable. Check the local server logs and retry.' });
  }
  return true;
}
