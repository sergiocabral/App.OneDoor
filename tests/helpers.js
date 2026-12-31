'use strict';
// Apoio dos testes: sobe a One Door em pastas temporárias e conversa com ela como a página e como o comando.
const http = require('node:http');
const net = require('node:net');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const { spawn, execFileSync } = require('node:child_process');

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

async function until(check, ms = 10000, what = 'condition') {
  const end = Date.now() + ms;
  let last;
  while (Date.now() < end) {
    try {
      last = await check();
      if (last) return last;
    } catch (error) {
      last = error;
    }
    await sleep(60);
  }
  throw new Error(`timeout waiting for ${what}${last instanceof Error ? ': ' + last.message : ''}`);
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

function request(target, method, pathname, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const text = body === undefined ? null : JSON.stringify(body);
    const req = http.request(
      {
        ...target,
        method,
        path: pathname,
        headers: { ...(text ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(text) } : {}), ...headers },
      },
      (res) => {
        const parts = [];
        res.on('data', (chunk) => parts.push(chunk));
        res.on('end', () => {
          const raw = Buffer.concat(parts).toString('utf8');
          let parsed = raw;
          try {
            parsed = JSON.parse(raw);
          } catch {}
          resolve({ status: res.statusCode, body: parsed, headers: res.headers });
        });
      },
    );
    req.on('error', reject);
    req.end(text || undefined);
  });
}

// Página de mentira: recebe a situação, os quadros e manda teclado e mouse, como web/app.js.
function viewer(port) {
  const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  socket.binaryType = 'arraybuffer';
  const seen = { state: null, frames: 0, lastFrame: null, messages: [], closed: false };
  socket.addEventListener('message', (event) => {
    if (typeof event.data !== 'string') {
      seen.frames++;
      seen.lastFrame = Buffer.from(event.data);
      return;
    }
    const message = JSON.parse(event.data);
    if (message.t === 'state') seen.state = message.state;
    else seen.messages.push(message);
  });
  socket.addEventListener('close', () => (seen.closed = true));
  return {
    seen,
    ready: () => until(() => socket.readyState === 1 && seen.state, 5000, 'viewer connection'),
    send: (message) => socket.send(JSON.stringify(message)),
    watch: (on = true) => socket.send(JSON.stringify({ t: 'watch', on })),
    type: (text) => socket.send(JSON.stringify({ t: 'x', back: 0, text })),
    key: (key, code) => {
      socket.send(JSON.stringify({ t: 'k', a: 'down', key, code }));
      socket.send(JSON.stringify({ t: 'k', a: 'up', key, code }));
    },
    click: (x, y) => {
      for (const t of ['m', 'd', 'u']) socket.send(JSON.stringify({ t, x, y, b: 0 }));
    },
    close: () => socket.close(),
  };
}

// Servidor de e-mail de mentira: aceita um usuário e uma senha, guarda o que chega e recusa quem é "recusado@".
function startMail({ user = 'avisos@escola.test', password = 'senha-de-teste' } = {}) {
  const messages = [];
  const logins = [];
  const sockets = new Set();
  const server = net.createServer((socket) => {
    sockets.add(socket);
    socket.setEncoding('utf8');
    let buffer = '';
    let mode = 'command';
    let current = { from: null, to: [] };
    let name = '';
    let authed = false;
    const say = (line) => socket.write(line + '\r\n');
    const check = (who, word) => {
      logins.push(who);
      authed = who === user && word === password;
      say(authed ? '235 2.7.0 ok' : '535 5.7.8 credenciais recusadas');
    };
    const decode = (text) => Buffer.from(text || '', 'base64').toString('utf8');
    say('220 mail.test ESMTP');
    socket.on('data', (chunk) => {
      buffer += chunk;
      for (;;) {
        if (mode === 'data') {
          const end = buffer.indexOf('\r\n.\r\n');
          if (end < 0) return;
          messages.push({ ...current, authed, ...readMail(buffer.slice(0, end)) });
          buffer = buffer.slice(end + 5);
          current = { from: null, to: [] };
          mode = 'command';
          say('250 2.0.0 aceito');
          continue;
        }
        const at = buffer.indexOf('\r\n');
        if (at < 0) return;
        const line = buffer.slice(0, at);
        buffer = buffer.slice(at + 2);
        if (mode === 'user') {
          name = decode(line);
          mode = 'pass';
          say('334 UGFzc3dvcmQ6');
          continue;
        }
        if (mode === 'pass') {
          mode = 'command';
          check(name, decode(line));
          continue;
        }
        const [verb, kind, first] = line.split(' ');
        const address = (line.match(/<([^>]*)>/) || [])[1];
        switch (verb.toUpperCase()) {
          case 'EHLO':
            socket.write('250-mail.test\r\n250-8BITMIME\r\n250 AUTH PLAIN LOGIN\r\n');
            break;
          case 'AUTH':
            if (kind.toUpperCase() === 'PLAIN') {
              const [, who, word] = decode(first).split('\0');
              check(who, word);
            } else if (first) {
              name = decode(first);
              mode = 'pass';
              say('334 UGFzc3dvcmQ6');
            } else {
              mode = 'user';
              say('334 VXNlcm5hbWU6');
            }
            break;
          case 'MAIL':
            if (!authed) say('530 5.7.0 autenticação exigida');
            else {
              current.from = address;
              say('250 ok');
            }
            break;
          case 'RCPT':
            if (/^recusado@/.test(address)) say('550 5.1.1 caixa inexistente');
            else {
              current.to.push(address);
              say('250 ok');
            }
            break;
          case 'DATA':
            mode = 'data';
            say('354 pode enviar');
            break;
          case 'QUIT':
            say('221 tchau');
            socket.end();
            break;
          default:
            say('250 ok');
        }
      }
    });
    socket.on('error', () => {});
    socket.on('close', () => sockets.delete(socket));
  });
  return new Promise((resolve, reject) => {
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      resolve({
        port: server.address().port,
        user,
        password,
        messages,
        logins,
        close: () =>
          new Promise((done) => {
            for (const socket of sockets) socket.destroy();
            server.close(done);
          }),
      });
    });
  });
}

