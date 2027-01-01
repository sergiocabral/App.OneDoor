'use strict';
// Servidor da One Door: página, API e tela compartilhada. A página atende só nesta máquina, e o comando tem um canal próprio.
// Quem liga este arquivo é start.js, que antes confere se já não há outra One Door com a mesma pasta de dados.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { WebSocketServer } = require('ws');
const { openStore, Refusal } = require('./store');
const { createQueue } = require('./queue');
const { createMailer } = require('./mail');
const { createLogins } = require('./logins');
const { createSecrets } = require('./secret');
const machine = require('./machine');
const place = require('./place');
const { sweep } = require('./leftovers');
const { reach } = require('./exits');

const env = process.env;
const DATA = place.data;
const PORT = Number(env.ONEDOOR_PORT || place.PORT);
const ADDRESS = `http://127.0.0.1:${PORT}`;
const WEB = path.join(__dirname, '..', 'web');
const VERSION = require('../package.json').version;
const seconds = (name, fallback) => (Number(env[name]) > 0 ? Number(env[name]) : fallback) * 1000;
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const log = (text) => console.log(text);

// O que se grava aqui é só desta conta.
process.umask(0o077);
const CHANNEL = place.prepare();
fs.mkdirSync(path.join(DATA, 'profiles'), { recursive: true, mode: 0o700 });
// Temporários de aberturas que a execução anterior não chegou a limpar. No Windows, um navegador que ainda está saindo pode
// segurar algum: ele fica para a próxima vez.
try {
  fs.rmSync(path.join(DATA, 'tmp'), { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
} catch (error) {
  log(`could not erase the temporary files of the previous run: ${error.code || error.message}`);
}
fs.mkdirSync(path.join(DATA, 'tmp'), { recursive: true, mode: 0o700 });
// O mesmo para o que o navegador deixou nos perfis, se ela parou à força.
const swept = fs
  .readdirSync(path.join(DATA, 'profiles'), { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => sweep(path.join(DATA, 'profiles', entry.name), log));

const store = openStore(path.join(DATA, 'onedoor.db'));
const left = store.closeLeftovers();
if (left) log(`closed ${left} opening(s) left by the previous run`);
machine.prepare(log);

const limits = {
  idleMs: seconds('ONEDOOR_IDLE_SECONDS', 600),
  warnMs: seconds('ONEDOOR_WARN_SECONDS', 60),
  settleMs: seconds('ONEDOOR_SETTLE_SECONDS', 20),
  startMs: 60000,
  signMs: 150000,
  seenMs: seconds('ONEDOOR_SEEN_SECONDS', 30),
  recheckMs: seconds('ONEDOOR_RECHECK_SECONDS', 5),
  tickMs: Number(env.ONEDOOR_TICK_MS) || 1000,
  view: { width: 1366, height: 768 },
  // Teto dos arquivos de uma abertura: o que o site baixa e o que é enviado a ele.
  filesMb: Number(env.ONEDOOR_FILES_MB) > 0 ? Number(env.ONEDOOR_FILES_MB) : 500,
};
// Espaço que os arquivos não podem consumir: o disco também é dos outros programas da máquina.
const RESERVE = 1024 * 1048576;
// Do sistema, do fuso horário, do lugar do navegador e do proxy desta máquina, que o navegador segue como qualquer outro.
const NEEDED = new RegExp(
  `^(${[
    'path|home|user|logname|lang|lc_.*|tz|tmpdir|temp|tmp|xdg_.*|fontconfig_.*|ld_library_path|playwright_browsers_path',
    'systemroot|systemdrive|windir|comspec|pathext|os|userprofile|username|userdomain|homedrive|homepath|appdata|localappdata',
    'programdata|programfiles.*|programw6432|commonprogram.*|allusersprofile|public|number_of_processors|processor_.*',
    '(http|https|all|no|auto|ftp|socks)_proxy',
  ].join('|')})$`,
  'i',
);
const driver = {
  script: env.ONEDOOR_DRIVER || path.join(__dirname, 'driver.js'),
  memoryBytes: (Number(env.ONEDOOR_MEMORY_MB) || 1843) * 1048576,
  // O navegador recebe só o que precisa para funcionar. As outras variáveis desta conta podem ter senhas de outros programas.
  env: Object.fromEntries(Object.entries(env).filter(([name]) => NEEDED.test(name) || (env.ONEDOOR_DRIVER && name.startsWith('FAKE_')))),
  log,
};
const secrets = createSecrets(path.join(DATA, 'key'));
const mailer = createMailer({ store, secrets, log });
const logins = createLogins({ store, secrets, log });
const queue = createQueue({
  store,
  logins,
  dataDir: DATA,
  limits,
  log,
  // Aviso de login caído, quando é uma IA que encontra.
  notify: (system, info) => mailer.fallen(system, info),
  launch: (job, onEvent) => machine.launch(job, onEvent, driver),
});

// ---- Página e API ----

const FILES = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
  '/icon.svg': ['icon.svg', 'image/svg+xml'],
};
for (const entry of Object.values(FILES)) entry.push(fs.readFileSync(path.join(WEB, entry[0])));

const STATUS = {
  not_found: 404,
  no_download: 404,
  file_not_found: 404,
  busy: 409,
  system_open: 409,
  login_unknown: 409,
  login_not_saved: 409,
  login_pending: 409,
  exit_in_use: 409,
  exit_down: 409,
  not_ready: 409,
  ambiguous: 409,
  dialog_open: 409,
  opening_closed: 410,
  too_large: 413,
  disk_full: 507,
  // O e-mail não saiu. Não é 502 nem 504: um proxy na frente da página troca esses dois pela página de erro dele, e o motivo,
  // que vem no corpo da resposta, se perde.
  mail_failed: 409,
};
// Comandos que agem sobre o sistema aberto e o tempo que cada um pode levar.
const ACT = {
  nav: 20000,
  tab: 20000,
  dialog: 20000,
  snapshot: 40000,
  read: 30000,
  click: 35000,
  fill: 60000,
  select: 30000,
  press: 30000,
  scroll: 30000,
  goto: 50000,
  tabs: 50000,
  eval: 35000,
  upload: 60000,
};
const clients = new Set();

function publicSystem(s) {
  const { can, why, click, saved, paused } = logins.view(s.id);
  return {
    id: s.id,
    name: s.name,
    url: s.url,
    types: s.types,
    exit: s.exit,
    state: s.state,
    asks: s.asks,
    openedAt: s.openedAt,
    notes: s.notes,
    login: { can, why, ...(click ? { click } : {}), saved, paused },
  };
}

function state() {
  let watching = 0;
  for (const ws of clients) if (ws.watching) watching++;
  return {
    now: Date.now(),
    version: VERSION,
    systems: store.systems().map(publicSystem),
    types: store.types(),
    exits: store.exits(),
    opening: queue.current(),
    waiting: queue.waiting(),
    watching,
    idleSeconds: limits.idleMs / 1000,
    filesMb: limits.filesMb,
  };
}

// Nada fica em cache, e nenhum outro site mostra esta página dentro da dele, para enganar quem clica.
const COMMON = {
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'content-security-policy': "frame-ancestors 'none'",
  'referrer-policy': 'no-referrer',
};

function send(res, status, body) {
  const text = JSON.stringify(body);
  res.writeHead(status, { ...COMMON, 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(text) });
  res.end(text);
}

// Resposta que não é JSON: uma imagem ou um arquivo.
function sendFile(res, { type, name, data, file, size, extra }) {
  const headers = { ...COMMON, 'content-type': type };
  if (name) {
    const plain = name.replace(/[^\x20-\x7e]|["\\]/g, '_');
    const exact = encodeURIComponent(name).replace(/['()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
    headers['content-disposition'] = `attachment; filename="${plain}"; filename*=UTF-8''${exact}`;
  }
  headers['content-length'] = data ? data.length : size;
  res.writeHead(200, { ...headers, ...(extra || {}) });
  if (data) return res.end(data);
  fs.createReadStream(file)
    .on('error', () => res.destroy())
    .pipe(res);
}

// Grava no disco o arquivo que chega no pedido. Passou do espaço que resta, o resto é descartado e a gravação some.
function receive(req, file, room) {
  return new Promise((resolve, reject) => {
    const out = fs.createWriteStream(file, { mode: 0o600, flags: 'wx' });
    let size = 0;
    let failed = false;
    let created = false;
    out.on('open', () => (created = true));
    const fail = (error) => {
      if (failed) return;
      failed = true;
      req.unpipe(out);
      // Quem mandou ainda está enviando: o resto é lido e jogado fora, para a recusa chegar. Sem exagero.
      req.on('data', () => size > room + 64 * 1048576 && req.destroy());
      req.resume();
      // A recusa só sai depois que o arquivo pela metade sumiu.
      out.once('close', () => {
        if (created) fs.rmSync(file, { force: true });
        reject(error);
      });
      out.destroy();
    };
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > room) fail(new Refusal('too_large', { limitMb: limits.filesMb }));
    });
    req.on('error', () => fail(new Refusal('bad_request')));
    // Envio interrompido no meio: não há arquivo para entregar.
    req.on('close', () => !req.complete && fail(new Refusal('bad_request')));
    out.on('error', fail);
    out.on('finish', () => !failed && resolve(size));
    req.pipe(out);
  });
}

function folderSize(dir) {
  let total = 0;
  try {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true, recursive: true })) {
      if (entry.isFile()) total += fs.statSync(path.join(entry.parentPath, entry.name)).size;
    }
  } catch {}
  return total;
}

