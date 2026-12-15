// test/main.test.js — main() wired to fakes: no real database, exit or signals.
const { test } = require('node:test');
const assert = require('node:assert');
const os = require('os');
const { once } = require('events');
const { main } = require('../tools/server');

const env = { PORT: '0', SITE_DIR: os.tmpdir(), APP_ENV: 'test' };

function fakeProc() {
  const handlers = {};
  return { handlers, on: (sig, fn) => { handlers[sig] = fn; } };
}

async function failingStart(error) {
  const messages = [];
  const original = console.error;
  console.error = (m) => messages.push(m);
  let code;
  try {
    const server = await main({ ...env, DB_URL: 'postgres://x' }, {
      exit: (c) => { code = c; },
      makePool: () => ({ query: async () => { throw error; }, end: async () => {} }),
    });
    assert.strictEqual(server, null);
  } finally {
    console.error = original;
  }
  return { code, messages };
}

test('main exits 1 on a bad PORT', async () => {
  let code;
  const original = console.error;
  console.error = () => {};
  try {
    const server = await main({ PORT: 'eighty' }, { exit: (c) => { code = c; } });
    assert.strictEqual(server, null);
  } finally {
    console.error = original;
  }
  assert.strictEqual(code, 1);
});

test('main starts without a database when DB_URL is not set', async () => {
  const proc = fakeProc();
  const server = await main(env, { proc, exit: () => {} });
  const res = await fetch(`http://localhost:${server.address().port}/visits`);
  assert.strictEqual(res.status, 503);
  proc.handlers.SIGINT();
  await once(server, 'close');
});

test('main serves /visits from the pool and closes it on SIGTERM', async () => {
  const proc = fakeProc();
  let ended = false;
  const pool = {
    query: async () => ({ rows: [{ n: 9 }] }),
    end: async () => { ended = true; },
  };
  const server = await main({ ...env, DB_URL: 'postgres://x' },
    { proc, exit: () => {}, makePool: () => pool });
  const res = await fetch(`http://localhost:${server.address().port}/visits`);
  assert.strictEqual((await res.json()).visits, 9);
  proc.handlers.SIGTERM();
  await once(server, 'close');
  assert.ok(ended);
});

test('main exits 1 when every database address refuses', async () => {
  const refusal = Object.assign(new Error('refused'),
    { errors: [new Error('::1 refused'), new Error('127.0.0.1 refused')] });
  const { code, messages } = await failingStart(refusal);
  assert.strictEqual(code, 1);
  assert.match(messages[0], /cannot reach the database: ::1 refused, 127.0.0.1 refused/);
});

test('main exits 1 on a single database error', async () => {
  const { code, messages } = await failingStart(new Error('auth failed'));
  assert.strictEqual(code, 1);
  assert.match(messages[0], /cannot reach the database: auth failed/);
});
