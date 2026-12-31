'use strict';
// Ligar, usar, desligar e remover pelo comando, como faz quem acabou de instalar. O navegador é o de verdade, menos para remover.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { spawn, execFileSync } = require('node:child_process');
const { until, freePort, request, browsersAlive } = require('./helpers');
const { startSites } = require('./sites');

const PROGRAM = path.join(__dirname, '..');
const COMMAND = path.join(PROGRAM, 'onedoor.js');
const RESTRICTED = '/proc/sys/kernel/apparmor_restrict_unprivileged_userns';
let sites;
test.before(async () => {
  sites = await startSites();
});
test.after(() => sites.close());

// Uma pasta de dados só do teste, e o comando ligado a ela.
function machine() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'od-start-'));
  // As preferências do npm de quem roda os testes ficam de fora: "uninstall" procura o nome curto onde elas mandam.
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^npm_config_/i.test(name)));
  env.ONEDOOR_DATA = path.join(dir, 'dados');
  const launch = (args, input) => {
    const child = spawn(process.execPath, args, { env, stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'] });
    const said = { out: '', err: '' };
    child.stdout.on('data', (chunk) => (said.out += chunk));
    child.stderr.on('data', (chunk) => (said.err += chunk));
    if (input !== undefined) child.stdin.end(input);
    const end = new Promise((resolve) => child.on('close', (code) => resolve({ code, ...said })));
    return { child, said, end };
  };
  const begin = (...args) => launch([COMMAND, ...args]);
  const run = async (...args) => {
    const result = await begin(...args).end;
    return { ...result, json: /^[{[]/.test(result.out) ? JSON.parse(result.out) : null };
  };
  return {
    dir,
    env,
    data: env.ONEDOOR_DATA,
    begin,
    run,
    // Com algo na entrada padrão.
    feed: (input, ...args) => launch([COMMAND, ...args], input).end,
    // Com uma pessoa no terminal, que escreve uma linha.
    person: (line, ...args) => launch(['--import', 'data:text/javascript,process.stdin.isTTY=true', COMMAND, ...args], `${line}\n`).end,
    clean: async () => {
      await run('stop');
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 150 });
    },
  };
}
// O navegador de quem roda com este ambiente: o programa e a pasta da versão dele.
function browserOf(env) {
  const ask = ['-p', 'require("playwright-core").chromium.executablePath()'];
  const program = execFileSync(process.execPath, ask, { env, cwd: PROGRAM, encoding: 'utf8' }).trim();
  return { program, folder: /^.*[\\/]chromium-\d+(?=[\\/])/.exec(program)[0] };
}
// Deixa na pasta do teste o que uma instalação põe fora do programa: o navegador, aqui só com os nomes, e o nome curto.
// Sem isso, "uninstall" tiraria os desta máquina.
function installed(here, { shared = false } = {}) {
  const browsers = path.join(here.dir, 'navegadores');
  here.env.PLAYWRIGHT_BROWSERS_PATH = browsers;
  here.env.npm_config_prefix = path.join(here.dir, 'npm');
  const { program, folder } = browserOf(here.env);
  fs.mkdirSync(path.dirname(program), { recursive: true });
  fs.writeFileSync(program, '');
  fs.writeFileSync(path.join(folder, 'INSTALLATION_COMPLETE'), '');
  // O Playwright anota ali cada programa da conta que usa os navegadores dele.
  const library = path.dirname(require.resolve('playwright-core/package.json'));
  const users = [library];
  if (shared) {
    users.push(path.join(here.dir, 'outro programa'));
    fs.mkdirSync(users[1]);
    fs.copyFileSync(path.join(library, 'browsers.json'), path.join(users[1], 'browsers.json'));
  }
  fs.mkdirSync(path.join(browsers, '.links'));
  for (const user of users) fs.writeFileSync(path.join(browsers, '.links', crypto.createHash('sha1').update(user).digest('hex')), user);
  const global = path.join(here.env.npm_config_prefix, ...(process.platform === 'win32' ? [] : ['lib']), 'node_modules');
  fs.mkdirSync(global, { recursive: true });
  const byNpm = path.join(global, 'onedoor');
  fs.symlinkSync(PROGRAM, byNpm, 'junction');
  return { browsers, folder, byNpm };
}
// O outro nome curto que o manual ensina, no Linux e no macOS: um link feito à mão em uma pasta de programas.
function linkedByHand(here) {
  const folder = path.join(here.dir, 'bin');
  fs.mkdirSync(folder);
  fs.symlinkSync(COMMAND, path.join(folder, 'onedoor'));
  here.env.PATH = `${folder}:${here.env.PATH}`;
  return { file: path.join(folder, 'onedoor'), lock: () => fs.chmodSync(folder, 0o555), unlock: () => fs.chmodSync(folder, 0o755) };
}
const exists = (file) => Boolean(fs.lstatSync(file, { throwIfNoEntry: false }));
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
    assert.deepEqual([on.code, on.out.includes(`http://127.0.0.1:${port}`), on.out.includes(here.data)], [0, true, true], on.out + on.err);
    const { json: first } = await here.run('version');
    assert.deepEqual([first.address, first.data], [`http://127.0.0.1:${port}`, here.data]);
    const again = await here.run('start', '--background');
    assert.deepEqual([again.code, /already running/.test(again.out), again.out.includes(here.data)], [0, true, true]);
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
    assert.ok(on.said.out.includes(`Your data is in ${here.data}`), on.said.out);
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

test('uninstall removes what was put outside the program, and the data only when asked', async () => {
  const here = machine();
  try {
    // Depois de usada: com cadastro, senha guardada, uma abertura e o registro do que ela escreve fora do terminal.
    assert.equal((await here.run('start', '--background', '--port', String(await freePort()))).code, 0);
    const { json: added } = await here.run('add', '--name', 'Secretaria', '--url', sites.url('/operar/'));
    assert.equal((await here.feed('senha', 'settings', 'set', '--host', 'smtp.escola.test', '--user', 'ana', '--password-stdin')).code, 0);
    assert.equal((await here.run('open', String(added.system.id))).code, 0);
    const { folder, browsers, byNpm } = installed(here);
    const byHand = process.platform === 'win32' ? null : linkedByHand(here);
    if (byHand) byHand.lock();
    const kept = await here.run('uninstall');
    if (byHand) byHand.unlock();
    assert.equal(kept.code, 0, kept.out + kept.err);
    for (const line of ['One Door stopped.', `Removed the browser: ${folder}`, 'Removed the short name', `Your data stays in ${here.data}.`]) {
      assert.ok(kept.out.includes(line), `${line}\n${kept.out}`);
    }
    assert.deepEqual([browsers, byNpm].filter(exists), []);
    // O link em uma pasta do administrador fica, com o comando para tirá-lo.
    if (byHand) assert.deepEqual([kept.out.includes(`\n  sudo rm ${byHand.file}\n`), exists(byHand.file)], [true, true], kept.out);
    assert.deepEqual(['key', 'onedoor.db', 'onedoor.log', 'profiles'].filter((name) => !fs.existsSync(path.join(here.data, name))), []);

    // Só com o pedido os dados saem, e o que não é da One Door fica.
    const other = path.join(here.data, 'de outro programa.txt');
    fs.writeFileSync(other, '');
    const erased = await here.run('uninstall', '--data');
    assert.deepEqual([erased.code, fs.readdirSync(here.data)], [0, [path.basename(other)]], erased.out + erased.err);
    assert.deepEqual([kept, erased].map(({ out }) => out.includes('The sites are not told')), [false, true], 'only who erases the logins hears about the sites');
    assert.doesNotMatch(erased.out, /Removed the browser/, 'it was already gone');
    if (byHand) assert.equal(exists(byHand.file), false, 'the folder is of this account again');
    fs.rmSync(other);
    assert.deepEqual([(await here.run('uninstall', '--data')).code, fs.existsSync(here.data)], [0, false]);
  } finally {
    await here.clean();
  }
});

test('uninstall asks the person before erasing the data, and leaves the browser that another program uses', async () => {
  const here = machine();
  try {
    const { folder } = installed(here, { shared: true });
    fs.mkdirSync(here.data);
    fs.writeFileSync(path.join(here.data, 'key'), '');
    for (const [answer, stays] of [['', true], ['talvez', true], ['sim', false]]) {
      const { code, out, err } = await here.person(answer, 'uninstall');
      assert.ok(out.includes(here.data) && /Erase it too\? This cannot be undone\. \[y\/N\]/.test(out), out + err);
      assert.deepEqual([code, fs.existsSync(path.join(here.data, 'key'))], [0, stays], `answer "${answer}": ${out}${err}`);
      assert.deepEqual([out.includes(`The browser stays, because another program of this account uses it: ${folder}`), fs.existsSync(folder)], [true, true]);
    }
  } finally {
    await here.clean();
  }
});

test('a browser that is not allowed to open leaves no record of the crash in the account', { skip: process.platform !== 'linux' && 'only Linux asks for a permission' }, async () => {
  const here = machine();
  try {
    // A autorização do Ubuntu vale para uma pasta: uma cópia do navegador em outra não a tem.
    const { folder } = browserOf(here.env);
    here.env.PLAYWRIGHT_BROWSERS_PATH = path.join(here.dir, 'navegadores');
    fs.cpSync(folder, browserOf(here.env).folder, { recursive: true });
    here.env.XDG_CONFIG_HOME = path.join(here.dir, 'config');
    fs.mkdirSync(here.env.XDG_CONFIG_HOME);
    const { code, out, err } = await here.run('setup');
    const asks = fs.existsSync(RESTRICTED) && fs.readFileSync(RESTRICTED, 'utf8').trim() === '1';
    assert.deepEqual([code, /does not let the browser isolate/.test(out)], asks ? [1, true] : [0, false], out + err);
    assert.deepEqual(fs.readdirSync(here.env.XDG_CONFIG_HOME, { recursive: true }).filter((name) => /\.dmp$|crash/i.test(name)), []);
  } finally {
    await here.clean();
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
