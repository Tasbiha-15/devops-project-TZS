#!/usr/bin/env node
// tools/server.js — serves the built pages over HTTP, the twelve-factor way:
//   III  config from the environment     VII  binds the port it is given
//   VI   keeps nothing between requests  IX   starts fast, stops cleanly
//   XI   logs are one line per event, on standard output
const http = require('http');
const fs = require('fs');
const path = require('path');
const { loadConfig } = require('./config');
const { version } = require('../package.json');

function log(fields) {
  console.log(JSON.stringify({ time: new Date().toISOString(), ...fields }));
}

function createServer(config) {
  return http.createServer((req, res) => {
    const started = Date.now();
    res.on('finish', () => log({
      method: req.method,
      path: req.url,
      status: res.statusCode,
      ms: Date.now() - started,
    }));

    const { pathname } = new URL(req.url, 'http://localhost');

    if (pathname === '/health') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ status: 'ok', version, env: config.appEnv }));
      return;
    }

    if (pathname === '/') {
      fs.readdir(config.siteDir, (err, names) => {
        const pages = (names || []).filter((n) => n.endsWith('.html'));
        const links = pages.map((p) => `<li><a href="/${p}">${p}</a></li>`);
        sendHtml(res, `<ul>\n${links.join('\n')}\n</ul>`);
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

function sendHtml(res, body) {
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end(body);
}

function start(config) {
  const server = createServer(config);
  server.listen(config.port, () => log({
    msg: 'listening',
    port: server.address().port,
    env: config.appEnv,
    startup_ms: Math.round(process.uptime() * 1000),
  }));
  return server;
}

// Stop taking new connections, let requests in flight finish, then exit.
function shutdown(server, signal) {
  log({ msg: 'shutting down', signal });
  server.close(() => log({ msg: 'stopped' }));
}

module.exports = { createServer, start, shutdown };

if (require.main === module) {
  let config;
  try {
    config = loadConfig();
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
  const server = start(config);
  process.on('SIGTERM', () => shutdown(server, 'SIGTERM'));
  process.on('SIGINT', () => shutdown(server, 'SIGINT'));
}