function read(req, limit = 65536) {
  return new Promise((resolve, reject) => {
    const parts = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      // O resto do envio é lido e descartado, para a resposta de recusa chegar a quem pediu.
      if (size > limit) reject(new Refusal('too_large'));
      else parts.push(chunk);
    });
    req.on('end', () => {
      if (size > limit) return;
      if (!size) return resolve({});
      try {
        const body = JSON.parse(Buffer.concat(parts).toString('utf8'));
        if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('shape');
        resolve(body);
      } catch {
        reject(new Refusal('bad_request'));
      }
    });
    // Envio interrompido no meio: não há a quem responder, e não é falha do serviço.
    req.on('error', () => reject(new Refusal('bad_request')));
  });
}

// O endereço pelo qual o pedido chegou tem de ser o desta máquina ou o que está em Configurações. Sem isto, um site aberto no
// navegador comum de alguém poderia apontar o próprio nome para cá e mandar comandos como se fosse a página.
const HERE = new Set(['127.0.0.1', 'localhost', '[::1]']);
function expected(req) {
  try {
    const { hostname } = new URL(`http://${req.headers.host}`);
    if (HERE.has(hostname)) return true;
    const address = store.setting('address', '');
    return !!address && new URL(address).hostname === hostname;
  } catch {
    return false;
  }
}

