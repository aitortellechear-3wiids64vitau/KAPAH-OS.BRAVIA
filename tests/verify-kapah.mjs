import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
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
  const testDbPath = path.join(os.tmpdir(), `kapah-test-${process.pid}-${Date.now()}.db`);

  const proc = spawn(tsxBin, ['server.ts'], {
    env: {
      ...process.env,
      PORT: String(port),
      NODE_ENV: 'production',
      KAPAH_DB_PATH: testDbPath,
      GEMINI_API_KEY: '',
      GROQ_API_KEY: '',
      OPENROUTER_API_KEY: '',
      MISTRAL_API_KEY: '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let stderrBuf = '';
  proc.stderr.on('data', (chunk) => {
    stderrBuf += chunk.toString();
  });

  try {
    await waitForServer(baseUrl, proc);

    // 1. Snapshot & Groq Free Primary default
    const snapRes = await fetch(`${baseUrl}/api/snapshot`);
    assert.equal(snapRes.status, 200, 'GET /api/snapshot must return 200');
    const snap = await snapRes.json();
    assert.ok(snap.systemFlags, 'snapshot must include systemFlags');
    assert.equal(snap.systemFlags.aiProvider, 'groq', 'Default free AI provider must be groq');
    assert.equal(snap.systemFlags.aiModel, 'openai/gpt-oss-20b', 'Default Groq free model must be openai/gpt-oss-20b');
    assert.ok(Array.isArray(snap.tasks), 'snapshot must include tasks array');
    assert.ok(Array.isArray(snap.goals), 'snapshot must include goals array');

    // 2. AI status (4 permanent free providers, economic guard, zero leaked keys)
    const aiRes = await fetch(`${baseUrl}/api/ai/status`);
    assert.equal(aiRes.status, 200, 'GET /api/ai/status must return 200');
    const aiText = await aiRes.text();
    const aiJson = JSON.parse(aiText);
    assert.equal(aiJson.providers.length, 4, 'Must expose groq, gemini, openrouter, mistral status');
    assert.equal(aiJson.economicGuardActive, true, 'Economic guard must be active');
    assert.ok(
      aiJson.providers.every((p) => p.requiresCard === false),
      'Every provider must be card-free permanent free tier'
    );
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

    // 5. System flags persistence + Hard Economic Guard rejection of paid models
    const paidRejectGemini = await fetch(`${baseUrl}/api/system/flags`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ aiProvider: 'gemini', aiModel: 'gemini-4-carbon' }),
    });
    assert.equal(paidRejectGemini.status, 400, 'Economic guard must reject paid Gemini models');

    const paidRejectOpenRouter = await fetch(`${baseUrl}/api/system/flags`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ aiProvider: 'openrouter', aiModel: 'openai/gpt-4o' }),
    });
    assert.equal(paidRejectOpenRouter.status, 400, 'Economic guard must reject non-:free OpenRouter models');

    const saveRes = await fetch(`${baseUrl}/api/system/flags`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        aiProvider: 'groq',
        aiModel: 'openai/gpt-oss-20b',
        briefTvReplies: true,
        rememberPreferences: true,
        weatherCity: 'Madrid',
      }),
    });
    assert.equal(saveRes.status, 200, 'POST /api/system/flags with free Groq model must return 200');
    const saved = await saveRes.json();
    assert.equal(saved.systemFlags.briefTvReplies, true);

    // 6. Zero-LLM voice intents (0 AI tokens) + SQLite auto-summarization + Honest error when keys missing
    const badChat = await fetch(`${baseUrl}/api/brain/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: '   ' }),
    });
    assert.equal(badChat.status, 400, 'Empty chat prompt must return HTTP 400');

    const zeroLlmTimer = await fetch(`${baseUrl}/api/brain/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Pon un temporizador de 5 minutos para infusión', platform: 'tv' }),
    });
    assert.equal(zeroLlmTimer.status, 200, 'Timer command must work without any LLM API key');
    const zeroLlmTimerJson = await zeroLlmTimer.json();
    assert.equal(zeroLlmTimerJson.mode, 'local_zero_llm');
    assert.ok(zeroLlmTimerJson.toolsUsed.includes('create_timer'));

    const zeroLlmBus = await fetch(`${baseUrl}/api/voice/intent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: '¿Cuánto le falta al bus 174?' }),
    });
    assert.equal(zeroLlmBus.status, 200);
    const zeroLlmBusJson = await zeroLlmBus.json();
    assert.equal(zeroLlmBusJson.handled, true, 'Bus 174 query must resolve without LLM');

    // Trigger >8 turns using zero-LLM clock intents and confirm chat_summaries compacts automatically
    for (let i = 0; i < 4; i += 1) {
      await fetch(`${baseUrl}/api/brain/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: '¿Qué hora es?' }),
      });
    }
    // Check compaction on next LLM attempt & honest 500 when no AI keys exist
    const chatRes = await fetch(`${baseUrl}/api/brain/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Hola KAPAH', briefMode: true, platform: 'tv' }),
      signal: AbortSignal.timeout(10000),
    });
    assert.equal(chatRes.status, 500, 'Without configured AI key, conversational prompt must return honest HTTP 500 error');
    const errJson = await chatRes.json();
    assert.ok(errJson.error && errJson.error.length > 10, 'Must explain real AI error without faking reply');

    const aiAfterChat = await (await fetch(`${baseUrl}/api/ai/status`)).json();
    assert.equal(aiAfterChat.summaryInfo.hasSummary, true, 'Long chat must auto-generate SQLite summary');
    assert.ok(aiAfterChat.summaryInfo.summarizedCount >= 4, 'Auto-summary must compact older turns');

    const clearHistoryRes = await fetch(`${baseUrl}/api/brain/history`, { method: 'DELETE' });
    assert.equal(clearHistoryRes.status, 200);
    const aiAfterClear = await (await fetch(`${baseUrl}/api/ai/status`)).json();
    assert.equal(aiAfterClear.summaryInfo.summarizedCount, 0, 'Deleting history must clear summary');

    // 7. Production HTML served cleanly if dist/ exists
    if (fs.existsSync(path.resolve(process.cwd(), 'dist', 'index.html'))) {
      const htmlRes = await fetch(`${baseUrl}/`);
      assert.equal(htmlRes.status, 200, 'GET / must serve built index.html');
      const html = await htmlRes.text();
      assert.ok(html.includes('KAPAH OS'), 'Served HTML must contain KAPAH OS');
    }

    // 8. Default Bus 174 @ Stop 5255
    assert.equal(snap.transitConfig.stop_id, '5255', 'Default transit stop_id must be 5255');
    assert.equal(snap.transitConfig.favorite_lines, '174', 'Default transit line must be 174');
    const transitRes = await fetch(`${baseUrl}/api/transit/status?stopId=5255&line=174`);
    assert.equal(transitRes.status, 200, 'GET /api/transit/status must return 200');
    const transitJson = await transitRes.json();
    assert.equal(transitJson.config.stop_id, '5255');

    // 9. Timers CRUD + /api/tv/sync
    const timerCreate = await fetch(`${baseUrl}/api/timers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ label: 'Té verde', minutes: 4 }),
    });
    assert.equal(timerCreate.status, 201, 'POST /api/timers must return 201');
    const timerCreated = await timerCreate.json();
    assert.equal(timerCreated.duration_seconds, 240);

    const tvSyncRes = await fetch(`${baseUrl}/api/tv/sync`);
    assert.equal(tvSyncRes.status, 200, 'GET /api/tv/sync must return 200');
    const tvSync = await tvSyncRes.json();
    assert.ok(Array.isArray(tvSync.timers) && tvSync.timers.length >= 1, 'TV sync must include created timer');

    const timerPatch = await fetch(`${baseUrl}/api/timers/${timerCreated.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'completed' }),
    });
    assert.equal(timerPatch.status, 200);

    // 10. Intelligent Study Planner (create exam, verify spread & review, unavailable rebalance)
    const examDateObj = new Date(Date.now() + 8 * 86_400_000);
    const examDateStr = examDateObj.toISOString().slice(0, 10);
    const todayStr = new Date().toISOString().slice(0, 10);
    const studyCreate = await fetch(`${baseUrl}/api/study/exams`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        subject: 'Matemáticas II',
        exam_date: examDateStr,
        difficulty: 'alta',
        topics: [
          { name: 'Integrales definidas', difficulty: 'alta' },
          { name: 'Álgebra lineal', difficulty: 'media' },
        ],
      }),
    });
    assert.equal(studyCreate.status, 201, 'POST /api/study/exams must return 201');
    const studyData = await studyCreate.json();
    assert.ok(studyData.exam.total_recommended_hours > 0, 'Must compute recommended study hours');
    assert.ok(studyData.exam.explanation.length > 20, 'Must include distribution explanation');
    assert.ok(studyData.sessions.length >= 2, 'Must distribute across multiple sessions');
    assert.ok(
      studyData.sessions.some((s) => s.is_review === 1),
      'Must reserve review session before exam'
    );

    const unavailRes = await fetch(`${baseUrl}/api/study/unavailable`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ day_date: todayStr, reason: 'Viaje' }),
    });
    assert.equal(unavailRes.status, 201, 'POST /api/study/unavailable must return 201');

    const plansAfter = await (await fetch(`${baseUrl}/api/study/plans`)).json();
    const pendingToday = plansAfter.sessions.filter(
      (s) => s.session_date === todayStr && s.status === 'pending'
    );
    assert.equal(pendingToday.length, 0, 'Blocked today must have 0 pending study sessions after rebalance');

    const firstSes = plansAfter.sessions[0];
    const sesPatch = await fetch(`${baseUrl}/api/study/sessions/${firstSes.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'completed' }),
    });
    assert.equal(sesPatch.status, 200);

    // 11. Sony Bravia Mon-Fri 07:15 / 08:00 schedule
    const braviaSched = await (await fetch(`${baseUrl}/api/bravia/schedule`)).json();
    assert.equal(braviaSched.enabled, 1);
    assert.equal(braviaSched.power_on_time, '07:15');
    assert.equal(braviaSched.power_off_time, '08:00');
    assert.equal(braviaSched.weekdays_only, 1);

    const braviaUpdate = await fetch(`${baseUrl}/api/bravia/schedule`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mac_address: 'AA:BB:CC:DD:EE:FF' }),
    });
    assert.equal(braviaUpdate.status, 200);
    assert.equal((await braviaUpdate.json()).mac_address, 'AA:BB:CC:DD:EE:FF');

    // 12. System logs API
    const logsAll = await (await fetch(`${baseUrl}/api/logs?level=all`)).json();
    assert.ok(Array.isArray(logsAll.logs) && logsAll.logs.length > 0, 'GET /api/logs must return logs');
    const logsErr = await (await fetch(`${baseUrl}/api/logs?level=error`)).json();
    assert.ok(Array.isArray(logsErr.logs), 'GET /api/logs?level=error must return logs array');

    console.log(`KAPAH API verification suite PASSED cleanly on port ${port}.`);
  } finally {
    proc.kill('SIGTERM');
    await delay(300);
    if (proc.exitCode === null) proc.kill('SIGKILL');
    for (const suffix of ['', '-wal', '-shm']) {
      fs.rmSync(`${testDbPath}${suffix}`, { force: true });
    }
    if (stderrBuf.trim()) {
      console.error('Server stderr log:', stderrBuf.trim());
    }
  }
}

runTests().catch((err) => {
  console.error('Verification failed:', err);
  process.exit(1);
});
