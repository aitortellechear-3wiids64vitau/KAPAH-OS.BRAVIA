import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 3099;
      srv.close(() => resolve(port));
    });
  });
}

async function waitForServer(baseUrl, proc, timeoutMs = 15000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (proc.exitCode !== null) {
      throw new Error(`Test server exited early with code ${proc.exitCode}`);
    }
    try {
      const res = await fetch(`${baseUrl}/api/ai/status`);
      if (res.ok) return;
    } catch {
      // retry
    }
    await delay(250);
  }
  throw new Error(`KAPAH test server did not respond within ${timeoutMs}ms`);
}

async function runTests() {
  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const tsxBin = path.resolve(process.cwd(), 'node_modules', '.bin', 'tsx');

  const proc = spawn(tsxBin, ['server.ts'], {
    env: {
      ...process.env,
      PORT: String(port),
      NODE_ENV: 'production',
      GEMINI_API_KEY: '',
      GROQ_API_KEY: '',
      OPENROUTER_API_KEY: '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let stderrBuf = '';
  proc.stderr.on('data', (chunk) => {
    stderrBuf += chunk.toString();
  });

  try {
    await waitForServer(baseUrl, proc);

    // 1. Snapshot
    const snapRes = await fetch(`${baseUrl}/api/snapshot`);
    assert.equal(snapRes.status, 200, 'GET /api/snapshot must return 200');
    const snap = await snapRes.json();
    assert.ok(snap.systemFlags, 'snapshot must include systemFlags');
    assert.ok(Array.isArray(snap.tasks), 'snapshot must include tasks array');
    assert.ok(Array.isArray(snap.goals), 'snapshot must include goals array');

    // 2. AI status (never exposes raw API keys)
    const aiRes = await fetch(`${baseUrl}/api/ai/status`);
    assert.equal(aiRes.status, 200, 'GET /api/ai/status must return 200');
    const aiText = await aiRes.text();
    const aiJson = JSON.parse(aiText);
    assert.equal(aiJson.providers.length, 3, 'Must expose gemini, groq, openrouter status');
    assert.ok(!aiText.includes('AIza'), 'Must never leak API keys in /api/ai/status');

    // 3. Weather endpoint (returns valid WeatherSummary JSON even offline)
    const weatherRes = await fetch(`${baseUrl}/api/weather`);
    assert.equal(weatherRes.status, 200, 'GET /api/weather must return 200');
    const weather = await weatherRes.json();
    assert.equal(typeof weather.online, 'boolean');
    assert.ok(weather.city, 'Weather response must contain city');

    // 4. CRT sync endpoint
    const crtRes = await fetch(`${baseUrl}/api/crt/sync`);
    assert.equal(crtRes.status, 200, 'GET /api/crt/sync must return 200');
    const crt = await crtRes.json();
    assert.ok(crt.serverTimeIso, 'CRT sync must include serverTimeIso');
    assert.ok(crt.transit, 'CRT sync must include transit');

    // 5. System flags persistence
    const saveRes = await fetch(`${baseUrl}/api/system/flags`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        briefTvReplies: true,
        rememberPreferences: true,
        weatherCity: 'Madrid',
      }),
    });
    assert.equal(saveRes.status, 200, 'POST /api/system/flags must return 200');
    const saved = await saveRes.json();
    assert.equal(saved.systemFlags.briefTvReplies, true);

    // 6. Brain empty prompt validation + real error handling when key missing
    const badChat = await fetch(`${baseUrl}/api/brain/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: '   ' }),
    });
    assert.equal(badChat.status, 400, 'Empty chat prompt must return HTTP 400');

    const chatRes = await fetch(`${baseUrl}/api/brain/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Hola KAPAH', briefMode: true, platform: 'tv' }),
      signal: AbortSignal.timeout(10000),
    });
    assert.equal(chatRes.status, 500, 'Without configured AI key, must return honest HTTP 500 error');
    const errJson = await chatRes.json();
    assert.ok(errJson.error && errJson.error.length > 10, 'Must explain real AI error without faking reply');

    // 7. Production HTML served cleanly if dist/ exists
    if (fs.existsSync(path.resolve(process.cwd(), 'dist', 'index.html'))) {
      const htmlRes = await fetch(`${baseUrl}/`);
      assert.equal(htmlRes.status, 200, 'GET / must serve built index.html');
      const html = await htmlRes.text();
      assert.ok(html.includes('KAPAH OS'), 'Served HTML must contain KAPAH OS');
    }

    console.log(`KAPAH API verification suite PASSED cleanly on port ${port}.`);
  } finally {
    proc.kill('SIGTERM');
    await delay(300);
    if (proc.exitCode === null) proc.kill('SIGKILL');
    if (stderrBuf.trim()) {
      console.error('Server stderr log:', stderrBuf.trim());
    }
  }
}

runTests().catch((err) => {
  console.error('Verification failed:', err);
  process.exit(1);
});
