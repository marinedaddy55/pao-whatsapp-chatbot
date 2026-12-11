import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { handleMissionControl } from '../mission-control.mjs';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

function accessRequest({ remoteAddress = '127.0.0.1', headers = {}, method = 'GET', url = '/mission-control' } = {}) {
  const response = { headers: {}, status: null, body: null };
  const handled = handleMissionControl({
    url, method, socket: { remoteAddress }, headers: { host: '127.0.0.1:8787', ...headers }
  }, {
    setHeader(name, value) { response.headers[name] = value; },
    writeHead(status, values) { response.status = status; Object.assign(response.headers, values); },
    end(body) { response.body = body; }
  });
  return { handled, ...response };
}

test('operator page and data require a direct, same-origin loopback request', () => {
  for (const url of ['/mission-control', '/mission-control/app.js', '/api/mission-control']) {
    for (const options of [
      { remoteAddress: '192.0.2.1' },
      { headers: { host: 'public.example' } },
      { headers: { origin: 'https://public.example' } },
      { headers: { origin: 'http://127.0.0.1:9999' } },
      { headers: { 'sec-fetch-site': 'cross-site' } },
      { headers: { forwarded: 'for=192.0.2.1' } },
      { headers: { 'x-forwarded-for': '192.0.2.1' } },
      { headers: { 'x-forwarded-host': 'public.example' } },
      { headers: { 'x-forwarded-proto': 'https' } }
    ]) {
      const result = accessRequest({ url, ...options });
      assert.equal(result.status, 403);
      assert.match(JSON.parse(result.body).error, /local-only/);
      assert.equal(result.headers['Access-Control-Allow-Origin'], undefined);
    }
  }
  for (const [remoteAddress, host] of [
    ['127.0.0.1', 'localhost:8787'], ['::1', '[::1]:8787'], ['::ffff:127.0.0.1', '127.0.0.1:8787']
  ]) {
    assert.equal(accessRequest({ remoteAddress, headers: { host, origin: `http://${host}` } }).status, 200);
  }
  assert.equal(accessRequest({ method: 'POST' }).status, 405);
  assert.equal(accessRequest({ method: 'POST' }).headers.Allow, 'GET');
  assert.equal(accessRequest({ url: '/health' }).handled, false);
});

