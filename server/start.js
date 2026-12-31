'use strict';
// Liga e desliga a One Door nesta máquina. "ask" é o pedido ao serviço, que o comando empresta.
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const place = require('./place');

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
// Quem está no ar com esta pasta de dados, ou nada.
const running = (ask) => ask('GET', '/api/version', { timeout: 5000 }).then((reply) => (reply.status === 200 ? reply.body : null), () => null);
const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
};

async function start(ask, { port, background }) {
  if (process.getuid && process.getuid() === 0) {
    console.error('One Door runs with an ordinary account, not as root: only so can the browser isolate the sites it opens.');
    return 1;
  }
  const already = await running(ask);
  if (already) {
    console.log(`One Door ${already.version} is already running: ${already.address}\n${place.about()}`);
    return 0;
  }
  if (!(await require('./browser').ensure())) return 1;
  if (port !== undefined) process.env.ONEDOOR_PORT = String(port);
  if (background) return leaveRunning(ask);
  const { ready } = require('./main');
  await ready;
  console.log(`Open this address in your browser. An AI learns to use it with: node onedoor.js guide\n${place.about()}`);
  if (process.stdin.isTTY) console.log('Press Ctrl+C to stop.');
  return undefined;
}

// Fora deste terminal: o que ela escreveria aqui vai para um arquivo na pasta de dados.
async function leaveRunning(ask) {
  place.prepare();
  const file = path.join(place.data, 'onedoor.log');
  const out = fs.openSync(file, 'a', 0o600);
  const child = spawn(process.execPath, [path.join(__dirname, 'main.js')], { detached: true, windowsHide: true, stdio: ['ignore', out, out] });
  fs.closeSync(out);
  let ended = false;
  child.on('error', () => (ended = true));
  child.on('exit', () => (ended = true));
  child.unref();
  for (let i = 0; i < 150 && !ended; i++) {
    const now = await running(ask);
    if (now) {
      console.log(`One Door ${now.version} is running: ${now.address}\n${place.about()}\nStop it with: node onedoor.js stop`);
      return 0;
    }
    await sleep(200);
  }
  console.error(`One Door did not start. The reason is at the end of ${file}`);
  return 1;
}

async function stop(ask) {
  const now = await running(ask);
  if (!now) {
    console.log('One Door is not running.');
    return 0;
  }
  await ask('POST', '/api/stop');
  // Fechar um sistema aberto leva alguns segundos: o login é gravado antes.
  for (let i = 0; i < 150; i++) {
    if (!alive(now.pid)) {
      console.log('One Door stopped.');
      return 0;
    }
    await sleep(200);
  }
  console.error(`One Door is taking too long to stop (process ${now.pid}).`);
  return 1;
}

module.exports = { running, start, stop };