// O assunto e o texto de uma mensagem como o servidor a recebeu.
function readMail(raw) {
  const [head, ...rest] = raw.replace(/\r\n\.\./g, '\r\n.').split('\r\n\r\n');
  const headers = {};
  for (const line of head.replace(/\r\n[ \t]+/g, ' ').split('\r\n')) {
    const at = line.indexOf(':');
    if (at > 0) headers[line.slice(0, at).toLowerCase()] = line.slice(at + 1).trim();
  }
  const word = (text) =>
    String(text || '')
      .replace(/\?=\s+=\?/g, '?==?')
      .replace(/=\?utf-8\?([bq])\?([^?]*)\?=/gi, (_, kind, data) =>
        kind.toLowerCase() === 'b'
          ? Buffer.from(data, 'base64').toString('utf8')
          : Buffer.from(data.replace(/_/g, ' ').replace(/=([0-9A-F]{2})/gi, (__, hex) => String.fromCharCode(parseInt(hex, 16))), 'latin1').toString('utf8'),
      );
  const body = rest.join('\r\n\r\n');
  const coding = (headers['content-transfer-encoding'] || '').toLowerCase();
  let text = body;
  if (coding === 'base64') text = Buffer.from(body, 'base64').toString('utf8');
  else if (coding === 'quoted-printable') {
    text = Buffer.from(body.replace(/=\r\n/g, '').replace(/=([0-9A-F]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16))), 'latin1').toString('utf8');
  }
  return { subject: word(headers.subject), sender: word(headers.from), text: text.replace(/\r\n/g, '\n').trim() };
}

async function startServer(options = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'od-'));
  const data = path.join(dir, 'data');
  const port = await freePort();
  const env = { ...process.env, ONEDOOR_DATA: data, ONEDOOR_PORT: String(port), ONEDOOR_TICK_MS: '100', ...(options.env || {}) };
  if (options.prepare) options.prepare(data);
  let logs = '';
  let child = null;
  const boot = async () => {
    child = spawn(process.execPath, [path.join(__dirname, '..', 'server', 'main.js')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    const mine = child;
    for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk) => (logs += chunk));
    const before = logs.length;
    await until(() => mine.exitCode !== null || / is ready: /.test(logs.slice(before)), 15000, 'server start');
    if (mine.exitCode !== null) throw new Error('server exited: ' + logs.slice(-2000));
    local.socketPath = channelOf(data);
  };
  // Pelo canal, como o comando "stop": no Windows um sinal mataria o servidor sem ele fechar nada.
  const halt = async () => {
    if (!child || child.exitCode !== null) return;
    const gone = new Promise((done) => child.once('exit', done));
    await request(local, 'POST', '/api/stop').catch(() => child.kill('SIGTERM'));
    await gone;
  };
  const local = {};
  const web = { host: '127.0.0.1', port };
  await boot();
  const server = {
    dir,
    data,
    port,
    url: `http://127.0.0.1:${port}`,
    logs: () => logs,
    pid: () => child.pid,
    api: (method, pathname, body) => request(local, method, pathname, body),
    web: (method, pathname, body, headers) => request(web, method, pathname, body, headers),
    viewer: () => viewer(port),
    // O comando local, como uma IA o chama no terminal da máquina.
    // "input" é o que entra pela entrada padrão, e "cwd" é a pasta em que o comando roda.
    command: (args, { input, cwd = dir } = {}) =>
      new Promise((resolve) => {
        const proc = spawn(process.execPath, [path.join(__dirname, '..', 'onedoor.js'), ...args], {
          env: { ...process.env, ONEDOOR_DATA: data },
          cwd,
          stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
        });
        let out = '';
        let err = '';
        proc.stdout.on('data', (chunk) => (out += chunk));
        proc.stderr.on('data', (chunk) => (err += chunk));
        proc.on('close', (code) => resolve({ code, out, err }));
        if (input !== undefined) proc.stdin.end(input);
      }),
    // Pedido que não é JSON: envia um arquivo ou recebe um.
    raw: (target, method, pathname, body, { chunked = false, headers = {} } = {}) =>
      new Promise((resolve, reject) => {
        const where = target === 'web' ? web : local;
        // Sem o tamanho anunciado, o envio vai em pedaços e o serviço só descobre o total no caminho.
        const size = chunked ? { 'transfer-encoding': 'chunked' } : { 'content-length': body ? body.length : 0 };
        const req = http.request(
          { ...where, method, path: pathname, headers: { ...(body ? { 'content-type': 'application/octet-stream', ...size } : {}), ...headers } },
          (res) => {
            const parts = [];
            res.on('data', (chunk) => parts.push(chunk));
            res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, data: Buffer.concat(parts) }));
          },
        );
        req.on('error', reject);
        req.end(body || undefined);
      }),
    state: async () => (await request(web, 'GET', '/api/state')).body,
    system: async (name) => (await server.state()).systems.find((s) => s.name === name),
    add: async (input) => {
      const made = await request(web, 'POST', '/api/systems', input);
      if (made.status !== 200) throw new Error('add failed: ' + JSON.stringify(made.body));
      return made.body.system;
    },
    // Espera a abertura em andamento chegar a uma situação.
    opening: (check, ms = 30000, what = 'opening') =>
      until(async () => {
        const { opening } = await server.state();
        return check(opening) ? opening || true : null;
      }, ms, what),
    halt,
    restart: async () => {
      await halt();
      await boot();
    },
    stop: async () => {
      await halt();
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 150 });
    },
  };
  return server;
}