// A página só conversa com a própria origem.
function sameOrigin(req) {
  if (!req.headers.origin) return true;
  try {
    return new URL(req.headers.origin).host === req.headers.host;
  } catch {
    return false;
  }
}

function pick(body) {
  if (body.system !== undefined) return Number(body.system);
  if (!body.type && !body.name) throw new Refusal('not_found');
  const found = store.find({ type: body.type, name: body.name });
  if (!found.length) throw new Refusal('not_found');
  if (found.length > 1) throw new Refusal('ambiguous', { matches: found.map((s) => s.name) });
  return found[0].id;
}

function wipe(id) {
  fs.rmSync(queue.files.profileOf(id), { recursive: true, force: true });
  fs.rmSync(queue.files.cookiesOf(id), { force: true });
}

// Resposta que não é JSON: quem atende devolve isto e o servidor envia a imagem ou o arquivo.
const RAW = Symbol('raw');
const raw = (answer) => ({ [RAW]: answer });
// Pelo canal do comando quem fala é uma IA, a não ser que ela diga que age por uma pessoa.
const actorOf = (source, body) => (source === 'local' && body.actor !== 'person' ? 'ai' : 'person');

const routes = [
  ['GET', /^\/api\/state$/, () => state()],
  ['GET', /^\/api\/version$/, () => ({ version: VERSION, address: ADDRESS, data: DATA, pid: process.pid, caged: machine.caged() })],
  // Só o comando desliga: quem chega pela página de longe não teria como ligar de novo.
  ['POST', /^\/api\/stop$/, ({ source }) => {
    if (source !== 'local') throw new Refusal('not_found');
    setTimeout(leave, 50);
    return { ok: true };
  }],
  ['GET', /^\/api\/history$/, ({ url }) => ({ openings: store.history(url.searchParams.get('limit')) })],
  ['GET', /^\/api\/systems$/, ({ url }) => ({
    systems: store.find({ type: url.searchParams.get('type'), name: url.searchParams.get('name') }).map(publicSystem),
  })],
  ['POST', /^\/api\/systems$/, ({ body }) => ({ system: publicSystem(store.add(body)) })],
  ['POST', /^\/api\/systems\/(\d+)$/, ({ body, id }) => {
    const system = store.update(id, body);
    // Pedido para testar de novo se o login fica guardado.
    if (body.asks === false) store.saveScreens(system.id, { asks: false });
    return { system: publicSystem(store.system(system.id)) };
  }],
  ['POST', /^\/api\/systems\/(\d+)\/(delete|forget)$/, ({ id, match }) => {
    if (!store.system(id)) throw new Refusal('not_found');
    if (queue.busyWith(Number(id))) throw new Refusal('system_open');
    wipe(Number(id));
    if (match[2] === 'delete') store.remove(id);
    else store.forget(Number(id));
    return { ok: true };
  }],
  ['GET', /^\/api\/systems\/(\d+)$/, ({ id }) => {
    const system = store.system(id);
    if (!system) throw new Refusal('not_found');
    return { system: publicSystem(system), notes: store.notes(system.id) };
  }],
  ['GET', /^\/api\/systems\/(\d+)\/notes$/, ({ id }) => {
    if (!store.system(id)) throw new Refusal('not_found');
    return { notes: store.notes(id) };
  }],
  ['POST', /^\/api\/systems\/(\d+)\/notes$/, ({ id, body, source }) => {
    const note = store.addNote(id, body.text, actorOf(source, body));
    return { note, notes: store.notes(id) };
  }],
  ['POST', /^\/api\/systems\/(\d+)\/notes\/(\d+)\/delete$/, ({ id, match }) => {
    if (!store.removeNote(id, match[2])) throw new Refusal('not_found');
    return { notes: store.notes(id) };
  }],
  // Usuário e senha guardados, para a One Door entrar sozinha. Os valores só entram: nenhuma resposta os traz de volta.
  ['GET', /^\/api\/systems\/(\d+)\/login$/, ({ id }) => {
    if (!store.system(id)) throw new Refusal('not_found');
    return { login: logins.view(id) };
  }],
  ['POST', /^\/api\/systems\/(\d+)\/login$/, async ({ id, body }) => {
    if (!store.system(id)) throw new Refusal('not_found');
    return { login: await logins.save(Number(id), body.values) };
  }],
  ['POST', /^\/api\/systems\/(\d+)\/login\/(forget|resume)$/, ({ id, match }) => {
    if (!store.system(id)) throw new Refusal('not_found');
    return { login: logins[match[2]](Number(id)) };
  }],
  // Saídas para a internet que um sistema pode usar no lugar da desta máquina.
  ['GET', /^\/api\/exits$/, ({ url }) => ({ exits: store.exits(url.searchParams.get('name')) })],
  ['POST', /^\/api\/exits$/, ({ body }) => ({ exit: store.addExit(body) })],
  ['POST', /^\/api\/exits\/(\d+)$/, ({ id, body }) => ({ exit: store.updateExit(id, body) })],
  ['POST', /^\/api\/exits\/(\d+)\/delete$/, ({ id }) => {
    store.removeExit(id);
    return { ok: true };
  }],
  // Pergunta à saída se ela responde e, com um sistema que a usa, se ela chega ao site dele.
  ['POST', /^\/api\/exits\/(\d+)\/check$/, async ({ id }) => {
    const exit = store.exit(id);
    if (!exit) throw new Refusal('not_found');
    const system = store.systems().find((s) => s.exit === exit.name);
    await reach(exit, system && system.url);
    return { ok: true, exit: exit.name, reached: system ? system.name : null };
  }],
  ['GET', /^\/api\/settings$/, () => ({ settings: mailer.view() })],
  ['POST', /^\/api\/settings$/, async ({ body }) => ({ settings: await mailer.save(body) })],
  ['POST', /^\/api\/settings\/test$/, async ({ body }) => ({ sent: (await mailer.test(body.to)).to })],
  ['POST', /^\/api\/settings\/check$/, async () => ({ ok: true, ...(await mailer.check()) })],
  ['POST', /^\/api\/open$/, ({ body, source }) => {
    const actor = actorOf(source, body);
    // Só uma pessoa troca o sistema aberto. Uma IA espera a vez.
    return {
      opening: queue.ask({ system: pick(body), actor, wait: !!body.wait, replace: actor === 'person' && !!body.replace, keep: !!body.keep }),
    };
  }],
  ['GET', /^\/api\/openings\/(\d+)$/, async ({ id, url }) => {
    const wait = Math.min(Number(url.searchParams.get('wait')) || 0, 50);
    // "rev" é a situação que quem pergunta já viu: se ela mudou nesse meio tempo, a resposta sai na hora.
    const rev = url.searchParams.get('rev');
    if (wait > 0) await queue.waitChange(id, wait * 1000, rev === null || rev === '' ? undefined : Number(rev));
    return { opening: queue.status(id) };
  }],
  // Com "ask", a página pergunta antes: se há um login pela metade, a resposta é a recusa "login_pending".
  ['POST', /^\/api\/openings\/(\d+)\/close$/, async ({ id, body }) => {
    await Promise.race([queue.close(id, { ask: body.ask === true }), sleep(15000)]);
    return { ok: true };
  }],
  ['POST', /^\/api\/openings\/(\d+)\/signed-in$/, async ({ id }) => ({ opening: await queue.signedIn(id) })],
  // Mais uma tentativa com o usuário e a senha guardados.
  ['POST', /^\/api\/openings\/(\d+)\/signin$/, ({ id }) => ({ opening: queue.signIn(id) })],
  ['POST', /^\/api\/openings\/(\d+)\/confirm$/, async ({ id, body }) => ({
    opening: await queue.confirm(id, { inside: body.inside === true, always: body.always === true }),
  })],
  ['POST', /^\/api\/openings\/(\d+)\/more-time$/, ({ id }) => ({ opening: queue.moreTime(id) })],
  ['POST', /^\/api\/openings\/(\d+)\/down$/, async ({ id, body }) => queue.down(id, { reason: body.reason, keep: body.keep === true })],
  ['POST', /^\/api\/openings\/(\d+)\/act$/, async ({ id, body, source }) => {
    if (!Object.hasOwn(ACT, body.cmd)) throw new Refusal('unknown_command');
    const args = body.args && typeof body.args === 'object' && !Array.isArray(body.args) ? body.args : {};
    return { result: await queue.act(id, body.cmd, args, ACT[body.cmd], { ai: actorOf(source, body) === 'ai' }) };
  }, { limit: 524288 }],
  ['GET', /^\/api\/openings\/(\d+)\/screenshot$/, async ({ id, url }) => {
    const args = { ref: url.searchParams.get('ref') ?? undefined, full: url.searchParams.get('full') === '1' };
    const shot = await queue.act(id, 'screenshot', args, 45000);
    // Um aviso do site apareceu no meio: não há imagem para entregar.
    if (!shot.data) throw new Refusal('dialog_open', { dialog: shot.dialog });
    return raw({ type: 'image/png', data: Buffer.from(shot.data), extra: shot.truncated ? { 'x-onedoor-truncated': '1' } : {} });
  }],
  ['GET', /^\/api\/openings\/(\d+)\/downloads\/(\d+|last)$/, ({ id, match }) => {
    const found = queue.download(id, match[2] === 'last' ? undefined : match[2]);
    return raw({ type: 'application/octet-stream', name: found.name, file: found.file, size: fs.statSync(found.file).size });
  }],
  // Apaga desta máquina o que o site baixou, sem esperar o sistema fechar.
  ['POST', /^\/api\/openings\/(\d+)\/downloads\/(\d+|all)\/delete$/, ({ id, match }) => queue.discard(id, match[2])],
  // Arquivo que vai ser entregue ao site: o corpo do pedido é o próprio arquivo.
  ['POST', /^\/api\/openings\/(\d+)\/files$/, async ({ id, url, req }) => {
    const coming = Number(req.headers['content-length']) || 0;
    const place = queue.receive(id, url.searchParams.get('name'));
    // O teto vale para tudo o que já foi enviado nesta abertura.
    const room = limits.filesMb * 1048576 - folderSize(place.dir);
    const disk = fs.statfsSync(DATA);
    if (coming > room) throw new Refusal('too_large', { limitMb: limits.filesMb });
    if (disk.bavail * disk.bsize < RESERVE + coming) throw new Refusal('disk_full');
    return { file: place.token, bytes: await receive(req, place.file, room) };
  }, { raw: true }],
];

