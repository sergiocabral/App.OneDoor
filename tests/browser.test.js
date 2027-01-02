'use strict';
// A One Door inteira com o Chromium de verdade, contra os sites de mentira de tests/sites.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const dgram = require('node:dgram');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { startServer, startMail, until, sleep, browsersAlive, noBrowser } = require('./helpers');
const { startSites, startProxy, startSocks, ACCOUNT, BOLETIM, BOLETO } = require('./sites');
const { openStore } = require('../server/store');
const { createSecrets } = require('../server/secret');
const { createLogins } = require('../server/logins');

let sites;
test.before(async () => {
  sites = await startSites();
});
test.after(() => sites.close());

const ok = (reply) => {
  assert.equal(reply.status, 200, JSON.stringify(reply.body));
  return reply.body;
};
const boot = (env = {}) => startServer({ env: { ONEDOOR_RECHECK_SECONDS: '1', ONEDOOR_SETTLE_SECONDS: '12', ...env } });
const open = async (server, system, extra = {}) => ok(await server.web('POST', '/api/open', { system: system.id, ...extra })).opening;
const ready = (server, id) => server.opening((o) => o && o.id === id && o.state === 'open' && o.verdict, 90000, 'opening ready');
const closed = (server) => server.opening((o) => !o, 30000, 'opening closed');
const address = (server, check, what) => server.opening((o) => o && check(o.url), 20000, what);
const post = async (server, id, action, body = {}) => ok(await server.web('POST', `/api/openings/${id}/${action}`, body)).opening;
const close = async (server, id) => {
  ok(await server.web('POST', `/api/openings/${id}/close`, {}));
  await closed(server);
};
async function watch(server) {
  const view = server.viewer();
  await view.ready();
  view.watch();
  return view;
}
function signIn(view, user, password = 'segredo') {
  view.type(user);
  view.key('Tab');
  view.type(password);
  view.key('Enter');
}
// Clica no meio de um elemento pela tela compartilhada, como uma pessoa.
async function tap(server, view, id, selector) {
  const code = `(() => { const box = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return [box.x + box.width / 2, box.y + box.height / 2]; })()`;
  const [x, y] = ok(await server.api('POST', `/api/openings/${id}/act`, { cmd: 'eval', args: { code } })).result.result;
  view.click(x, y);
  await sleep(250);
}
// "Já entrei", o teste de fechar e abrir, e a oferta de guardar usuário e senha aceita.
async function teach(server, system, id, values) {
  const tested = await post(server, id, 'signed-in');
  const done = tested.note.code === 'confirm' ? await post(server, id, 'confirm', { inside: true }) : tested;
  assert.deepEqual([done.verdict, done.learned], ['inside', true]);
  const { fields } = ok(await server.web('GET', `/api/systems/${system.id}/login`)).login;
  ok(await server.web('POST', `/api/systems/${system.id}/login`, { values: Object.fromEntries(fields.map((field, at) => [field.key, values[at]])) }));
  return fields.map((field) => field.label);
}
const loginOf = async (server, name) => (await server.system(name)).login;
// O que a página de um site mostra, lido por ela mesma.
const shows = (server, id) => async (code) => ok(await server.api('POST', `/api/openings/${id}/act`, { cmd: 'eval', args: { code } })).result.result;
// Clica, como uma pessoa, em um campo ou botão da tela desenhada que lembra quem entrou. Os campos dela não têm nome: o
// lugar de cada um vem do próprio site de mentira.
async function press(server, view, id, name) {
  const [x, y] = await shows(server, id)(`spot(${JSON.stringify(name)})`);
  view.click(x, y);
  await sleep(250);
}
const DRAWN = '[...document.querySelectorAll("flt-semantics input")].map((el) => el.value)';
const { user: USER, password: PASSWORD } = ACCOUNT;
function jpegSize(buffer) {
  for (let i = 2; i < buffer.length - 9; ) {
    if (buffer[i] !== 0xff) return null;
    const marker = buffer[i + 1];
    if (marker >= 0xc0 && marker <= 0xc3) return { width: buffer.readUInt16BE(i + 7), height: buffer.readUInt16BE(i + 5) };
    i += 2 + buffer.readUInt16BE(i + 2);
  }
  return null;
}
// Uma porta em que ninguém atende.
const closedPort = () =>
  new Promise((resolve) => {
    const probe = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
function pngSize(buffer) {
  assert.equal(buffer.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}
// A referência do elemento cuja linha da leitura bate com o padrão.
function ref(snapshot, pattern) {
  const line = snapshot.split('\n').find((text) => pattern.test(text));
  assert.ok(line, `${pattern} in\n${snapshot}`);
  return line.match(/\[ref=((?:f\d+)?e\d+)\]/)[1];
}
// Uma IA na máquina: os pedidos chegam pelo socket local, como os do comando onedoor.
async function operate(server, system, extra = {}) {
  const id = ok(await server.api('POST', '/api/open', { system: system.id, ...extra })).opening.id;
  const seen = async () => ok(await server.api('GET', `/api/openings/${id}`)).opening;
  return {
    id,
    seen,
    ready: () => until(async () => ((await seen()).state === 'open' && (await seen()).verdict ? seen() : null), 90000, 'the opening ready for the AI'),
    ended: () => until(async () => ((await seen()).state === 'closed' ? seen() : null), 60000, 'the opening to end'),
    act: async (cmd, args = {}) => ok(await server.api('POST', `/api/openings/${id}/act`, { cmd, args })).result,
    refused: async (cmd, args = {}) => {
      const reply = await server.api('POST', `/api/openings/${id}/act`, { cmd, args });
      assert.notEqual(reply.status, 200, JSON.stringify(reply.body));
      return reply.body;
    },
    async snap(args = {}) {
      return (await this.act('snapshot', args)).snapshot;
    },
    send: async (name, content) => {
      const reply = await server.raw('local', 'POST', `/api/openings/${id}/files?name=${encodeURIComponent(name)}`, Buffer.from(content));
      assert.equal(reply.status, 200, reply.data.toString());
      return JSON.parse(reply.data).file;
    },
    close: async () => {
      ok(await server.api('POST', `/api/openings/${id}/close`, {}));
      await closed(server);
    },
  };
}
function screens(server, id) {
  const db = new DatabaseSync(path.join(server.data, 'onedoor.db'), { readOnly: true });
  const row = db.prepare('SELECT outside, inside FROM systems WHERE id = ?').get(id);
  db.close();
  return { outside: JSON.parse(row.outside), inside: JSON.parse(row.inside) };
}
test('a site with a password: accents arrive, the login is kept and a fall is noticed', async () => {
  sites.reset();
  const server = await boot();
  const view = await watch(server);
  try {
    const system = await server.add({ name: 'Escola', url: sites.url('/senha/'), types: 'escola' });
    const id = (await open(server, system)).id;
    const first = await ready(server, id);
    assert.equal(first.note.code, 'sign_in');
    assert.match(first.url, /\/senha\/login$/);
    await until(() => view.seen.frames > 0, 15000, 'the first frame');
    assert.deepEqual(jpegSize(view.seen.lastFrame), { width: 1366, height: 768 });
    assert.ok(view.seen.lastFrame.length > 4000, 'the frame carries a real picture');
    const temp = path.join(server.data, 'tmp', `open-${id}`);
    assert.ok(fs.readdirSync(temp).length > 0, 'the temporary files of the opening stay on disk, in its own folder');

    signIn(view, 'ação@escola.test');
    await address(server, (url) => url.endsWith('/senha/'), 'the panel after signing in');
    assert.deepEqual(sites.reports.find((r) => r.site === 'senha'), { site: 'senha', user: 'ação@escola.test', password: 'segredo' });

    const tested = await post(server, id, 'signed-in');
    assert.equal(tested.note.code, 'confirm', 'after reopening the site was still signed in');
    const saved = await post(server, id, 'confirm', { inside: true });
    assert.equal(saved.note.code, 'saved');
    assert.equal((await server.system('Escola')).state, 'connected');
    const kept = screens(server, system.id);
    assert.equal(kept.outside.length, 1);
    assert.equal(kept.outside[0].password, true);
    assert.ok(kept.outside[0].features.includes('button:entrar'));
    assert.ok(kept.inside[0].features.includes('link:alunos'));
    assert.ok(!JSON.stringify(kept).includes('segredo') && !JSON.stringify(kept).includes('escola.test'), 'nothing typed is kept');
    await close(server, id);
    await noBrowser(server, 'nothing is left running after closing');
    assert.equal(fs.existsSync(temp), false, 'the temporary folder goes away with the opening');

    const again = await ready(server, (await open(server, system)).id);
    assert.deepEqual([again.verdict, again.note], ['inside', null]);
    // Outra página de dentro continua sendo "dentro": o primeiro link do menu leva à lista de alunos.
    view.key('Tab');
    view.key('Enter');
    await address(server, (url) => url.endsWith('/senha/alunos'), 'another page of the system');
    const starts = sites.hits.filter((hit) => hit === 'GET /senha/login').length;
    assert.equal((await post(server, again.id, 'signed-in')).note.code, 'already_in');
    assert.equal(sites.hits.filter((hit) => hit === 'GET /senha/login').length, starts);
    await close(server, again.id);
    assert.equal((await server.system('Escola')).state, 'connected');

    sites.forget('senha');
    const fallen = await ready(server, (await open(server, system)).id);
    assert.deepEqual([fallen.verdict, fallen.note.code], ['outside', 'login_lost']);
    assert.equal((await server.system('Escola')).state, 'login');
    signIn(view, 'outra@escola.test');
    const back = await server.opening((o) => o && o.note && o.note.code === 'back_in', 20000, 'the new login to be noticed');
    assert.equal(back.verdict, 'inside');
    assert.equal((await server.system('Escola')).state, 'connected');
    await close(server, fallen.id);
  } finally {
    view.close();
    await server.stop();
  }
});

test('a login kept only in a session cookie survives closing the browser', async () => {
  sites.reset();
  const server = await boot();
  const view = await watch(server);
  try {
    const system = await server.add({ name: 'Sessão', url: sites.url('/sessao/') });
    const id = (await open(server, system)).id;
    await ready(server, id);
    signIn(view, 'sessao@escola.test');
    await address(server, (url) => url.endsWith('/sessao/'), 'the panel');
    await close(server, id);
    const file = path.join(server.data, 'profiles', `${system.id}.cookies.json`);
    // No Windows quem fecha o arquivo para as outras contas é a pasta da conta.
    if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o077, 0, 'the cookie file is private');
    assert.ok(JSON.parse(fs.readFileSync(file, 'utf8')).cookies.some((c) => c.name === 'sessao'));
    const again = await ready(server, (await open(server, system)).id);
    assert.match(again.url, /\/sessao\/$/, 'the site did not ask for the login again');
    await close(server, again.id);
  } finally {
    view.close();
    await server.stop();
  }
});

test('a site that asks for the login at every opening is recognized as such', async () => {
  sites.reset();
  const server = await boot();
  const view = await watch(server);
  try {
    const system = await server.add({ name: 'Clínica', url: sites.url('/toda-vez/') });
    const id = (await open(server, system)).id;
    await ready(server, id);
    signIn(view, 'recepcao');
    await sleep(600);
    const tested = await post(server, id, 'signed-in');
    assert.equal(tested.note.code, 'asked_again');
    const noted = await post(server, id, 'confirm', { inside: false, always: true });
    assert.equal(noted.note.code, 'asks_always');
    signIn(view, 'recepcao');
    await sleep(600);
    const kept = await post(server, id, 'signed-in');
    assert.equal(kept.note.code, 'saved_asks');
    const saved = await server.system('Clínica');
    assert.deepEqual([saved.state, saved.asks], ['connected', true]);
    await close(server, id);
    const next = await ready(server, (await open(server, system)).id);
    assert.equal(next.verdict, 'outside');
    await close(server, next.id);
  } finally {
    view.close();
    await server.stop();
  }
});

test('QR and code by e-mail: nothing to type or to save, and the login is still recognized', async () => {
  sites.reset();
  const server = await boot();
  const view = await watch(server);
  try {
    const qr = await server.add({ name: 'Mensagens', url: sites.url('/qr/'), types: 'mensageria' });
    let id = (await open(server, qr)).id;
    const shown = await ready(server, id);
    assert.equal(shown.note.code, 'sign_in');
    const loads = () => sites.hits.filter((hit) => hit === 'GET /qr/').length;
    const before = loads();
    sites.scan(); // o celular leu o QR
    await until(() => loads() > before, 10000, 'the page to enter after the scan');
    await sleep(500);
    assert.equal((await post(server, id, 'signed-in')).note.code, 'confirm');
    await post(server, id, 'confirm', { inside: true });
    await close(server, id);
    // O endereço de dentro e de fora é o mesmo: a diferença está na tela.
    const inside = await ready(server, (await open(server, qr)).id);
    assert.equal(inside.verdict, 'inside');
    await close(server, inside.id);
    sites.forget('qr');
    const outside = await ready(server, (await open(server, qr)).id);
    assert.deepEqual([outside.verdict, outside.note.code], ['outside', 'login_lost']);
    await close(server, outside.id);

    const code = await server.add({ name: 'Pedidos', url: sites.url('/codigo/') });
    id = (await open(server, code)).id;
    await ready(server, id);
    view.type('compras@loja.test');
    view.key('Enter');
    await address(server, (url) => url.endsWith('/codigo/confirmar'), 'the code screen');
    await sleep(400);
    view.type('123456');
    view.key('Enter');
    await address(server, (url) => url.endsWith('/codigo/app'), 'the system after the code');
    assert.equal((await post(server, id, 'signed-in')).note.code, 'confirm');
    await post(server, id, 'confirm', { inside: true });
    await close(server, id);
    const back = await ready(server, (await open(server, code)).id);
    assert.equal(back.verdict, 'inside');
    await close(server, back.id);
  } finally {
    view.close();
    await server.stop();
  }
});

test('a site that looks the same inside and outside, and one that builds its screen slowly', async () => {
  sites.reset();
  const server = await boot();
  const view = await watch(server);
  try {
    const same = await server.add({ name: 'Portal', url: sites.url('/igual/') });
    let id = (await open(server, same)).id;
    await ready(server, id);
    assert.equal((await post(server, id, 'signed-in')).note.code, 'confirm');
    await post(server, id, 'confirm', { inside: true });
    await close(server, id);
    const doubt = await ready(server, (await open(server, same)).id);
    assert.deepEqual([doubt.verdict, doubt.note], ['unsure', null]);
    await close(server, doubt.id);

    // A tela de "carregando" não é guardada como tela de login.
    const slow = await server.add({ name: 'Lento', url: sites.url('/lento/') });
    id = (await open(server, slow)).id;
    await ready(server, id);
    signIn(view, '2026001');
    await sleep(500);
    assert.equal((await post(server, id, 'signed-in')).note.code, 'confirm');
    await post(server, id, 'confirm', { inside: true });
    const kept = screens(server, slow.id);
    assert.ok(kept.outside[0].features.includes('button:prosseguir'), JSON.stringify(kept.outside));
    assert.ok(kept.inside[0].features.includes('button:novo recado'), JSON.stringify(kept.inside));
    await close(server, id);
    sites.forget('lento');
    const fallen = await ready(server, (await open(server, slow)).id);
    assert.equal(fallen.verdict, 'outside');
    await close(server, fallen.id);
  } finally {
    view.close();
    await server.stop();
  }
});

test('keyboard, mouse, scrolling, copy and the site dialogs through the shared screen', async () => {
  sites.reset();
  const server = await boot();
  const view = await watch(server);
  const other = await watch(server);
  try {
    const system = await server.add({ name: 'Eco', url: sites.url('/eco/') });
    const id = (await open(server, system)).id;
    await ready(server, id);
    const last = (key) => sites.eco(key).at(-1);
    const value = (expected, what) =>
      until(() => last('value') === expected, 10000, what).catch((error) => {
        throw new Error(`${error.message}; the site saw ${JSON.stringify(sites.eco('value').slice(-8))}`);
      });

    view.type('ação é útil');
    await value('ação é útil', 'text with accents');
    other.send({ t: 'x', back: 4, text: 'boa 👍' });
    await value('ação é boa 👍', 'correction typed by the second viewer');
    view.key('Home');
    await until(() => sites.eco('key').includes('Home'), 5000, 'a named key');
    // Atalho: Ctrl+A seleciona tudo e o texto novo substitui.
    view.send({ t: 'k', a: 'down', key: 'Control' });
    view.key('a', 'KeyA');
    view.send({ t: 'k', a: 'up', key: 'Control' });
    view.type('novo');
    await value('novo', 'select all and replace');
    // Uma tecla que ficou presa é solta quando a página perde o foco.
    view.send({ t: 'k', a: 'down', key: 'Control' });
    view.send({ t: 'release' });
    view.key('a', 'KeyA');
    await value('novoa', 'the modifier was released');
    // Recortar: o texto vem para cá e sai do campo, sem um "x" no lugar.
    const cut = () => view.seen.messages.filter((m) => m.t === 'clip' && m.text === 'novoa').length;
    view.send({ t: 'k', a: 'down', key: 'Control' });
    view.key('a', 'KeyA');
    view.key('x', 'KeyX');
    view.send({ t: 'k', a: 'up', key: 'Control' });
    await until(() => cut() === 1, 5000, 'the cut text');
    await value('', 'the field emptied by the cut');
    // Depois do recorte o Ctrl não fica preso: a tecla seguinte entra como letra.
    view.key('n', 'KeyN');
    await value('n', 'a plain letter after the cut');
    view.type('ovoa');
    await value('novoa', 'the text typed again');
    // O Ctrl que continua apertado vale para o atalho seguinte.
    view.send({ t: 'k', a: 'down', key: 'Control' });
    view.key('a', 'KeyA');
    view.key('x', 'KeyX');
    await until(() => cut() === 2, 5000, 'the text cut with the modifier held');
    await value('', 'the field emptied again');
    view.key('z', 'KeyZ');
    view.send({ t: 'k', a: 'up', key: 'Control' });
    await value('novoa', 'the cut undone with the same modifier');

    view.send({ t: 'w', x: 600, y: 500, dx: 0, dy: 700 });
    await until(() => last('scrollY') >= 600, 10000, 'scrolling down');
    view.send({ t: 'w', x: 600, y: 500, dx: 0, dy: -9000 });
    await until(() => last('scrollY') === 0, 10000, 'scrolling back to the top');

    view.send({ t: 'm', x: 520, y: 198 });
    await until(() => view.seen.messages.some((m) => m.t === 'cursor' && m.value === 'pointer'), 5000, 'the hand over a link');
    assert.ok(other.seen.messages.some((m) => m.t === 'cursor'), 'every viewer learns the cursor');

    view.click(150, 250);
    view.click(150, 250);
    await until(() => sites.eco('double').includes('copiar'), 5000, 'a double click');
    view.seen.messages.splice(0);
    view.send({ t: 'k', a: 'down', key: 'Control' });
    view.key('c', 'KeyC');
    view.send({ t: 'k', a: 'up', key: 'Control' });
    await until(() => view.seen.messages.some((m) => m.t === 'clip' && /\S/.test(m.text)), 5000, 'the selected word');
    for (const t of ['d', 'u']) view.send({ t, x: 150, y: 250, b: 2 });
    await until(() => sites.eco('menu').includes('copiar'), 5000, 'the right button');

    view.click(100, 200);
    const alert = await server.opening((o) => o && o.dialog, 10000, 'the site alert');
    assert.deepEqual([alert.dialog.kind, alert.dialog.message], ['alert', 'Olá, novoa']);
    ok(await server.web('POST', `/api/openings/${id}/act`, { cmd: 'dialog', args: { id: alert.dialog.id, accept: true } }));
    await until(() => sites.eco('alert').length === 1, 5000, 'the alert to be answered');
    view.click(350, 200);
    const question = await server.opening((o) => o && o.dialog && o.dialog.kind === 'confirm', 10000, 'the site question');
    ok(await server.web('POST', `/api/openings/${id}/act`, { cmd: 'dialog', args: { id: question.dialog.id, accept: false } }));
    await until(() => last('confirm') === false, 5000, 'the answer "cancel"');
    assert.equal((await server.state()).opening.dialog, null);

    // O navegador só recebe ordens da One Door: não há porta de controle aberta para os outros programas da máquina.
    if (process.platform === 'linux') {
      const main = browsersAlive(server).find((line) => line.split(' ')[2] === 'main').split(' ')[0];
      const command = fs.readFileSync(`/proc/${main}/cmdline`, 'utf8');
      assert.deepEqual([/--remote-debugging-pipe/.test(command), /--remote-debugging-port|--no-sandbox/.test(command)], [true, false]);
    }
    await close(server, id);
  } finally {
    view.close();
    other.close();
    await server.stop();
  }
});

test('whoever arrives later sees the screen as it is now, even on a page that stands still', async () => {
  sites.reset();
  const server = await boot();
  try {
    const system = await server.add({ name: 'Lento', url: sites.url('/lento/') });
    const early = await watch(server);
    const id = (await open(server, system)).id;
    // Quem viu só o começo ("Carregando…") sai antes de a página terminar de montar.
    await until(() => early.seen.frames > 0, 15000, 'a frame of the page still loading');
    const old = early.seen.lastFrame;
    early.watch(false);
    await ready(server, id);
    await sleep(500);
    assert.equal((await server.state()).watching, 0);
    // Agora ninguém está vendo e a página está parada. Quem chega recebe a tela atual, não a antiga.
    const late = await watch(server);
    await until(() => late.seen.frames > 0, 8000, 'the current screen for who arrives later');
    assert.ok(!late.seen.lastFrame.equals(old), 'the picture is the current one');
    assert.deepEqual(jpegSize(late.seen.lastFrame), { width: 1366, height: 768 });
    // Quem já estava vendo e ficou sem imagem pede de novo e recebe.
    const frames = late.seen.frames;
    late.watch();
    await until(() => late.seen.frames > frames, 8000, 'a frame on request');
    early.close();
    late.close();
    await close(server, id);
  } finally {
    await server.stop();
  }
});

test('tabs opened by the site, navigation buttons, downloads and file requests', async () => {
  sites.reset();
  const server = await boot();
  const view = await watch(server);
  try {
    const system = await server.add({ name: 'Abas', url: sites.url('/abas/') });
    const id = (await open(server, system)).id;
    await ready(server, id);
    const act = async (cmd, args) => ok(await server.web('POST', `/api/openings/${id}/act`, { cmd, args }));
    view.click(100, 155);
    const two = await server.opening((o) => o && o.tabs.length === 2 && o.url.endsWith('/abas/segunda'), 15000, 'the new tab');
    assert.deepEqual(two.tabs.map((t) => t.active), [false, true]);
    await server.opening((o) => o && o.tabs[1] && o.tabs[1].title === 'Relatório', 10000, 'the title of the new tab');
    // A tela acompanha a aba em uso: o que se digita nela aparece nos quadros.
    await sleep(600);
    const frames = view.seen.frames;
    view.type('filtro digitado na aba nova');
    await until(() => view.seen.frames > frames, 10000, 'frames from the new tab');
    await act('tab', { index: 0 });
    await server.opening((o) => o && o.url.endsWith('/abas/') && o.tabs[0].active, 10000, 'back to the first tab');
    await act('tab', { index: 1 });
    await server.opening((o) => o && o.tabs[1] && o.tabs[1].active, 10000, 'second tab again');
    await sleep(300);
    view.click(100, 160); // o botão do site chama window.close()
    await server.opening((o) => o && o.tabs.length === 1 && o.url.endsWith('/abas/'), 15000, 'the tab closed by the site');
    view.click(100, 155);
    await server.opening((o) => o && o.tabs.length === 2, 15000, 'a second tab again');
    await act('tab', { index: 1, close: true });
    await server.opening((o) => o && o.tabs.length === 1, 15000, 'the tab closed by the person');

    // Voltar, recarregar e página inicial.
    const hits = (what) => sites.hits.filter((hit) => hit === what).length;
    view.type('x');
    await act('nav', { action: 'reload' });
    await until(() => hits('GET /abas/') >= 2, 10000, 'reload');
    const arquivos = await server.add({ name: 'Arquivos', url: sites.url('/arquivos/') });
    await close(server, id);

    const second = (await open(server, arquivos)).id;
    await ready(server, second);
    view.click(100, 155);
    await until(() => view.seen.messages.some((m) => m.t === 'notice' && m.code === 'download_started' && m.detail === 'planilha.csv'), 10000, 'download notice');
    view.click(100, 220);
    await until(() => view.seen.messages.some((m) => m.t === 'notice' && m.code === 'file_asked'), 10000, 'file notice');
    ok(await server.web('POST', `/api/openings/${second}/act`, { cmd: 'nav', args: { action: 'home' } }));
    await until(() => hits('GET /arquivos/') >= 2, 10000, 'home');
    ok(await server.web('POST', `/api/openings/${second}/act`, { cmd: 'nav', args: { action: 'back' } }));
    await close(server, second);

    // Página grande não trava a abertura.
    const big = await server.add({ name: 'Grande', url: sites.url('/grande/') });
    const started = Date.now();
    const third = await ready(server, (await open(server, big)).id);
    assert.ok(Date.now() - started < 40000);
    assert.equal(third.note.code, 'sign_in');
    // A leitura de uma página assim vem cortada, e dá para pedir só um pedaço. A imagem inteira para em 12 mil pontos.
    const reading = async (args) => ok(await server.api('POST', `/api/openings/${third.id}/act`, { cmd: 'snapshot', args })).result;
    const cut = await reading({});
    assert.deepEqual([cut.truncated, cut.lines > 30000, cut.shown < 2000, cut.snapshot.length <= 40000], [true, true, true, true]);
    const one = await reading({ find: 'Aluno 3999' });
    assert.deepEqual([one.truncated, one.lines < 10, /Aluno 3999/.test(one.snapshot)], [false, true, true]);
    const picture = await server.raw('local', 'GET', `/api/openings/${third.id}/screenshot?full=1`);
    const size = pngSize(picture.data);
    assert.deepEqual([picture.status, picture.headers['x-onedoor-truncated'], size.height, size.width > 1300], [200, '1', 12000, true]);
    await close(server, third.id);
  } finally {
    view.close();
    await server.stop();
  }
});

test('an address that does not answer tells why, and is read again after a reload', async () => {
  sites.reset();
  const server = await boot();
  try {
    // Endereço que não existe: a pessoa vê o motivo e nada é guardado como tela de login.
    const missing = await server.add({ name: 'Sem site', url: 'http://127.0.0.1:9/' });
    const shown = await ready(server, (await open(server, missing)).id);
    assert.equal(shown.note.code, 'load_failed');
    assert.match(shown.note.detail, /^ERR_/);
    await close(server, shown.id);
    // Site que falha na primeira carga: depois de recarregar, o aviso sai e a tela de login é reconhecida.
    const shaky = await server.add({ name: 'Instável', url: sites.url('/instavel/') });
    const failed = await ready(server, (await open(server, shaky)).id);
    assert.equal(failed.note.code, 'load_failed');
    sites.heal();
    ok(await server.web('POST', `/api/openings/${failed.id}/act`, { cmd: 'nav', args: { action: 'reload' } }));
    const loaded = await server.opening((o) => o && o.note && o.note.code === 'sign_in', 30000, 'the reading after the reload');
    assert.equal(loaded.verdict, 'unsure');
    await close(server, failed.id);
    await noBrowser(server);
  } finally {
    await server.stop();
  }
});

// No Windows e no macOS o navegador lê o proxy da configuração do sistema, que um teste não muda.
test('the browser follows the proxy of this machine', { skip: process.platform !== 'linux' }, async () => {
  const proxy = await startProxy(sites.port);
  sites.reset();
  const server = await boot({ http_proxy: proxy.url, no_proxy: '' });
  try {
    const near = await server.add({ name: 'Nesta máquina', url: sites.url('/igual/') });
    await close(server, (await ready(server, (await open(server, near)).id)).id);
    assert.deepEqual(proxy.seen, [], 'what is on this machine needs no proxy');
    const far = await server.add({ name: 'Fora dela', url: 'http://escola.test/eco/' });
    await close(server, (await ready(server, (await open(server, far)).id)).id);
    assert.ok(proxy.seen.includes('http://escola.test/eco/'), JSON.stringify(proxy.seen));
    // Sem o proxy, o site não é procurado por outro caminho.
    await proxy.close();
    const alone = await ready(server, (await open(server, far)).id);
    assert.deepEqual([alone.note.code, alone.note.detail], ['load_failed', 'ERR_PROXY_CONNECTION_FAILED']);
    await close(server, alone.id);
  } finally {
    await server.stop();
  }
});

// A saída vai para o navegador na linha de comando, e vale nos três sistemas.
test('a system goes out only by the exit chosen for it, and the others go on as before', async () => {
  const machine = await startProxy(sites.port);
  const vpn = await startProxy(sites.port);
  const socks = await startSocks(sites.port);
  sites.reset();
  const server = await boot({ http_proxy: machine.url, no_proxy: '' });
  const hosts = (seen) => [...new Set(seen.map((asked) => new URL(asked).host))];
  try {
    ok(await server.web('POST', '/api/exits', { name: 'VPN', url: vpn.url }));
    ok(await server.web('POST', '/api/exits', { name: 'SSH', url: socks.url }));
    // Só a saída conhece este nome. Ela vale mais que o proxy da máquina, e por ela passa o site e mais nada.
    const far = await server.add({ name: 'Fora daqui', url: 'http://escola.test/eco/', exit: 'VPN' });
    const first = await ready(server, (await open(server, far)).id);
    assert.deepEqual([first.exit, first.note.code], ['VPN', 'sign_in']);
    await close(server, first.id);
    assert.deepEqual([hosts(vpn.seen), machine.seen, socks.seen], [['escola.test'], [], []]);
    ok(await server.web('POST', `/api/systems/${far.id}`, { exit: 'SSH' }));
    const second = await ready(server, (await open(server, far)).id);
    assert.deepEqual([second.exit, second.note.code], ['SSH', 'sign_in']);
    await close(server, second.id);
    assert.deepEqual([[...new Set(socks.seen)], machine.seen], [['escola.test:80'], []]);

    // Um endereço desta máquina também vai por ela, e é o que mostra que não há outro caminho: sem ela, ninguém bate à porta.
    vpn.seen.length = 0;
    const near = await server.add({ name: 'Nesta máquina', url: sites.url('/igual/'), exit: 'VPN' });
    const { id } = await ready(server, (await open(server, near)).id);
    assert.deepEqual(hosts(vpn.seen), [`127.0.0.1:${sites.port}`]);
    await vpn.close();
    sites.hits.length = 0;
    const reload = await server.api('POST', `/api/openings/${id}/act`, { cmd: 'goto', args: { action: 'reload' } });
    assert.deepEqual([reload.body.error, reload.body.detail], ['load_failed', 'ERR_PROXY_CONNECTION_FAILED']);
    await close(server, id);
    const { id: refused } = await open(server, near);
    await closed(server);
    assert.equal(ok(await server.api('GET', `/api/openings/${refused}`)).opening.result, 'exit_down');
    assert.deepEqual(sites.hits, []);

    // Quem não escolheu saída segue pelo caminho da máquina, e não sente falta de nenhuma.
    const free = await server.add({ name: 'Livre', url: sites.url('/igual/') });
    await close(server, (await ready(server, (await open(server, free)).id)).id);
    assert.ok(sites.hits.includes('GET /igual/'), JSON.stringify(sites.hits));
    await noBrowser(server);
  } finally {
    await server.stop();
    for (const proxy of [machine, vpn, socks]) await proxy.close();
  }
});

// Uma chamada de voz ou de vídeo procura o caminho mais curto até o outro lado, por fora do proxy, e assim contaria o endereço
// verdadeiro da máquina. O Chromium ignora em silêncio uma opção que não conhece: se ela mudar de nome, é aqui que se descobre.
const HERE = Object.values(os.networkInterfaces()).flat().find((card) => card.family === 'IPv4' && !card.internal)?.address;
test('a call made by the site does not go around the exit', { skip: (process.platform !== 'linux' || !HERE) && 'needs a Linux machine with a network card' }, async () => {
  const vpn = await startProxy(sites.port);
  let packets = 0;
  const outside = dgram.createSocket('udp4').on('message', () => packets++);
  await new Promise((resolve) => outside.bind(0, HERE, resolve));
  sites.reset();
  const server = await boot();
  const code = `async () => {
    const call = new RTCPeerConnection({ iceServers: [{ urls: 'stun:${HERE}:${outside.address().port}' }] });
    call.createDataChannel('x');
    await call.setLocalDescription(await call.createOffer());
    await new Promise((done) => setTimeout(done, 2000));
    call.close();
  }`;
  const sent = async (system) => {
    packets = 0;
    const { id } = await ready(server, (await open(server, system)).id);
    ok(await server.api('POST', `/api/openings/${id}/act`, { cmd: 'eval', args: { code } }));
    await close(server, id);
    return packets;
  };
  try {
    ok(await server.web('POST', '/api/exits', { name: 'VPN', url: vpn.url }));
    const system = await server.add({ name: 'Chamada', url: sites.url('/igual/') });
    assert.ok((await sent(system)) > 0, 'without an exit, the call looks for the way by itself');
    ok(await server.web('POST', `/api/systems/${system.id}`, { exit: 'VPN' }));
    assert.equal(await sent(system), 0);
  } finally {
    await server.stop();
    await vpn.close();
    outside.close();
  }
});

// O Chromium confere na internet se uma senha digitada já vazou e, se vazou, abre uma janela que ninguém vê e que trava a aba.
test('the browser looks for nobody but the site, not even after a password is typed', { skip: process.platform !== 'linux' }, async () => {
  const proxy = await startProxy(sites.port);
  sites.reset();
  const server = await boot({ http_proxy: proxy.url, https_proxy: proxy.url, no_proxy: '' });
  const view = await watch(server);
  try {
    const system = await server.add({ name: 'Fora dela', url: 'http://escola.test/senha/' });
    const { id } = await ready(server, (await open(server, system)).id);
    signIn(view, 'ana@escola.test', 'password');
    await address(server, (url) => url.endsWith('/senha/'), 'the panel');
    await sleep(6000);
    assert.deepEqual([...new Set(proxy.seen.map((asked) => (asked.startsWith('http://escola.test/') ? 'escola.test' : asked)))], ['escola.test']);
    await close(server, id);
  } finally {
    view.close();
    await server.stop();
    await proxy.close();
  }
});

test('the browser introduces itself as a regular one, the same way everywhere', async () => {
  sites.reset();
  const server = await boot();
  try {
    const system = await server.add({ name: 'Quem é', url: sites.url('/quem/') });
    const { id } = await ready(server, (await open(server, system)).id);
    await until(() => sites.quem('worker').length && sites.quem('service').length, 15000, 'the worker and the service of the site');
    const [page, worker, service] = ['page', 'worker', 'service'].map((who) => sites.quem(who)[0]);
    assert.match(page[0], /^Mozilla\/5\.0 \([^)]+\) AppleWebKit\/537\.36 \(KHTML, like Gecko\) Chrome\/\d+\.0\.0\.0 Safari\/537\.36$/);
    assert.match(page[1], /"brand":"Chromium"/);
    assert.equal(page[2], 'pt-BR');
    assert.deepEqual([worker, service], [page, page]);
    // Os detalhes contam a mesma história: a versão completa, o sistema e nada de automação.
    const [details] = sites.quem('details');
    const major = page[0].match(/Chrome\/(\d+)/)[1];
    assert.match(details.fullVersionList.find(({ brand }) => brand === 'Chromium').version, new RegExp(`^${major}(\\.\\d+){3}$`));
    assert.equal(details.platform, { linux: 'Linux', darwin: 'macOS', win32: 'Windows' }[process.platform]);
    assert.match(details.platformVersion, process.platform === 'linux' ? /^$/ : /^\d+\.\d+\.\d+$/);
    assert.deepEqual([details.bitness, sites.quem('robot')[0]], ['64', false]);
    assert.equal(sites.quem('zone')[0], Intl.DateTimeFormat().resolvedOptions().timeZone);
    // Os pedidos também. O do serviço do site é o único que o navegador faz sem dizer as marcas.
    const agents = new Set(sites.quem('agent'));
    assert.deepEqual([...agents], [page[0]]);
    for (const brands of sites.quem('brands').filter(Boolean)) assert.match(brands, new RegExp(`"Chromium";v="${major}"`));
    assert.doesNotMatch(JSON.stringify([...sites.quem('brands'), ...agents, page, details]), /headless/i);
    await close(server, id);
  } finally {
    await server.stop();
  }
});

test('a machine too slow to prepare the hidden tab still opens the site, in a tab of its own', async () => {
  sites.reset();
  const server = await boot({ ONEDOOR_DRIVER: path.join(__dirname, 'slow.js') });
  try {
    const system = await server.add({ name: 'Eco', url: sites.url('/eco/') });
    const { id, tabs } = await ready(server, (await open(server, system)).id);
    assert.deepEqual(tabs.map((tab) => [tab.url, tab.active]), [[sites.url('/eco/'), true]]);
    await close(server, id);
  } finally {
    await server.stop();
  }
});

test('a machine too slow to close the browser at once keeps the login made just before', async () => {
  sites.reset();
  const server = await boot({ ONEDOOR_DRIVER: path.join(__dirname, 'slow.js'), FAKE_SLOW: 'close' });
  const view = await watch(server);
  try {
    const system = await server.add({ name: 'Escola', url: sites.url('/senha/') });
    const { id } = await ready(server, (await open(server, system)).id);
    signIn(view, 'ana@escola.test');
    await address(server, (url) => url.endsWith('/senha/'), 'the panel after signing in');
    await close(server, id);
    await noBrowser(server);
    assert.doesNotMatch(server.logs(), /could not erase/);
    const again = await ready(server, (await open(server, system)).id);
    assert.equal(again.url, sites.url('/senha/'), 'the site does not ask for the login again');
    await close(server, again.id);
  } finally {
    await server.stop();
  }
});

test('the record of a crash, with a piece of the memory, goes away with the opening', { skip: process.platform !== 'linux' && 'crashes a page the Linux way' }, async () => {
  sites.reset();
  const config = fs.mkdtempSync(path.join(os.tmpdir(), 'od-config-'));
  const server = await boot({ XDG_CONFIG_HOME: config });
  try {
    const system = await server.add({ name: 'Eco', url: sites.url('/eco/') });
    const { id } = await ready(server, (await open(server, system)).id);
    for (const line of browsersAlive(server)) if (line.split(' ')[2] === 'renderer') process.kill(Number(line.split(' ')[0]), 'SIGSEGV');
    const temp = path.join(server.data, 'tmp', `open-${id}`);
    await until(() => fs.readdirSync(temp, { recursive: true }).some((name) => name.endsWith('.dmp')), 10000, 'the record of the crash');
    await close(server, id);
    assert.deepEqual(fs.readdirSync(path.join(server.data, 'tmp')), []);
    const kept = [config, server.data].flatMap((dir) => fs.readdirSync(dir, { recursive: true }).filter((name) => /\.dmp$|crash/i.test(name)));
    assert.deepEqual(kept, [], 'nothing about the crash is left in the account or in the data');
  } finally {
    await server.stop();
    fs.rmSync(config, { recursive: true, force: true });
  }
});

test('two people press at the same time, and the site gets the click of each one', async () => {
  sites.reset();
  const server = await boot();
  const [one, two] = [await watch(server), await watch(server)];
  const downs = (count) => until(() => sites.eco('down').length === count, 10000, `press number ${count}`);
  const clicks = (list) => until(() => JSON.stringify(sites.eco('click')) === JSON.stringify(list), 10000, `the clicks ${list}, and not ${sites.eco('click')}`);
  try {
    const system = await server.add({ name: 'Eco', url: sites.url('/eco/') });
    const { id } = await ready(server, (await open(server, system)).id);
    // Uma segura o botão sobre um link, com a mão tremendo. A outra passa por cima dele e clica em outro lugar.
    one.send({ t: 'm', x: 500, y: 200 });
    one.send({ t: 'd', x: 500, y: 200, b: 0 });
    await downs(1);
    one.send({ t: 'm', x: 502, y: 201 });
    two.click(100, 135);
    await downs(2);
    await clicks(['link', 'nome']);
    // Quem já foi solta pela outra não solta de novo, e o clique seguinte dela vale.
    one.send({ t: 'u', x: 502, y: 201, b: 0 });
    one.click(520, 200);
    await downs(3);
    await clicks(['link', 'nome', 'link']);
    assert.equal(sites.eco('up').length, 3);
    // Quem arrasta o link pela tela também não segura a outra.
    one.send({ t: 'm', x: 600, y: 200 });
    one.send({ t: 'd', x: 600, y: 200, b: 0 });
    for (let x = 610; x <= 700; x += 15) one.send({ t: 'm', x, y: 260 });
    await downs(4);
    two.click(100, 135);
    await downs(5);
    // Quem sai da página com o botão apertado não o deixa preso.
    one.send({ t: 'd', x: 100, y: 247, b: 0 });
    await downs(6);
    one.close();
    await until(async () => (await server.state()).watching === 1, 5000, 'the first person to leave');
    two.click(500, 200);
    await downs(7);
    await until(() => sites.eco('click').at(-1) === 'link', 5000, 'the click of who stayed');
    assert.equal(sites.eco('double').length, 0, 'the clicks of two people are never a double click');
    await close(server, id);
  } finally {
    one.close();
    two.close();
    await server.stop();
  }
});

// O site das janelas, aberto na tela compartilhada. "alive" confere que a página ainda responde a um clique.
async function desk(server) {
  const system = await server.add({ name: 'Secretaria', url: sites.url('/janelas/').replace('127.0.0.1', 'localhost') });
  const id = (await open(server, system)).id;
  await ready(server, id);
  const view = await watch(server);
  const reports = (key) => sites.janelas(key);
  let presses = 0;
  return {
    id,
    view,
    reports,
    last: (key, value, what) =>
      until(() => reports(key).at(-1) === value, 10000, what).catch((error) => {
        throw new Error(`${error.message}; the site saw ${JSON.stringify(reports(key).slice(-6))}`);
      }),
    notice: (code, detail) =>
      until(() => view.seen.messages.find((m) => m.t === 'notice' && m.code === code && (detail === undefined || m.detail === detail)), 15000, `the notice ${code} ${detail || ''}`),
    async alive(what) {
      view.click(800, 255);
      presses++;
      await until(() => reports('livre').at(-1) === presses, 8000, `the page to answer after ${what}`);
    },
    chord(key, code) {
      view.send({ t: 'k', a: 'down', key: 'Control', code: 'ControlLeft' });
      view.key(key, code);
      view.send({ t: 'k', a: 'up', key: 'Control', code: 'ControlLeft' });
    },
  };
}

test('lists, dates, pasted and copied text and links of applications work on the shared screen', async () => {
  sites.reset();
  const server = await boot();
  let view;
  try {
    const on = await desk(server);
    ({ view } = on);
    // Lista de opções: a lista abre na página e a opção é escolhida no lugar em que aparece.
    view.click(100, 95);
    await sleep(500);
    view.click(100, 170);
    await on.last('cidade', 'Cidade 3', 'the option clicked in the list');
    assert.equal(sites.reports.find((r) => r.cidade).trusted, true, 'for the site it is a choice of the person');
    // Pela digitação, com acento ou sem, e com espaço no meio.
    for (const [typed, found] of [['são pe', 'São Pedro'], ['SAO PA', 'São Paulo'], ['cidade 41', 'Cidade 41']]) {
      view.click(100, 95);
      await sleep(400);
      view.type(typed);
      await sleep(200);
      view.key('Enter', 'Enter');
      await on.last('cidade', found, `the option found by typing ${typed}`);
    }
    // Pelo teclado, sem o mouse. Fechar sem escolher não muda nada.
    view.key(' ', 'Space');
    await sleep(400);
    view.key('ArrowDown', 'ArrowDown');
    view.key('Enter', 'Enter');
    await on.last('cidade', 'Cidade 42', 'the next option by the keyboard');
    view.click(100, 95);
    await sleep(400);
    view.key('Escape', 'Escape');
    await on.alive('a list closed without a choice');
    assert.equal(on.reports('cidade').at(-1), 'Cidade 42');
    // Uma lista com a aparência que o site deu.
    view.click(100, 135);
    await sleep(500);
    view.click(100, 190);
    await on.last('enfeitada', 'Tarde', 'the option of the list drawn by the site');

    // Data em dia, mês e ano, e um campo que se arruma a cada tecla.
    view.click(60, 175);
    view.type('05122026');
    await on.last('data', '2026-12-05', 'the date typed as day, month and year');
    view.click(100, 215);
    view.type('12345678900');
    await on.last('cpf', '123.456.789-00', 'the field that reacts to the keys');

    // Texto colado com duas linhas: uma mensagem só. No campo comum, ele entra como está.
    view.click(900, 100);
    view.send({ t: 'p', text: 'bom dia\r\nsegue o recado' });
    await on.last('colada', 'bom dia\nsegue o recado', 'the pasted text');
    assert.deepEqual(on.reports('enviada'), [], 'a line of the pasted text is not an Enter');
    view.key('Enter', 'Enter');
    await until(() => on.reports('enviada').length, 5000, 'the message');
    assert.deepEqual(on.reports('enviada'), ['bom dia\nsegue o recado']);
    assert.equal(sites.reports.find((r) => r.colada).real, true, 'for the site it is a paste of the person');
    view.click(900, 180);
    view.send({ t: 'p', text: 'primeira\nsegunda 👍' });
    await on.last('texto', 'primeira\nsegunda 👍', 'the text pasted in a common field');
    // Uma lista de dez mil linhas entra de uma vez.
    on.chord('a', 'KeyA');
    view.send({ t: 'p', text: 'linha\n'.repeat(10000) });
    await on.last('texto', 'linha\n'.repeat(10000), 'the long list');

    // O que o site copia por um botão vai só para quem clicou, e não atrapalha a colagem seguinte.
    const other = await watch(server);
    const copies = (who) => who.seen.messages.filter((m) => m.t === 'clip').map((m) => m.text);
    for (let time = 1; time <= 5; time++) {
      view.click(400, 95);
      if (time % 2) await until(() => copies(view).includes(`código ${time}\nsegunda linha`), 5000, 'the text copied by the site');
      view.click(900, 180);
      on.chord('a', 'KeyA');
      view.send({ t: 'p', text: `texto da pessoa ${time}` });
      await on.last('texto', `texto da pessoa ${time}`, 'the text of the person, and not the one of the site');
    }
    // Selecionar tudo e copiar em seguida, sem pausa. Copiar de novo o mesmo texto também o traz de novo.
    view.seen.messages.splice(0);
    for (const time of [1, 2]) {
      on.chord('a', 'KeyA');
      on.chord('c', 'KeyC');
      await until(() => copies(view).length === time, 5000, 'the text copied by the keyboard');
    }
    assert.deepEqual([copies(view), copies(other)], [['texto da pessoa 5', 'texto da pessoa 5'], []]);
    // Um texto maior que uma mensagem do sistema de janelas vem inteiro.
    ok(await server.web('POST', `/api/openings/${on.id}/act`, { cmd: 'eval', args: { code: '() => { texto.value = "é".repeat(200000); }' } }));
    view.seen.messages.splice(0);
    view.click(900, 180);
    on.chord('a', 'KeyA');
    on.chord('c', 'KeyC');
    await until(() => copies(view).length, 10000, 'the long text');
    assert.ok(copies(view)[0] === 'é'.repeat(200000), 'the long text came whole');
    other.close();

    // Endereço de aplicativo: a pessoa fica sabendo e a página continua onde estava.
    for (const [x, y, scheme] of [[100, 495, 'whatsapp'], [400, 495, 'whatsapp'], [100, 535, 'msteams']]) {
      view.seen.messages.splice(0);
      view.click(x, y);
      await on.notice('app_link', scheme);
      await on.alive(`the address of an application at ${x},${y}`);
    }
    view.click(400, 535);
    await sleep(500);
    await on.alive('the address of an application inside a frame');
    const still = (await server.state()).opening;
    assert.deepEqual([still.tabs.length, new URL(still.url).pathname], [1, '/janelas/']);

    // Campo obrigatório em branco: o motivo, em português, chega a quem olha.
    view.seen.messages.splice(0);
    view.click(100, 615);
    await on.notice('field_invalid', 'Nome do aluno: Preencha este campo.');
    view.type('Ana');
    view.click(100, 615);
    await on.last('ficha', 'Ana', 'the form after the field was filled');
    // Chave de acesso: o pedido fica sem resposta, e a página continua livre.
    view.click(100, 655);
    await on.last('chave', 'pedida', 'the request for the passkey');
    await on.alive('the request for a passkey');
    // O que o navegador só faria em uma janela dele não existe para o site.
    const code = `[...['PublicKeyCredential', 'IdentityCredential', 'PaymentRequest', 'EyeDropper', 'showOpenFilePicker', 'documentPictureInPicture'].filter((name) => name in window),
      ...['usb', 'serial', 'hid'].filter((name) => name in navigator), ...['getDisplayMedia'].filter((name) => name in navigator.mediaDevices)]`;
    assert.deepEqual(ok(await server.api('POST', `/api/openings/${on.id}/act`, { cmd: 'eval', args: { code } })).result.result, []);
    await close(server, on.id);

    // As preferências valem para a abertura seguinte também, com o perfil já criado.
    const again = (await open(server, await server.system('Secretaria'))).id;
    await ready(server, again);
    view.seen.messages.splice(0);
    view.click(100, 495);
    await on.notice('app_link', 'whatsapp');
    await close(server, again);
  } finally {
    if (view) view.close();
    await server.stop();
  }
});

test('what the site prints becomes a PDF among the files of the opening', async () => {
  sites.reset();
  const server = await boot();
  let view;
  try {
    const on = await desk(server);
    ({ view } = on);
    let seen = 0;
    // O arquivo seguinte da abertura, pronto. O endereço dos links fica legível dentro do PDF.
    async function next(name, what) {
      const entry = await until(async () => {
        const found = (await server.state()).opening.downloads[seen];
        return found && found.state !== 'running' ? found : null;
      }, 25000, what);
      seen++;
      assert.deepEqual([entry.name, entry.state], [name, 'done'], what);
      const file = await server.raw('web', 'GET', `/api/openings/${on.id}/downloads/${entry.id}`);
      assert.deepEqual([file.status, file.data.subarray(0, 5).toString()], [200, '%PDF-']);
      return file.data;
    }
    const papers = (data) => [...new Set(data.toString('latin1').match(/https:\/\/\w+\.test/g))].map((link) => link.slice(8, -5));

    // O recibo toma o lugar da página só durante a impressão. A figura dele vem com o login do site.
    view.click(100, 255);
    await on.notice('print_started', 'Recibo 12-2026.pdf');
    assert.deepEqual(papers(await next('Recibo 12-2026.pdf', 'the receipt')), ['recibo']);
    assert.ok(on.reports('logo').length && on.reports('logo').every(Boolean), JSON.stringify(on.reports('logo')));
    assert.deepEqual(on.reports('aviso'), ['beforeprint', 'afterprint'], 'the site hears each notice once');
    await on.alive('the receipt');
    // A página inteira, pelo site e pelo Ctrl+P.
    view.click(100, 295);
    assert.deepEqual(papers(await next('Secretaria.pdf', 'the whole page')), ['pagina']);
    // A mesma página, pedida de novo em seguida, não vira um segundo arquivo. Depois de mudar, vira.
    view.click(100, 295);
    await on.alive('the same print again');
    on.chord('p', 'KeyP');
    assert.deepEqual(papers(await next('Secretaria.pdf', 'the page by Ctrl+P')), ['pagina']);
    assert.equal(on.reports('aviso').length, 8);
    // Uma janela que o site escreve, imprime e fecha, e um quadro escondido.
    view.click(100, 335);
    assert.deepEqual(papers(await next('Outra janela.pdf', 'the window written by the site')), ['outra']);
    await server.opening((o) => o && o.tabs.length === 1, 10000, 'the window to close');
    view.click(100, 375);
    assert.deepEqual(papers(await next('Do quadro.pdf', 'the hidden frame')), ['quadro']);
    await on.alive('the prints');
    // Um PDF já é o arquivo: em um quadro mandado imprimir pelo site, ele chega igual ao original.
    view.click(100, 455);
    assert.ok((await next('boleto.pdf', 'the PDF inside a frame')).equals(BOLETO));
    await on.alive('the PDF inside a frame');

    // O leitor de PDF em outra aba: Ctrl+P, com o foco no leitor ou no papel, a impressora e o botão de baixar.
    view.click(100, 415);
    await server.opening((o) => o && o.tabs.length === 2 && o.url.endsWith('/boleto.pdf'), 15000, 'the PDF in another tab');
    await sleep(2000);
    for (const [what, ask] of [
      ['Ctrl+P', () => on.chord('p', 'KeyP')],
      ['the printer of the reader', () => view.click(1298, 28)],
      ['Ctrl+P after a click on the paper', () => (view.click(830, 300), on.chord('p', 'KeyP'))],
      ['the download button of the reader', () => view.click(1262, 28)],
    ]) {
      ask();
      assert.ok((await next('boleto.pdf', what)).equals(BOLETO), what);
    }
    // O texto de um PDF pode ser copiado: é o caso do código de um boleto.
    view.seen.messages.splice(0);
    view.click(830, 300);
    on.chord('a', 'KeyA');
    on.chord('c', 'KeyC');
    await until(() => view.seen.messages.some((m) => m.t === 'clip' && m.text.trim() === 'Boleto inventado'), 10000, 'the text of the PDF').catch((error) => {
      throw new Error(`${error.message}; got ${JSON.stringify(view.seen.messages.filter((m) => m.t === 'clip'))}`);
    });
    // Nenhuma aba de trabalho aparece para quem olha, e nada do que se pediu veio repetido.
    const now = (await server.state()).opening;
    assert.deepEqual([now.tabs.length, now.downloads.length], [2, seen]);
    await close(server, on.id);
    await noBrowser(server);

    // Uma IA: a impressão aparece na resposta do comando, e um PDF aberto diz por que a leitura veio vazia.
    const ai = await operate(server, await server.system('Secretaria'));
    await ai.ready();
    const page = await ai.snap();
    assert.deepEqual((await ai.act('click', { ref: ref(page, /button "Imprimir recibo"/) })).happened, [{ download: 1, name: 'Recibo 12-2026.pdf' }]);
    assert.deepEqual((await ai.act('click', { ref: ref(page, /link "Chamar no aplicativo"/) })).happened, [{ app: 'whatsapp' }]);
    assert.deepEqual((await ai.act('click', { ref: ref(page, /button "Copiar código"/) })).happened, [{ copied: 'código 1\nsegunda linha' }]);
    assert.deepEqual((await ai.act('click', { ref: ref(page, /button "Enviar ficha"/) })).happened, [{ field: 'Nome do aluno: Preencha este campo.' }]);
    assert.deepEqual((await ai.act('press', { key: 'Control+P' })).happened, [{ download: 2, name: 'Secretaria.pdf' }]);
    await ai.act('click', { ref: ref(page, /button "Abrir boleto"/) });
    const blank = await until(async () => ((await ai.act('snapshot')).pdf ? ai.act('read') : null), 10000, 'the reading of a PDF');
    assert.deepEqual([blank.text.trim(), blank.pdf, blank.url.endsWith('/boleto.pdf')], ['', true, true]);
    await ai.act('press', { key: 'Control+P' });
    const boleto = await until(async () => (await ai.seen()).downloads.find((d) => d.name === 'boleto.pdf' && d.state === 'done'), 10000, 'the PDF kept as a file');
    assert.ok((await server.raw('local', 'GET', `/api/openings/${ai.id}/downloads/${boleto.id}`)).data.equals(BOLETO));
    await ai.close();
  } finally {
    if (view) view.close();
    await server.stop();
  }
});

test('an AI reads the page by references and acts on them', async () => {
  sites.reset();
  const server = await boot();
  try {
    const system = await server.add({ name: 'Secretaria', url: sites.url('/operar/') });
    const ai = await operate(server, system);
    const first = await ai.ready();
    assert.deepEqual([first.actor, first.verdict], ['ai', 'unsure']);
    const last = (key) => sites.operar(key).at(-1);
    const told = (key, check = () => true, what = key) => until(() => (sites.operar(key).length && check(last(key)) ? last(key) : null), 10000, `the site to receive ${what}`);

    // A leitura traz cada campo e botão com uma referência, inclusive os do quadro dentro da página.
    const whole = await ai.act('snapshot');
    assert.deepEqual([whole.truncated, whole.shown, whole.url, whole.title, whole.tabs], [false, whole.lines, sites.url('/operar/'), 'Secretaria', 1]);
    const page = whole.snapshot;
    const at = {
      status: ref(page, /Nada salvo ainda/),
      nome: ref(page, /textbox "Nome do aluno"/),
      turma: ref(page, /combobox "Turma"/),
      bolsista: ref(page, /checkbox "Bolsista"/),
      obs: ref(page, /textbox "Observações"/),
      matricula: ref(page, /textbox "Matrícula"/),
      busca: ref(page, /textbox "Busca por tecla"/),
      salvar: ref(page, /button "Salvar"/),
      excluir: ref(page, /button "Excluir"/),
      mais: ref(page, /button "Carregar mais"/),
      detalhe: ref(page, /link "Ver detalhe"/),
      relatorio: ref(page, /link "Abrir relatório"/),
      boletim: ref(page, /link "Baixar boletim"/),
      documento: ref(page, /"Documento"/),
      comprovante: ref(page, /button "Escolher comprovante"/),
      lista: ref(page, /list "Turmas antigas"/),
      antiga: ref(page, /Turma de 1960/),
      quadro: ref(page, /textbox "Campo do quadro"/),
      enviar: ref(page, /button "Enviar do quadro"/),
      fim: ref(page, /Fim da página/),
    };
    assert.match(at.quadro, /^f\d+e\d+$/, 'an element inside a frame carries the frame in its reference');
    assert.match(page, /\[disabled\]/);

    // Leituras menores: um galho, só o primeiro nível, só o que contém um texto, e o corte por tamanho.
    const list = await ai.act('snapshot', { ref: at.lista });
    assert.deepEqual([list.lines, list.snapshot.split('\n')[0].startsWith('- list "Turmas antigas"'), list.snapshot.split('\n').slice(1).every((line) => line.startsWith('  '))], [61, true, true]);
    assert.ok((await ai.snap({ depth: 1 })).split('\n').every((line) => line.startsWith('- ')));
    const found = await ai.snap({ find: 'MATRICULA' });
    assert.deepEqual([/textbox "Matrícula"/.test(found), /Salvar/.test(found)], [true, false]);
    const cut = await ai.act('snapshot', { max: 300 });
    assert.deepEqual([cut.truncated, cut.shown < cut.lines, cut.snapshot.length <= 300], [true, true, true]);
    assert.equal(ref(await ai.snap(), /textbox "Nome do aluno"/), at.nome, 'the references stay the same from one reading to the next');
    const text = await ai.act('read');
    assert.match(text.text, /Cadastro de aluno[\s\S]*Fim da página[\s\S]*\[frame http:\/\/127\.0\.0\.1:\d+\/operar\/quadro\]\n[\s\S]*Aviso do quadro: reunião na sexta/);
    assert.deepEqual([(await ai.act('read', { ref: at.status })).text, (await ai.act('read', { max: 200 })).truncated], ['Nada salvo ainda', true]);

    // Preencher, escolher, marcar e clicar.
    await ai.act('fill', { ref: at.nome, text: 'João Antônio da Conceição' });
    assert.deepEqual((await ai.act('select', { ref: at.turma, values: ['Noite'] })).selected, ['noite']);
    await ai.act('click', { ref: at.bolsista });
    await ai.act('fill', { ref: at.obs, text: 'Primeira linha\nSegunda linha, com "aspas" e acentuação' });
    await ai.act('click', { ref: at.salvar });
    assert.deepEqual(await told('saved'), { nome: 'João Antônio da Conceição', turma: 'noite', bolsista: true, obs: 'Primeira linha\nSegunda linha, com "aspas" e acentuação' });
    assert.equal((await ai.act('read', { ref: at.status })).text, 'Salvo: João Antônio da Conceição');
    // Dentro do quadro.
    await ai.act('fill', { ref: at.quadro, text: 'recado da coordenação' });
    await ai.act('click', { ref: at.enviar });
    assert.equal(await told('frame'), 'recado da coordenação');
    // Enter no fim, e tecla por tecla para os sites que só reagem ao teclado.
    const searches = () => sites.reports.filter((r) => r.site === 'operar' && 'search' in r).map((r) => [r.search, r.keys]);
    await ai.act('fill', { ref: at.busca, text: 'maria', enter: true });
    await told('search');
    assert.deepEqual(searches(), [['maria', 0]], 'the text arrives at once, without key by key');
    await ai.act('fill', { ref: at.busca, text: 'ação', enter: true, slowly: true });
    await told('search', (found) => found === 'ação');
    assert.ok(searches()[1][1] >= 2, JSON.stringify(searches()));
    // Teclas soltas, clique duplo com tecla e botão direito.
    await ai.act('press', { key: 'Escape' });
    await ai.act('press', { key: 'Control+A', ref: at.nome });
    // No Mac, a tecla de comando é outra, e quem opera não precisa saber disso.
    const command = process.platform === 'darwin' ? 'Meta' : 'Control';
    await until(() => sites.operar('key').includes('Escape') && sites.operar('key').includes(command), 10000, 'the keys');
    await ai.act('click', { ref: at.status, double: true, modifiers: ['Shift', 'Hiper'] });
    assert.deepEqual(await told('double'), 'status');
    assert.equal(sites.reports.find((r) => r.double).shift, true);
    await ai.act('click', { ref: at.status, button: 'right' });
    assert.equal(await told('menu'), 'status');

    // Elemento que chega depois: uma nova leitura o encontra.
    await ai.act('click', { ref: at.mais });
    const late = await until(async () => {
      const now = await ai.snap({ find: 'tardio' });
      return now.includes('Item tardio') ? now : null;
    }, 10000, 'the late element');
    await ai.act('click', { ref: ref(late, /button "Item tardio"/) });
    assert.equal(await told('late'), true);

    // Recusas: o motivo vem junto, e o que foi digitado não aparece em lugar nenhum.
    const locked = await ai.refused('fill', { ref: at.matricula, text: 'segredo-do-teste' });
    assert.deepEqual([locked.error, locked.detail], ['timeout', 'element is not enabled']);
    assert.ok(!JSON.stringify(locked).includes('segredo-do-teste') && !server.logs().includes('segredo-do-teste'));
    assert.deepEqual([(await ai.refused('click', { ref: 'e99999' })).error, (await ai.refused('click', { ref: 'f9e1' })).error], ['ref_not_found', 'ref_not_found']);
    assert.deepEqual([(await ai.refused('click', { ref: 'botão' })).error, (await ai.refused('click', {})).error], ['bad_ref', 'bad_ref']);
    assert.equal((await ai.refused('press', { key: 'TeclaQueNaoExiste' })).error, 'bad_key');
    assert.equal((await ai.refused('select', { ref: at.turma, values: [] })).error, 'option_required');
    assert.equal((await ai.refused('fill', { ref: at.busca, text: 'x'.repeat(2001), slowly: true })).error, 'too_large');

    // Rolagem: a página, até uma ponta, até um elemento e a lista que rola por dentro.
    const down = (await ai.act('scroll', { by: 600 })).scroll;
    assert.deepEqual([down.y, down.view, down.height > 3000, down.inner], [600, 768, true, undefined]);
    const bottom = (await ai.act('scroll', { to: 'bottom' })).scroll;
    assert.ok(bottom.y + bottom.view >= bottom.height - 2, JSON.stringify(bottom));
    assert.equal((await ai.act('scroll', { to: 'top' })).scroll.y, 0);
    assert.ok((await ai.act('scroll', { ref: at.fim })).scroll.y > 2000);
    const inner = (await ai.act('scroll', { ref: at.antiga, by: 240 })).scroll.inner;
    assert.deepEqual([inner.y, inner.view < inner.height], [240, true]);
    const end = (await ai.act('scroll', { ref: at.antiga, to: 'bottom' })).scroll.inner;
    assert.ok(end.y + end.view >= end.height - 2, JSON.stringify(end));
    assert.equal((await ai.act('scroll', { ref: at.antiga, to: 'top' })).scroll.inner.y, 0);
    assert.deepEqual([(await ai.refused('scroll', {})).error, (await ai.refused('scroll', { to: 'meio' })).error], ['unknown_action', 'unknown_action']);

    // Código dentro da página: uma expressão, uma função, uma função que espera e uma que recebe o elemento.
    assert.equal((await ai.act('eval', { code: 'window.contador' })).result, 7);
    assert.equal((await ai.act('eval', { code: '() => document.title' })).result, 'Secretaria');
    assert.deepEqual((await ai.act('eval', { code: 'async () => { await new Promise((done) => setTimeout(done, 80)); return [1, "dois", { tres: 3 }]; }' })).result, [1, 'dois', { tres: 3 }]);
    assert.equal((await ai.act('eval', { code: '(el) => el.tagName + ":" + el.value', ref: at.nome })).result, 'INPUT:João Antônio da Conceição');
    assert.equal((await ai.act('eval', { code: 'void 0' })).result, null);
    const broken = await ai.refused('eval', { code: 'naoExiste.campo' });
    assert.deepEqual([broken.error, /naoExiste is not defined/.test(broken.detail)], ['eval_failed', true]);
    assert.equal((await ai.refused('eval', { code: ' ' })).error, 'code_required');

    // Imagens: a tela, um elemento e a página inteira.
    const shot = async (query = '') => server.raw('local', 'GET', `/api/openings/${ai.id}/screenshot${query}`);
    const screen = await shot();
    assert.deepEqual([screen.status, screen.headers['content-type'], pngSize(screen.data)], [200, 'image/png', { width: 1366, height: 768 }]);
    const button = pngSize((await shot(`?ref=${at.salvar}`)).data);
    assert.ok(button.width < 400 && button.height < 100, JSON.stringify(button));
    const tall = await shot('?full=1');
    assert.deepEqual([pngSize(tall.data).height > 3000, tall.headers['x-onedoor-truncated']], [true, undefined]);
    assert.equal((await shot('?ref=e99999')).status, 400);

    // Aviso do site: o clique conta que ele apareceu, e a página fica travada até a resposta.
    const asked = await ai.act('click', { ref: at.excluir });
    assert.deepEqual([asked.interrupted, asked.dialog.kind, asked.dialog.message, asked.happened[0].kind], [true, 'confirm', 'Excluir o aluno?', 'confirm']);
    const blocked = await ai.refused('snapshot');
    assert.deepEqual([blocked.error, blocked.dialog.message], ['dialog_open', 'Excluir o aluno?']);
    assert.equal((await shot()).status, 409);
    assert.deepEqual(await ai.act('dialog', { accept: true }), { answered: 'confirm' });
    assert.equal(await told('confirm'), true);
    assert.equal((await ai.refused('dialog', { accept: true })).error, 'no_dialog');
    assert.equal((await ai.act('read', { ref: at.status })).text, 'Aluno excluído');

    // Outra página na mesma aba: a resposta já fala da página nova.
    const gone = await ai.act('click', { ref: at.detalhe });
    assert.deepEqual([gone.url, gone.title, gone.tabs], [sites.url('/operar/detalhe'), 'Detalhe do aluno', 1]);
    assert.equal((await ai.refused('click', { ref: at.salvar })).error, 'ref_not_found', 'a reference of the page that went away');
    assert.equal((await ai.act('goto', { action: 'back' })).url, sites.url('/operar/'));
    assert.equal((await ai.act('goto', { url: sites.url('/operar/relatorio') })).title, 'Relatório da turma');
    assert.equal((await ai.act('goto', { action: 'home' })).title, 'Secretaria');
    const nowhere = await ai.refused('goto', { url: `http://127.0.0.1:${await closedPort()}/` });
    assert.deepEqual([nowhere.error, nowhere.detail], ['load_failed', 'ERR_CONNECTION_REFUSED']);
    assert.deepEqual([(await ai.refused('goto', { url: 'ftp://arquivos.test/' })).error, (await ai.refused('goto', { action: 'pular' })).error], ['url_invalid', 'unknown_action']);
    await ai.act('goto', { action: 'home' });

    // Aba nova aberta pelo site, e as abas pelo comando.
    const fresh = await ai.snap();
    const opened = await ai.act('click', { ref: ref(fresh, /link "Abrir relatório"/) });
    assert.deepEqual([opened.url, opened.title, opened.tabs, opened.happened.some((h) => h.tab === 1)], [sites.url('/operar/relatorio'), 'Relatório da turma', 2, true]);
    assert.match(await ai.snap(), /heading "Relatório da turma"/);
    assert.deepEqual((await ai.act('tabs')).tabs.map((tab) => [tab.index, tab.title, tab.active]), [[0, 'Secretaria', false], [1, 'Relatório da turma', true]]);
    assert.deepEqual((await ai.act('tabs', { select: 0 })).tabs.map((tab) => tab.active), [true, false]);
    assert.match(await ai.snap(), /heading "Cadastro de aluno"/);
    assert.equal((await ai.act('tabs', { close: 1 })).tabs.length, 1);
    const third = await ai.act('tabs', { open: sites.url('/operar/detalhe') });
    assert.deepEqual(third.tabs.map((tab) => [tab.title, tab.active]), [['Secretaria', false], ['Detalhe do aluno', true]]);
    assert.equal((await ai.refused('tabs', { close: 7 })).error, 'no_tab');
    await ai.act('tabs', { close: 1 });
    await until(async () => (await ai.seen()).tabs.length === 1, 10000, 'one tab again');

    await ai.close();
    await noBrowser(server);
    assert.equal((await server.system('Secretaria')).state, 'new', 'operating a system does not change what is known about its login');
  } finally {
    await server.stop();
  }
});

test('files of an AI: what the site downloads, what it asks for, and the limit', async () => {
  sites.reset();
  const server = await boot({ ONEDOOR_FILES_MB: '1' });
  const view = await watch(server);
  try {
    const system = await server.add({ name: 'Secretaria', url: sites.url('/operar/') });
    const ai = await operate(server, system);
    await ai.ready();
    const page = await ai.snap();
    const last = (key) => sites.operar(key).at(-1);
    const told = (key, count) => until(() => (sites.operar(key).length >= count ? last(key) : null), 10000, `the site to receive ${key}`);
    const notice = (code) => until(() => view.seen.messages.find((m) => m.t === 'notice' && m.code === code), 15000, `notice ${code}`);
    const folder = path.join(server.data, 'tmp', `open-${ai.id}`, 'downloads');
    const kept = () => fs.readdirSync(folder).reduce((total, name) => total + fs.statSync(path.join(folder, name)).size, 0);

    // Download: o clique conta que ele começou, e o arquivo sai pelo serviço com o nome que o site deu.
    const clicked = await ai.act('click', { ref: ref(page, /link "Baixar boletim"/) });
    assert.deepEqual([clicked.happened, clicked.url], [[{ download: 1, name: 'boletim de março.csv' }], sites.url('/operar/')]);
    await until(async () => (await ai.seen()).downloads[0].state === 'done', 10000, 'the download to finish');
    assert.deepEqual((await ai.seen()).downloads, [{ id: 1, name: 'boletim de março.csv', state: 'done', size: Buffer.byteLength(BOLETIM) }]);
    const file = await server.raw('local', 'GET', `/api/openings/${ai.id}/downloads/last`);
    assert.deepEqual([file.status, file.data.toString('utf8')], [200, BOLETIM]);
    assert.match(file.headers['content-disposition'], /filename\*=UTF-8''boletim%20de%20mar%C3%A7o\.csv$/);
    assert.equal(kept(), Buffer.byteLength(BOLETIM));
    await notice('download_done');

    // Arquivo que passa do teto: o download é interrompido e nada dele fica no disco.
    await ai.act('click', { ref: ref(page, /link "Baixar arquivo enorme"/) });
    await until(async () => (await ai.seen()).downloads[1] && (await ai.seen()).downloads[1].state === 'too_large', 20000, 'the big download to be stopped');
    assert.equal((await notice('download_too_large')).detail, 'enorme.bin');
    await until(() => kept() === Buffer.byteLength(BOLETIM), 10000, 'the partial file to go away');
    const refused = await server.api('GET', `/api/openings/${ai.id}/downloads/2`);
    assert.deepEqual([refused.status, refused.body], [400, { error: 'download_failed', state: 'too_large' }]);
    assert.equal((await server.raw('local', 'GET', `/api/openings/${ai.id}/downloads/1`)).status, 200);

    // Entregar arquivos direto no campo, pela referência.
    const historico = await ai.send('histórico escolar.txt', 'notas de 2025: tudo acima de oito');
    const foto = await ai.send('foto.txt', 'segundo arquivo');
    assert.deepEqual((await ai.act('upload', { ref: ref(page, /"Documento"/), files: [historico, foto] })).files, 2);
    assert.deepEqual(await told('file', 1), [['histórico escolar.txt', 33, 'notas de 2025: tudo acima de oito'], ['foto.txt', 15, 'segundo arquivo']]);
    // Botão que abre a escolha de arquivo: a IA entrega ao botão.
    const button = ref(page, /button "Escolher comprovante"/);
    assert.deepEqual((await ai.act('upload', { ref: button, files: [foto] })).files, 1);
    assert.deepEqual(await told('hidden', 1), [['foto.txt', 15, 'segundo arquivo']]);
    assert.equal((await ai.seen()).asked, false);
    // O site pediu um arquivo depois de um clique: o pedido fica esperando, e quem vê a tela também fica sabendo.
    const waiting = await ai.act('click', { ref: button });
    assert.deepEqual(waiting.happened, [{ file: true }]);
    await until(async () => (await ai.seen()).asked, 5000, 'the request to be kept');
    await notice('file_asked');
    assert.deepEqual((await ai.act('upload', { files: [historico] })).files, 1);
    assert.deepEqual(await told('hidden', 2), [['histórico escolar.txt', 33, 'notas de 2025: tudo acima de oito']]);
    assert.equal((await ai.seen()).asked, false);
    // Desistir do pedido, e as recusas.
    await ai.act('click', { ref: button });
    await until(async () => (await ai.seen()).asked, 5000, 'another request');
    assert.deepEqual((await ai.act('upload', { cancel: true })).files, 0);
    assert.equal((await ai.seen()).asked, false);
    assert.deepEqual([(await ai.refused('upload', { files: [foto] })).error, (await ai.refused('upload', {})).error, (await ai.refused('upload', { files: ['9/nada.txt'] })).error], ['no_file_request', 'file_required', 'file_not_found']);
    assert.equal((await ai.refused('upload', { ref: ref(page, /button "Salvar"/), files: [foto] })).error, 'no_file_request');

    await ai.close();
    assert.equal(fs.existsSync(path.join(server.data, 'tmp', `open-${ai.id}`)), false, 'the files go away with the opening');
    await noBrowser(server);
  } finally {
    view.close();
    await server.stop();
  }
});

test('an AI finds the login down: the notice leaves, and with the screen kept it signs in', async () => {
  sites.reset();
  const mail = await startMail();
  const server = await boot();
  const view = await watch(server);
  try {
    ok(await server.web('POST', '/api/settings', { to: 'ana@escola.test', host: '127.0.0.1', port: mail.port, user: mail.user, password: mail.password, address: 'https://portas.escola.test' }));
    const system = await server.add({ name: 'Escola', url: sites.url('/senha/') });
    // Uma pessoa entra e confirma: o login fica guardado.
    const id = (await open(server, system)).id;
    await ready(server, id);
    signIn(view, 'ana@escola.test');
    await address(server, (url) => url.endsWith('/senha/'), 'the panel after signing in');
    await post(server, id, 'signed-in');
    await post(server, id, 'confirm', { inside: true });
    await close(server, id);

    // Com o login no lugar, a IA recebe o sistema aberto.
    let ai = await operate(server, system);
    assert.deepEqual([(await ai.ready()).verdict, (await ai.seen()).mail, mail.messages.length], ['inside', null, 0]);
    assert.match(await ai.snap(), /link "Alunos"/);
    await ai.close();

    // O site esqueceu o login: a IA recebe login_required e o aviso sai.
    sites.forget('senha');
    ai = await operate(server, system);
    const end = await ai.ended();
    assert.deepEqual([end.result, end.mail, mail.messages.length], ['login_required', 'sent', 1]);
    assert.deepEqual([mail.messages[0].subject, mail.messages[0].to, mail.messages[0].authed], ['One Door: Escola precisa de login', ['ana@escola.test'], true]);
    assert.match(mail.messages[0].text, /1\. Abra https:\/\/portas\.escola\.test\/\n2\. Clique em Abrir no sistema "Escola"\./);
    assert.equal((await server.system('Escola')).state, 'login');
    await noBrowser(server, 'the browser of an opening that ended by itself is gone');

    // Com a tela mantida, a IA entra pelas referências. O aviso não se repete.
    ai = await operate(server, system, { keep: true });
    const there = await ai.ready();
    assert.deepEqual([there.verdict, there.mail, there.note.code], ['outside', 'already_sent', 'login_lost']);
    const login = await ai.snap();
    await ai.act('fill', { ref: ref(login, /textbox "E-mail"/), text: 'robo@escola.test' });
    await ai.act('fill', { ref: ref(login, /textbox "Senha"/), text: 'senha-do-robo' });
    const entered = await ai.act('click', { ref: ref(login, /button "Entrar"/) });
    assert.deepEqual([entered.url, entered.title], [sites.url('/senha/'), 'Painel da escola']);
    assert.deepEqual(sites.reports.filter((r) => r.site === 'senha').at(-1), { site: 'senha', user: 'robo@escola.test', password: 'senha-do-robo' });
    await until(async () => (await ai.seen()).note && (await ai.seen()).note.code === 'back_in', 20000, 'the new login to be noticed');
    assert.equal((await server.system('Escola')).state, 'connected');
    await ai.close();
    assert.equal(mail.messages.length, 1);
    assert.ok(!server.logs().includes('senha-do-robo') && !server.logs().includes('robo@escola.test'), 'nothing typed reaches the log');

    // Em dúvida, a IA olha a tela e marca: a tela vira exemplo de "fora" e o aviso sai.
    const portal = await server.add({ name: 'Portal', url: sites.url('/igual/') });
    ai = await operate(server, portal);
    assert.equal((await ai.ready()).verdict, 'unsure');
    assert.deepEqual(ok(await server.api('POST', `/api/openings/${ai.id}/down`, { reason: 'Só tem o botão Continuar, que leva ao login.' })), { mail: 'sent', closed: true });
    await closed(server);
    assert.deepEqual([(await server.system('Portal')).state, mail.messages.length, mail.messages[1].subject], ['login', 2, 'One Door: Portal precisa de login']);
    assert.match(mail.messages[1].text, /O que a IA anotou: Só tem o botão Continuar, que leva ao login\./);
    ai = await operate(server, portal);
    assert.deepEqual([(await ai.ended()).result, (await ai.seen()).mail, mail.messages.length], ['login_required', 'already_sent', 2]);
    await noBrowser(server);
  } finally {
    view.close();
    await server.stop();
    await mail.close();
  }
});

test('the saved user and password open an old form, and a refused password goes out only once', async () => {
  sites.reset();
  const server = await boot();
  const view = await watch(server);
  try {
    const system = await server.add({ name: 'Secretaria', url: sites.url('/porta/') });
    const id = (await open(server, system)).id;
    await ready(server, id);
    await tap(server, view, id, '#txtLogin');
    view.type(USER);
    await tap(server, view, id, '#txtSenha');
    view.type(PASSWORD);
    await tap(server, view, id, '#ddlUnidade');
    view.key('ArrowDown', 'ArrowDown');
    view.key('Enter', 'Enter');
    await sleep(400); // a lista fecha antes do próximo clique
    await tap(server, view, id, '#chkLembrar');
    await tap(server, view, id, '#btnok');
    await address(server, (url) => url.endsWith('/porta/'), 'the page after the login');
    // O nome dos campos está em outra coluna da tabela, e a One Door usa o que a pessoa lê.
    assert.deepEqual(await teach(server, system, id, [USER, PASSWORD]), ['Usuário', 'Senha']);
    // O que foi digitado na tela não ficou em lugar nenhum: só os campos e os botões.
    const db = new DatabaseSync(path.join(server.data, 'onedoor.db'), { readOnly: true });
    const { steps } = db.prepare('SELECT steps FROM logins WHERE system_id = ?').get(system.id);
    db.close();
    assert.ok(!steps.includes('Sénha') && !steps.includes('ana@'), steps);
    assert.deepEqual(JSON.parse(steps).map((step) => step.do), ['fill', 'fill', 'pick', 'pick', 'click']);
    await close(server, id);

    // O site esqueceu a sessão. A One Door entra sozinha, com a unidade e o "Lembrar" que a pessoa escolheu.
    sites.forget('porta');
    sites.reports.length = 0;
    const alone = await ready(server, (await open(server, system)).id);
    assert.deepEqual([alone.signin, alone.verdict, alone.note.code], ['entered', 'inside', 'signed_alone']);
    assert.deepEqual(sites.reports, [{ site: 'porta', user: USER, password: PASSWORD, unit: '2', keep: 'on' }]);
    await close(server, alone.id);

    // Caiu no meio do uso de uma IA, em outra página do site: ela marca, e a One Door volta ao começo e entra.
    const ai = await operate(server, system);
    assert.deepEqual([(await ai.ready()).signin, sites.reports.length], [null, 1]);
    sites.forget('porta');
    await ai.act('goto', { url: sites.url('/porta/ajuda') });
    const marked = ok(await server.api('POST', `/api/openings/${ai.id}/down`, { reason: 'saiu do sistema' }));
    assert.deepEqual([marked, sites.reports.length], [{ mail: null, closed: false, verdict: 'inside', signin: 'entered' }, 2]);
    await close(server, ai.id);

    // A senha mudou no site: uma tentativa, a recusa e a pausa. A senha recusada não fica escrita na tela.
    sites.account.password = 'outra';
    sites.forget('porta');
    const refused = await ready(server, (await open(server, system)).id);
    assert.deepEqual([refused.signin, refused.verdict, sites.reports.length], ['refused', 'outside', 3]);
    assert.equal((await loginOf(server, 'Secretaria')).paused, 'refused');
    const { result } = ok(await server.api('POST', `/api/openings/${refused.id}/act`, { cmd: 'eval', args: { code: '[document.querySelector("#txtSenha").value, document.body.innerText.includes("inválidos")]' } }));
    assert.deepEqual(result.result, ['', true]);
    await close(server, refused.id);
    const paused = await ready(server, (await open(server, system)).id);
    assert.deepEqual([paused.signin, paused.verdict, sites.reports.length], ['paused', 'outside', 3], 'the refused password is not presented again');
    // Guardada a senha nova, a tentativa seguinte entra.
    ok(await server.web('POST', `/api/systems/${system.id}/login`, { values: { f2: 'outra' } }));
    await post(server, paused.id, 'signin');
    const inside = await ready(server, paused.id);
    assert.deepEqual([inside.signin, inside.verdict, sites.reports.at(-1).password], ['entered', 'inside', 'outra']);
    await close(server, paused.id);

    // Uma IA que entra por conta própria, lendo a página, ensina os mesmos passos.
    ok(await server.web('POST', `/api/systems/${system.id}/forget`, {}));
    const hand = await operate(server, system);
    assert.equal((await hand.ready()).verdict, 'unsure');
    const page = await hand.snap();
    const refs = (kind) => [...page.matchAll(new RegExp(`- ${kind}[^\\n]*\\[ref=(\\w+)\\]`, 'g'))].map((found) => found[1]);
    const [user, password] = refs('textbox');
    await hand.act('fill', { ref: user, text: USER });
    await hand.act('fill', { ref: password, text: 'outra' });
    await hand.act('select', { ref: refs('combobox')[0], values: ['Norte'] });
    await hand.act('click', { ref: refs('button "Entrar"')[0] });
    const taught = await post(server, hand.id, 'confirm', { inside: true });
    assert.deepEqual([taught.verdict, taught.learned, (await loginOf(server, 'Secretaria')).can], ['inside', true, true]);
    ok(await server.web('POST', `/api/systems/${system.id}/login`, { values: { f1: USER, f2: 'outra' } }));
    await close(server, hand.id);
    sites.forget('porta');
    const back = await ready(server, (await open(server, system)).id);
    assert.deepEqual([back.signin, back.verdict, sites.reports.at(-1).unit], ['entered', 'inside', '2']);
    await close(server, back.id);
    assert.ok(!/Sénha|ana@escola|outra/.test(server.logs()));
  } finally {
    view.close();
    await server.stop();
  }
});

test('a site that builds its screen by script: slow session, alert on refusal and a question in the middle', async () => {
  sites.reset();
  const server = await boot();
  const view = await watch(server);
  const notices = () => view.seen.messages.filter((m) => m.t === 'notice' && m.code === 'site_said').map((m) => m.detail);
  try {
    const system = await server.add({ name: 'Clínica', url: sites.url('/clinica/') });
    const id = (await open(server, system)).id;
    await ready(server, id);
    // O nome de cada campo flutua por cima dele, e os identificadores mudam a cada visita.
    await tap(server, view, id, 'input[type=text]');
    view.type(USER);
    await tap(server, view, id, 'input[type=password]');
    view.type(PASSWORD);
    // Quem lê a página por comando não recebe a senha escrita no campo.
    const { snapshot } = ok(await server.api('POST', `/api/openings/${id}/act`, { cmd: 'snapshot', args: {} })).result;
    assert.ok(snapshot.includes(USER) && snapshot.includes('(password hidden)') && !snapshot.includes('Sénha'), snapshot);
    await tap(server, view, id, 'button');
    await sleep(1800);
    // Ao reabrir, o site mostra a tela de login por três segundos. Isso não conta como login perdido.
    assert.deepEqual(await teach(server, system, id, [USER, PASSWORD]), ['Usuário', 'Senha']);
    ok(await server.web('POST', `/api/systems/${system.id}/login/forget`, {}));
    await close(server, id);
    sites.reports.length = 0;
    const ai = await operate(server, system);
    const calm = await ai.ready();
    assert.deepEqual([calm.verdict, calm.mail, calm.signin, sites.reports.length], ['inside', null, null, 0], 'an AI waits for the session to come back');
    await close(server, ai.id);

    // Com a senha guardada, a espera é a mesma: se a sessão volta, a senha nem é digitada.
    ok(await server.web('POST', `/api/systems/${system.id}/login`, { values: { f1: USER, f2: PASSWORD } }));
    const resumed = await ready(server, (await open(server, system)).id);
    assert.deepEqual([resumed.verdict, resumed.signin, sites.reports.length], ['inside', null, 0]);
    await close(server, resumed.id);
    sites.forget('clinica');
    const alone = await ready(server, (await open(server, system)).id);
    assert.deepEqual([alone.signin, alone.verdict, sites.reports.length], ['entered', 'inside', 1]);
    await close(server, alone.id);

    // A pergunta no meio da entrada fica para quem está usando. Respondida, a senha guardada continua valendo.
    sites.account.busy = true;
    sites.forget('clinica');
    const asked = await ready(server, (await open(server, system)).id);
    assert.deepEqual([asked.signin, asked.dialog.kind, (await loginOf(server, 'Clínica')).paused], ['unsure', 'confirm', 'unsure']);
    ok(await server.web('POST', `/api/openings/${asked.id}/act`, { cmd: 'dialog', args: { id: asked.dialog.id, accept: true } }));
    await server.opening((o) => o && o.note && o.note.code === 'back_in', 15000, 'the login to be noticed');
    await until(async () => (await loginOf(server, 'Clínica')).paused === null, 3000, 'the pause to end');
    await close(server, asked.id);
    sites.account.busy = false;

    // Recusa contada em um aviso do site: ele é respondido, e o texto chega a quem está vendo.
    sites.account.password = 'outra';
    sites.forget('clinica');
    sites.reports.length = 0;
    const refused = await ready(server, (await open(server, system)).id);
    assert.deepEqual([refused.signin, refused.verdict, refused.dialog, sites.reports.length], ['refused', 'outside', null, 1]);
    assert.deepEqual(notices(), ['Usuário ou senha inválidos']);
    await close(server, refused.id);
  } finally {
    view.close();
    await server.stop();
  }
});

test('user and password on two screens, also when the site remembers the user', async () => {
  sites.reset();
  const server = await boot();
  const view = await watch(server);
  try {
    const system = await server.add({ name: 'Portal do aluno', url: sites.url('/passos/') });
    const id = (await open(server, system)).id;
    await ready(server, id);
    const fields = 'input[type=password]';
    await tap(server, view, id, 'input');
    view.type(USER);
    view.key('Enter', 'Enter');
    await sleep(1300);
    await tap(server, view, id, fields);
    view.type('engano');
    await tap(server, view, id, 'button');
    await sleep(1300);
    // Errou a senha e entrou na segunda vez, na mesma tela.
    await tap(server, view, id, fields);
    view.key('Home', 'Home');
    for (let i = 0; i < 6; i++) view.key('Delete', 'Delete');
    view.type(PASSWORD);
    await tap(server, view, id, 'button');
    await sleep(1500);
    // Este site só mantém a sessão enquanto o navegador está aberto.
    assert.equal((await post(server, id, 'signed-in')).note.code, 'asked_again');
    const noted = await post(server, id, 'confirm', { inside: false, always: true });
    assert.deepEqual([noted.note.code, noted.learned], ['asks_always', true]);
    const { login } = ok(await server.web('GET', `/api/systems/${system.id}/login`));
    assert.deepEqual(login.fields.map((field) => [field.label, field.secret]), [['E-mail da família', false], ['Digite sua senha', true]]);
    ok(await server.web('POST', `/api/systems/${system.id}/login`, { values: { f1: USER, f2: PASSWORD } }));
    sites.reports.length = 0;
    await post(server, id, 'signin');
    const first = await ready(server, id);
    assert.deepEqual([first.signin, first.verdict, sites.reports], ['entered', 'inside', [{ site: 'passos', user: USER, password: PASSWORD }]]);
    // O site esqueceu até o usuário: a One Door passa pelas duas telas.
    ok(await server.api('POST', `/api/openings/${id}/act`, { cmd: 'eval', args: { code: 'localStorage.clear()' } }));
    await close(server, id);
    const both = await operate(server, system);
    const there = await both.ready();
    assert.deepEqual([there.signin, there.verdict, there.mail, sites.reports.length], ['entered', 'inside', null, 2]);
    assert.deepEqual(sites.reports[1], sites.reports[0]);
    await close(server, both.id);
    sites.account.password = 'outra';
    const refused = await ready(server, (await open(server, system)).id);
    assert.deepEqual([refused.signin, refused.verdict, sites.reports.length], ['refused', 'outside', 3]);
    await close(server, refused.id);
  } finally {
    view.close();
    await server.stop();
  }
});

test('a site painted as one picture: the login is recognised and repeated, and nothing typed is lost or shown', async () => {
  const server = await boot();
  const view = await watch(server);
  try {
    // O jeito antigo e o novo do mesmo programa.
    for (const [name, query] of [['Ponto', ''], ['Ponto novo', '?novo']]) {
      sites.reset();
      const system = await server.add({ name, url: sites.url('/desenho/' + query) });
      const id = (await open(server, system)).id;
      await ready(server, id);
      const shown = async (code) => ok(await server.api('POST', `/api/openings/${id}/act`, { cmd: 'eval', args: { code } })).result.result;
      for (const [field, text] of [['Usuário', USER], ['Senha', PASSWORD]]) {
        await tap(server, view, id, `[aria-label="${field}"]`);
        await until(() => shown(`listening === '${field}'`), 10000, 'the site to listen to the field');
        view.type(text);
        await until(() => shown(`heard('${field}') === ${JSON.stringify(text)}`), 10000, 'the whole text in the site');
      }
      await tap(server, view, id, '[aria-label="Entrar"]');
      await until(() => shown('screen === INSIDE'), 10000, 'the page after the login');
      // O endereço é o mesmo dentro e fora: só a leitura da tela diz que o site pediu login de novo.
      assert.equal((await post(server, id, 'signed-in')).note.code, 'asked_again');
      assert.equal((await post(server, id, 'confirm', { inside: false, always: true })).learned, true);
      const { login } = ok(await server.web('GET', `/api/systems/${system.id}/login`));
      assert.deepEqual(login.fields.map((field) => [field.label, field.secret]), [['Usuário', false], ['Senha', true]]);
      ok(await server.web('POST', `/api/systems/${system.id}/login`, { values: { f1: USER, f2: PASSWORD } }));
      await close(server, id);
      sites.reports.length = 0;

      // O site só ouve um campo algum tempo depois do clique, e mesmo assim recebe o usuário e a senha inteiros.
      const ai = await operate(server, system);
      const there = await ai.ready();
      assert.deepEqual([there.signin, there.verdict, sites.reports], ['entered', 'inside', [{ site: 'desenho', user: USER, password: PASSWORD }]]);
      const page = await ai.snap();
      assert.ok(page.includes('button "Registrar ponto"') && !page.includes('Sénha 1'), 'the copy of the password the site keeps is not read: ' + page);
      const [, search] = page.match(/textbox "Buscar funcionário" \[ref=(\w+)\]/);
      await ai.act('fill', { ref: search, text: 'João da Silva' });
      assert.equal((await ai.act('eval', { code: 'heard("Buscar funcionário")' })).result, 'João da Silva');
      await ai.close();

      // No jeito novo, o campo da senha é como o de qualquer site. No antigo, ele só esconde o texto depois do clique.
      if (query) continue;
      // A senha mudou no site: ela sai uma vez e não fica escrita na tela. Depois, o campo passa a mostrar o que se digita, e a
      // senha não entra nele.
      for (const [change, signin, sent] of [[{ password: 'outra' }, 'refused', 1], [{ bare: true }, 'changed', 0]]) {
        sites.reset();
        Object.assign(sites.account, change);
        const stopped = await ready(server, (await open(server, system)).id);
        const code = '[...document.querySelectorAll("flt-semantics input")].map((el) => el.value)';
        const written = ok(await server.api('POST', `/api/openings/${stopped.id}/act`, { cmd: 'eval', args: { code } })).result.result;
        assert.deepEqual([stopped.signin, sites.reports.length, written], [signin, sent, [USER, '']]);
        await close(server, stopped.id);
        ok(await server.web('POST', `/api/systems/${system.id}/login`, { values: { f1: USER, f2: PASSWORD } }));
      }
    }
    assert.ok(!server.logs().includes('Sénha 1'));
  } finally {
    view.close();
    await server.stop();
  }
});

test('a site that remembers the user and the password is entered by its own button, pressed once per fall', async () => {
  const server = await boot();
  const view = await watch(server);
  const sent = { site: 'desenho', user: USER, password: PASSWORD };
  try {
    // O jeito antigo e o novo do mesmo programa.
    for (const [name, query] of [['Ponto lembrado', ''], ['Ponto lembrado novo', '?novo']]) {
      sites.reset();
      sites.account.kept = { user: USER, password: PASSWORD, unit: 'Matriz' };
      const system = await server.add({ name, url: sites.url('/desenho/' + query) });
      const id = (await open(server, system)).id;
      await ready(server, id);
      const shown = shows(server, id);
      // O usuário e a senha que o site lembra só existem na imagem: nenhum campo da página os tem.
      assert.deepEqual(await shown(DRAWN), ['', '', '']);
      await press(server, view, id, 'Entrar');
      await until(() => shown('screen === INSIDE'), 10000, 'the page after the login');
      assert.equal((await post(server, id, 'signed-in')).note.code, 'asked_again');
      assert.equal((await post(server, id, 'confirm', { inside: false, always: true })).learned, true);
      // O que se aprendeu foi o clique. Não há campo para preencher, e aceitar é guardar sem valor nenhum.
      const { login } = ok(await server.web('GET', `/api/systems/${system.id}/login`));
      assert.deepEqual([login.click, login.fields, login.saved], [true, [], false]);
      ok(await server.web('POST', `/api/systems/${system.id}/login`, { values: {} }));
      assert.deepEqual(await loginOf(server, name), { can: true, why: null, click: true, saved: true, paused: null });
      await close(server, id);
      sites.reports.length = 0;

      // Para uma pessoa e para uma IA, a One Door aperta o botão, e o site recebe o que ele mesmo lembrava.
      const person = await ready(server, (await open(server, system)).id);
      assert.deepEqual([person.signin, person.verdict, person.note && [person.note.code, person.note.detail]], ['entered', 'inside', ['signed_alone', 'click']]);
      await close(server, person.id);
      const ai = await operate(server, system);
      const there = await ai.ready();
      assert.deepEqual([there.signin, there.verdict, sites.reports], ['entered', 'inside', [sent, sent]]);
      await ai.close();

      // O site deixou de aceitar a senha que lembra. O botão é apertado uma vez, e a One Door para de entrar sozinha.
      sites.account.password = 'outra';
      sites.reports.length = 0;
      const refused = await ready(server, (await open(server, system)).id);
      assert.deepEqual([refused.signin, refused.verdict, sites.reports.length], ['refused', 'outside', 1]);
      await close(server, refused.id);
      assert.deepEqual(await loginOf(server, name), { can: true, why: null, click: true, saved: true, paused: 'refused' });
      const waiting = await ready(server, (await open(server, system)).id);
      assert.deepEqual([waiting.signin, waiting.verdict, sites.reports.length], ['paused', 'outside', 1]);
      await close(server, waiting.id);
    }
    assert.ok(!server.logs().includes('Sénha 1'));
  } finally {
    view.close();
    await server.stop();
  }
});

test('saved steps that no longer fit the screen of a site give way to what somebody does to get in', async () => {
  const server = await boot();
  let view = await watch(server);
  const name = 'Ponto antigo';
  const sent = { site: 'desenho', user: USER, password: PASSWORD };
  const inside = (id) => until(() => shows(server, id)('screen === INSIDE'), 10000, 'the page after the login');
  try {
    sites.reset();
    sites.account.kept = { user: USER, password: PASSWORD, unit: 'Matriz' };
    const system = await server.add({ name, url: sites.url('/desenho/') });
    // A primeira entrada, que mostra à One Door a tela de fora e a de dentro deste site.
    let id = (await open(server, system)).id;
    await ready(server, id);
    await press(server, view, id, 'Entrar');
    await inside(id);
    assert.equal((await post(server, id, 'signed-in')).note.code, 'asked_again');
    await post(server, id, 'confirm', { inside: false, always: true });
    await close(server, id);
    view.close();

    // O que uma versão antiga guardou deste site, quando só enxergava um campo por vez: o usuário e a senha "no primeiro
    // campo". Na tela que hoje se vê, com todos os campos, a senha cairia no campo do usuário.
    const origin = new URL(system.url).origin;
    const blind = [
      { do: 'fill', origin, el: { tag: 'input', auto: 'off', place: 0 }, key: 'f1' },
      { do: 'fill', origin, secret: true, el: { tag: 'input', type: 'password', auto: 'off', masked: true, place: 0 }, key: 'f2' },
      { do: 'enter', last: true },
    ];
    await server.halt();
    const store = openStore(path.join(server.data, 'onedoor.db'));
    const logins = createLogins({ store, secrets: createSecrets(path.join(server.data, 'key')) });
    await logins.learn(system.id, { steps: blind });
    await logins.save(system.id, { f1: USER, f2: PASSWORD });
    store.close();
    await server.restart();
    view = await watch(server);
    sites.reports.length = 0;

    // A senha guardada não serve para esta tela: ela não entra em campo nenhum, e o site não recebe nada.
    const stopped = await ready(server, (await open(server, system)).id);
    id = stopped.id;
    assert.deepEqual([stopped.signin, stopped.verdict, stopped.note.code, sites.reports.length], ['changed', 'outside', 'login_lost', 0]);
    assert.deepEqual(await shows(server, id)(DRAWN), [USER, '', '']);
    // A pessoa só clica em Entrar, porque o site lembra o resto. O "Já entrei" troca os passos que falharam por esse clique.
    await press(server, view, id, 'Entrar');
    await inside(id);
    const taught = await post(server, id, 'signed-in');
    assert.deepEqual([taught.verdict, taught.note.code, taught.learned], ['inside', 'learned_alone', false]);
    assert.deepEqual(await loginOf(server, name), { can: true, why: null, click: true, saved: true, paused: null });
    await close(server, id);

    // Dali em diante ela entra sozinha, para uma pessoa e para uma IA.
    sites.reports.length = 0;
    const person = await ready(server, (await open(server, system)).id);
    assert.deepEqual([person.signin, person.verdict], ['entered', 'inside']);
    await close(server, person.id);
    const ai = await operate(server, system);
    const there = await ai.ready();
    assert.deepEqual([there.signin, there.verdict, sites.reports], ['entered', 'inside', [sent, sent]]);
    await ai.close();

    // O site esqueceu tudo, como depois de uma limpeza do navegador. O botão sozinho não entra mais, e o que a pessoa digitar
    // vira os passos novos, que esperam o usuário e a senha dela.
    sites.reset();
    sites.account.kept = {};
    const fell = await ready(server, (await open(server, system)).id);
    id = fell.id;
    assert.deepEqual([fell.signin, fell.verdict, sites.reports], ['refused', 'outside', [{ site: 'desenho', user: '', password: '' }]]);
    for (const [field, text] of [['Usuário', USER], ['Senha', PASSWORD]]) {
      await press(server, view, id, field);
      await until(() => shows(server, id)(`listening === '${field}'`), 10000, 'the site to listen to the field');
      view.type(text);
      await until(() => shows(server, id)(`heard('${field}') === ${JSON.stringify(text)}`), 10000, 'the whole text in the site');
    }
    await press(server, view, id, 'Entrar');
    await inside(id);
    const typed = await post(server, id, 'signed-in');
    assert.deepEqual([typed.verdict, typed.learned], ['inside', true]);
    const { login } = ok(await server.web('GET', `/api/systems/${system.id}/login`));
    assert.deepEqual([login.click, login.saved, login.fields.map((field) => [field.label, field.secret])], [undefined, false, [['Usuário', false], ['Senha', true]]]);
    ok(await server.web('POST', `/api/systems/${system.id}/login`, { values: { f1: USER, f2: PASSWORD } }));
    await close(server, id);

    // Campos sem nome nenhum: o usuário e a senha entram pelo lugar de cada um na tela.
    sites.reports.length = 0;
    const again = await ready(server, (await open(server, system)).id);
    assert.deepEqual([again.signin, again.verdict, sites.reports], ['entered', 'inside', [sent]]);
    await close(server, again.id);
    assert.ok(!server.logs().includes('Sénha 1'));
  } finally {
    view.close();
    await server.stop();
  }
});

test('a code after the password stays with the person, and a dialog before the login is answered first', async () => {
  sites.reset();
  const server = await boot();
  const view = await watch(server);
  try {
    const system = await server.add({ name: 'Estoque', url: sites.url('/duplo/') });
    const id = (await open(server, system)).id;
    await ready(server, id);
    signIn(view, USER, PASSWORD);
    await sleep(1500);
    view.type('123456');
    view.key('Enter', 'Enter');
    await address(server, (url) => url.endsWith('/duplo/app'), 'the page after the code');
    assert.equal((await post(server, id, 'signed-in')).note.code, 'asked_again');
    assert.equal((await post(server, id, 'confirm', { inside: false, always: true })).learned, true);
    // O código não está entre os campos: ele muda a cada vez.
    const { login } = ok(await server.web('GET', `/api/systems/${system.id}/login`));
    assert.deepEqual(login.fields.map((field) => field.secret), [false, true]);
    ok(await server.web('POST', `/api/systems/${system.id}/login`, { values: { f1: USER, f2: PASSWORD } }));
    sites.reports.length = 0;
    await post(server, id, 'signin');
    const waiting = await ready(server, id);
    assert.deepEqual([waiting.signin, waiting.verdict, waiting.note.code, sites.reports.length], ['unsure', 'unsure', 'login_maybe', 1]);
    view.type('123456');
    view.key('Enter', 'Enter');
    await server.opening((o) => o && o.note && o.note.code === 'back_in', 15000, 'the login to be noticed');
    await until(async () => (await loginOf(server, 'Estoque')).paused === null, 3000, 'the pause to end');
    await close(server, id);

    // O aviso que o site abre antes de tudo: ninguém espera por uma tela que só aparece depois da resposta.
    const other = await server.add({ name: 'Manutenção', url: sites.url('/aviso/') });
    const asked = Date.now();
    const ai = await operate(server, other);
    const behind = await ai.ready();
    assert.ok(Date.now() - asked < 15000, `${Date.now() - asked} ms`);
    assert.deepEqual([behind.verdict, behind.dialog.kind, behind.dialog.message], ['unsure', 'alert', 'Sistema em manutenção no domingo']);
    assert.deepEqual(await ai.act('dialog', { accept: true }), { answered: 'alert' });
    await until(async () => (await ai.act('snapshot')).snapshot.includes('Senha'), 10000, 'the page behind the dialog');
    await close(server, ai.id);
  } finally {
    view.close();
    await server.stop();
  }
});

test('a site that drops the login when the page reloads: signed in again for an AI, and offered to a person', async () => {
  sites.reset();
  const server = await boot();
  const view = await watch(server);
  const logins = () => sites.reports.filter((r) => r.site === 'recarrega').length;
  try {
    const system = await server.add({ name: 'Consultório', url: sites.url('/recarrega/') });
    const { id } = await open(server, system);
    assert.equal((await ready(server, id)).note.code, 'sign_in');
    signIn(view, USER, PASSWORD);
    await address(server, (url) => url.endsWith('/recarrega/'), 'the first page');
    assert.equal((await post(server, id, 'signed-in')).note.code, 'asked_again');
    assert.equal((await post(server, id, 'confirm', { inside: false, always: true })).learned, true);
    ok(await server.web('POST', `/api/systems/${system.id}/login`, { values: { f1: USER, f2: PASSWORD } }));
    await close(server, id);

    // Pelo menu nada cai, e a página de trocar a senha não é confundida com a de entrar.
    const ai = await operate(server, system);
    assert.deepEqual([(await ai.ready()).verdict, (await ai.seen()).signin, logins()], ['inside', 'entered', 2]);
    await ai.act('click', { ref: ref(await ai.snap(), /link "Pacientes"/) });
    const account = await ai.act('click', { ref: ref(await ai.snap(), /link "Minha conta"/) });
    assert.match(account.url, /\/recarrega\/conta$/);
    await sleep(3500);
    assert.deepEqual([(await ai.seen()).verdict, logins(), (await ai.act('read')).happened], ['inside', 2, undefined]);
    // Um endereço digitado recarrega a página, e o login cai. A IA recebe a tela de dentro e fica sabendo o que houve.
    const news = [];
    const heard = (answer) => (news.push(...(answer.happened || [])), answer);
    heard(await ai.act('goto', { url: sites.url('/recarrega/agenda') }));
    let first = '';
    await until(async () => /link "Pacientes"/.test((first = heard(await ai.act('snapshot')).snapshot)), 60000, 'the system signed in again');
    assert.match(first, /button "Nova consulta"/, 'the first reading after signing in again is the whole page');
    assert.deepEqual([news, logins(), (await ai.seen()).verdict], [[{ login: 'entered' }], 3, 'inside']);
    await ai.close();

    // Com uma pessoa, a One Door não digita nada sozinha no meio do uso.
    const person = await ready(server, (await open(server, system)).id);
    assert.deepEqual([person.signin, logins()], ['entered', 4]);
    ok(await server.web('POST', `/api/openings/${person.id}/act`, { cmd: 'nav', args: { action: 'reload' } }));
    const lost = await server.opening((o) => o && o.verdict === 'outside', 20000, 'the fall');
    await sleep(2500);
    assert.deepEqual([lost.note.code, lost.signin, logins()], ['login_lost', null, 4]);
    await post(server, person.id, 'signin');
    await server.opening((o) => o && o.state === 'open' && o.verdict === 'inside', 60000, 'the saved password at her request');
    assert.equal(logins(), 5);
    await close(server, person.id);
    await noBrowser(server);
  } finally {
    view.close();
    await server.stop();
  }
});

test('a system in two parts asks for the login in the middle of the use and goes back to the page asked for', async () => {
  sites.reset();
  const server = await boot();
  const view = await watch(server);
  const logins = () => sites.reports.filter((r) => r.site === 'casca').length;
  const list = async (ai, heard = (answer) => answer) => {
    heard(await ai.act('click', { ref: ref(await ai.snap(), /link "Alunos"/) }));
    let seen = '';
    await until(async () => /button "Filtrar"/.test((seen = heard(await ai.act('snapshot')).snapshot)), 60000, 'the old list in its frame');
    return seen;
  };
  try {
    const system = await server.add({ name: 'Escola', url: sites.url('/casca/') });
    const { id } = await open(server, system);
    assert.equal((await ready(server, id)).note.code, 'sign_in');
    signIn(view, USER, PASSWORD);
    await address(server, (url) => url.endsWith('/casca/'), 'the first page');
    assert.deepEqual(await teach(server, system, id, [USER, PASSWORD]), ['Usuário', 'Senha']);
    await close(server, id);

    // Com a sessão da parte antiga viva, a lista abre no quadro e nada cai: o campo de senha dela não é um pedido de login.
    const alive = await operate(server, system);
    assert.deepEqual([(await alive.ready()).verdict, logins()], ['inside', 1]);
    await list(alive);
    await sleep(3500);
    assert.deepEqual([logins(), (await alive.act('read')).happened], [1, undefined]);
    await alive.close();
    assert.deepEqual([(await server.system('Escola')).state, (await loginOf(server, 'Escola')).paused], ['connected', null]);

    // A sessão da parte antiga vence. A casca continua parecendo a de dentro, e o pedido de login só vem com a lista. A One
    // Door entra, o site volta para a página pedida e ela reconhece a entrada, mesmo com o campo de senha que a lista tem.
    sites.forget('antigo');
    const ai = await operate(server, system);
    assert.deepEqual([(await ai.ready()).verdict, logins()], ['inside', 1]);
    const news = [];
    await list(ai, (answer) => (news.push(...(answer.happened || [])), answer));
    const back = await ai.seen();
    assert.deepEqual([news, logins(), back.verdict, back.signin], [[{ login: 'entered' }], 2, 'inside', 'entered']);
    assert.match(back.url, /\/casca\/cadastros\/alunos$/);
    assert.match(server.logs(), /saved login of Escola: entered \(the site went back to a page the use had asked for\)/);
    // A última olhada vê essa mesma tela e não marca o sistema como sem login.
    await ai.close();
    assert.deepEqual([(await server.system('Escola')).state, (await loginOf(server, 'Escola')).paused], ['connected', null]);

    // O site manda quem entrou para outra lista, que o uso não tinha pedido. Esse endereço só apareceu depois da senha e não
    // prova nada: a dúvida fica, o log diz por quê, e uma pessoa decide.
    sites.account.astray = true;
    sites.forget('antigo');
    const lost = await operate(server, system);
    await lost.ready();
    await lost.act('click', { ref: ref(await lost.snap(), /link "Alunos"/) });
    const doubt = await until(async () => ((await lost.seen()).signin === 'unsure' ? lost.seen() : null), 60000, 'the doubt');
    assert.deepEqual([doubt.verdict, logins(), (await loginOf(server, 'Escola')).paused], ['unsure', 3, 'unsure']);
    assert.match(doubt.url, /\/casca\/cadastros\/turmas$/);
    assert.match(server.logs(), /saved login of Escola: unsure \(then came another address, \d kind\(s\) of field, one that hides the text\)/);
    await lost.close();
    sites.account.astray = false;
    ok(await server.web('POST', `/api/systems/${system.id}/login/resume`, {}));

    // Com a senha trocada no site, a volta não acontece: a recusa continua sendo uma recusa, e a senha sai uma vez só.
    sites.account.password = 'outra senha';
    sites.forget('antigo');
    const late = await operate(server, system);
    await late.ready();
    await late.act('click', { ref: ref(await late.snap(), /link "Alunos"/) });
    const refused = await until(async () => ((await late.seen()).signin === 'refused' ? late.seen() : null), 60000, 'the refusal');
    await sleep(3000);
    assert.deepEqual([refused.verdict, logins(), (await loginOf(server, 'Escola')).paused], ['outside', 4, 'refused']);
    await late.close();
    assert.ok(!server.logs().includes('Sénha 1') && !server.logs().includes('/casca/'), 'nothing of the site reaches the log');
    await noBrowser(server);
  } finally {
    view.close();
    await server.stop();
  }
});

test('a site that is still loading, a bar that never moves and the page on the way out of a session', async () => {
  sites.reset();
  const server = await boot({ ONEDOOR_SETTLE_SECONDS: '40' });
  const view = await watch(server);
  try {
    // Enquanto a barra anda, a tela não vale: nem para reconhecer o login, nem para fechar o navegador.
    const talk = await server.add({ name: 'Conversas', url: sites.url('/carrega/') });
    const { id } = await open(server, talk);
    await ready(server, id);
    await tap(server, view, id, '#ler');
    assert.equal((await post(server, id, 'signed-in')).note.code, 'confirm', 'closing waited for the site to keep the login');
    await post(server, id, 'confirm', { inside: true });
    const kept = screens(server, talk.id);
    assert.deepEqual([kept.outside.length, kept.inside.length], [1, 1]);
    assert.ok(kept.outside[0].features.includes('button:ler o codigo') && kept.inside[0].features.includes('button:nova conversa'));
    await close(server, id);
    const again = await ready(server, (await open(server, talk)).id);
    assert.equal(again.verdict, 'inside');
    await close(server, again.id);

    // Uma barra que faz parte da página não segura a abertura até o limite.
    const still = await server.add({ name: 'Espaço', url: sites.url('/carrega/?enfeite') });
    const begun = Date.now();
    const calm = await ready(server, (await open(server, still)).id);
    assert.ok(Date.now() - begun < 30000, 'a bar that stands still is part of the page');
    await close(server, calm.id);

    // Quando a sessão acaba, este site mostra outra página por uns segundos antes da tela de login.
    const mailer = await server.add({ name: 'Mensageiro', url: sites.url('/saida/') });
    const first = await ready(server, (await open(server, mailer)).id);
    signIn(view, 'ana');
    await server.opening((o) => o && sites.reports.some((r) => r.site === 'saida'), 20000, 'the form');
    await sleep(800);
    await teach(server, mailer, first.id, ['ana', 'segredo']);
    await close(server, first.id);
    sites.forget('saida');
    const ai = await operate(server, mailer);
    const there = await ai.ready();
    assert.deepEqual([there.verdict, there.signin], ['inside', 'entered']);
    await ai.close();
    await noBrowser(server);
  } finally {
    view.close();
    await server.stop();
  }
});

test('a request the site refuses is told, and what is not a refusal is not', async () => {
  sites.reset();
  const server = await boot();
  const view = await watch(server);
  try {
    const system = await server.add({ name: 'Atendimento', url: sites.url('/recusa/') });
    const ai = await operate(server, system);
    await ai.ready();
    const page = await ai.snap();
    const press = async (name) => {
      const { happened } = await ai.act('click', { ref: ref(page, new RegExp(`button "${name}"`)) });
      await until(async () => /pronto/.test((await ai.act('read')).text), 5000, 'the answer to reach the page');
      return happened;
    };
    const told = () => view.seen.messages.filter((m) => m.t === 'notice' && m.code === 'site_refused').map((m) => m.detail);
    // O sistema que explica a recusa, uma consulta e um medidor de outro endereço.
    for (const name of ['Entrar com senha errada', 'Consultar', 'Medir acesso']) assert.equal(await press(name), undefined, name);
    assert.deepEqual(told(), []);
    assert.deepEqual(await press('Pedir código'), [{ refused: `127.0.0.1:${sites.port}`, status: 403 }]);
    // Neste, o navegador pergunta antes se pode enviar, e a recusa vem na pergunta.
    assert.deepEqual(await press('Pedir por outro endereço'), [{ refused: `127.0.0.1:${sites.gate()}` }]);
    assert.deepEqual([sites.hits.filter((hit) => hit.endsWith('recusado')), told()], [['OPTIONS recusado'], [403, null]]);
    assert.equal(await press('Pedir código'), undefined, 'once a minute for each address');
    await ai.close();
  } finally {
    view.close();
    await server.stop();
  }
});

test('icons made of letters stay out of the reading, and their buttons can still be clicked', async () => {
  sites.reset();
  const server = await boot();
  try {
    const system = await server.add({ name: 'Vendas', url: sites.url('/icones/') });
    const ai = await operate(server, system);
    await ai.ready();
    const page = await ai.snap();
    const { text } = await ai.act('read');
    for (const reading of [page, text]) assert.doesNotMatch(reading, /[\ue000-\uf8ff]/);
    assert.match(page, /link "Aplicativos" \[ref=e\d+\]/);
    assert.match(page, /link "Pedidos" \[ref=e\d+\]/);
    assert.match(text, /Aplicativos[\s\S]*Total do dia: 12/);
    const pressed = await ai.act('click', { ref: ref(page, /^\s*- button (\[[^\]]*\] )*\[ref=e\d+\]/) });
    assert.equal(pressed.title, 'clicado');
    await ai.close();
  } finally {
    await server.stop();
  }
});