// O canal de uma One Door com outra pasta de dados, do jeito que o comando o acharia.
function channelOf(data) {
  const ask = 'console.log(require(process.argv[1]).channel())';
  return execFileSync(process.execPath, ['-e', ask, path.join(__dirname, '..', 'server', 'place.js')], { encoding: 'utf8', env: { ...process.env, ONEDOOR_DATA: data } }).trim();
}

// Os navegadores desta One Door que ainda estão em execução. Todos levam a pasta dela no ambiente ou na linha de comando.
function browsersAlive(server) {
  const mine = (text) => text.includes(server.dir);
  if (process.platform === 'win32') {
    const ask = 'Get-CimInstance Win32_Process | Where-Object CommandLine | ForEach-Object { "$($_.ProcessId) $($_.Name) $($_.CommandLine)" }';
    const list = execFileSync('powershell.exe', ['-NoProfile', '-Command', ask], { encoding: 'utf8', maxBuffer: 64 * 1048576 });
    return list.split(/\r?\n/).filter((line) => /^\d+ chrome/i.test(line) && mine(line)).map((line) => line.slice(0, 200));
  }
  if (process.platform === 'darwin') {
    const list = execFileSync('ps', ['-axww', '-o', 'pid=,stat=,command='], { encoding: 'utf8', maxBuffer: 64 * 1048576 });
    return list.split('\n').filter((line) => /Chrom/.test(line) && !/^\s*\d+ Z/.test(line) && mine(line)).map((line) => line.trim().slice(0, 200));
  }
  const alive = [];
  for (const pid of fs.readdirSync('/proc')) {
    if (!/^\d+$/.test(pid)) continue;
    try {
      const read = (name) => fs.readFileSync(`/proc/${pid}/${name}`, 'utf8');
      const stat = read('stat');
      // Processo que já terminou e só espera ser recolhido não conta.
      const state = stat.slice(stat.lastIndexOf(')') + 2)[0];
      if (!/^chrome/.test(read('comm')) || state === 'Z') continue;
      const command = read('cmdline');
      if (!mine(command) && !mine(read('environ'))) continue;
      // O grupo e o papel do processo ajudam a entender uma sobra.
      const group = read('cgroup').trim().split('/').pop();
      alive.push(`${pid} ${state} ${(command.match(/--type=([a-z-]+)/) || [])[1] || 'main'} ${group}`);
    } catch {}
  }
  return alive;
}

// Depois de fechar não sobra navegador. No Windows, um auxiliar dele mede o processador e só sai quando acaba a conta, o que já
// levou 15 s. O processo principal, que segura o perfil, tem de ter saído.
async function noBrowser(server, what = 'no browser is left') {
  let alive = browsersAlive(server);
  if (process.platform === 'win32') {
    assert.deepEqual(alive.filter((line) => !/ --type=/.test(line)), [], what);
    for (let i = 0; alive.length && i < 40; i++) {
      await sleep(1000);
      alive = browsersAlive(server);
    }
  }
  assert.deepEqual(alive, [], what);
}

module.exports = { startServer, startMail, readMail, until, sleep, freePort, request, browsersAlive, noBrowser };
