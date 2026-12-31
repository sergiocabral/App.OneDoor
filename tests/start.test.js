'use strict';
// Ligar, usar e desligar pelo comando, como faz quem acabou de instalar. O navegador é o de verdade.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { until, freePort, request, browsersAlive } = require('./helpers');
const { startSites } = require('./sites');

const COMMAND = path.join(__dirname, '..', 'onedoor.js');
let sites;
test.before(async () => {
  sites = await startSites();
});
test.after(() => sites.close());

// Uma pasta de dados só do teste, e o comando ligado a ela.
function machine() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'od-start-'));
  const env = { ...process.env, ONEDOOR_DATA: path.join(dir, 'dados') };
  const begin = (...args) => {
    const child = spawn(process.execPath, [COMMAND, ...args], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    const said = { out: '', err: '' };
    child.stdout.on('data', (chunk) => (said.out += chunk));
    child.stderr.on('data', (chunk) => (said.err += chunk));
    const end = new Promise((resolve) => child.on('close', (code) => resolve({ code, ...said })));
    return { child, said, end };
  };
  const run = async (...args) => {
    const result = await begin(...args).end;
    return { ...result, json: /^[{[]/.test(result.out) ? JSON.parse(result.out) : null };
  };
  return {
    dir,
    data: env.ONEDOOR_DATA,
    begin,
    run,
    clean: async () => {
      await run('stop');
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 150 });
    },
  };
}
const alive = (pid) => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};
// Quem atende em um endereço e uma porta desta máquina.
const answers = (host, port) =>
  new Promise((resolve) => {
    const socket = net.connect({ host, port, timeout: 3000 });
    socket.on('connect', () => (socket.destroy(), resolve(true)));
    socket.on('timeout', () => (socket.destroy(), resolve(false)));
    socket.on('error', () => resolve(false));
  });

test('turned on outside the terminal, used by the command and turned off, it leaves no browser behind', async () => {
  const here = machine();
  const port = await freePort();
  try {
    const away = await here.run('list');
    assert.deepEqual([away.code, /node onedoor\.js start/.test(away.err)], [3, true]);
    const on = await here.run('start', '--background', '--port', String(port));
    assert.deepEqual([on.code, on.out.includes(`http://127.0.0.1:${port}`)], [0, true], on.out + on.err);
    const { json: first } = await here.run('version');
    assert.deepEqual([first.address, first.data], [`http://127.0.0.1:${port}`, here.data]);
    const again = await here.run('start', '--background');
    assert.deepEqual([again.code, /already running/.test(again.out)], [0, true]);
    assert.equal((await here.run('version')).json.pid, first.pid, 'the second start changes nothing');

    // Cadastrar, abrir e ler, como uma IA.
    const { json: added } = await here.run('add', '--name', 'Secretaria', '--url', sites.url('/operar/'));
    const opened = await here.run('open', String(added.system.id));
    assert.equal(opened.code, 0, opened.out + opened.err);
    assert.match((await here.run('snapshot', String(opened.json.opening))).json.snapshot, /heading "Cadastro de aluno"/);
    assert.ok(browsersAlive(here).length > 0);

    // Desligar com um sistema aberto fecha o navegador inteiro, e o cadastro fica.
    const off = await here.run('stop');
    assert.deepEqual([off.code, off.out.trim()], [0, 'One Door stopped.'], off.err);
    assert.equal(alive(first.pid), false);
    // No Windows, um auxiliar do navegador que mede o processador só sai quando acaba a conta.
    await until(() => browsersAlive(here).length === 0, process.platform === 'win32' ? 40000 : 5000, 'the browser to be gone');
    assert.deepEqual(fs.readdirSync(path.join(here.data, 'tmp')), []);
    assert.deepEqual([(await here.run('stop')).out.trim(), (await here.run('status')).code], ['One Door is not running.', 3]);
    assert.equal((await here.run('start', '--background', '--port', String(port))).code, 0);
    const kept = (await here.run('list')).json.systems;
    assert.deepEqual(kept.map((s) => s.name), ['Secretaria']);
    assert.equal((await here.run('history', '--limit', '1')).json.openings[0].result, 'restart');
  } finally {
    await here.clean();
  }
});

test('in the terminal it answers only to this machine, and ends with the terminal', async () => {
  const [here, there] = [machine(), machine()];
  const port = await freePort();
  try {
    const on = here.begin('start', '--port', String(port));
    await until(() => /An AI learns to use it/.test(on.said.out), 60000, 'the page to be ready');
    assert.match(on.said.out, new RegExp(`is ready: http://127\\.0\\.0\\.1:${port}`));
    assert.equal((await request({ host: '127.0.0.1', port }, 'GET', '/')).status, 200);
    for (const { address, internal } of Object.values(os.networkInterfaces()).flat()) {
      if (!internal && !address.startsWith('fe80')) assert.equal(await answers(address, port), false, 'nobody from outside reaches the page');
    }
    // Outra One Door na mesma porta não sobe, e diz como escolher outra.
    const second = await there.run('start', '--port', String(port));
    assert.deepEqual([second.code, second.out.includes(`Port ${port} is in use`) && second.out.includes(`--port ${port + 1}`)], [1, true], second.out + second.err);
    // Ctrl+C, ou o fim do terminal. No Windows ele só chega a quem está no mesmo terminal: vale o comando, que fecha igual.
    if (process.platform === 'win32') await here.run('stop');
    else on.child.kill('SIGINT');
    assert.equal((await on.end).code, 0);
    assert.equal(await answers('127.0.0.1', port), false);
  } finally {
    await Promise.all([here.clean(), there.clean()]);
  }
});

test('the guide for an AI comes with the program', async () => {
  const here = machine();
  try {
    const { code, out } = await here.run('guide');
    assert.equal(code, 0);
    assert.match(out, /^# /, 'without the header that only the tools read');
    for (const command of ['start', 'open', 'snapshot', 'close']) assert.match(out, new RegExp(`onedoor(\\.js)? ${command}`), command);
    const files = [...out.matchAll(/\]\(([^)#]+)\)/g)].map(([, file]) => file);
    assert.deepEqual([files.length > 0, files.filter((file) => !fs.existsSync(file))], [true, []], 'the files it speaks of can be opened from any folder');
  } finally {
    await here.clean();
  }
});