// Quem chegou por um endereço que a One Door não conhece fica sabendo como liberá-lo. O endereço vai para a página como texto.
function strange(req, res) {
  if (req.url !== '/') return send(res, 421, { error: 'unknown_host' });
  const host = String(req.headers.host || '').replace(/[^\w.:[\]-]/g, '');
  res.writeHead(421, { ...COMMON, 'content-type': 'text/plain; charset=utf-8' });
  res.end(`Este endereço ainda não está liberado na One Door.\n\nNa máquina em que ela roda:\n\n  node onedoor.js settings set --address https://${host}/\n`);
}

async function handle(req, res, source) {
  const url = new URL(req.url, 'http://onedoor');
  try {
    if (source === 'web' && !expected(req)) return strange(req, res);
    if (req.method === 'GET' && Object.hasOwn(FILES, url.pathname)) {
      const [, type, content] = FILES[url.pathname];
      res.writeHead(200, { ...COMMON, 'content-type': type });
      return res.end(content);
    }
    if (source === 'web' && req.method !== 'GET' && !sameOrigin(req)) return send(res, 403, { error: 'bad_origin' });
    for (const [method, pattern, run, how = {}] of routes) {
      const match = req.method === method && url.pathname.match(pattern);
      if (!match) continue;
      const body = method === 'POST' && !how.raw ? await read(req, how.limit) : {};
      if (res.writableEnded) return;
      const result = await run({ req, url, body, source, match, id: match[1] });
      // Mudança de cadastro também atualiza quem está com a página aberta.
      if (method === 'POST' && /^\/api\/(systems|exits)\b/.test(url.pathname)) announce();
      if (result && result[RAW]) return sendFile(res, result[RAW]);
      return send(res, 200, result);
    }
    send(res, 404, { error: 'not_found' });
  } catch (error) {
    // Recusa antes de ler o que vinha no pedido (um arquivo, por exemplo): o resto é descartado, para a resposta chegar.
    if (!req.complete) req.resume();
    // Recusa é resposta nossa e tem código em minúsculas. Código do Node ou do SQLite (EACCES, ERR_SQLITE_ERROR)
    // é falha interna: vai para o log, e quem pediu recebe só "internal".
    if (error instanceof Refusal || /^[a-z][a-z0-9_]*$/.test(String(error.code || ''))) {
      const code = String(error.code);
      // A recusa que vem do processo da abertura traz o motivo em uma frase.
      const detail = error.message && error.message !== code ? { detail: String(error.message).slice(0, 400) } : {};
      return send(res, STATUS[code] || 400, { error: code, ...detail, ...(error.extra || {}) });
    }
    log(`request failed: ${req.method} ${url.pathname}: ${error.code ? `[${error.code}] ` : ''}${error.stack || error}`);
    send(res, 500, { error: 'internal' });
  }
}

