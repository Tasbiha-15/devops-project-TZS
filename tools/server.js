#!/usr/bin/env node
// tools/server.js — serves the built pages over HTTP, the twelve-factor way:
// III config from the environment   VII binds the port it is given
// VI keeps nothing between requests IX starts fast, stops cleanly
// XI logs are one line per event, on standard output
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { loadConfig } = require('./config');
const { visitCounter } = require('./db');
const { version } = require('../package.json');

function log(fields) {
  console.log(JSON.stringify({ time: new Date().toISOString(), ...fields }));
}

function createServer(config, counter) {
  return http.createServer((req, res) => {
    const started = Date.now();
    res.on('finish', () => log({
      method: req.method, path: req.url, status: res.statusCode,
      ms: Date.now() - started,
    }));
    const { pathname } = new URL(req.url, 'http://localhost');
    if (pathname === '/health') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ status: 'ok', version, env: config.appEnv }));
      return;
    }
    if (pathname === '/visits') {
      if (!counter) return sendJson(res, 503, { error: 'no database configured' });
      // served_by is the container's hostname: which copy answered.
      counter.hit().then(
        (visits) => sendJson(res, 200, { visits, served_by: os.hostname() }),
        (err) => {
          log({ msg: 'database error', error: err.message });
          sendJson(res, 500, { error: 'database unavailable' });
        });
      return;
    }
    if (pathname === '/') {
      fs.readdir(config.siteDir, (err, names) => {
        const pages = (names || []).filter((n) => n.endsWith('.html'));
        const links = pages.map((p) => `<p><a href="/${p}">${p}</a></p>`);
        const banner = config.banner
          ? `<p><strong>${escapeHtml(config.banner)}</strong></p>\n` : '';
        sendHtml(res, banner + links.join('\n'));
      });
      return;
    }
    // basename() keeps only the file name: "/../x" cannot leave siteDir.
    const name = path.basename(pathname);
    fs.readFile(path.join(config.siteDir, name), (err, body) => {
      if (err || !name.endsWith('.html')) {
        res.writeHead(404, { 'content-type': 'text/plain' });
        res.end('not found\n');
        return;
      }
      sendHtml(res, body);
    });
  });
}

// The banner is text from the environment, so "<" must not become a tag.
function escapeHtml(text) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;');
}

function sendHtml(res, body) {
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end(body);
}

function sendJson(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}

function start(config, counter) {
  const server = createServer(config, counter);
  server.listen(config.port, () => log({
    msg: 'listening', port: server.address().port, env: config.appEnv,
    startup_ms: Math.round(process.uptime() * 1000),
  }));
  return server;
}

// Stop taking new connections, let requests in flight finish, then exit.
function shutdown(server, signal, counter) {
  log({ msg: 'shutting down', signal });
  server.close(() => {
    log({ msg: 'stopped' });
    if (counter) counter.end(); // close the database connections too
  });
}

// Wires config, database and signals together. The dependencies are passed in
// so the tests can supply a fake pool, a fake exit and a fake process.
function main(env = process.env, deps = {}) {
  const exit = deps.exit || ((code) => process.exit(code));
  const proc = deps.proc || process;
  const makePool = deps.makePool || ((url) => {
    const { Pool } = require('pg');
    const pool = new Pool({ connectionString: url });
    // Without this handler, losing an idle connection crashes the process.
    // The pool opens a new connection on the next query, so only log it.
    pool.on('error', (err) => log({
      msg: 'database connection lost', error: err.message }));
    return pool;
  });
  let config;
  try {
    config = loadConfig(env);
  } catch (err) {
    console.error(err.message);
    exit(1);
    return Promise.resolve(null);
  }
  const counter = config.dbUrl ? visitCounter(makePool(config.dbUrl)) : null;
  // Fail fast: no database at start-up means exit 1, not a half-working app.
  return Promise.resolve(counter && counter.init()).then(() => {
    const server = start(config, counter);
    proc.on('SIGTERM', () => shutdown(server, 'SIGTERM', counter));
    proc.on('SIGINT', () => shutdown(server, 'SIGINT', counter));
    return server;
  }, (err) => {
    // "localhost" means two addresses (::1 and 127.0.0.1), so a refusal
    // arrives as one AggregateError holding an error for each.
    const why = err.errors ? err.errors.map((e) => e.message).join(', ') : err.message;
    console.error(`cannot reach the database: ${why}`);
    exit(1);
    return null;
  });
}

module.exports = { createServer, start, shutdown, main };

if (require.main === module) {
  void main();
}