test('nothing that was seen or downloaded stays on the disk, and the login does', async () => {
  sites.reset();
  const server = await boot();
  const view = await watch(server);
  // Os arquivos da pasta de dados que contêm um texto, nos dois jeitos em que o Chromium escreve. No Windows, o navegador
  // aberto tranca os bancos dele: com "open", o que não dá para ler agora fica de fora.
  const windows = process.platform === 'win32';
  const holding = (text, { open: using = false } = {}) => {
    const has = (file) => {
      try {
        const data = fs.readFileSync(file);
        return [text, Buffer.from(text, 'utf16le')].some((bytes) => data.includes(bytes));
      } catch (error) {
        if (using && windows && error.code === 'EBUSY') return false;
        throw error;
      }
    };
    const files = fs.readdirSync(server.data, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile());
    return files.map((entry) => path.join(entry.parentPath, entry.name)).filter(has).map((file) => path.relative(server.data, file));
  };
  try {
    const system = await server.add({ name: 'Escola', url: sites.url('/senha/') });
    const { id } = await open(server, system);
    await ready(server, id);
    signIn(view, 'ana@escola.test');
    await address(server, (url) => url.endsWith('/senha/'), 'the panel after signing in');
    await post(server, id, 'signed-in');
    await post(server, id, 'confirm', { inside: true });
    await close(server, id);

    const ai = await operate(server, system);
    await ai.ready();
    const temp = path.join('tmp', `open-${ai.id}`) + path.sep;
    const downloads = path.join(server.data, temp, 'downloads');
    const size = () => fs.readdirSync(downloads).reduce((total, name) => total + fs.statSync(path.join(downloads, name)).size, 0);
    const discard = async (which) => ok(await server.api('POST', `/api/openings/${ai.id}/downloads/${which}/delete`, {}));

    // Um arquivo que ainda está chegando: o download para, e nem o pedaço que já veio fica.
    await ai.act('goto', { url: sites.url('/operar/') });
    await ai.act('click', { ref: ref(await ai.snap(), /link "Baixar arquivo enorme"/) });
    await until(() => size() > 1048576, 15000, 'a piece of the big file');
    assert.deepEqual([(await discard(1)).deleted, (await ai.seen()).downloads], [1, []]);
    await until(() => size() === 0, 10000, 'the piece to go away');
    await sleep(1500);
    assert.deepEqual((await ai.seen()).downloads, [], 'the download does not come back');

    // Um PDF visto na tela, a cópia dele guardada em Arquivos e uma planilha.
    await ai.act('goto', { url: sites.url('/janelas/boleto.pdf') });
    await until(async () => (await ai.act('read')).pdf, 15000, 'the PDF on the screen');
    await ai.act('press', { key: 'Control+P' });
    await until(async () => (await ai.seen()).downloads.at(-1)?.state === 'done', 20000, 'the PDF among the files');
    await ai.act('goto', { url: sites.url('/arquivos/') });
    await ai.act('click', { ref: ref(await ai.snap(), /link "Baixar planilha"/) });
    await until(async () => (await ai.seen()).downloads.length === 2 && (await ai.seen()).downloads[1].state === 'done', 15000, 'the sheet');
    // Um texto digitado em um campo comum, outro em um endereço e uma aba fechada, com tempo para o navegador anotar tudo.
    await ai.act('goto', { url: sites.url('/operar/') });
    const form = await ai.snap();
    await ai.act('fill', { ref: ref(form, /textbox "Nome do aluno"/), text: 'Zuleica Inventada' });
    await ai.act('click', { ref: ref(form, /button "Salvar"/) });
    await ai.act('goto', { url: sites.url('/senha/?busca=matricula-inventada') });
    await ai.act('tabs', { open: sites.url('/operar/relatorio') });
    await ai.act('tabs', { close: 1 });
    // O Windows mantém, em uma pasta da conta, a lista que cada programa mostra na barra de tarefas.
    const taskbar = windows && path.join(process.env.APPDATA, 'Microsoft', 'Windows', 'Recent', 'CustomDestinations');
    const listed = () => fs.readdirSync(taskbar).filter((name) => fs.readFileSync(path.join(taskbar, name)).includes(Buffer.from('operar/relatorio', 'utf16le')));
    if (windows) await until(() => listed().length, 20000, 'the browser to write the list of the taskbar');
    else await until(() => holding('Zuleica Inventada').length && holding('matricula-inventada').length, 20000, 'the browser to write them down');
    const during = holding('Boleto inventado', { open: true });
    assert.ok(during.length && during.every((file) => file.startsWith(temp)), `the copies live with the opening: ${during}`);
    const [print] = (await ai.seen()).downloads;
    await discard(print.id);
    assert.deepEqual([(await ai.seen()).downloads.length, fs.readdirSync(downloads).length], [1, 1]);
    await ai.close();
    assert.equal(view.seen.messages.find((m) => m.t === 'ended' && m.id === ai.id).files, 1);
    for (const text of ['Boleto inventado', '%PDF-', 'Aluno inventado', 'Zuleica Inventada', 'matricula-inventada', 'operar/relatorio', 'ana@escola.test']) {
      assert.deepEqual(holding(text), [], text);
    }
    if (windows) assert.deepEqual(listed(), [], 'the list of the taskbar');
    assert.deepEqual([fs.readdirSync(path.join(server.data, 'tmp')), fs.existsSync(path.join(server.data, 'cache'))], [[], false]);

    const back = await ready(server, (await open(server, system)).id);
    assert.equal(back.verdict, 'inside');
    await close(server, back.id);
  } finally {
    view.close();
    await server.stop();
  }
});