// ---- Tela compartilhada ----

const wss = new WebSocketServer({ noServer: true, maxPayload: 262144 });
let lastFrame = null;
let announcing = false;

const tell = (ws, message) => ws.readyState === 1 && ws.send(JSON.stringify(message));

function announce() {
  if (announcing) return;
  announcing = true;
  setTimeout(() => {
    announcing = false;
    // A situação é a mesma para todos. Cada página só fica sabendo, a mais, se ela própria conta entre as que veem a tela.
    const text = JSON.stringify(state());
    for (const ws of clients) if (ws.readyState === 1) ws.send(`{"t":"state","you":${ws.watching},"state":${text}}`);
  }, 40);
}

function recount() {
  let watching = 0;
  for (const ws of clients) if (ws.watching) watching++;
  // Sem ninguém vendo, os quadros param: o último guardado ficaria velho.
  if (!watching) lastFrame = null;
  queue.watch(watching);
  announce();
}

// Quem está com a conexão lenta recebe só o quadro mais novo.
function push(ws) {
  if (!lastFrame || ws.readyState !== 1) return;
  if (ws.bufferedAmount > 400000) {
    ws.late = true;
    return;
  }
  ws.late = false;
  ws.send(lastFrame, { binary: true });
}

queue.events.on('change', announce);
queue.events.on('blank', () => (lastFrame = null));
queue.events.on('frame', (data) => {
  lastFrame = Buffer.isBuffer(data) ? data : Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  for (const ws of clients) if (ws.watching) push(ws);
});
queue.events.on('cursor', (value) => {
  for (const ws of clients) if (ws.watching) tell(ws, { t: 'cursor', value });
});
// O que o site copiou vai para a área de transferência de quem acabou de mexer na tela, e não para a de todos.
let hand = null;
queue.events.on('copied', (text) => {
  if (hand && hand.ws.watching && Date.now() - hand.at < 5000) tell(hand.ws, { t: 'clip', text });
});
queue.events.on('notice', (notice) => {
  for (const ws of clients) if (ws.watching) tell(ws, { t: 'notice', ...notice });
});
queue.events.on('ended', (end) => {
  // Quem só saiu da fila nunca teve tela: a do sistema aberto continua valendo.
  if (end.result !== 'cancelled') lastFrame = null;
  for (const ws of clients) tell(ws, { t: 'ended', ...end });
});
setInterval(() => {
  for (const ws of clients) if (ws.watching && ws.late) push(ws);
}, 150).unref();
// Sem tráfego, os proxies no caminho fecham a conexão.
setInterval(() => {
  for (const ws of clients) {
    if (!ws.alive) {
      ws.terminate();
      continue;
    }
    ws.alive = false;
    ws.ping();
  }
}, 25000).unref();