test('local server serves Mission Control without changing existing routes', async t => {
  const fixture = await fs.mkdtemp(path.join(root, '.mission-control-test-'));
  let child;
  let exit;
  t.after(async () => {
    if (child && child.exitCode === null) child.kill();
    if (exit) await exit;
    await fs.rm(fixture, { recursive: true, force: true });
  });
  for (const name of ['server.mjs', 'mission-control.mjs', 'mission-control']) {
    await fs.cp(path.join(root, name), path.join(fixture, name), { recursive: true });
  }
  await fs.writeFile(path.join(fixture, 'knowledge_base.json'), JSON.stringify({
    agencyName: 'Test agency', agentName: 'Test operator', licenseNumber: 'TEST',
    phone: 'TEST', whatsappNumber: 'TEST', qaPairs: [], systemPrompt: 'Test',
    zelleEmail: 'test@example.invalid', officeHours: 'Test'
  }));
  child = spawn(process.execPath, ['server.mjs'], {
    cwd: fixture, env: { PATH: process.env.PATH, PORT: '0' }, stdio: ['ignore', 'pipe', 'pipe']
  });
  exit = once(child, 'exit');
  let log = '';
  let errors = '';
  child.stderr.on('data', data => { errors += data; });
  const origin = await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error(`Server did not start: ${errors}`)), 5000);
    child.on('error', error => { clearTimeout(timeout); reject(error); });
    child.on('exit', () => { clearTimeout(timeout); reject(new Error(`Server exited: ${errors}`)); });
    child.stdout.on('data', data => {
      log += data;
      const match = log.match(/http:\/\/0\.0\.0\.0:(\d+)/);
      if (match) { clearTimeout(timeout); resolve(`http://127.0.0.1:${match[1]}`); }
    });
  });
  const get = route => fetch(`${origin}${route}`);
  const write = (filename, data) => fs.writeFile(path.join(fixture, filename), JSON.stringify(data));

  await t.test('serves the dashboard, assets, and original pages', async () => {
    for (const [route, contentType] of [
      ['/mission-control', 'text/html'], ['/mission-control/', 'text/html'],
      ['/mission-control/styles.css', 'text/css'], ['/mission-control/app.js', 'text/javascript']
    ]) {
      const response = await get(route);
      assert.equal(response.status, 200);
      assert.match(response.headers.get('content-type'), new RegExp(contentType));
      assert.equal(response.headers.get('cache-control'), 'no-store');
      assert.match(response.headers.get('content-security-policy'), /frame-ancestors 'none'/);
      assert.ok((await response.text()).length > 0);
    }
    for (const route of ['/', '/jarvis', '/studio', '/admin']) {
      const response = await get(route);
      assert.equal(response.status, 200);
      assert.match(await response.text(), /href="\/mission-control"/);
    }
    assert.equal((await (await get('/health')).json()).status, 'HEALTHY');
    assert.equal((await get('/mission-control/unknown')).status, 404);
  });

  await t.test('fresh checkout has no fabricated events or connected providers', async () => {
    const response = await get('/api/mission-control');
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.deepEqual(data.counts, { conversations: 0, today: 0, posts: 0, unread: 0 });
    assert.deepEqual(data.activity, []);
    assert.deepEqual(data.integrations.map(item => item.state), ['Local mode', 'Setup needed', 'Not monitored']);
    assert.ok(data.runtime.memoryBytes > 0);
    assert.ok(data.runtime.uptimeSeconds >= 0);
    assert.equal(response.headers.get('access-control-allow-origin'), null);
  });

  await t.test('existing chat writes appear in the overview', async () => {
    const response = await fetch(`${origin}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'hola', sender: 'PRIVATE_SENDER' })
    });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).language, 'es');
    const data = await (await get('/api/mission-control')).json();
    assert.equal(data.counts.conversations, 1);
    assert.equal(data.activity[0].channel, 'web');
    assert.doesNotMatch(JSON.stringify(data), /PRIVATE_SENDER|hola/);
  });

  await t.test('counts persisted events and omits private contents', async () => {
    const now = Date.now();
    await write('conversations.json', Array.from({ length: 14 }, (_, index) => ({
      timestamp_utc: new Date(now - index * 1000).toISOString(),
      channel: index % 2 ? 'web' : 'whatsapp', sender: 'PRIVATE_SENDER',
      message: 'PRIVATE_MESSAGE', reply: 'PRIVATE_REPLY'
    })));
    await write('studio_data.json', {
      posts: [{ timestamp_utc: new Date(now).toISOString(), channel: 'Studio', title: 'PRIVATE_POST' }],
      notifications: [
        { time: new Date(now).toISOString(), channel: 'Studio', title: 'PRIVATE_NOTICE', read: false },
        { time: new Date(now).toISOString(), channel: 'Studio', title: 'PRIVATE_NOTICE', read: true }
      ],
      subscribers: [{ name: 'PRIVATE_CLIENT' }]
    });
    const response = await get('/api/mission-control');
    const data = await response.json();
    const expectedToday = Array.from({ length: 14 }, (_, index) => new Date(now - index * 1000))
      .filter(date => date.toISOString().slice(0, 10) === data.generatedAt.slice(0, 10)).length;
    assert.deepEqual(data.counts, { conversations: 14, today: expectedToday, posts: 1, unread: 1 });
    assert.equal(data.activity.length, 12);
    assert.ok(data.activity.every((event, index, events) =>
      !index || Date.parse(events[index - 1].time) >= Date.parse(event.time)));
    assert.doesNotMatch(JSON.stringify(data), /PRIVATE_/);
  });

  await t.test('corrupt files return an explicit error and do not crash the server', async () => {
    for (const raw of ['not json', 'null', '{}', '[null]', '[{"channel":"web","timestamp_utc":"bad"}]']) {
      await fs.writeFile(path.join(fixture, 'conversations.json'), raw);
      const response = await get('/api/mission-control');
      assert.equal(response.status, 503);
      assert.match((await response.json()).error, /unavailable/);
    }
    await write('conversations.json', []);
    await write('studio_data.json', { posts: [], notifications: [{}] });
    assert.equal((await get('/api/mission-control')).status, 503);
    await write('studio_data.json', { posts: [], notifications: [] });
    assert.equal((await get('/api/mission-control')).status, 200);
    assert.match(errors, /\[mission-control\] Invalid/);
  });
});
