// Real HTTP through isolated PGlite and explicit test provider, never a live AI call.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID, randomBytes } from 'node:crypto';
import { mkdtemp, readdir, rm, writeFile, readFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { once } from 'node:events';

const script = fileURLToPath(new URL('./smoke-gateway.mjs', import.meta.url));
const baseEnv = {
  ...(process.env.PATH ? { PATH: process.env.PATH } : {}),
  ...(process.env.SYSTEMROOT ? { SYSTEMROOT: process.env.SYSTEMROOT } : {}),
  NODE_ENV: 'test',
};
const bad = [
  { NODE_ENV: 'production' }, { NODE_ENV: 'development' },
  { HOST: '0.0.0.0' }, { PGLITE_DIR: '/outside-test' }, { DATABASE_URL: 'postgres://synthetic.invalid/must-not-connect' },
  { BLOB_DIR: '/outside-test' }, { TTS_AUDIO_DIR: '/outside-test' }, { MEDIA_DIR: '/outside-test' },
  { APP_VERSIONS_FILE: '/outside-test' }, { PORT: '65536' },
];

for (const [i, env] of bad.entries()) {
  test('rejects external/non-test configuration ' + (i + 1), () => {
    const result = spawnSync(process.execPath, [script], { env: { ...baseEnv, ...env }, encoding: 'utf8', timeout: 8_000 });
    assert.equal(result.status === 0, false);
    assert.equal(Boolean(result.error), false, 'Must refuse before any external import or timeout');
    assert.match(result.stderr, /RN smoke chỉ chạy test trên loopback|Cổng RN smoke không hợp lệ/);
  });
}

async function freePort() {
  const server = createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const port = server.address().port;
  await new Promise((resolve, reject) => server.close(err => err ? reject(err) : resolve()));
  return port;
}

test('real fixture auth, seed and #64 quiz; no external configuration or credential output', { timeout: 100_000 }, async () => {
  const root = await mkdtemp(join(tmpdir(), 'cutit-rn-smoke-test-'));
  const canary = 'synthetic-not-a-provider-key';
  const envFile = join(root, 'outside.env');
  const canaryText = 'GEMINI_API_KEY=' + canary + '\nDATABASE_URL=postgres://synthetic.invalid/must-not-connect\n';
  await writeFile(envFile, canaryText, { mode: 0o600 });
  await writeFile(join(root, '.env'), canaryText, { mode: 0o600 });
  const port = await freePort();
  let output = '';
  const child = spawn(process.execPath, [script], {
    cwd: root, env: {
      ...baseEnv, PORT: String(port), TMPDIR: root, TMP: root, TEMP: root, HOME: root, USERPROFILE: root,
      BECUTIT_ENV_FILE: envFile,
      GEMINI_API_KEY: canary, LLM_CHAIN: 'must-not-select', STT_CHAIN: 'must-not-select',
      BLOB_PROVIDER: 'r2', MAIL_PROVIDER: 'resend', PUSH_PROVIDER: 'fcm', TURN_PROVIDER: 'cloudflare',
    }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.on('data', chunk => { output += chunk; });
  child.stderr.on('data', chunk => { output += chunk; });
  const closed = once(child, 'close');
  const base = 'http://127.0.0.1:' + port;
  const username = 'rnsmoke' + randomBytes(5).toString('hex');
  const password = 'Smoke9-' + randomBytes(12).toString('hex');
  try {
    let ready = false;
    const deadline = Date.now() + 60_000;
    do {
      if (child.exitCode !== null) break;
      ready = await fetch(base + '/healthz/db', { signal: AbortSignal.timeout(1_000) }).then(r => r.ok, () => false);
      if (!ready) await delay(250);
    } while (!ready && Date.now() < deadline);
    assert.equal(ready, true, 'Isolated Gateway DB not ready');
    async function json(path, body, token) {
      const response = await fetch(base + path, {
        method: body === undefined ? 'GET' : 'POST',
        headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...(token ? { authorization: 'Bearer ' + token } : {}) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(10_000),
      });
      assert.equal(response.ok, true, 'Unexpected HTTP status ' + response.status);
      return response.json();
    }
    const registered = await json('/v1/auth/register', { username, password });
    assert.equal(typeof registered.accessToken, 'string');
    const loggedIn = await json('/v1/auth/login', { username, password });
    assert.equal(typeof loggedIn.accessToken, 'string');
    const identities = await json('/v1/me/identities', undefined, loggedIn.accessToken);
    assert.ok(Array.isArray(identities.identities));
    const manifest = await json('/v1/content/manifest');
    assert.ok(manifest.version > 0, 'Fixture content must really be published');
    const sessionId = randomUUID();
    async function turn(input) {
      const response = await fetch(base + '/v1/chat/turn', {
        method: 'POST',
        headers: { accept: 'text/event-stream', 'content-type': 'application/json', authorization: 'Bearer ' + loggedIn.accessToken },
        body: JSON.stringify({ sessionId, history: [], supportedBlocks: ['quiz_choice', 'quick_replies', 'pitch_visualizer'], ...input }),
        signal: AbortSignal.timeout(15_000),
      });
      assert.equal(response.ok, true, 'Unexpected chat HTTP ' + response.status);
      return (await response.text()).split(/\r?\n/).filter(line => line.startsWith('data:')).map(line => JSON.parse(line.slice(5)));
    }
    const first = await turn({ userText: 'do vui thanh dieu' });
    const quiz = first.flatMap(event => event.type === 'blocks' ? event.blocks : []).find(block => block.type === 'quiz_choice');
    assert.ok(quiz, 'Expected real validated fixture quiz block');
    assert.equal(quiz.payload.prompt, 'Từ nào có dấu nặng?');
    // Gateway chủ ý xáo lựa chọn và dời answerIndex; kiểm đúng bộ đáp án và nội dung đúng.
    assert.equal(quiz.payload.options.length, 3);
    assert.deepEqual([...quiz.payload.options].sort(), ['bạn', 'bán', 'bàn'].sort());
    const correctIndex = quiz.payload.answerIndex;
    assert.ok(Number.isInteger(correctIndex));
    assert.equal(quiz.payload.options[correctIndex], 'bạn');
    assert.equal(first.find(event => event.type === 'done')?.mock, false, 'Fixture must enter provider path');
    const after = await turn({
      userText: 'bạn',
      uiAction: { blockId: quiz.id, blockType: 'quiz_choice', action: 'answer', prompt: quiz.payload.prompt,
        options: quiz.payload.options, answerIndex: correctIndex, chosenIndex: correctIndex },
    });
    const done = after.find(event => event.type === 'done');
    assert.equal(done?.mock, false);
    assert.ok(done.reply.includes('Đúng rồi, giỏi quá!'));
    assert.ok(/SMOKE_AUTH register received\r?\n/.test(output) && /SMOKE_AUTH register result 2\d\d\r?\n/.test(output));
    assert.ok(/SMOKE_AUTH login result 2\d\d\r?\n/.test(output));
    assert.ok(/SMOKE_AUTH identities result 2\d\d\r?\n/.test(output));
    assert.ok(!output.includes(canary) && !output.includes(username) && !output.includes(password) &&
      !output.includes(registered.accessToken) && !output.includes(loggedIn.accessToken), 'Never log credentials or synthetic config values');
    assert.equal(await readFile(envFile, 'utf8'), canaryText);
    assert.equal(await readFile(join(root, '.env'), 'utf8'), canaryText);
  } finally {
    if (child.exitCode === null) child.kill('SIGTERM');
    let timeout;
    try {
      const result = await Promise.race([closed, new Promise(resolve => { timeout = setTimeout(() => resolve(null), 10_000); })]);
      if (result === null) {
        child.kill('SIGKILL');
        await closed;
        assert.fail('Isolated smoke Gateway did not close cleanly');
      }
      assert.equal(result[0], 0, 'Smoke fixture exited unexpectedly');
      assert.deepEqual((await readdir(root)).sort(), ['.env', 'outside.env'], 'Only owned temporary scratch should be removed');
    } finally {
      clearTimeout(timeout);
      await rm(root, { recursive: true, force: true });
    }
  }
});