const INPUT = new Set(['m', 'd', 'u', 'w', 'k', 'x', 'p', 'release']);

let hands = 0;
wss.on('connection', (ws) => {
  ws.hand = ++hands;
  ws.alive = true;
  ws.watching = false;
  ws.late = false;
  clients.add(ws);
  tell(ws, { t: 'state', you: false, state: state() });
  ws.on('pong', () => (ws.alive = true));
  ws.on('error', () => {});
  ws.on('close', () => {
    clients.delete(ws);
    // A conexão pode cair com o botão do mouse apertado.
    if (ws.watching) queue.input({ t: 'release', by: ws.hand });
    if (ws.watching) recount();
  });
  ws.on('message', (data, binary) => {
    if (binary) return;
    let message;
    try {
      message = JSON.parse(data.toString('utf8'));
    } catch {
      return;
    }
    if (!message || typeof message.t !== 'string') return;
    if (INPUT.has(message.t)) {
      if (!ws.watching) return;
      if (message.t === 'd' || message.t === 'k') hand = { ws, at: Date.now() };
      // Quem mexeu vai junto: duas pessoas podem apertar o botão do mouse ao mesmo tempo.
      queue.input({ ...message, by: ws.hand });
    } else if (message.t === 'watch') {
      const again = ws.watching && !!message.on;
      ws.watching = !!message.on;
      if (!again) recount();
      // Quem já estava vendo e pede de novo ficou sem imagem.
      if (ws.watching && lastFrame) push(ws);
      else if (again) queue.refresh();
    } else if (message.t === 'seen') queue.seen(message.id);
  });
});

function upgrade(req, socket, head, source) {
  const url = new URL(req.url, 'http://onedoor');
  if (url.pathname !== '/ws' || (source === 'web' && !(expected(req) && sameOrigin(req)))) {
    socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
    return socket.destroy();
  }
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
}

const servers = [];
function listen(source, ...where) {
  const server = http.createServer((req, res) => handle(req, res, source));
  server.on('upgrade', (req, socket, head) => upgrade(req, socket, head, source));
  servers.push(server);
  return new Promise((resolve, reject) => server.once('error', reject).listen(...where, resolve));
}

// O comando das IAs usa o canal. Um arquivo que ficou de uma execução que parou à força é trocado.
async function open() {
  await Promise.all(swept);
  await listen('web', PORT, '127.0.0.1').catch((error) => {
    if (error.code !== 'EADDRINUSE') throw error;
    throw new Error(`Port ${PORT} is in use by another program. Choose another one, like: node onedoor.js start --port ${PORT + 1}`);
  });
  if (process.platform !== 'win32') fs.rmSync(CHANNEL, { force: true });
  await listen('local', CHANNEL);
  log(`One Door ${VERSION} is ready: ${ADDRESS}${machine.caged() ? ' (memory cap on)' : ''}`);
}
const ready = open().catch((error) => {
  log(error.message);
  process.exit(1);
});

let leaving = false;
async function leave() {
  if (leaving) return;
  leaving = true;
  for (const ws of clients) ws.close(1001);
  for (const server of servers) server.close();
  await Promise.race([queue.shutdown(), sleep(25000)]);
  store.close();
  process.exit(0);
}
// O último é o terminal que foi fechado.
for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(signal, leave);

module.exports = { ready };
