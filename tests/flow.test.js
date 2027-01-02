'use strict';
// A fila, a API e a tela compartilhada, com um processo de abertura de mentira (tests/fake-driver.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const os = require('node:os');
const { DatabaseSync } = require('node:sqlite');
const { startServer, startMail, until, sleep } = require('./helpers');
const { startProxy } = require('./sites');

const FAKE = path.join(__dirname, 'fake-driver.js');
const PNG_BYTES = 67; // a imagem de um ponto que o processo de mentira devolve
const boot = (env = {}) => {
  const log = path.join(require('node:os').tmpdir(), `od-fake-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.log`);
  return startServer({ env: { ONEDOOR_DRIVER: FAKE, FAKE_LOG: log, ONEDOOR_RECHECK_SECONDS: '0.3', ...env } }).then((server) => {
    server.fake = () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').map((line) => JSON.parse(line)) : []);
    const stop = server.stop;
    server.stop = async () => {
      await stop();
      fs.rmSync(log, { force: true });
    };
    return server;
  });
};
const ok = (reply) => {
  assert.equal(reply.status, 200, JSON.stringify(reply.body));
  return reply.body;
};
const open = async (server, system, extra = {}) => ok(await server.web('POST', '/api/open', { system: system.id, ...extra })).opening;
const ready = (server, id) => server.opening((o) => o && o.id === id && o.state === 'open' && o.verdict, 15000, 'opening ready');
const closed = (server) => server.opening((o) => !o, 15000, 'opening closed');
// O que uma IA vê de uma abertura, pelo socket da máquina.
const seen = async (server, id) => ok(await server.api('GET', `/api/openings/${id}`)).opening;
const ended = (server, id) => until(async () => ((await seen(server, id)).state === 'closed' ? seen(server, id) : null), 15000, 'the opening to end');
const settled = (server, id) => until(async () => ((await seen(server, id)).verdict ? seen(server, id) : null), 15000, 'the first reading');
const aiOpen = async (server, system, extra = {}) => ok(await server.api('POST', '/api/open', { system: system.id, ...extra })).opening;
// Uma pessoa entra pela primeira vez e confirma: o sistema fica conectado, com as duas telas guardadas.
async function connect(server, system, view) {
  const id = (await open(server, system)).id;
  await ready(server, id);
  view.type('login');
  await until(() => server.fake().some((e) => e.input && e.input.text === 'login'), 5000, 'typed login');
  ok(await server.web('POST', `/api/openings/${id}/signed-in`, {}));
  ok(await server.web('POST', `/api/openings/${id}/confirm`, { inside: true }));
  ok(await server.web('POST', `/api/openings/${id}/close`, {}));
  await closed(server);
  assert.equal((await server.system(system.name)).state, 'connected');
}
// Uma pessoa entra com usuário e senha, confirma e guarda os dois. O fechamento apaga o login do site: a próxima abertura
// encontra a tela de login.
async function teach(server, system, view, password) {
  const id = (await open(server, system)).id;
  await ready(server, id);
  view.type('enter');
  await until(() => server.fake().some((e) => e.input && e.input.text === 'enter'), 5000, 'typed login');
  ok(await server.web('POST', `/api/openings/${id}/signed-in`, {}));
  assert.equal(ok(await server.web('POST', `/api/openings/${id}/confirm`, { inside: true })).opening.learned, true);
  ok(await server.web('POST', `/api/systems/${system.id}/login`, { values: { f1: 'ana', f2: password } }));
  await leave(server, id);
  forgotten(server, system);
}
const leave = async (server, id) => {
  ok(await server.web('POST', `/api/openings/${id}/close`, {}));
  await closed(server);
};
const attempts = (server) => server.fake().filter((e) => e.signin).map((e) => e.signin);
// O site esquece o login, como quando a sessão vence ou o celular desconecta o aparelho.
const forgotten = (server, system) => fs.writeFileSync(path.join(server.data, 'profiles', String(system.id), 'fake.json'), JSON.stringify({ inside: false }));
// O que o site lembra de uma abertura para a outra. "stuck": ele esqueceu o usuário e a senha, e o botão dele não basta mais.
const site = (server, system, memory) => fs.writeFileSync(path.join(server.data, 'profiles', String(system.id), 'fake.json'), JSON.stringify(memory));
const settings = (mail, extra = {}) => ({ to: 'ana@escola.test, bia@escola.test', host: '127.0.0.1', port: mail.port, user: mail.user, password: mail.password, address: 'https://portas.escola.test', ...extra });

test('page, version and cadastro', async () => {
  const server = await boot();
  try {
    const page = await server.web('GET', '/');
    assert.equal(page.status, 200);
    assert.match(page.headers['content-type'], /text\/html/);
    assert.match(page.body, /<title>One Door<\/title>/);
    for (const file of ['/app.js', '/style.css', '/icon.svg']) assert.equal((await server.web('GET', file)).status, 200, file);
    assert.equal((await server.web('GET', '/server/main.js')).status, 404);
    assert.equal((await server.web('GET', '/../package.json')).status, 404);
    const version = ok(await server.api('GET', '/api/version'));
    assert.match(version.version, /^\d+\.\d+\.\d+$/);

    const bad = await server.web('POST', '/api/systems', { name: '', url: 'https://a.test' });
    assert.deepEqual([bad.status, bad.body.error], [400, 'name_required']);
    const a = await server.add({ name: 'WhatsApp Vendas', url: 'keeps.test', types: 'mensageria, whatsapp' });
    assert.deepEqual([a.url, a.types, a.state], ['https://keeps.test/', ['mensageria', 'whatsapp'], 'new']);
    assert.equal(a.outside, undefined, 'the saved screens never leave the server');
    const twin = await server.web('POST', '/api/systems', { name: 'whatsapp vendas', url: 'https://b.test' });
    assert.deepEqual([twin.status, twin.body.error], [400, 'name_taken']);
    const edited = ok(await server.web('POST', `/api/systems/${a.id}`, { types: 'whatsapp' })).system;
    assert.deepEqual([edited.types, edited.name], [['whatsapp'], 'WhatsApp Vendas']);
    const found = ok(await server.api('GET', '/api/systems?type=whatsapp&name=vendas')).systems;
    assert.equal(found.length, 1);
    assert.equal((await server.web('POST', '/api/systems/999', { name: 'x' })).status, 404);
    const broken = await server.web('POST', '/api/systems', undefined, { 'content-type': 'application/json', 'content-length': '0' });
    assert.equal(broken.body.error, 'name_required');
    ok(await server.web('POST', `/api/systems/${a.id}/delete`, {}));
    assert.equal((await server.state()).systems.length, 0);
  } finally {
    await server.stop();
  }
});

test('the local command lists, shows what is open, the history and the version', async () => {
  const server = await boot();
  try {
    const sales = await server.add({ name: 'WhatsApp Vendas', url: 'keeps.test', types: 'mensageria, whatsapp' });
    await server.add({ name: 'Escola Sul', url: 'asks.test', types: 'turmas' });
    const run = async (...args) => {
      const result = await server.command(args);
      return { ...result, json: result.out.trim().startsWith('{') ? JSON.parse(result.out) : null };
    };
    const all = await run('list');
    assert.deepEqual([all.code, all.json.systems.map((s) => s.name)], [0, ['Escola Sul', 'WhatsApp Vendas']]);
    assert.deepEqual((await run('list', '--type', 'Mensageria', '--name', 'vendas')).json.systems.map((s) => s.id), [sales.id]);
    assert.deepEqual((await run('list', '--type', 'financeiro')).json.systems, []);
    assert.equal(all.json.systems[0].outside, undefined, 'the saved screens never leave the server');

    const idle = await run('status');
    assert.deepEqual([idle.code, idle.json], [0, { opening: null, waiting: [], watching: 0 }]);
    const opening = await open(server, sales);
    await ready(server, opening.id);
    const busy = (await run('status')).json;
    assert.deepEqual([busy.opening.id, busy.opening.name, busy.opening.actor], [opening.id, 'WhatsApp Vendas', 'person']);
    ok(await server.web('POST', `/api/openings/${opening.id}/close`, {}));
    await closed(server);
    const history = await run('history', '--limit', '5');
    assert.deepEqual([history.code, history.json.openings.map((o) => [o.name, o.result])], [0, [['WhatsApp Vendas', 'closed']]]);

    const version = await run('version');
    assert.match(version.json.version, /^\d+\.\d+\.\d+$/);
    assert.equal(version.json.caged, false);

    // Uso errado, serviço fora do ar e ajuda.
    assert.deepEqual(
      [(await run('open')).code, (await run('list', '--nope')).code, (await run('history', '--limit', '0')).code, (await run('history', '--limit', '501')).code],
      [2, 2, 2, 2],
    );
    const help = await run('help');
    assert.deepEqual([help.code, /^Usage: onedoor/.test(help.out)], [0, true]);
    assert.equal((await run()).code, 2);
    await server.halt();
    const away = await run('status');
    assert.deepEqual([away.code, away.out, /is not running.*node onedoor\.js start/.test(away.err)], [3, '', true]);
  } finally {
    await server.stop();
  }
});

test('only the page itself may send requests', async () => {
  const server = await boot();
  try {
    const foreign = await server.web('POST', '/api/systems', { name: 'A', url: 'https://a.test' }, { origin: 'https://evil.test' });
    assert.deepEqual([foreign.status, foreign.body.error], [403, 'bad_origin']);
    const same = await server.web('POST', '/api/systems', { name: 'A', url: 'https://a.test' }, { origin: `http://127.0.0.1:${server.port}` });
    assert.equal(same.status, 200);
    const refused = await new Promise((resolve) => {
      const req = http.request({
        host: '127.0.0.1',
        port: server.port,
        path: '/ws',
        headers: { connection: 'Upgrade', upgrade: 'websocket', origin: 'https://evil.test', 'sec-websocket-version': '13', 'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==' },
      });
      req.on('response', (res) => resolve(res.statusCode));
      req.on('upgrade', () => resolve('upgraded'));
      req.on('error', () => resolve('error'));
      req.end();
    });
    assert.equal(refused, 403);
    const big = await server.web('POST', '/api/systems', { name: 'B', url: 'https://b.test', types: 'x'.repeat(70000) });
    assert.equal(big.body.error, 'too_large');
  } finally {
    await server.stop();
  }
});

test('a request that came by an address One Door does not know is refused', async () => {
  const server = await boot();
  // Um site aberto no navegador comum de alguém pode apontar o próprio nome para esta máquina: o pedido chega, com outro nome.
  const asked = (host, method = 'GET', where = '/') => server.web(method, where, method === 'POST' ? { name: 'A', url: 'https://a.test' } : undefined, { host, origin: `http://${host}` });
  const knock = (host) =>
    new Promise((resolve) => {
      const headers = { host, origin: `http://${host}`, connection: 'Upgrade', upgrade: 'websocket', 'sec-websocket-version': '13', 'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==' };
      const req = http.request({ host: '127.0.0.1', port: server.port, path: '/ws', headers });
      req.on('response', (res) => (res.resume(), resolve(res.statusCode)));
      req.on('upgrade', (res, socket) => (socket.destroy(), resolve('upgraded')));
      req.on('error', () => resolve('error'));
      req.end();
    });
  try {
    for (const host of [`127.0.0.1:${server.port}`, `localhost:${server.port}`, `[::1]:${server.port}`]) assert.equal((await asked(host)).status, 200, host);
    const page = await asked('portas.escola.test');
    assert.deepEqual([page.status, /node onedoor\.js settings set --address https:\/\/portas\.escola\.test\//.test(page.body)], [421, true]);
    assert.doesNotMatch((await asked('"><script>alert(1)</script>.test')).body, /[<>"]/);
    for (const [method, where] of [['GET', '/api/state'], ['POST', '/api/systems'], ['GET', '/app.js']]) {
      const refused = await asked('portas.escola.test', method, where);
      assert.deepEqual([refused.status, refused.body.error], [421, 'unknown_host'], where);
    }
    assert.equal(await knock('portas.escola.test'), 403);
    assert.equal((await server.state()).systems.length, 0);
    // O endereço que está em Configurações é o de um proxy na frente da página.
    ok(await server.api('POST', '/api/settings', { address: 'https://portas.escola.test' }));
    assert.equal((await asked('portas.escola.test')).status, 200);
    assert.equal(await knock('portas.escola.test'), 'upgraded');
    assert.equal((await asked('outra.escola.test')).status, 421);
    // O canal do comando não passa por endereço nenhum, e só ele desliga o serviço.
    assert.equal((await server.web('POST', '/api/stop', {})).status, 404);
  } finally {
    await server.stop();
  }
});

test('first login: open, sign in, test by reopening and confirm', async () => {
  const server = await boot();
  const one = server.viewer();
  const two = server.viewer();
  try {
    await one.ready();
    await two.ready();
    const system = await server.add({ name: 'Painel', url: 'https://keeps.test/' });
    const opening = await open(server, system);
    const first = await ready(server, opening.id);
    assert.deepEqual([first.actor, first.note.code, first.verdict], ['person', 'sign_in', 'unsure']);
    assert.equal((await server.system('Painel')).state, 'new');

    // Todos veem a mesma tela, e quem não está olhando não recebe quadros.
    one.watch();
    await until(() => one.seen.frames > 0, 5000, 'first frame');
    assert.equal(two.seen.frames, 0);
    two.watch();
    await until(() => two.seen.frames > 0 && two.seen.state.watching === 2, 5000, 'second viewer');
    assert.equal(one.seen.lastFrame.subarray(0, 2).toString('hex'), 'ffd8');

    // Teclado e mouse dos dois chegam ao mesmo navegador.
    one.click(100, 200);
    two.type('login');
    await until(() => server.fake().some((e) => e.input && e.input.t === 'x' && e.input.text === 'login'), 5000, 'typed text');
    assert.deepEqual(server.fake().filter((e) => e.input && e.input.t !== 'x').map((e) => e.input.t), ['m', 'd', 'u']);

    const tested = ok(await server.web('POST', `/api/openings/${opening.id}/signed-in`, {})).opening;
    assert.deepEqual([tested.state, tested.note.code], ['open', 'confirm']);
    assert.equal(server.fake().filter((e) => e.start).length, 2, 'the browser was closed and opened again');
    const done = ok(await server.web('POST', `/api/openings/${opening.id}/confirm`, { inside: true })).opening;
    assert.deepEqual([done.note.code, done.verdict], ['saved', 'inside']);
    const saved = await server.system('Painel');
    assert.deepEqual([saved.state, saved.asks], ['connected', false]);
    await until(async () => !(await server.state()).opening.note, 12000, 'the success note to go away');

    ok(await server.web('POST', `/api/openings/${opening.id}/close`, {}));
    await closed(server);
    await until(() => one.seen.messages.some((m) => m.t === 'ended' && m.result === 'closed'), 3000, 'ended message');
    const history = ok(await server.web('GET', '/api/history')).openings;
    assert.deepEqual([history[0].name, history[0].actor, history[0].result], ['Painel', 'person', 'closed']);

    // Da segunda vez em diante a One Door reconhece sozinha.
    const again = await ready(server, (await open(server, system)).id);
    assert.deepEqual([again.verdict, again.note], ['inside', null]);
    two.type('logout');
    await sleep(200);
    ok(await server.web('POST', `/api/openings/${again.id}/close`, {}));
    await closed(server);
    assert.equal((await server.system('Painel')).state, 'login', 'the last look saw the login screen');

    // Login caído: avisa, e percebe sozinha quando a pessoa entra de novo.
    const fallen = await ready(server, (await open(server, system)).id);
    assert.deepEqual([fallen.verdict, fallen.note.code], ['outside', 'login_lost']);
    one.type('login');
    const back = await server.opening((o) => o && o.note && o.note.code === 'back_in', 6000, 'login noticed');
    assert.equal(back.verdict, 'inside');
    assert.equal((await server.system('Painel')).state, 'connected');
  } finally {
    one.close();
    two.close();
    await server.stop();
  }
});

test('a login that falls is noticed at the next opening', async () => {
  const server = await boot();
  try {
    const system = await server.add({ name: 'Painel', url: 'https://keeps.test/' });
    const view = server.viewer();
    await view.ready();
    view.watch();
    const id = (await open(server, system)).id;
    await ready(server, id);
    view.type('login');
    await sleep(150);
    ok(await server.web('POST', `/api/openings/${id}/signed-in`, {}));
    ok(await server.web('POST', `/api/openings/${id}/confirm`, { inside: true }));
    ok(await server.web('POST', `/api/openings/${id}/close`, {}));
    await closed(server);
    assert.equal((await server.system('Painel')).state, 'connected');
    // O site esquece a sessão enquanto o sistema está fechado.
    fs.rmSync(path.join(server.data, 'profiles', String(system.id), 'fake.json'));
    const fallen = await ready(server, (await open(server, system)).id);
    assert.deepEqual([fallen.verdict, fallen.note.code], ['outside', 'login_lost']);
    assert.equal((await server.system('Painel')).state, 'login');
    // "Já entrei" com a tela já reconhecida não precisa reabrir.
    view.type('login');
    await sleep(150);
    const starts = server.fake().filter((e) => e.start).length;
    const quick = ok(await server.web('POST', `/api/openings/${fallen.id}/signed-in`, {})).opening;
    assert.equal(quick.note.code, 'already_in');
    assert.equal(server.fake().filter((e) => e.start).length, starts);
    view.close();
  } finally {
    await server.stop();
  }
});

test('a site that asks for login at every opening', async () => {
  const server = await boot();
  const view = server.viewer();
  try {
    await view.ready();
    view.watch();
    const system = await server.add({ name: 'Clínica', url: 'https://asks.test/' });
    const id = (await open(server, system)).id;
    await ready(server, id);
    view.type('login');
    await sleep(150);
    const tested = ok(await server.web('POST', `/api/openings/${id}/signed-in`, {})).opening;
    assert.equal(tested.note.code, 'asked_again');
    const noted = ok(await server.web('POST', `/api/openings/${id}/confirm`, { inside: false, always: true })).opening;
    assert.equal(noted.note.code, 'asks_always');
    assert.equal((await server.system('Clínica')).asks, true);
    // Clicar antes de entrar não guarda a tela de login como se fosse a de dentro.
    const early = ok(await server.web('POST', `/api/openings/${id}/signed-in`, {})).opening;
    assert.equal(early.note.code, 'still_outside');
    view.type('login');
    await sleep(150);
    const starts = server.fake().filter((e) => e.start).length;
    const kept = ok(await server.web('POST', `/api/openings/${id}/signed-in`, {})).opening;
    assert.equal(kept.note.code, 'saved_asks');
    assert.equal(server.fake().filter((e) => e.start).length, starts, 'no reopening for a site that always asks');
    const saved = await server.system('Clínica');
    assert.deepEqual([saved.state, saved.asks], ['connected', true]);
    ok(await server.web('POST', `/api/openings/${id}/close`, {}));
    await closed(server);
    // Pedido para testar de novo.
    const cleared = ok(await server.web('POST', `/api/systems/${system.id}`, { asks: false })).system;
    assert.equal(cleared.asks, false);
  } finally {
    view.close();
    await server.stop();
  }
});

test('a site that looks the same inside and outside stays in doubt', async () => {
  const server = await boot();
  try {
    const system = await server.add({ name: 'Portal', url: 'https://same.test/' });
    const id = (await open(server, system)).id;
    await ready(server, id);
    const tested = ok(await server.web('POST', `/api/openings/${id}/signed-in`, {})).opening;
    assert.equal(tested.note.code, 'confirm', 'when it cannot tell, the person answers');
    ok(await server.web('POST', `/api/openings/${id}/confirm`, { inside: true }));
    assert.equal((await server.system('Portal')).state, 'connected');
    ok(await server.web('POST', `/api/openings/${id}/close`, {}));
    await closed(server);
    const again = await ready(server, (await open(server, system)).id);
    assert.equal(again.verdict, 'unsure');
    assert.equal(again.note, null);
    assert.equal((await server.system('Portal')).state, 'connected');
    // Mesmo em dúvida, quem sabe que o site pede login toda vez pode dizer isso e já guardar a senha.
    const view = server.viewer();
    await view.ready();
    view.watch();
    view.type('enter');
    await sleep(200);
    assert.equal(ok(await server.web('POST', `/api/openings/${again.id}/signed-in`, {})).opening.note.code, 'confirm');
    const noted = ok(await server.web('POST', `/api/openings/${again.id}/confirm`, { inside: false, always: true })).opening;
    assert.deepEqual([noted.note.code, noted.learned, (await server.system('Portal')).asks], ['asks_always', true, true]);
    view.close();
  } finally {
    await server.stop();
  }
});

test('one system at a time: wait, switch and the turn of an AI', async () => {
  const server = await boot();
  try {
    const a = await server.add({ name: 'A', url: 'https://keeps.test/' });
    const b = await server.add({ name: 'B', url: 'https://asks.test/' });
    const c = await server.add({ name: 'C', url: 'https://same.test/' });
    const first = await open(server, a);
    await ready(server, first.id);
    const joined = await open(server, a);
    assert.equal(joined.id, first.id, 'opening what is already open joins the same screen');

    const busy = await server.web('POST', '/api/open', { system: b.id });
    assert.deepEqual([busy.status, busy.body.error, busy.body.opening.name], [409, 'busy', 'A']);
    const waitingB = await open(server, b, { wait: true });
    assert.deepEqual([waitingB.state, waitingB.position], ['queued', 1]);
    // A IA entra no fim da fila e não consegue trocar o sistema de ninguém.
    const ai = ok(await server.api('POST', '/api/open', { type: null, name: 'C', wait: true, replace: true })).opening;
    assert.deepEqual([ai.actor, ai.state, ai.position], ['ai', 'queued', 2]);
    assert.equal((await server.state()).opening.id, first.id);
    const keepAlive = setInterval(() => server.api('GET', `/api/openings/${ai.id}`), 300);

    // Quem espera na página precisa continuar com ela aberta.
    const view = server.viewer();
    await view.ready();
    const alive = setInterval(() => view.send({ t: 'seen', id: waitingB.id }), 300);
    ok(await server.web('POST', `/api/openings/${first.id}/close`, {}));
    const second = await server.opening((o) => o && o.id === waitingB.id && o.state === 'open', 10000, 'B to start');
    assert.equal(second.name, 'B');
    clearInterval(alive);

    // Uma pessoa troca na hora, passando na frente da fila.
    const jump = await open(server, a, { replace: true });
    const third = await server.opening((o) => o && o.id === jump.id && o.state === 'open', 10000, 'A to replace B');
    assert.equal(third.name, 'A');
    const history = ok(await server.web('GET', '/api/history')).openings;
    assert.equal(history.find((o) => o.id === waitingB.id).result, 'replaced');

    // A consulta com espera responde assim que a vez da IA chega.
    const started = Date.now();
    const turn = server.api('GET', `/api/openings/${ai.id}?wait=20`);
    await sleep(200);
    ok(await server.web('POST', `/api/openings/${jump.id}/close`, {}));
    const seenByAi = ok(await turn).opening;
    assert.ok(Date.now() - started < 8000);
    assert.ok(['starting', 'open'].includes(seenByAi.state), seenByAi.state);
    clearInterval(keepAlive);
    const mine = await ready(server, ai.id);
    assert.deepEqual([mine.name, mine.actor], ['C', 'ai']);
    ok(await server.api('POST', `/api/openings/${ai.id}/close`, {}));
    await closed(server);
    const ended = ok(await server.api('GET', `/api/openings/${ai.id}`)).opening;
    assert.deepEqual([ended.state, ended.result], ['closed', 'closed']);
    view.close();

    const twoNames = await server.api('POST', '/api/open', { name: 'zzz' });
    assert.equal(twoNames.status, 404);
    await server.add({ name: 'A2', url: 'https://x.test/' });
    const ambiguous = await server.api('POST', '/api/open', { name: 'a' });
    assert.deepEqual([ambiguous.status, ambiguous.body.error, ambiguous.body.matches], [409, 'ambiguous', ['A', 'A2']]);
  } finally {
    await server.stop();
  }
});

test('whoever leaves the line loses the turn', async () => {
  const server = await boot({ ONEDOOR_SEEN_SECONDS: '1' });
  try {
    const a = await server.add({ name: 'A', url: 'https://keeps.test/' });
    const b = await server.add({ name: 'B', url: 'https://asks.test/' });
    const first = await open(server, a);
    await ready(server, first.id);
    const gone = await open(server, b, { wait: true });
    await until(async () => (await server.state()).waiting.length === 0, 5000, 'abandoned request to leave');
    const old = ok(await server.api('GET', `/api/openings/${gone.id}`)).opening;
    assert.deepEqual([old.state, old.result], ['closed', 'cancelled']);
    // Sair da fila por conta própria.
    const mine = await open(server, b, { wait: true });
    ok(await server.web('POST', `/api/openings/${mine.id}/close`, {}));
    assert.equal((await server.state()).waiting.length, 0);
    assert.equal((await server.state()).opening.id, first.id);
  } finally {
    await server.stop();
  }
});

test('an idle system warns, accepts more time and then closes', async () => {
  const server = await boot({ ONEDOOR_IDLE_SECONDS: '2', ONEDOOR_WARN_SECONDS: '1.2' });
  const view = server.viewer();
  try {
    await view.ready();
    view.watch();
    const a = await server.add({ name: 'A', url: 'https://keeps.test/' });
    const id = (await open(server, a)).id;
    await ready(server, id);
    const warned = await server.opening((o) => o && o.closesIn !== null, 5000, 'idle warning');
    assert.ok(warned.closesIn >= 0 && warned.closesIn <= 2);
    const more = ok(await server.web('POST', `/api/openings/${id}/more-time`, {})).opening;
    assert.equal(more.closesIn, null);
    // Usar a tela também conta como uso.
    await server.opening((o) => o && o.closesIn !== null, 5000, 'second warning');
    view.click(10, 10);
    await server.opening((o) => o && o.closesIn === null, 3000, 'use to clear the warning');
    await closed(server);
    await until(() => view.seen.messages.some((m) => m.t === 'ended' && m.result === 'idle'), 3000, 'idle end');
    const history = ok(await server.web('GET', '/api/history')).openings;
    assert.equal(history[0].result, 'idle');
  } finally {
    view.close();
    await server.stop();
  }
});

test('failures: browser that stops, start that fails and page that does not load', async () => {
  const server = await boot();
  const view = server.viewer();
  try {
    await view.ready();
    view.watch();
    const a = await server.add({ name: 'A', url: 'https://keeps.test/' });
    const id = (await open(server, a)).id;
    await ready(server, id);
    view.type('crash');
    await closed(server);
    let history = ok(await server.web('GET', '/api/history')).openings;
    assert.equal(history[0].result, 'crashed');
    assert.ok(view.seen.messages.some((m) => m.t === 'ended' && m.result === 'crashed'));

    const failing = await server.add({ name: 'Falha', url: 'https://fail.test/' });
    await open(server, failing);
    await closed(server);
    history = ok(await server.web('GET', '/api/history')).openings;
    assert.equal(history[0].result, 'start_failed');

    const offline = await server.add({ name: 'Fora', url: 'https://dead.test/' });
    const shown = await ready(server, (await open(server, offline)).id);
    assert.deepEqual([shown.note.code, shown.note.detail, shown.verdict], ['load_failed', 'ERR_NAME_NOT_RESOLVED', 'unsure']);
    assert.equal((await server.system('Fora')).state, 'new', 'an error page is never kept as a login screen');
    ok(await server.web('POST', `/api/openings/${shown.id}/close`, {}));
    await closed(server);
  } finally {
    view.close();
    await server.stop();
  }
});

test('a system in use is not deleted, and a restart leaves nothing open', async () => {
  const server = await boot();
  try {
    const a = await server.add({ name: 'A', url: 'https://keeps.test/' });
    const id = (await open(server, a)).id;
    await ready(server, id);
    // Excluir ou esquecer o login com o sistema em uso é recusado.
    for (const action of ['delete', 'forget']) {
      const refused = await server.web('POST', `/api/systems/${a.id}/${action}`, {});
      assert.deepEqual([refused.status, refused.body.error], [409, 'system_open']);
    }
    await server.restart();
    const history = ok(await server.web('GET', '/api/history')).openings;
    assert.equal(history[0].result, 'restart');
    assert.equal((await server.state()).opening, null);
    assert.deepEqual(fs.readdirSync(path.join(server.data, 'tmp')), []);
    // Esquecer o login apaga a pasta do navegador e volta o sistema para novo.
    const profile = path.join(server.data, 'profiles', String(a.id));
    assert.ok(fs.existsSync(profile));
    ok(await server.web('POST', `/api/systems/${a.id}/forget`, {}));
    assert.equal(fs.existsSync(profile), false);
    assert.equal((await server.system('A')).state, 'new');
  } finally {
    await server.stop();
  }
});

test('site dialogs, tabs, navigation and copy reach the shared screen', async () => {
  const server = await boot();
  const view = server.viewer();
  try {
    await view.ready();
    view.watch();
    const a = await server.add({ name: 'A', url: 'https://keeps.test/' });
    const id = (await open(server, a)).id;
    await ready(server, id);
    view.type('alert');
    const asked = await server.opening((o) => o && o.dialog, 5000, 'site dialog');
    assert.deepEqual([asked.dialog.kind, asked.dialog.message], ['confirm', 'Tem certeza?']);
    ok(await server.web('POST', `/api/openings/${id}/act`, { cmd: 'dialog', args: { id: asked.dialog.id, accept: true } }));
    await server.opening((o) => o && !o.dialog, 5000, 'dialog answered');
    view.type('tab');
    const two = await server.opening((o) => o && o.tabs.length === 2, 5000, 'second tab');
    assert.equal(two.tabs[1].active, true);
    ok(await server.web('POST', `/api/openings/${id}/act`, { cmd: 'tab', args: { index: 0 } }));
    ok(await server.web('POST', `/api/openings/${id}/act`, { cmd: 'nav', args: { action: 'reload' } }));
    // Só os comandos conhecidos passam. Os internos do processo da abertura (start, stop, capture) não são pedidos.
    for (const cmd of ['format', 'stop', 'start', 'capture', 'constructor']) {
      const unknown = await server.web('POST', `/api/openings/${id}/act`, { cmd, args: {} });
      assert.deepEqual([unknown.status, unknown.body.error], [400, 'unknown_command'], cmd);
    }
    // O que o site copia vai para quem acabou de clicar ou de apertar uma tecla, e não para todos que estão vendo.
    const other = server.viewer();
    await other.ready();
    other.watch();
    const copies = () => [view, other].map((who) => who.seen.messages.filter((m) => m.t === 'clip').map((m) => m.text));
    view.type('copy');
    await sleep(300);
    assert.deepEqual(copies(), [[], []], 'nobody touched the screen');
    view.click(10, 10);
    view.type('copy');
    await until(() => copies()[0].length === 1, 5000, 'the copied text');
    other.key('c', 'KeyC');
    await sleep(100);
    view.type('copy');
    await until(() => copies()[1].length === 1, 5000, 'the text copied by the second person');
    assert.deepEqual(copies(), [['texto copiado'], ['texto copiado']]);
    // Passado um tempo, a cópia não é de quem está vendo: pode ser de uma IA trabalhando na mesma tela.
    await sleep(5200);
    view.type('copy');
    await sleep(300);
    assert.deepEqual(copies(), [['texto copiado'], ['texto copiado']]);
    other.close();
    // Falha interna não é recusa: quem pediu não recebe detalhes, e o motivo fica no log do serviço.
    const fault = await server.web('POST', `/api/openings/${id}/act`, { cmd: 'nav', args: { action: 'fault' } });
    assert.deepEqual([fault.status, fault.body], [500, { error: 'internal' }]);
    assert.match(server.logs(), /request failed: POST \/api\/openings\/\d+\/act: \[EACCES\]/);
    view.type('file');
    await until(() => view.seen.messages.some((m) => m.t === 'notice' && m.code === 'file_asked'), 5000, 'file notice');
    const log = server.fake();
    assert.ok(log.some((e) => e.dialog && e.dialog.accept === true));
    assert.ok(log.some((e) => e.tab === 0 && e.close === false));
    assert.ok(log.some((e) => e.nav === 'reload'));
    // Quem não está olhando a tela não mexe nela.
    const outsider = server.viewer();
    await outsider.ready();
    outsider.type('logout');
    await sleep(300);
    assert.ok(!server.fake().some((e) => e.input && e.input.text === 'logout'));
    outsider.close();
  } finally {
    view.close();
    await server.stop();
  }
});

test('an AI that finds the login down is told, and one e-mail leaves per fall', async () => {
  const mail = await startMail();
  const server = await boot();
  const view = server.viewer();
  try {
    await view.ready();
    view.watch();
    const system = await server.add({ name: 'Escola Sul', url: 'https://keeps.test/', types: 'turmas' });
    await connect(server, system, view);

    // Conectado e dentro: a IA recebe a tela e nada é avisado.
    const fine = await aiOpen(server, system);
    assert.deepEqual([(await settled(server, fine.id)).verdict, (await seen(server, fine.id)).mail, fine.actor], ['inside', null, 'ai']);
    ok(await server.api('POST', `/api/openings/${fine.id}/close`, {}));
    await closed(server);

    // Quem recebe é opcional e começa em branco: o aviso está desligado, e a IA fica sabendo que ninguém foi avisado.
    forgotten(server, system);
    let end = await ended(server, (await aiOpen(server, system)).id);
    assert.deepEqual([end.result, end.mail], ['login_required', 'off']);
    assert.equal((await server.system('Escola Sul')).state, 'login');
    assert.match(server.logs(), /login alert for Escola Sul not sent: nobody is set to receive the notices/);
    // Com servidor e sem ninguém na lista continua desligado, e a senha nem é apresentada.
    const blank = ok(await server.web('POST', '/api/settings', settings(mail, { to: '' }))).settings;
    assert.deepEqual([blank.to, blank.host, blank.ready], [[], '127.0.0.1', false]);
    end = await ended(server, (await aiOpen(server, system)).id);
    assert.deepEqual([end.result, end.mail, mail.logins.length], ['login_required', 'off', 0]);
    // Com alguém na lista e sem servidor, falta configurar.
    ok(await server.web('POST', '/api/settings', { to: 'ana@escola.test', host: '' }));
    end = await ended(server, (await aiOpen(server, system)).id);
    assert.deepEqual([end.result, end.mail], ['login_required', 'not_configured']);
    assert.match(server.logs(), /login alert for Escola Sul not sent: there is no mail server to send through/);

    // Servidor que recusa a senha: o aviso falha e fica para a próxima tentativa.
    const saved = ok(await server.web('POST', '/api/settings', settings(mail, { password: 'senha-errada' }))).settings;
    assert.deepEqual([saved.password, saved.host, saved.ready, saved.address], [true, '127.0.0.1', true, 'https://portas.escola.test/']);
    const refusedCheck = await server.api('POST', '/api/settings/check', {});
    // O motivo precisa chegar a quem está atrás de um proxy, que troca as respostas 502 e 504 pela página de erro dele.
    assert.deepEqual([refusedCheck.status, refusedCheck.body.error, refusedCheck.body.reason], [409, 'mail_failed', 'auth']);
    end = await ended(server, (await aiOpen(server, system)).id);
    assert.deepEqual([end.result, end.mail, mail.messages.length], ['login_required', 'failed', 0]);

    ok(await server.web('POST', '/api/settings', { password: mail.password }));
    assert.deepEqual(ok(await server.api('POST', '/api/settings/check', {})), { ok: true });
    // A senha não volta por nenhum caminho e não fica legível no banco.
    assert.ok(!JSON.stringify(ok(await server.web('GET', '/api/settings'))).includes(mail.password));
    for (const name of fs.readdirSync(server.data)) {
      if (name.startsWith('onedoor.db')) assert.ok(!fs.readFileSync(path.join(server.data, name)).includes(mail.password), name);
    }
    assert.ok(!server.logs().includes(mail.password) && !server.logs().includes('senha-errada'));

    // Agora o aviso sai, uma vez.
    end = await ended(server, (await aiOpen(server, system)).id);
    assert.deepEqual([end.result, end.mail, mail.messages.length], ['login_required', 'sent', 1]);
    const [message] = mail.messages;
    assert.deepEqual([message.to, message.from, message.authed, message.subject], [['ana@escola.test', 'bia@escola.test'], mail.user, true, 'One Door: Escola Sul precisa de login']);
    assert.match(message.text, /^O sistema "Escola Sul" pediu login quando uma IA tentou usar/);
    assert.match(message.text, /1\. Abra https:\/\/portas\.escola\.test\/\n2\. Clique em Abrir no sistema "Escola Sul"\./);
    end = await ended(server, (await aiOpen(server, system)).id);
    assert.deepEqual([end.result, end.mail, mail.messages.length], ['login_required', 'already_sent', 1]);
    const history = ok(await server.api('GET', '/api/history?limit=3')).openings;
    assert.deepEqual(history.map((o) => [o.actor, o.result]), [['ai', 'login_required'], ['ai', 'login_required'], ['ai', 'login_required']]);

    // Uma pessoa que encontra o login caído vê a tela e a mensagem. Para ela não sai e-mail.
    const person = await ready(server, (await open(server, system)).id);
    assert.deepEqual([person.verdict, person.note.code, person.mail, mail.messages.length], ['outside', 'login_lost', null, 1]);
    ok(await server.web('POST', `/api/openings/${person.id}/close`, {}));
    await closed(server);

    // A IA que pede para ficar com a tela continua nela, entra e o sistema volta a conectado.
    const kept = await aiOpen(server, system, { keep: true });
    const there = await settled(server, kept.id);
    assert.deepEqual([there.state, there.verdict, there.mail, there.note.code], ['open', 'outside', 'already_sent', 'login_lost']);
    ok(await server.api('POST', `/api/openings/${kept.id}/act`, { cmd: 'fill', args: { ref: 'e2', text: 'entrar' } }));
    await server.opening((o) => o && o.note && o.note.code === 'back_in', 6000, 'the login to be noticed');
    assert.equal((await server.system('Escola Sul')).state, 'connected');
    ok(await server.api('POST', `/api/openings/${kept.id}/close`, {}));
    await closed(server);

    // Outra queda, outro aviso.
    forgotten(server, system);
    end = await ended(server, (await aiOpen(server, system)).id);
    assert.deepEqual([end.result, end.mail, mail.messages.length], ['login_required', 'sent', 2]);
    assert.match(server.logs(), /login alert sent for Escola Sul/);
  } finally {
    view.close();
    await server.stop();
    await mail.close();
  }
});

test('an AI in doubt looks at the screen and marks the login as down', async () => {
  const mail = await startMail();
  const server = await boot();
  try {
    ok(await server.web('POST', '/api/settings', settings(mail)));
    const system = await server.add({ name: 'Portal', url: 'https://same.test/' });
    const first = await aiOpen(server, system);
    const doubt = await settled(server, first.id);
    assert.deepEqual([doubt.state, doubt.verdict, doubt.mail], ['open', 'unsure', null]);
    assert.equal(mail.messages.length, 0);
    // Dois pedidos ao mesmo tempo viram um e-mail só.
    const both = await Promise.all([1, 2].map(() => server.api('POST', `/api/openings/${first.id}/down`, { reason: 'A página pede  usuário e senha.', keep: true })));
    assert.deepEqual(both.map((reply) => reply.body), [{ mail: 'sent', closed: false }, { mail: 'sent', closed: false }]);
    assert.deepEqual([mail.messages.length, (await seen(server, first.id)).state, (await seen(server, first.id)).verdict], [1, 'open', 'outside']);
    assert.deepEqual(ok(await server.api('POST', `/api/openings/${first.id}/down`, {})), { mail: 'already_sent', closed: true });
    await closed(server);
    assert.equal((await server.system('Portal')).state, 'login');
    assert.equal((await seen(server, first.id)).result, 'login_required');
    assert.match(mail.messages[0].text, /\nO que a IA anotou: A página pede usuário e senha\.\n/);
    // A abertura acabou: quem insistir fica sabendo como ela terminou.
    const late = await server.api('POST', `/api/openings/${first.id}/down`, {});
    assert.deepEqual([late.status, late.body], [410, { error: 'opening_closed', result: 'login_required' }]);
    const lateAct = await server.api('POST', `/api/openings/${first.id}/act`, { cmd: 'snapshot', args: {} });
    assert.deepEqual([lateAct.status, lateAct.body.error], [410, 'opening_closed']);
    assert.equal((await server.api('POST', '/api/openings/9999/act', { cmd: 'snapshot', args: {} })).status, 404);

    // A tela que a IA apontou virou exemplo de "fora": da próxima vez a One Door reconhece sozinha.
    const end = await ended(server, (await aiOpen(server, system)).id);
    assert.deepEqual([end.result, end.mail, mail.messages.length], ['login_required', 'already_sent', 1]);
    // Com a tela mantida, marcar de novo não fecha nem repete o e-mail.
    const kept = await aiOpen(server, system, { keep: true });
    assert.equal((await settled(server, kept.id)).verdict, 'outside');
    assert.deepEqual(ok(await server.api('POST', `/api/openings/${kept.id}/down`, { keep: true })), { mail: 'already_sent', closed: false });
    assert.equal((await seen(server, kept.id)).state, 'open');
    assert.deepEqual(ok(await server.api('POST', `/api/openings/${kept.id}/down`, {})), { mail: 'already_sent', closed: true });
    await closed(server);

    // A tela que uma pessoa abriu é dela: a IA marca o login caído, mas a abertura continua e não sai e-mail.
    const other = await server.add({ name: 'Outro portal', url: 'https://same.test/outro' });
    const person = await ready(server, (await open(server, other)).id);
    assert.deepEqual(ok(await server.api('POST', `/api/openings/${person.id}/down`, { reason: 'pede senha' })), { mail: null, closed: false });
    const after = await seen(server, person.id);
    assert.deepEqual([after.state, after.verdict, after.note.code, (await server.system('Outro portal')).state, mail.messages.length], ['open', 'outside', 'login_lost', 'login', 1]);
    ok(await server.web('POST', `/api/openings/${person.id}/close`, {}));
    await closed(server);
    // Na próxima abertura por IA, o login caído é reconhecido e o aviso sai.
    const next = await ended(server, (await aiOpen(server, other)).id);
    assert.deepEqual([next.result, next.mail, mail.messages.length], ['login_required', 'sent', 2]);
  } finally {
    await server.stop();
    await mail.close();
  }
});

test('notes: what was learned about a system comes back at each opening', async () => {
  const server = await boot();
  try {
    const system = await server.add({ name: 'Escola Sul', url: 'https://keeps.test/' });
    const other = await server.add({ name: 'Caixa', url: 'https://asks.test/' });
    const base = `/api/systems/${system.id}/notes`;
    const byAi = ok(await server.api('POST', base, { text: 'O relatório fica em Financeiro > Mensal.' }));
    assert.deepEqual([byAi.note.actor, byAi.notes.length], ['ai', 1]);
    const byPerson = ok(await server.web('POST', base, { text: 'Não clicar em Encerrar turma.' }));
    assert.equal(byPerson.note.actor, 'person');
    assert.equal(ok(await server.api('POST', base, { text: 'Anotado a pedido.', actor: 'person' })).note.actor, 'person');
    assert.deepEqual(ok(await server.web('GET', base)).notes.map((n) => n.text), ['O relatório fica em Financeiro > Mensal.', 'Não clicar em Encerrar turma.', 'Anotado a pedido.']);
    const whole = ok(await server.api('GET', `/api/systems/${system.id}`));
    assert.deepEqual([whole.system.name, whole.system.notes, whole.notes.length], ['Escola Sul', 3, 3]);
    assert.deepEqual((await server.state()).systems.map((s) => [s.name, s.notes]), [['Caixa', 0], ['Escola Sul', 3]]);
    for (const [body, code] of [[{ text: ' ' }, 'note_required'], [{}, 'note_required'], [{ text: 'x'.repeat(1001) }, 'note_too_long']]) {
      const refused = await server.api('POST', base, body);
      assert.deepEqual([refused.status, refused.body.error], [400, code]);
    }
    assert.equal((await server.api('POST', '/api/systems/999/notes', { text: 'x' })).status, 404);
    assert.equal((await server.api('GET', '/api/systems/999/notes')).status, 404);
    assert.equal((await server.api('GET', '/api/systems/999')).status, 404);
    // Uma anotação só sai pelo sistema dela.
    assert.equal((await server.web('POST', `/api/systems/${other.id}/notes/${byAi.note.id}/delete`, {})).status, 404);
    assert.deepEqual(ok(await server.web('POST', `${base}/${byPerson.note.id}/delete`, {})).notes.length, 2);
    assert.equal((await server.web('POST', `${base}/${byPerson.note.id}/delete`, {})).status, 404);

    // Pelo comando: anotar, ver e remover, pelo número ou por um pedaço do nome.
    const run = async (args, options) => {
      const result = await server.command(args, options);
      return { ...result, json: /^[{[]/.test(result.out.trim()) ? JSON.parse(result.out) : null };
    };
    const noted = await run(['note', 'escola', 'O botão Exportar demora uns 20 s.']);
    assert.deepEqual([noted.code, noted.json.note.actor, noted.json.notes.length], [0, 'ai', 3]);
    // Texto que começa com traço entra pela entrada padrão.
    const dashed = await run(['note', String(system.id), '--stdin'], { input: '-- usar o filtro por turma\n' });
    assert.deepEqual([dashed.code, dashed.json.note.text], [0, '-- usar o filtro por turma']);
    assert.deepEqual((await run(['note', 'escola'])).json.notes.map((n) => n.actor), ['ai', 'person', 'ai', 'ai']);
    assert.deepEqual([(await run(['note', 'escola', '--remove', String(noted.json.note.id)])).json.notes.length, (await run(['note', 'escola', '--remove', '999'])).code], [3, 1]);
    const none = await run(['note', 'nada disso', 'x']);
    assert.deepEqual([none.code, none.json.error], [1, 'not_found']);
    await server.add({ name: 'Escola Norte', url: 'https://x.test/' });
    const two = await run(['note', 'escola', 'x']);
    assert.deepEqual([two.code, two.json.error, two.json.matches], [1, 'ambiguous', ['Escola Norte', 'Escola Sul']]);

    // Ao abrir, a IA recebe as anotações junto com a tela.
    const opened = await run(['open', 'sul']);
    assert.deepEqual([opened.code, opened.json.system.name, opened.json.verdict], [0, 'Escola Sul', 'unsure']);
    assert.deepEqual(opened.json.notes.map((n) => n.text), ['O relatório fica em Financeiro > Mensal.', 'Anotado a pedido.', '-- usar o filtro por turma']);
    assert.match(opened.json.hint, new RegExp(`onedoor snapshot ${opened.json.opening}`));
    assert.equal((await run(['close', String(opened.json.opening)])).code, 0);
    await closed(server);
    // Excluir o sistema leva as anotações.
    ok(await server.web('POST', `/api/systems/${system.id}/delete`, {}));
    assert.equal((await server.api('GET', base)).status, 404);
  } finally {
    await server.stop();
  }
});

test('the local command opens a system, reads the page, acts on it and closes', async () => {
  const server = await boot();
  const view = server.viewer();
  const work = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'od-cli-'))); // no macOS a pasta temporária é um atalho
  try {
    await view.ready();
    view.watch();
    const run = async (args, options) => {
      const result = await server.command(args.map(String), { cwd: work, ...options });
      return { ...result, json: /^[{[]/.test(result.out.trim()) ? JSON.parse(result.out) : null };
    };
    const did = (name) => server.fake().filter((e) => name in e).map((e) => e[name]);
    const last = (name) => did(name).at(-1);

    // Cadastro pelo comando.
    const added = await run(['add', '--name', 'Painel da escola', '--url', 'keeps.test', '--types', 'Escola, turmas']);
    assert.deepEqual([added.code, added.json.system.url, added.json.system.types], [0, 'https://keeps.test/', ['escola', 'turmas']]);
    assert.deepEqual([(await run(['add', '--name', 'Sem endereço'])).code, (await run(['edit', 'painel'])).code, (await run(['edit', 'painel', '--color', 'blue'])).code], [2, 2, 2]);
    const edited = await run(['edit', 'painel', '--name', 'Painel']);
    assert.deepEqual([edited.code, edited.json.system.name, edited.json.system.types], [0, 'Painel', ['escola', 'turmas']]);
    const taken = await run(['add', '--name', 'painel', '--url', 'x.test']);
    assert.deepEqual([taken.code, taken.json.error], [1, 'name_taken']);

    // Abrir por tipo e nome. A resposta vem quando a tela está pronta.
    const opened = await run(['open', '--type', 'turmas', '--name', 'pain']);
    assert.deepEqual([opened.code, opened.json.system.name, opened.json.verdict, opened.json.notes], [0, 'Painel', 'unsure', []]);
    assert.match(opened.json.hint, /^Nobody has signed in here yet/);
    const id = opened.json.opening;
    assert.deepEqual([(await server.state()).opening.id, (await server.state()).opening.actor], [id, 'ai']);
    const busy = await run(['open', 'painel']);
    assert.deepEqual([busy.code, busy.json.error, busy.json.opening.id, /--wait/.test(busy.json.hint)], [1, 'busy', id, true]);
    assert.deepEqual([(await run(['open'])).code, (await run(['open', 'painel', '--type', 'x'])).code, (await run(['open', 'painel', '--timeout', '2'])).code], [2, 2, 2]);

    // Leitura.
    const snap = await run(['snapshot', id]);
    assert.deepEqual([snap.code, snap.json.snapshot, snap.json.url, snap.json.truncated], [0, '- textbox "E-mail" [ref=e2]\n- button "Entrar" [ref=e3]', 'http://keeps.test/login', false]);
    assert.deepEqual(last('snapshot'), {});
    const plain = await run(['snapshot', 'current', '--ref', 'e3', '--depth', '2', '--find', 'Entrar', '--max', '500', '--plain']);
    assert.deepEqual([plain.code, plain.out, last('snapshot')], [0, '- textbox "E-mail" [ref=e2]\n- button "Entrar" [ref=e3]\n', { ref: 'e3', depth: 2, find: 'Entrar', max: 500 }]);
    assert.deepEqual([(await run(['read', id])).json.text, (await run(['read', id, '--plain', '--ref', 'e2'])).out, last('read')], ['Acesse sua conta', 'Acesse sua conta\n', { ref: 'e2' }]);
    assert.deepEqual([(await run(['snapshot', id, '--depth', '0'])).code, (await run(['snapshot', 'abc'])).code, (await run(['snapshot'])).code], [2, 2, 2]);

    // Ações por referência.
    assert.equal((await run(['click', id, 'e3', '--double', '--right', '--modifiers', 'Control, Shift'])).code, 0);
    assert.deepEqual(last('click'), { ref: 'e3', double: true, button: 'right', modifiers: ['Control', 'Shift'] });
    assert.equal((await run(['fill', id, 'e5', 'ação e reação', '--enter'])).code, 0);
    assert.deepEqual(last('fill'), { ref: 'e5', text: 'ação e reação', enter: true, slowly: false });
    // A senha entra pela entrada padrão, e a quebra de linha do terminal não faz parte dela.
    assert.equal((await run(['fill', id, 'e6', '--stdin', '--slowly'], { input: 'senha com espaço \n' })).code, 0);
    assert.deepEqual(last('fill'), { ref: 'e6', text: 'senha com espaço ', enter: false, slowly: true });
    // O Windows pode pôr uma marca no começo do texto. Em uma codificação que trocaria os acentos, nada é preenchido.
    for (const code of ['utf8', 'utf16le']) {
      assert.equal((await run(['fill', id, 'e6', '--stdin'], { input: Buffer.from(`\uFEFFmaçã ${code}\r\n`, code) })).code, 0);
      assert.equal(last('fill').text, `maçã ${code}`);
    }
    const foreign = await run(['fill', id, 'e6', '--stdin'], { input: Buffer.from('maçã', 'latin1') });
    assert.deepEqual([foreign.code, /did not arrive in UTF-8/.test(foreign.err), last('fill').text], [2, true, 'maçã utf16le']);
    assert.equal((await run(['fill', id, 'e6', '--', '--texto com traço'])).code, 0);
    assert.equal(last('fill').text, '--texto com traço');
    assert.deepEqual([(await run(['fill', id, 'e6'])).code, (await run(['fill', id, 'e6', 'x', '--stdin'], { input: 'y' })).code], [2, 2]);
    assert.deepEqual((await run(['select', id, 'e7', 'Rio de Janeiro', 'São Paulo'])).json.selected, ['Rio de Janeiro', 'São Paulo']);
    assert.equal((await run(['press', id, 'Control+A', '--ref', 'e5'])).code, 0);
    assert.deepEqual(last('press'), { key: 'Control+A', ref: 'e5' });
    assert.deepEqual([(await run(['scroll', id, '--down', '600'])).json.scroll.y, last('scroll')], [300, { by: 600 }]);
    await run(['scroll', id, '--up', '200', '--ref', 'e8']);
    assert.deepEqual(last('scroll'), { ref: 'e8', by: -200 });
    await run(['scroll', id, '--to', 'bottom']);
    assert.deepEqual(last('scroll'), { to: 'bottom' });
    await run(['scroll', id, '--ref', 'e8']);
    assert.deepEqual(last('scroll'), { ref: 'e8' });
    assert.deepEqual([(await run(['scroll', id])).code, (await run(['scroll', id, '--to', 'meio'])).code, (await run(['scroll', id, '--up', '1', '--down', '1'])).code], [2, 2, 2]);
    await run(['goto', id, 'https://keeps.test/relatorios']);
    assert.deepEqual(last('goto'), { url: 'https://keeps.test/relatorios' });
    await run(['goto', id, 'back']);
    assert.deepEqual(last('goto'), { action: 'back' });
    assert.deepEqual((await run(['tabs', id])).json.tabs, [{ index: 0, title: 'Aba 1', url: 'http://keeps.test/login', active: true }]);
    await run(['tabs', id, '--select', '0']);
    await run(['tabs', id, '--new', 'https://keeps.test/outra']);
    assert.deepEqual(did('tabs'), [{}, { select: 0 }, { open: 'https://keeps.test/outra' }]);
    assert.deepEqual([(await run(['eval', id, 'document.title'])).json.result, (await run(['eval', id, '--stdin', '--ref', 'e2'], { input: '(el) => el.value\n' })).code], ['entrar', 0]);
    assert.deepEqual(last('eval'), { code: '(el) => el.value', ref: 'e2' });
    assert.deepEqual([(await run(['eval', id])).code, (await run(['press', id])).code, (await run(['click', id])).code, (await run(['goto', id])).code], [2, 2, 2, 2]);

    // Recusas trazem o motivo e o que fazer.
    const stale = await run(['click', id, 'e404']);
    assert.deepEqual([stale.code, stale.json.error, /take a new snapshot/.test(stale.json.detail), /new snapshot/.test(stale.json.hint)], [1, 'ref_not_found', true, true]);

    // Um aviso do site interrompe o comando e trava a página até ser respondido.
    const asked = await run(['click', id, 'e9']);
    assert.deepEqual([asked.code, asked.json.interrupted, asked.json.dialog.message], [0, true, 'Tem certeza?']);
    const blocked = await run(['snapshot', id]);
    assert.deepEqual([blocked.code, blocked.json.error, blocked.json.dialog.kind, /onedoor dialog/.test(blocked.json.hint)], [1, 'dialog_open', 'confirm', true]);
    assert.deepEqual([(await run(['dialog', id, 'talvez'])).code, (await run(['dialog', id, 'accept', '--text', 'sim'])).json], [2, { answered: 'confirm' }]);
    assert.deepEqual(last('dialog'), { accept: true, text: 'sim' });
    const nothing = await run(['dialog', id, 'dismiss']);
    assert.deepEqual([nothing.code, nothing.json.error], [1, 'no_dialog']);
    assert.equal((await run(['snapshot', id])).code, 0);

    // Imagem da tela: o arquivo fica com quem chamou o comando.
    const shot = await run(['screenshot', id, '--out', 'tela.png']);
    assert.deepEqual([shot.code, shot.json.file, shot.json.bytes], [0, path.join(work, 'tela.png'), PNG_BYTES]);
    assert.equal(fs.readFileSync(path.join(work, 'tela.png')).subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    assert.equal((await run(['screenshot', id, '--out', 'tela.png'])).code, 2, 'an existing file is not overwritten by accident');
    const full = await run(['screenshot', id, '--out', 'tela.png', '--force', '--full', '--ref', 'e2']);
    assert.deepEqual([full.code, full.json.truncated, last('screenshot')], [0, true, { ref: 'e2', full: true }]);
    const named = await run(['screenshot', id]);
    assert.match(path.basename(named.json.file), new RegExp(`^onedoor-${id}-\\d{6}\\.png$`));

    // O que o site baixou vem para a pasta de quem pediu, com o nome que o site deu.
    const empty = await run(['download', id]);
    assert.deepEqual([empty.code, empty.json.error], [1, 'no_download']);
    view.type('download');
    const got = await run(['download', id, '--wait', '10']);
    assert.deepEqual([got.code, got.json.file, got.json.name, got.json.id, got.json.bytes], [0, path.join(work, 'relatório de março.csv'), 'relatório de março.csv', 1, 29]);
    assert.equal(fs.readFileSync(got.json.file, 'utf8'), 'nome;nota\nAluno inventado;10\n');
    assert.equal((await run(['download', id])).code, 2);
    fs.mkdirSync(path.join(work, 'baixados'));
    assert.equal((await run(['download', id, '--id', '1', '--out', 'baixados'])).json.file, path.join(work, 'baixados', 'relatório de março.csv'));
    assert.equal((await run(['download', id, '--out', 'baixados/outro nome.csv'])).json.bytes, 29);
    view.type('download-fail');
    await server.opening((o) => o && o.downloads.length === 2 && o.downloads[1].state === 'failed', 5000, 'the failed download');
    const failed = await run(['download', id]);
    assert.deepEqual([failed.code, failed.json.error, failed.json.download.state], [1, 'download_failed', 'failed']);
    assert.deepEqual((await run(['download', id, '--list'])).json.downloads.map((d) => [d.id, d.state]), [[1, 'done'], [2, 'failed']]);
    assert.deepEqual([(await run(['download', id, '--id', '9'])).json.error, (await run(['download', id, '--id', '0'])).code], ['no_download', 2]);

    // Entregar arquivos ao site: eles viajam pelo socket, e a conta do serviço não precisa ler a pasta de quem envia.
    fs.writeFileSync(path.join(work, 'comprovante março.txt'), 'pago em 05/03');
    fs.writeFileSync(path.join(work, 'outro.txt'), 'segundo');
    const sent = await run(['upload', id, 'comprovante março.txt', path.join(work, 'outro.txt'), '--ref', 'e7']);
    assert.deepEqual([sent.code, sent.json.files], [0, 2]);
    assert.deepEqual([last('uploaded'), last('upload').ref], [[['comprovante março.txt', 'pago em 05/03'], ['outro.txt', 'segundo']], 'e7']);
    assert.deepEqual([(await run(['upload', id, 'não existe.txt'])).code, (await run(['upload', id])).code, (await run(['upload', id, work])).code], [2, 2, 2]);

    // Fechar, e o que acontece com quem ainda usa o número.
    assert.deepEqual((await run(['close', 'current'])).json, { ok: true });
    await closed(server);
    const after = await run(['snapshot', id]);
    assert.deepEqual([after.code, after.json.error, after.json.result, /Open the system again/.test(after.json.hint)], [1, 'opening_closed', 'closed', true]);
    const nothingOpen = await run(['close', 'current']);
    assert.deepEqual([nothingOpen.code, nothingOpen.json.error], [1, 'nothing_open']);
    assert.equal((await run(['snapshot', '9999'])).json.error, 'not_found');

    // Esquecer o login e excluir o cadastro.
    assert.deepEqual([(await run(['forget', 'painel'])).json, (await run(['remove', 'painel'])).json, (await run(['list'])).json.systems], [{ ok: true }, { ok: true }, []]);
    assert.equal((await run(['remove', 'painel'])).json.error, 'not_found');
    assert.equal((await run(['nada'])).code, 2);
    // Nada do que foi digitado fica no log do serviço.
    assert.ok(!/senha com espaço|ação e reação/.test(server.logs()));
  } finally {
    view.close();
    await server.stop();
    fs.rmSync(work, { recursive: true, force: true });
  }
});

test('the command waits its turn, gives up in time and says when the login is down', async () => {
  const mail = await startMail();
  const server = await boot();
  const view = server.viewer();
  try {
    await view.ready();
    view.watch();
    ok(await server.web('POST', '/api/settings', settings(mail)));
    const a = await server.add({ name: 'A', url: 'https://keeps.test/' });
    const b = await server.add({ name: 'B', url: 'https://asks.test/' });
    await connect(server, a, view);
    const run = async (args) => {
      const result = await server.command(args.map(String));
      return { ...result, json: /^[{[]/.test(result.out.trim()) ? JSON.parse(result.out) : null };
    };
    // Com outro sistema aberto, --wait espera a vez e avisa na saída de erros.
    const held = await ready(server, (await open(server, b)).id);
    const waiting = run(['open', 'A', '--wait']);
    await until(async () => (await server.state()).waiting.length === 1, 5000, 'the command in line');
    ok(await server.web('POST', `/api/openings/${held.id}/close`, {}));
    const turn = await waiting;
    assert.deepEqual([turn.code, turn.json.verdict, turn.json.system.name, /Waiting in line \(place 1\)/.test(turn.err)], [0, 'inside', 'A', true]);
    assert.match(turn.json.hint, /^Signed in\./);
    // Quem desiste de esperar sai da fila.
    const late = await run(['open', 'B', '--wait', '--timeout', '5']);
    assert.deepEqual([late.code, late.json.error], [1, 'timeout']);
    assert.deepEqual((await server.state()).waiting, []);
    await run(['close', turn.json.opening]);
    await closed(server);

    // Login caído: o comando diz login_required, e que o aviso saiu.
    forgotten(server, a);
    const down = await run(['open', 'A']);
    assert.deepEqual([down.code, down.json.error, down.json.result, down.json.mail, down.json.system, mail.messages.length], [1, 'login_required', 'login_required', 'sent', 'A', 1]);
    assert.match(down.json.hint, /--keep/);
    assert.doesNotMatch(down.json.hint, /Nobody was told/);
    await closed(server);
    const kept = await run(['open', 'A', '--keep']);
    assert.deepEqual([kept.code, kept.json.verdict, kept.json.mail, mail.messages.length], [0, 'outside', 'already_sent', 1]);
    assert.match(kept.json.hint, /asks for a login/);
    // A IA olhou e confirma que é login: marca e fecha.
    const marked = await run(['down', kept.json.opening, '--reason', 'pede o QR']);
    assert.deepEqual([marked.code, marked.json], [0, { mail: 'already_sent', closed: true }]);
    await closed(server);
    // Sem ninguém na lista, nenhum e-mail sai, e cada resposta lembra à IA que é ela quem conta à pessoa.
    ok(await server.web('POST', '/api/settings', { to: '' }));
    const c = await server.add({ name: 'C', url: 'https://same.test/' });
    const doubt = await run(['open', c.id]);
    assert.deepEqual([doubt.code, doubt.json.verdict, doubt.json.mail], [0, 'unsure', undefined]);
    const quiet = await run(['down', doubt.json.opening, '--reason', 'pede a senha']);
    assert.deepEqual([quiet.code, quiet.json.mail, quiet.json.closed], [0, 'off', true]);
    assert.match(quiet.json.hint, /^Nobody was told by e-mail: tell the person/);
    await closed(server);
    // As anotações vêm também na recusa: elas podem dizer o que fazer com aquela tela de login.
    await run(['note', c.id, 'O login vale por 10 minutos.']);
    const silent = await run(['open', c.id]);
    assert.deepEqual([silent.code, silent.json.error, silent.json.mail], [1, 'login_required', 'off']);
    assert.deepEqual(silent.json.notes.map((n) => n.text), ['O login vale por 10 minutos.']);
    assert.match(silent.json.hint, /^Nobody was told by e-mail: tell the person.*--keep/);
    await closed(server);
    const stay = await run(['open', c.id, '--keep']);
    assert.deepEqual([stay.code, stay.json.verdict, stay.json.mail, mail.messages.length], [0, 'outside', 'off', 1]);
    assert.match(stay.json.hint, /^Nobody was told by e-mail: tell the person.*asks for a login/);
    await run(['close', stay.json.opening]);
    await closed(server);
    // Sistema que não abre.
    const dead = await server.add({ name: 'Fora do ar', url: 'https://fail.test/' });
    const broken = await run(['open', dead.id]);
    assert.deepEqual([broken.code, broken.json.error, broken.json.result], [1, 'not_opened', 'start_failed']);
  } finally {
    view.close();
    await server.stop();
    await mail.close();
  }
});

test('the command keeps the opening in use while it waits for a download', async () => {
  // O prazo sem uso é menor que o tempo do download: sem o sinal do comando, a abertura fecharia no meio.
  const server = await boot({ ONEDOOR_IDLE_SECONDS: '3', ONEDOOR_WARN_SECONDS: '1' });
  const view = server.viewer();
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'od-wait-'));
  try {
    await view.ready();
    view.watch();
    const system = await server.add({ name: 'Relatórios', url: 'https://keeps.test/' });
    const id = (await aiOpen(server, system)).id;
    await settled(server, id);
    view.type('download-slow');
    await server.opening((o) => o && o.downloads.length === 1 && o.downloads[0].state === 'running', 5000, 'the slow download');
    const started = Date.now();
    const got = await server.command(['download', String(id), '--wait', '30'], { cwd: work });
    assert.equal(got.code, 0, got.out + got.err);
    assert.deepEqual([JSON.parse(got.out).bytes, fs.readFileSync(path.join(work, 'relatório de março.csv'), 'utf8')], [29, 'nome;nota\nAluno inventado;10\n']);
    assert.ok(Date.now() - started > 3500, 'the download took longer than the idle limit');
    assert.equal((await seen(server, id)).state, 'open');
    // O sinal acaba com o comando: sem mais nada, a abertura fecha sozinha pelo prazo.
    const end = await ended(server, id);
    assert.equal(end.result, 'idle');
  } finally {
    view.close();
    await server.stop();
    fs.rmSync(work, { recursive: true, force: true });
  }
});

test('files travel through the service: what the site downloaded and what it asked for', async () => {
  const server = await boot({ ONEDOOR_FILES_MB: '1' });
  const view = server.viewer();
  try {
    await view.ready();
    view.watch();
    const system = await server.add({ name: 'Arquivos', url: 'https://keeps.test/' });
    const id = (await open(server, system)).id;
    await ready(server, id);
    assert.deepEqual([(await server.state()).opening.downloads, (await server.state()).opening.asked, (await server.state()).filesMb], [[], false, 1]);
    const notice = (code) => until(() => view.seen.messages.find((m) => m.t === 'notice' && m.code === code), 5000, `notice ${code}`);

    // Download: aparece na situação e sai pelo serviço com o nome que o site deu.
    view.type('download');
    const done = await server.opening((o) => o && o.downloads.length === 1 && o.downloads[0].state === 'done', 5000, 'the download');
    assert.deepEqual(done.downloads, [{ id: 1, name: 'relatório de março.csv', state: 'done', size: 29 }]);
    assert.deepEqual([(await notice('download_started')).detail, (await notice('download_done')).detail], ['relatório de março.csv', 'relatório de março.csv']);
    for (const which of ['1', 'last']) {
      const file = await server.raw('web', 'GET', `/api/openings/${id}/downloads/${which}`);
      assert.deepEqual([file.status, file.data.toString('utf8'), file.headers['content-type'], file.headers['content-length']], [200, 'nome;nota\nAluno inventado;10\n', 'application/octet-stream', '29']);
      assert.equal(file.headers['content-disposition'], `attachment; filename="relat_rio de mar_o.csv"; filename*=UTF-8''relat%C3%B3rio%20de%20mar%C3%A7o.csv`);
    }
    assert.equal((await server.web('GET', `/api/openings/${id}/downloads/7`)).status, 404);
    view.type('download-fail');
    await notice('download_failed');
    const failed = await server.web('GET', `/api/openings/${id}/downloads/2`);
    assert.deepEqual([failed.status, failed.body], [400, { error: 'download_failed', state: 'failed' }]);

    // O site pede um arquivo: o pedido fica esperando e some quando o arquivo chega.
    view.type('ask');
    await server.opening((o) => o && o.asked, 5000, 'the file request');
    const first = await server.raw('web', 'POST', `/api/openings/${id}/files?name=${encodeURIComponent('../../etc/comprovante março.txt')}`, Buffer.from('pago em 05/03'));
    assert.deepEqual([first.status, JSON.parse(first.data)], [200, { file: '1/comprovante março.txt', bytes: 13 }]);
    const sent = (files) => server.web('POST', `/api/openings/${id}/act`, { cmd: 'upload', args: { files } });
    assert.deepEqual(ok(await sent(['1/comprovante março.txt'])).result.files, 1);
    assert.deepEqual(server.fake().filter((e) => e.uploaded).at(-1).uploaded, [['comprovante março.txt', 'pago em 05/03']]);
    await server.opening((o) => o && !o.asked, 5000, 'the request answered');
    // O nome devolvido pelo serviço é o único caminho aceito.
    for (const bad of ['../1/comprovante março.txt', '1/../../../onedoor.db', '/etc/passwd', '9/nada.txt', '1']) {
      const refused = await sent([bad]);
      assert.deepEqual([refused.status, refused.body.error], [404, 'file_not_found'], bad);
    }
    view.type('ask');
    await server.opening((o) => o && o.asked, 5000, 'another file request');
    assert.equal(ok(await server.web('POST', `/api/openings/${id}/act`, { cmd: 'upload', args: { cancel: true } })).result.files, 0);
    await server.opening((o) => o && !o.asked, 5000, 'the request dropped');

    // O teto vale para tudo o que foi enviado na abertura, com ou sem o tamanho anunciado.
    const sizes = () => fs.readdirSync(path.join(server.data, 'tmp', `open-${id}`, 'uploads'), { recursive: true }).filter((name) => name.includes(path.sep)).length;
    const big = await server.raw('web', 'POST', `/api/openings/${id}/files?name=grande.bin`, Buffer.alloc(700 * 1024, 7));
    assert.deepEqual([big.status, JSON.parse(big.data).bytes], [200, 700 * 1024]);
    const over = await server.raw('web', 'POST', `/api/openings/${id}/files?name=demais.bin`, Buffer.alloc(400 * 1024, 7));
    assert.deepEqual([over.status, JSON.parse(over.data)], [413, { error: 'too_large', limitMb: 1 }]);
    const stream = await server.raw('web', 'POST', `/api/openings/${id}/files?name=sem-tamanho.bin`, Buffer.alloc(400 * 1024, 7), { chunked: true });
    assert.deepEqual([stream.status, JSON.parse(stream.data).error], [413, 'too_large']);
    assert.equal(sizes(), 2, 'a refused file leaves nothing behind');
    // Só a própria página envia.
    const foreign = await server.raw('web', 'POST', `/api/openings/${id}/files?name=x.txt`, Buffer.from('x'), { headers: { origin: 'https://outro.test' } });
    assert.deepEqual([foreign.status, JSON.parse(foreign.data).error], [403, 'bad_origin']);

    // Imagem da tela.
    const shot = await server.raw('local', 'GET', `/api/openings/${id}/screenshot`);
    assert.deepEqual([shot.status, shot.headers['content-type'], shot.data.subarray(0, 4).toString('hex'), shot.headers['x-onedoor-truncated']], [200, 'image/png', '89504e47', undefined]);
    assert.equal((await server.raw('local', 'GET', `/api/openings/${id}/screenshot?full=1&ref=e2`)).headers['x-onedoor-truncated'], '1');
    view.type('alert');
    await server.opening((o) => o && o.dialog, 5000, 'the site dialog');
    const blocked = await server.web('GET', `/api/openings/${id}/screenshot`);
    assert.deepEqual([blocked.status, blocked.body.error, blocked.body.dialog.message, blocked.body.detail], [409, 'dialog_open', 'Tem certeza?', 'the site is showing a dialog: answer it first']);
    ok(await server.web('POST', `/api/openings/${id}/act`, { cmd: 'dialog', args: { accept: false } }));

    // Fechou, os arquivos somem junto.
    ok(await server.web('POST', `/api/openings/${id}/close`, {}));
    await closed(server);
    assert.equal((await server.web('GET', `/api/openings/${id}/downloads/1`)).status, 410);
    assert.equal((await server.raw('web', 'POST', `/api/openings/${id}/files?name=x.txt`, Buffer.from('x'))).status, 410);
    assert.deepEqual(fs.readdirSync(path.join(server.data, 'tmp')), []);
  } finally {
    view.close();
    await server.stop();
  }
});

test('settings by the command: who receives, the server, the check and the test message', async () => {
  const mail = await startMail();
  const server = await boot();
  try {
    const run = async (args, options) => {
      const result = await server.command(args.map(String), options);
      return { ...result, json: /^[{[]/.test(result.out.trim()) ? JSON.parse(result.out) : null };
    };
    assert.deepEqual((await run(['settings'])).json.settings, { to: [], host: '', port: 587, user: '', from: '', password: false, ready: false, address: '' });
    const unset = await run(['settings', 'test']);
    assert.deepEqual([unset.code, unset.json.error, /onedoor settings/.test(unset.json.hint)], [1, 'mail_not_configured', true]);
    const set = await run(['settings', 'set', '--to', 'ana@escola.test', '--host', '127.0.0.1', '--port', mail.port, '--user', mail.user, '--from', 'porteiro@escola.test', '--address', 'https://portas.escola.test', '--password-stdin'], { input: `${mail.password}\n` });
    assert.deepEqual([set.code, set.json.settings.password, set.json.settings.ready, set.json.settings.port], [0, true, true, mail.port]);
    assert.ok(!set.out.includes(mail.password));
    assert.deepEqual((await run(['settings', 'check'])).json, { ok: true });
    assert.deepEqual((await run(['settings', 'test'])).json, { sent: ['ana@escola.test'] });
    assert.deepEqual([mail.messages[0].subject, mail.messages[0].to, mail.messages[0].from, mail.messages[0].sender], ['One Door: teste dos avisos', ['ana@escola.test'], 'porteiro@escola.test', 'One Door <porteiro@escola.test>']);
    assert.match(mail.messages[0].text, /^Este é um teste dos avisos da One Door\./);
    assert.deepEqual([(await run(['settings', 'test', '--to', 'rui@x.test'])).json, mail.messages[1].to], [{ sent: ['rui@x.test'] }, ['rui@x.test']]);
    const rejected = await run(['settings', 'test', '--to', 'recusado@x.test']);
    assert.deepEqual([rejected.code, rejected.json.error, rejected.json.reason], [1, 'mail_failed', 'envelope']);
    const wrong = await run(['settings', 'set', '--to', 'ana, bia@escola.test']);
    assert.deepEqual([wrong.code, wrong.json], [1, { error: 'address_invalid', address: 'ana' }]);
    assert.deepEqual((await run(['settings', 'show'])).json.settings.to, ['ana@escola.test'], 'a refused change keeps what was there');
    // A senha guardada não segue para outro servidor nem para outro usuário: quem troca um deles informa a senha de novo.
    for (const change of [['--host', 'outro.escola.test'], ['--user', 'outro@escola.test']]) {
      const moved = await run(['settings', 'set', ...change]);
      assert.deepEqual([moved.code, moved.json.error, /--password-stdin/.test(moved.json.hint)], [1, 'password_required', true], change.join(' '));
    }
    const kept = (await run(['settings', 'show'])).json.settings;
    assert.deepEqual([kept.host, kept.user, kept.password], ['127.0.0.1', mail.user, true]);
    assert.deepEqual((await run(['settings', 'check'])).json, { ok: true });
    const again = await run(['settings', 'set', '--host', '127.0.0.2', '--password-stdin'], { input: `${mail.password}\n` });
    assert.deepEqual([again.code, again.json.settings.host, again.json.settings.password], [0, '127.0.0.2', true]);
    assert.equal((await run(['settings', 'set', '--host', '127.0.0.1', '--password-stdin'], { input: `${mail.password}\n` })).code, 0);
    assert.deepEqual((await run(['settings', 'check'])).json, { ok: true });
    assert.deepEqual([(await run(['settings', 'set'])).code, (await run(['settings', 'nada'])).code, (await run(['settings', 'check', '--to', 'x@y.test'])).code, (await run(['settings', 'set', '--port', '0'])).code], [2, 2, 2, 2]);
    // Servidor fora do ar.
    await mail.close();
    const gone = await run(['settings', 'check']);
    assert.deepEqual([gone.code, gone.json.error, gone.json.reason], [1, 'mail_failed', 'connect']);
    assert.match(server.logs(), /mail failed: \[E[A-Z]+\]/);
  } finally {
    await server.stop();
  }
});

test('the saved user and password sign in alone, for a person and for an AI', async () => {
  const mail = await startMail();
  const server = await boot();
  const view = server.viewer();
  try {
    await view.ready();
    view.watch();
    ok(await server.web('POST', '/api/settings', settings(mail)));
    const system = await server.add({ name: 'Escola', url: 'https://keeps.test/' });
    assert.deepEqual(system.login, { can: false, why: null, saved: false, paused: null });

    // A pessoa entra. A One Door viu em quais campos e oferece guardar. Antes disso não há nada guardado.
    const first = (await open(server, system)).id;
    await ready(server, first);
    view.type('enter');
    await until(() => server.fake().some((e) => e.input && e.input.text === 'enter'), 5000, 'typed login');
    ok(await server.web('POST', `/api/openings/${first}/signed-in`, {}));
    const offered = ok(await server.web('POST', `/api/openings/${first}/confirm`, { inside: true })).opening;
    assert.deepEqual([offered.note.code, offered.learned], ['saved', true]);
    assert.deepEqual((await server.system('Escola')).login, { can: true, why: null, saved: false, paused: null });
    const { login } = ok(await server.web('GET', `/api/systems/${system.id}/login`));
    assert.deepEqual(login.fields, [{ key: 'f1', secret: false, label: 'Usuário' }, { key: 'f2', secret: true, label: 'Senha' }]);
    const early = await server.web('POST', `/api/openings/${first}/signin`, {});
    assert.deepEqual([early.status, early.body.error], [409, 'login_not_saved']);
    const blank = await server.web('POST', `/api/systems/${system.id}/login`, { values: { f1: 'ana' } });
    assert.deepEqual([blank.status, blank.body.error], [400, 'login_password_required']);

    const saved = ok(await server.web('POST', `/api/systems/${system.id}/login`, { values: { f1: 'ana', f2: 'demora-guardada' } }));
    assert.deepEqual([saved.login.saved, saved.login.paused], [true, null]);
    assert.equal((await server.state()).opening.learned, false, 'saved: nothing more to offer');
    await leave(server, first);

    // Conectado: a senha guardada nem é usada.
    const calm = await ready(server, (await open(server, system)).id);
    assert.deepEqual([calm.verdict, calm.signin, attempts(server).length], ['inside', null, 0]);
    await leave(server, calm.id);

    // O login caiu. Durante a entrada ninguém digita nem opera.
    forgotten(server, system);
    const second = (await open(server, system)).id;
    await server.opening((o) => o && o.id === second && o.state === 'signing', 5000, 'the attempt');
    view.type('no meio');
    const blocked = await server.api('POST', `/api/openings/${second}/act`, { cmd: 'snapshot', args: {} });
    assert.deepEqual([blocked.status, blocked.body], [409, { error: 'not_ready', state: 'signing' }]);
    const alone = await ready(server, second);
    assert.deepEqual([alone.verdict, alone.signin, alone.note.code, alone.learned], ['inside', 'entered', 'signed_alone', false]);
    assert.deepEqual(attempts(server), [{ f1: 'ana', f2: 'demora-guardada' }]);
    assert.ok(!server.fake().some((e) => e.input && e.input.text === 'no meio'), 'typing is held back during the attempt');
    assert.equal((await server.system('Escola')).state, 'connected');
    await until(async () => !(await server.state()).opening.note, 12000, 'the success note to go away');
    await leave(server, second);

    // Uma IA recebe a tela já dentro, e ninguém é avisado.
    forgotten(server, system);
    const third = await aiOpen(server, system);
    const there = await settled(server, third.id);
    assert.deepEqual([there.state, there.verdict, there.signin, there.mail, mail.messages.length], ['open', 'inside', 'entered', null, 0]);
    // A sessão caiu logo depois de entrar: a mesma senha não é apresentada em seguida, e o aviso sai.
    view.type('logout');
    await sleep(150);
    const soon = ok(await server.api('POST', `/api/openings/${third.id}/down`, {}));
    assert.deepEqual([soon, attempts(server).length, mail.messages.length], [{ mail: 'sent', closed: true, signin: 'entered' }, 2, 1]);
    await closed(server);

    // A sessão cai no meio do uso: a IA marca, e a One Door entra na hora.
    const fourth = await aiOpen(server, system);
    assert.equal((await settled(server, fourth.id)).signin, 'entered');
    ok(await server.api('POST', `/api/openings/${fourth.id}/close`, {}));
    await closed(server);
    const fifth = await aiOpen(server, system);
    assert.deepEqual([(await settled(server, fifth.id)).signin, attempts(server).length], [null, 3]);
    view.type('logout');
    await sleep(150);
    assert.deepEqual(ok(await server.api('POST', `/api/openings/${fifth.id}/down`, { reason: 'voltou para o login' })), { mail: null, closed: false, verdict: 'inside', signin: 'entered' });
    assert.deepEqual([server.fake().filter((e) => e.signin).at(-1).home, mail.messages.length, (await server.system('Escola')).state], [true, 1, 'connected']);
    ok(await server.api('POST', `/api/openings/${fifth.id}/close`, {}));
    await closed(server);

    // O usuário e a senha não voltam por nenhum caminho e não ficam legíveis no banco nem no log.
    const told = JSON.stringify([await server.state(), saved, ok(await server.api('GET', `/api/systems/${system.id}/login`)), ok(await server.api('GET', `/api/systems/${system.id}`)), ok(await server.api('GET', '/api/history'))]);
    assert.ok(!told.includes('guardada'));
    for (const name of fs.readdirSync(server.data)) {
      if (name.startsWith('onedoor.db')) assert.ok(!fs.readFileSync(path.join(server.data, name)).includes('demora-guardada'), name);
    }
    assert.ok(!server.logs().includes('demora-guardada'));
    assert.match(server.logs(), /saved login of Escola: entered/);
    // Esquecer o login leva a senha junto.
    ok(await server.web('POST', `/api/systems/${system.id}/forget`, {}));
    assert.deepEqual((await server.system('Escola')).login, { can: false, why: null, saved: false, paused: null });
  } finally {
    view.close();
    await server.stop();
    await mail.close();
  }
});

test('a refused password is presented once, and never again by itself', async () => {
  const mail = await startMail();
  const server = await boot();
  const view = server.viewer();
  try {
    await view.ready();
    view.watch();
    ok(await server.web('POST', '/api/settings', settings(mail)));
    const system = await server.add({ name: 'Escola', url: 'https://keeps.test/' });
    await teach(server, system, view, 'errada');

    // A primeira queda é encontrada por uma IA: uma tentativa, a recusa e o aviso com o motivo.
    let end = await ended(server, (await aiOpen(server, system)).id);
    assert.deepEqual([end.result, end.signin, end.mail, attempts(server).length], ['login_required', 'refused', 'sent', 1]);
    assert.match(mail.messages[0].text, /\nO site não aceitou o usuário e a senha guardados\./);
    assert.equal((await server.system('Escola')).login.paused, 'refused');
    end = await ended(server, (await aiOpen(server, system)).id);
    assert.deepEqual([end.result, end.signin, end.mail, attempts(server).length], ['login_required', 'paused', 'already_sent', 1]);

    // A pessoa vê a tela de login, sem tentativa. Se quiser, pede mais uma.
    const person = await ready(server, (await open(server, system)).id);
    assert.deepEqual([person.verdict, person.signin, person.note.code, attempts(server).length], ['outside', 'paused', 'login_lost', 1]);
    const asked = ok(await server.web('POST', `/api/openings/${person.id}/signin`, {})).opening;
    assert.equal(asked.state, 'signing');
    const after = await ready(server, person.id);
    assert.deepEqual([after.signin, after.verdict, attempts(server).length], ['refused', 'outside', 2]);
    // Trocar a senha guardada solta a pausa, e o campo em branco mantém o usuário.
    ok(await server.web('POST', `/api/systems/${system.id}/login`, { values: { f1: '', f2: 'certa' } }));
    assert.equal((await server.system('Escola')).login.paused, null);
    ok(await server.web('POST', `/api/openings/${person.id}/signin`, {}));
    const inside = await ready(server, person.id);
    assert.deepEqual([inside.signin, inside.verdict, attempts(server).at(-1)], ['entered', 'inside', { f1: 'ana', f2: 'certa' }]);
    await leave(server, person.id);

    // Quem entra pela tela depois de uma recusa recebe a oferta de guardar a senha nova.
    ok(await server.web('POST', `/api/systems/${system.id}/login`, { values: { f2: 'errada' } }));
    forgotten(server, system);
    const again = await ready(server, (await open(server, system)).id);
    assert.equal(again.signin, 'refused');
    view.type('enter');
    const back = await server.opening((o) => o && o.note && o.note.code === 'back_in', 6000, 'the login to be noticed');
    await server.opening((o) => o && o.learned, 3000, 'the offer');
    assert.equal(back.verdict, 'inside');
    await leave(server, again.id);

    // Pedir para voltar a tentar, e apagar só a senha.
    assert.equal(ok(await server.web('POST', `/api/systems/${system.id}/login/resume`, {})).login.paused, null);
    const erased = ok(await server.web('POST', `/api/systems/${system.id}/login/forget`, {})).login;
    assert.deepEqual([erased.can, erased.saved], [true, false]);
    assert.equal((await server.web('POST', `/api/systems/${system.id}/login/resume`, {})).status, 409);
    assert.equal((await server.system('Escola')).state, 'connected', 'the login of the site stays');
  } finally {
    view.close();
    await server.stop();
    await mail.close();
  }
});

test('an attempt that types nothing spends nothing, and a screen with other fields asks for the values again', async () => {
  const server = await boot();
  const view = server.viewer();
  try {
    await view.ready();
    view.watch();
    const system = await server.add({ name: 'Escola', url: 'https://keeps.test/' });
    const login = async () => ok(await server.web('GET', `/api/systems/${system.id}/login`)).login;

    // O site retomou a sessão durante a tentativa, antes de qualquer letra: é uma abertura comum, e a senha segue sem uso.
    await teach(server, system, view, 'sessao');
    const calm = await ready(server, (await open(server, system)).id);
    assert.deepEqual([calm.verdict, calm.signin, calm.note, (await login()).usedAt], ['inside', null, null, null]);
    await leave(server, calm.id);

    // Um campo não apareceu: a abertura seguinte tenta de novo, e nada fica parado.
    ok(await server.web('POST', `/api/systems/${system.id}/login`, { values: { f2: 'muda' } }));
    forgotten(server, system);
    for (const turn of [2, 3]) {
      const lost = await ready(server, (await open(server, system)).id);
      assert.deepEqual([lost.verdict, lost.signin, lost.note.code], ['outside', 'changed', 'login_lost']);
      assert.deepEqual([(await login()).paused, attempts(server).length], [null, turn]);
      if (turn === 2) await leave(server, lost.id);
    }

    // A pessoa entra, e agora a tela tem mais um campo. O que estava guardado não serve para ela.
    view.type('enter-more');
    await server.opening((o) => o && o.learned, 6000, 'the offer');
    const other = await login();
    assert.deepEqual([other.saved, other.paused, other.fields.map((f) => f.label)], [true, 'changed', ['Escola', 'Usuário', 'Senha']]);
    const half = await server.web('POST', `/api/systems/${system.id}/login`, { values: { f1: 'Modelo', f2: 'ana' } });
    assert.deepEqual([half.status, half.body.error], [400, 'login_password_required'], 'the old password does not go to the new screen');
    ok(await server.web('POST', `/api/systems/${system.id}/login`, { values: { f1: 'Modelo', f2: 'ana', f3: 'certa' } }));
    await leave(server, (await server.state()).opening.id);
    forgotten(server, system);
    const inside = await ready(server, (await open(server, system)).id);
    assert.deepEqual([inside.signin, attempts(server).at(-1)], ['entered', { f1: 'Modelo', f2: 'ana', f3: 'certa' }]);
    assert.ok((await login()).usedAt > 0);
  } finally {
    view.close();
    await server.stop();
  }
});

test('a code after the saved password is typed by a person, and the password stays good', async () => {
  const server = await boot();
  const view = server.viewer();
  try {
    await view.ready();
    view.watch();
    const system = await server.add({ name: 'Escola', url: 'https://keeps.test/' });
    await teach(server, system, view, 'codigo');
    const person = await ready(server, (await open(server, system)).id);
    assert.deepEqual([person.signin, person.verdict, person.note.code], ['unsure', 'unsure', 'login_maybe']);
    assert.equal((await server.system('Escola')).login.paused, 'unsure', 'nobody knows yet whether the site took it');
    view.type('login');
    await server.opening((o) => o && o.note && o.note.code === 'back_in', 6000, 'the login to be noticed');
    const good = await until(async () => (await server.system('Escola')).login.paused === null && (await server.state()).opening, 3000, 'the pause to end');
    assert.equal(good.learned, false);
    await leave(server, person.id);
    // Na próxima queda ela volta a fazer a parte dela.
    forgotten(server, system);
    assert.equal((await ready(server, (await open(server, system)).id)).signin, 'unsure');

    // Um site que pede um código junto com a senha não tem o que guardar, e a página sabe dizer por quê.
    const other = await server.add({ name: 'Banco', url: 'https://asks.test/' });
    const id = ok(await server.web('POST', '/api/open', { system: other.id, replace: true })).opening.id;
    await ready(server, id);
    view.type('enter-code');
    await sleep(150);
    ok(await server.web('POST', `/api/openings/${id}/signed-in`, {}));
    ok(await server.web('POST', `/api/openings/${id}/confirm`, { inside: true }));
    assert.deepEqual((await server.system('Banco')).login, { can: false, why: 'code', saved: false, paused: null });
    const refused = await server.web('POST', `/api/systems/${other.id}/login`, { values: { f1: 'ana', f2: 'x' } });
    assert.deepEqual([refused.status, refused.body.error], [409, 'login_unknown']);
  } finally {
    view.close();
    await server.stop();
  }
});

test('a doubt about the saved password ends by itself only after the system opened signed in, was used and stayed in', async () => {
  const server = await boot();
  const view = server.viewer();
  try {
    await view.ready();
    view.watch();
    const system = await server.add({ name: 'Escola', url: 'https://keeps.test/' });
    const paused = async () => (await server.system('Escola')).login.paused;
    const act = async (id, cmd, args = {}) => ok(await server.api('POST', `/api/openings/${id}/act`, { cmd, args })).result;
    await teach(server, system, view, 'codigo');

    // A senha foi digitada e o site mostrou uma tela desconhecida. A One Door para de entrar sozinha, e o log diz que tipo de
    // tela veio depois, sem nada do site.
    const doubt = await ready(server, (await open(server, system)).id);
    assert.deepEqual([doubt.signin, await paused()], ['unsure', 'unsure']);
    assert.match(server.logs(), /saved login of Escola: unsure \(then came another address, 1 kind\(s\) of field, none that hides the text\)/);
    await leave(server, doubt.id);

    // Na abertura seguinte o sistema já está dentro. Isso ainda não prova nada: há sites que mostram a tela de dentro com a
    // sessão vencida e só pedem o login no primeiro clique. Fechada sem uso, a dúvida fica como estava.
    site(server, system, { inside: true });
    const idle = await ready(server, (await open(server, system)).id);
    assert.deepEqual([idle.verdict, idle.signin, await paused()], ['inside', null, 'unsure']);
    // A tela que esta abertura encontrou não é a de login: para dizer onde um clique foi dado, só vale a guardada do sistema.
    assert.deepEqual(server.fake().findLast((e) => 'recorded' in e), { recorded: [5] });
    await leave(server, idle.id);
    assert.equal(await paused(), 'unsure');

    // Usada por uma IA, com o login caindo no meio: a senha em dúvida não é apresentada de novo, e a dúvida continua.
    const fallen = (await aiOpen(server, system)).id;
    await settled(server, fallen);
    await act(fallen, 'click', { ref: 'e3' });
    const sent = attempts(server).length;
    view.type('fall');
    await server.opening((o) => o && o.verdict === 'outside', 5000, 'the fall');
    await sleep(500);
    assert.deepEqual([(await seen(server, fallen)).signin, attempts(server).length, await paused()], ['paused', sent, 'unsure']);
    await leave(server, fallen);
    assert.equal(await paused(), 'unsure');

    // Usada e fechada ainda dentro, sem ninguém ter digitado senha: o site tinha aceitado, e a entrada sozinha volta.
    site(server, system, { inside: true });
    const proof = (await aiOpen(server, system)).id;
    await settled(server, proof);
    await act(proof, 'click', { ref: 'e3' });
    assert.equal(await paused(), 'unsure');
    await leave(server, proof);
    assert.equal(await paused(), null);
    assert.match(server.logs(), /saved login of Escola: the system opened signed in, was used and stayed in, so the site had taken it/);

    // Vale também o uso de uma pessoa pela tela.
    forgotten(server, system);
    const second = await ready(server, (await open(server, system)).id);
    assert.deepEqual([second.signin, await paused()], ['unsure', 'unsure']);
    await leave(server, second.id);
    site(server, system, { inside: true });
    const person = await ready(server, (await open(server, system)).id);
    view.type('relatorio');
    await until(() => server.fake().some((e) => e.input && e.input.text === 'relatorio'), 5000, 'the person using the system');
    assert.equal(await paused(), 'unsure');
    await leave(server, person.id);
    assert.equal(await paused(), null);

    // Outra dúvida, e desta vez alguém digita uma senha pela tela. Já não dá para saber qual das duas o site aceitou: abrir
    // dentro não prova mais nada, e a senha guardada espera uma pessoa.
    forgotten(server, system);
    const again = await ready(server, (await open(server, system)).id);
    assert.equal(await paused(), 'unsure');
    view.type('password');
    await until(async () => (await paused()) === 'retyped', 5000, 'the saved password to wait for a person');
    assert.match(server.logs(), /saved login of Escola: somebody typed a password while it was in doubt/);
    // Nem a entrada confirmada logo depois, sem que se veja como foi, diz que a guardada está certa.
    view.type('login');
    await server.opening((o) => o && o.note && o.note.code === 'back_in', 6000, 'the login to be noticed');
    await sleep(300);
    assert.equal(await paused(), 'retyped');
    await leave(server, again.id);
    const kept = await ready(server, (await open(server, system)).id);
    assert.deepEqual([kept.verdict, await paused()], ['inside', 'retyped']);
    await leave(server, kept.id);
    assert.equal(ok(await server.web('POST', `/api/systems/${system.id}/login/resume`, {})).login.paused, null, 'a person decides');

    // A senha que o site recusou também não volta por abrir dentro.
    ok(await server.web('POST', `/api/systems/${system.id}/login`, { values: { f2: 'errada' } }));
    forgotten(server, system);
    const refused = await ready(server, (await open(server, system)).id);
    assert.deepEqual([refused.signin, await paused()], ['refused', 'refused']);
    await leave(server, refused.id);
    site(server, system, { inside: true });
    const still = await ready(server, (await open(server, system)).id);
    assert.deepEqual([still.verdict, await paused()], ['inside', 'refused']);
  } finally {
    view.close();
    await server.stop();
  }
});

test('a saved login that no longer fits the screen gives way to what somebody did to get in, even when it was one click', async () => {
  const mail = await startMail();
  const server = await boot();
  const view = server.viewer();
  try {
    await view.ready();
    view.watch();
    ok(await server.web('POST', '/api/settings', settings(mail)));
    const system = await server.add({ name: 'Ponto', url: 'https://keeps.test/' });
    const login = async () => ok(await server.web('GET', `/api/systems/${system.id}/login`)).login;

    // O usuário e a senha estão guardados com passos que não servem para a tela de agora: a tentativa não acha onde digitar.
    await teach(server, system, view, 'muda');
    const lost = await ready(server, (await open(server, system)).id);
    assert.deepEqual([lost.verdict, lost.signin, lost.note.code, (await login()).paused], ['outside', 'changed', 'login_lost', null]);
    // A pessoa entra só com o botão do site, que lembra o usuário e a senha. Antes disso nada era aprendido aqui, e cada
    // abertura pedia login de novo, sem fim. Agora o clique toma o lugar dos passos que falharam, e ela fica sabendo.
    view.type('press');
    await until(() => server.fake().some((e) => e.input && e.input.text === 'press'), 5000, 'the click on the site');
    const taught = ok(await server.web('POST', `/api/openings/${lost.id}/signed-in`, {})).opening;
    assert.deepEqual([taught.verdict, taught.note.code, taught.learned], ['inside', 'learned_alone', false]);
    assert.deepEqual(server.fake().findLast((e) => 'recorded' in e), { recorded: [5, 5] }, 'the screen the opening found and the one the system knew go along with the question');
    const now = await login();
    assert.deepEqual([now.can, now.click, now.fields, now.saved, now.paused], [true, true, [], true, null]);
    assert.deepEqual((await server.system('Ponto')).login, { can: true, why: null, click: true, saved: true, paused: null });
    assert.match(server.logs(), /saved login of Ponto: the button of the site is enough from now on/);
    await leave(server, lost.id);

    // Dali em diante ela entra sozinha, para uma pessoa e para uma IA, e ninguém é avisado.
    forgotten(server, system);
    const alone = await ready(server, (await open(server, system)).id);
    assert.deepEqual([alone.verdict, alone.signin, alone.note.code, alone.note.detail], ['inside', 'entered', 'signed_alone', 'click']);
    assert.deepEqual(server.fake().findLast((e) => e.signin), { signin: {}, steps: 1, home: false });
    await leave(server, alone.id);
    forgotten(server, system);
    const ai = await settled(server, (await aiOpen(server, system)).id);
    assert.deepEqual([ai.verdict, ai.signin, ai.click, ai.mail, mail.messages.length], ['inside', 'entered', true, null, 0]);
    ok(await server.api('POST', `/api/openings/${ai.id}/close`, {}));
    await closed(server);
    // Quem abre pelo comando fica sabendo que a entrada foi o clique: nenhum usuário nem senha saiu da One Door.
    forgotten(server, system);
    const pressed = JSON.parse((await server.command(['open', String(system.id)])).out);
    assert.deepEqual([pressed.verdict, pressed.signin, pressed.click, mail.messages.length], ['inside', 'entered', true, 0]);
    assert.match(pressed.hint, /^Signed in by the sign-in button of the site, which remembers the user and the password\. /);
    ok(await server.api('POST', `/api/openings/${pressed.opening}/close`, {}));
    await closed(server);
    // Nem quando o clique deixa uma dúvida: o que ficou sem resposta foi o botão do site, e não uma senha digitada.
    site(server, system, { inside: false, stuck: 'unsure' });
    const vague = JSON.parse((await server.command(['open', String(system.id)])).out);
    assert.deepEqual([vague.verdict, vague.signin, vague.click, (await login()).paused], ['unsure', 'unsure', true, 'unsure']);
    assert.match(vague.hint, /^One Door pressed the sign-in button of the site and the screen that came next is unknown: it may be asking for something else\. /);
    assert.doesNotMatch(vague.hint, /user and password were typed/);
    ok(await server.api('POST', `/api/openings/${vague.opening}/close`, {}));
    await closed(server);
    ok(await server.web('POST', `/api/systems/${system.id}/login/resume`, {}));

    // O site esqueceu o usuário e a senha, e o botão dele não basta mais. É um clique por queda, como com a senha digitada:
    // a entrada para, e o aviso diz o que houve.
    site(server, system, { inside: false, stuck: true });
    let end = await ended(server, (await aiOpen(server, system)).id);
    assert.deepEqual([end.result, end.signin, end.mail, (await login()).paused], ['login_required', 'changed', 'sent', 'changed']);
    assert.match(mail.messages[0].text, /\nA One Door não conseguiu entrar pelo botão do site, como das outras vezes\.\n/);
    assert.match(mail.messages[0].text, /\n4\. Se a página oferecer, aceite que a One Door entre sozinha de novo\.\n/);
    const clicks = attempts(server).length;
    end = await ended(server, (await aiOpen(server, system)).id);
    assert.deepEqual([end.signin, end.mail, attempts(server).length], ['paused', 'already_sent', clicks]);

    // A pessoa entra digitando. Só o clique estava guardado: falta informar o usuário e a senha, e a página oferece.
    const person = await ready(server, (await open(server, system)).id);
    assert.deepEqual([person.signin, person.note.code], ['paused', 'login_lost']);
    view.type('enter');
    await server.opening((o) => o && o.learned, 6000, 'the offer');
    const typed = await login();
    assert.deepEqual([typed.can, typed.click, typed.saved, typed.fields.map((f) => f.label)], [true, undefined, false, ['Usuário', 'Senha']]);
    await leave(server, person.id);

    // Quando não se vê como alguém entrou, os passos que falharam continuam lá. Quem está vendo fica sabendo que a próxima
    // abertura vai pedir login de novo, e o aviso não some ao confirmar.
    const other = await server.add({ name: 'Folha', url: 'https://keeps.test/' });
    await teach(server, other, view, 'muda');
    const blind = await ready(server, (await open(server, other)).id);
    assert.equal(blind.signin, 'changed');
    view.type('login');
    const told = await server.opening((o) => o && o.note && o.note.code === 'not_learned', 6000, 'the warning');
    assert.deepEqual([told.verdict, (await server.system('Folha')).login], ['inside', { can: true, why: null, saved: true, paused: null }]);
    const up = await server.command(['up', String(blind.id)]);
    assert.deepEqual([up.code, JSON.parse(up.out).verdict, /did not see how the sign-in went/.test(JSON.parse(up.out).hint)], [0, 'inside', true]);
    assert.equal((await server.state()).opening.note.code, 'not_learned');
    await leave(server, blind.id);

    // Sem nada guardado, o clique aprendido é só uma oferta: a One Door não passa a clicar sem que alguém decida. Aceitar não
    // pede valor nenhum.
    const fresh = await server.add({ name: 'Agenda', url: 'https://asks.test/' });
    const id = (await open(server, fresh)).id;
    await ready(server, id);
    view.type('press');
    await sleep(150);
    assert.equal(ok(await server.web('POST', `/api/openings/${id}/signed-in`, {})).opening.note.code, 'asked_again');
    const noted = ok(await server.web('POST', `/api/openings/${id}/confirm`, { inside: false, always: true })).opening;
    assert.deepEqual([noted.learned, (await server.system('Agenda')).login], [true, { can: true, why: null, click: true, saved: false, paused: null }]);
    const before = attempts(server).length;
    const armed = await server.command(['login', String(fresh.id), '--stdin']);
    assert.deepEqual([armed.code, JSON.parse(armed.out).login.saved, attempts(server).length], [0, true, before]);
    ok(await server.web('POST', `/api/openings/${id}/signin`, {}));
    const inside = await ready(server, id);
    assert.deepEqual([inside.signin, inside.verdict, inside.note.detail], ['entered', 'inside', 'click']);
    await leave(server, id);
    // O site recusa o clique. Quem abriu pelo comando lê que foi o botão do site que não entrou: nada foi digitado.
    site(server, fresh, { inside: false, stuck: 'refused' });
    const turned = await server.command(['open', String(fresh.id)]);
    const denied = JSON.parse(turned.out);
    assert.deepEqual([turned.code !== 0, denied.error, denied.signin, denied.click], [true, 'login_required', 'refused', true]);
    assert.match(denied.hint, /^One Door pressed the sign-in button of the site, which remembers the user and the password, and the site did not let it in\. /);
    assert.doesNotMatch(denied.hint, /saved user and password/);
  } finally {
    view.close();
    await server.stop();
    await mail.close();
  }
});

test('a site that asks for login at every opening signs in alone from the first day', async () => {
  const server = await boot();
  const view = server.viewer();
  try {
    await view.ready();
    view.watch();
    const system = await server.add({ name: 'Clínica', url: 'https://asks.test/' });
    const id = (await open(server, system)).id;
    await ready(server, id);
    view.type('enter');
    await sleep(150);
    assert.equal(ok(await server.web('POST', `/api/openings/${id}/signed-in`, {})).opening.note.code, 'asked_again');
    // A oferta vem junto com a resposta: a pessoa não precisa entrar à mão outra vez.
    const noted = ok(await server.web('POST', `/api/openings/${id}/confirm`, { inside: false, always: true })).opening;
    assert.deepEqual([noted.note.code, noted.verdict, noted.learned], ['asks_always', 'outside', true]);
    ok(await server.web('POST', `/api/systems/${system.id}/login`, { values: { f1: 'ana', f2: 'certa' } }));
    ok(await server.web('POST', `/api/openings/${id}/signin`, {}));
    const inside = await ready(server, id);
    assert.deepEqual([inside.signin, inside.verdict, inside.note.code], ['entered', 'inside', 'signed_alone']);
    const now = await server.system('Clínica');
    assert.deepEqual([now.state, now.asks, now.login.saved], ['connected', true, true]);
    // Uma IA que confirma que está dentro não muda o que se sabe do site.
    ok(await server.api('POST', `/api/openings/${id}/confirm`, { inside: true }));
    assert.equal((await server.system('Clínica')).asks, true);
    await leave(server, id);
    const next = await settled(server, (await aiOpen(server, system)).id);
    assert.deepEqual([next.signin, next.verdict, attempts(server).length], ['entered', 'inside', 2]);
  } finally {
    view.close();
    await server.stop();
  }
});

test('somebody who signs in before the first reading of a slow site still teaches its login screen', async () => {
  const server = await boot();
  const view = server.viewer();
  try {
    await view.ready();
    view.watch();
    const system = await server.add({ name: 'Portal', url: 'https://late.test/' });
    const id = (await open(server, system)).id;
    await server.opening((o) => o && o.state === 'open' && !o.verdict, 5000, 'the screen before the first reading');
    view.type('enter');
    assert.equal((await ready(server, id)).verdict, 'unsure', 'the first reading already shows the inside');
    assert.equal(ok(await server.web('POST', `/api/openings/${id}/signed-in`, {})).opening.note.code, 'confirm');
    assert.equal(ok(await server.web('POST', `/api/openings/${id}/confirm`, { inside: true })).opening.learned, true);
    await leave(server, id);
    // O login caiu, e alguém foi mais rápido outra vez. A leitura já reconhece o lado de dentro, e a oferta continua.
    forgotten(server, system);
    const again = (await open(server, system)).id;
    await server.opening((o) => o && o.id === again && o.state === 'open' && !o.verdict, 5000, 'the screen before the first reading');
    view.type('enter');
    assert.equal((await ready(server, again)).verdict, 'inside');
    await server.opening((o) => o && o.id === again && o.learned, 5000, 'the offer to save the password');
    ok(await server.web('POST', `/api/systems/${system.id}/login`, { values: { f1: 'ana', f2: 'certa' } }));
    await leave(server, again);
    // Caiu de novo: a tela de login é reconhecida, e a One Door entra.
    forgotten(server, system);
    const alone = await ready(server, (await open(server, system)).id);
    assert.deepEqual([alone.signin, alone.verdict], ['entered', 'inside']);
  } finally {
    view.close();
    await server.stop();
  }
});

test('a site that is still resuming the session is not reported as down', async () => {
  const mail = await startMail();
  const server = await boot();
  const view = server.viewer();
  try {
    await view.ready();
    view.watch();
    ok(await server.web('POST', '/api/settings', settings(mail)));
    const system = await server.add({ name: 'Clínica', url: 'https://resume.test/' });
    const id = (await open(server, system)).id;
    await ready(server, id);
    view.type('login');
    await sleep(150);
    // No teste de fechar e abrir, a tela de login que aparece por um instante também não engana.
    assert.equal(ok(await server.web('POST', `/api/openings/${id}/signed-in`, {})).opening.note.code, 'confirm');
    ok(await server.web('POST', `/api/openings/${id}/confirm`, { inside: true }));
    await leave(server, id);
    const there = await settled(server, (await aiOpen(server, system)).id);
    assert.deepEqual([there.state, there.verdict, there.mail, mail.messages.length], ['open', 'inside', null, 0]);
  } finally {
    view.close();
    await server.stop();
    await mail.close();
  }
});

test('a dialog the site shows before anything waits for an answer, and the reading is made after it', async () => {
  const mail = await startMail();
  const server = await boot();
  const view = server.viewer();
  try {
    await view.ready();
    view.watch();
    ok(await server.web('POST', '/api/settings', settings(mail)));
    const system = await server.add({ name: 'Portal', url: 'https://greets.test/' });
    const answer = async (id) => {
      const { dialog } = (await server.state()).opening;
      assert.equal(dialog.message, 'Tem certeza?');
      ok(await server.web('POST', `/api/openings/${id}/act`, { cmd: 'dialog', args: { id: dialog.id, accept: true } }));
      await sleep(250); // o tempo de a tela ser lida
    };
    const id = (await open(server, system)).id;
    assert.equal((await ready(server, id)).verdict, 'unsure');
    const early = await server.web('POST', `/api/openings/${id}/signed-in`, {});
    assert.deepEqual([early.status, early.body.error], [409, 'dialog_open']);
    await answer(id);
    view.type('enter');
    await sleep(150);
    assert.equal(ok(await server.web('POST', `/api/openings/${id}/signed-in`, {})).opening.note.code, 'confirm');
    await answer(id);
    ok(await server.web('POST', `/api/openings/${id}/confirm`, { inside: true }));
    ok(await server.web('POST', `/api/systems/${system.id}/login`, { values: { f1: 'ana', f2: 'certa' } }));
    await leave(server, id);

    // O login caiu. Com o aviso na frente nada é concluído. Respondido o aviso, a tela é lida e a One Door entra.
    forgotten(server, system);
    const third = await aiOpen(server, system);
    const behind = await settled(server, third.id);
    assert.deepEqual([behind.state, behind.verdict, behind.signin, behind.dialog.kind, mail.messages.length], ['open', 'unsure', null, 'confirm', 0]);
    ok(await server.api('POST', `/api/openings/${third.id}/act`, { cmd: 'dialog', args: { accept: true } }));
    const inside = await server.opening((o) => o && o.signin === 'entered', 6000, 'the attempt after the answer');
    assert.deepEqual([inside.verdict, mail.messages.length], ['inside', 0]);
  } finally {
    view.close();
    await server.stop();
    await mail.close();
  }
});

test('the command saves the user and the password, signs in again and explains a refusal', async () => {
  const server = await boot();
  const view = server.viewer();
  try {
    await view.ready();
    view.watch();
    const system = await server.add({ name: 'Escola', url: 'https://keeps.test/' });
    const run = async (args, options) => {
      const result = await server.command(args.map(String), options);
      return { ...result, json: /^[{[]/.test(result.out.trim()) ? JSON.parse(result.out) : null };
    };
    const unknown = await run(['login', 'escola']);
    assert.deepEqual([unknown.code, unknown.json.login.can, unknown.json.login.fields], [0, false, []]);
    const early = await run(['login', 'escola', '--stdin'], { input: 'ana\nsenha\n' });
    assert.deepEqual([early.code, early.json.error, /signs in once/.test(early.json.hint)], [1, 'login_unknown', true]);

    // A IA entrou por conta própria e diz isso: a tela vira exemplo de "dentro", e a dica conta como guardar.
    const first = (await run(['open', 'escola'])).json.opening;
    view.type('enter');
    await sleep(150);
    const up = await run(['up', first]);
    assert.deepEqual([up.code, up.json.opening, up.json.verdict], [0, first, 'inside']);
    assert.match(up.json.hint, new RegExp(`onedoor login ${system.id} --stdin`));
    assert.equal((await server.system('Escola')).state, 'connected');

    // Um valor por linha, na ordem dos campos. A quebra de linha do terminal não faz parte da senha, e os espaços fazem.
    assert.deepEqual((await run(['login', 'escola'])).json.login.fields.map((f) => f.label), ['Usuário', 'Senha']);
    const short = await run(['login', 'escola', '--stdin'], { input: 'só uma linha\n' });
    assert.deepEqual([short.code, /2 line\(s\), in this order: Usuário, Senha/.test(short.err)], [2, true]);
    assert.equal((await run(['login', 'escola', '--stdin', '--forget'], { input: 'a\nb' })).code, 2);
    const kept = await run(['login', 'escola', '--stdin'], { input: 'ana\r\n sénha com espaço \r\n' });
    assert.deepEqual([kept.code, kept.json.login.saved, JSON.stringify(kept.json).includes('sénha')], [0, true, false]);

    // Login caído no meio do uso.
    view.type('logout');
    await sleep(150);
    const down = await run(['down', first]);
    assert.deepEqual([down.code, down.json.signin, down.json.closed, /Signed in with the saved/.test(down.json.hint)], [0, 'entered', false, true]);
    assert.deepEqual(attempts(server), [{ f1: 'ana', f2: ' sénha com espaço ' }]);
    await run(['close', first]);
    await closed(server);

    // Login caído na abertura.
    forgotten(server, system);
    const alone = await run(['open', 'escola']);
    assert.deepEqual([alone.code, alone.json.verdict, alone.json.signin, /with the saved user and password/.test(alone.json.hint)], [0, 'inside', 'entered', true]);
    await run(['close', 'current']);
    await closed(server);

    // Senha recusada: a resposta diz o que houve e o que fazer. A linha vazia mantém o usuário.
    assert.equal((await run(['login', 'escola', '--stdin'], { input: '\nerrada\n' })).code, 0);
    forgotten(server, system);
    const refused = await run(['open', 'escola']);
    assert.deepEqual([refused.code, refused.json.error, refused.json.signin, refused.json.mail], [1, 'login_required', 'refused', 'off']);
    assert.match(refused.json.hint, /^Nobody was told by e-mail.*The site refused the saved user and password/);
    assert.deepEqual(attempts(server).at(-1), { f1: 'ana', f2: 'errada' });
    const looking = await run(['open', 'escola', '--keep']);
    assert.deepEqual([looking.code, looking.json.verdict, looking.json.signin, /onedoor up/.test(looking.json.hint)], [0, 'outside', 'paused', true]);
    const id = looking.json.opening;
    const asked = await run(['enter', id]);
    assert.deepEqual([asked.code, asked.json.verdict, asked.json.signin], [0, 'outside', 'refused']);
    await run(['login', 'escola', '--stdin'], { input: '\ndemora\n' });
    const entered = await run(['enter', 'current']);
    assert.deepEqual([entered.code, entered.json.opening, entered.json.verdict, entered.json.signin], [0, id, 'inside', 'entered']);

    assert.equal((await run(['login', 'escola', '--resume'])).json.login.paused, null);
    const gone = await run(['login', 'escola', '--forget']);
    assert.deepEqual([gone.code, gone.json.login.saved, gone.json.login.can], [0, false, true]);
    const none = await run(['enter', id]);
    assert.deepEqual([none.code, none.json.error, /onedoor login SYSTEM/.test(none.json.hint)], [1, 'login_not_saved', true]);
    assert.ok(!/sénha|errada|demora/.test(server.logs()));
  } finally {
    view.close();
    await server.stop();
  }
});

test('closing in the middle of a login asks first, and only then', async () => {
  const server = await boot();
  const view = server.viewer();
  try {
    await view.ready();
    view.watch();
    const system = await server.add({ name: 'Mensagens', url: 'https://keeps.test/' });
    const ask = (id) => server.web('POST', `/api/openings/${id}/close`, { ask: true });
    const typed = async (word) => {
      view.type(word);
      await until(() => server.fake().filter((e) => e.input).at(-1).input.text === word, 5000, word);
    };
    // Ninguém começou a entrar: fecha direto.
    let { id } = await open(server, system);
    await ready(server, id);
    ok(await ask(id));
    await closed(server);

    // Alguém entrou e o site ainda grava o login: a página recebe a recusa, e nada fecha até a pessoa decidir.
    ({ id } = await open(server, system));
    await ready(server, id);
    await typed('half');
    const refused = await ask(id);
    assert.deepEqual([refused.status, refused.body], [409, { error: 'login_pending', note: 'sign_in' }]);
    assert.equal((await server.state()).opening.state, 'open');
    await leave(server, id);

    // Depois do teste de fechar e abrir, falta a resposta da pessoa. Confirmado o login, não há mais o que perguntar.
    ({ id } = await open(server, system));
    await ready(server, id);
    await typed('login');
    ok(await server.web('POST', `/api/openings/${id}/signed-in`, {}));
    assert.deepEqual((await ask(id)).body, { error: 'login_pending', note: 'confirm' });
    ok(await server.web('POST', `/api/openings/${id}/confirm`, { inside: true }));
    ok(await ask(id));
    await closed(server);

    // Sistema já conectado, e abertura de uma IA: nunca perguntam.
    ({ id } = await open(server, system));
    await ready(server, id);
    await typed('half');
    ok(await ask(id));
    await closed(server);
    ok(await server.web('POST', `/api/systems/${system.id}/forget`, {}));
    ({ id } = await aiOpen(server, system));
    await settled(server, id);
    await typed('half');
    ok(await ask(id));
    await closed(server);
  } finally {
    view.close();
    await server.stop();
  }
});

test('in doubt at the first reading, the screen is read once more before anything is decided', async () => {
  const server = await boot();
  const view = server.viewer();
  try {
    await view.ready();
    view.watch();
    // Quando o login acaba, este site mostra uma página de passagem antes da tela de login.
    const system = await server.add({ name: 'Escola', url: 'https://passes.test/' });
    await teach(server, system, view, 'certa');
    const ai = await settled(server, (await aiOpen(server, system)).id);
    assert.deepEqual([ai.verdict, ai.signin, attempts(server).length], ['inside', 'entered', 1]);
    await leave(server, ai.id);
    forgotten(server, system);
    await open(server, system);
    const person = await server.opening((o) => o && o.state === 'open' && o.signin, 10000, 'the attempt');
    assert.deepEqual([person.verdict, person.signin, attempts(server).length], ['inside', 'entered', 2]);
    await leave(server, person.id);

    // Quem já está digitando não é interrompido pela tentativa.
    forgotten(server, system);
    const { id } = await open(server, system);
    await server.opening((o) => o && o.id === id && o.verdict === 'unsure', 5000, 'the first reading');
    view.type('ana');
    const mine = await server.opening((o) => o && o.verdict === 'outside', 5000, 'the second reading');
    await sleep(300);
    assert.deepEqual([mine.note.code, (await server.state()).opening.signin, attempts(server).length], ['login_lost', null, 2]);
    await leave(server, id);
  } finally {
    view.close();
    await server.stop();
  }
});

test('a login that falls during the use: One Door signs in again for an AI and only offers it to a person', async () => {
  const mail = await startMail();
  const server = await boot();
  const view = server.viewer();
  try {
    await view.ready();
    view.watch();
    ok(await server.web('POST', '/api/settings', settings(mail)));
    const system = await server.add({ name: 'Clínica', url: 'https://keeps.test/' });
    await teach(server, system, view, 'certa');
    const act = async (id, cmd, args = {}) => ok(await server.api('POST', `/api/openings/${id}/act`, { cmd, args })).result;
    const again = (count) => until(async () => attempts(server).length === count && (await server.state()).opening.verdict === 'inside', 8000, `attempt ${count}`);

    // Com a IA, entre dois comandos: a próxima resposta conta, uma vez só.
    let { id } = await aiOpen(server, system);
    await settled(server, id);
    assert.equal(attempts(server).length, 1);
    view.type('fall');
    await again(2);
    assert.deepEqual((await act(id, 'read')).happened, [{ login: 'entered' }]);
    assert.equal((await act(id, 'read')).happened, undefined);
    assert.equal((await server.system('Clínica')).state, 'connected');
    // No meio de um comando: a resposta dele já vem com a página de depois.
    const moved = await act(id, 'goto', { url: 'https://keeps.test/cai' });
    assert.deepEqual([moved.happened, moved.url, attempts(server).length], [[{ login: 'entered' }], 'http://keeps.test/home', 3]);
    // Uma página de dentro com campo de senha não é a tela de login.
    view.type('account');
    await sleep(2500);
    assert.deepEqual([attempts(server).length, (await server.state()).opening.verdict], [3, 'inside']);
    assert.deepEqual(mail.messages, []);
    await leave(server, id);

    // A IA viu a tela de login e avisa, mas a One Door já tinha entrado: nada é marcado como caído.
    ({ id } = await aiOpen(server, system));
    await settled(server, id);
    view.type('fall');
    await again(4);
    assert.deepEqual(ok(await server.api('POST', `/api/openings/${id}/down`, {})), { mail: null, closed: false, verdict: 'inside', signin: 'entered' });
    assert.deepEqual([attempts(server).length, (await server.system('Clínica')).state], [4, 'connected']);
    // Um site que derruba o login sem parar não recebe a senha sem parar: são três vezes em dez minutos.
    for (const count of [5, 6]) {
      view.type('fall');
      await again(count);
    }
    view.type('fall');
    await server.opening((o) => o && o.verdict === 'outside', 5000, 'the last fall');
    assert.deepEqual((await act(id, 'read')).happened, [{ login: 'entered' }, { login: 'entered' }, { login: 'lost', signin: 'entered' }]);
    assert.equal(attempts(server).length, 6);
    assert.deepEqual(ok(await server.api('POST', `/api/openings/${id}/down`, {})), { mail: 'sent', closed: true, signin: 'entered' });
    await closed(server);

    // A senha guardada não serve mais: uma tentativa, a IA fica sabendo, e o aviso só sai quando ela pede.
    ({ id } = await aiOpen(server, system));
    await settled(server, id);
    ok(await server.web('POST', `/api/systems/${system.id}/login`, { values: { f1: '', f2: 'errada' } }));
    const sent = attempts(server).length;
    view.type('fall');
    await until(() => attempts(server).length === sent + 1, 5000, 'the refused attempt');
    const told = await until(async () => (await act(id, 'read')).happened, 5000, 'the news');
    assert.deepEqual(told, [{ login: 'lost', signin: 'refused' }]);
    assert.equal(mail.messages.length, 1);
    assert.deepEqual(ok(await server.api('POST', `/api/openings/${id}/down`, {})), { mail: 'sent', closed: true, signin: 'refused' });
    assert.deepEqual([attempts(server).length, mail.messages.length], [sent + 1, 2]);
    await closed(server);

    // Com uma pessoa, nada é digitado: ela pode ter saído de propósito. A senha guardada fica oferecida.
    ok(await server.web('POST', `/api/systems/${system.id}/login`, { values: { f1: '', f2: 'certa' } }));
    ({ id } = await open(server, system));
    await ready(server, id);
    const before = attempts(server).length;
    view.type('fall');
    const lost = await server.opening((o) => o && o.verdict === 'outside', 5000, 'the fall');
    await sleep(500);
    assert.deepEqual([lost.note.code, lost.signin, attempts(server).length, (await server.system('Clínica')).state], ['login_lost', null, before, 'login']);
    // Quem opera a mesma tela por comando também fica sabendo.
    assert.deepEqual((await act(id, 'read')).happened, [{ login: 'lost' }]);
    ok(await server.web('POST', `/api/openings/${id}/signin`, {}));
    await again(before + 1);
    view.type('fall');
    await server.opening((o) => o && o.verdict === 'outside', 5000, 'another fall');
    view.type('login');
    await server.opening((o) => o && o.note && o.note.code === 'back_in', 5000, 'the person back in');
    assert.equal((await act(id, 'read')).happened, undefined);
    assert.equal(mail.messages.length, 2);
    await leave(server, id);
  } finally {
    view.close();
    await server.stop();
    await mail.close();
  }
});

test('a sign-in in the middle of the use carries what the use had asked for, and the page the site goes back to stays inside', async () => {
  const server = await boot();
  const view = server.viewer();
  try {
    await view.ready();
    view.watch();
    const system = await server.add({ name: 'Escola', url: 'https://keeps.test/' });
    await teach(server, system, view, 'volta');
    const act = async (id, cmd, args = {}) => ok(await server.api('POST', `/api/openings/${id}/act`, { cmd, args })).result;
    const last = () => server.fake().findLast((e) => e.signin);

    // A abertura começa fora: não há página pedida de dentro, e a tentativa vai sem nenhuma.
    const { id } = await aiOpen(server, system);
    assert.equal((await settled(server, id)).verdict, 'inside');
    assert.deepEqual(last(), { signin: { f1: 'ana', f2: 'volta' }, steps: 3, home: false });
    // O login cai no meio do uso. A tentativa leva desde quando a abertura estava dentro, e em que endereço. O site volta para
    // uma lista com campo de senha, que não se parece com as telas guardadas, e a fila a trata como a de dentro.
    view.type('fall');
    await until(async () => attempts(server).length === 2 && (await server.state()).opening.verdict === 'inside', 8000, 'the sign-in in the middle of the use');
    assert.deepEqual(last(), { signin: { f1: 'ana', f2: 'volta' }, steps: 3, home: true, asked: [true, 'http://keeps.test/home'] });
    const back = await act(id, 'read');
    assert.deepEqual([back.happened, back.url], [[{ login: 'entered' }], 'http://keeps.test/lista']);
    assert.match(server.logs(), /saved login of Escola: entered \(the site went back to a page the use had asked for\)/);
    // Nem a conferência depois de um movimento nem a última olhada marcam o sistema como sem login.
    await act(id, 'click', { ref: 'e3' });
    await sleep(1500);
    assert.deepEqual([(await seen(server, id)).verdict, (await server.system('Escola')).state, attempts(server).length], ['inside', 'connected', 2]);
    await leave(server, id);
    assert.deepEqual([(await server.system('Escola')).state, (await server.system('Escola')).login.paused], ['connected', null]);
    // Nada dessa tela ficou guardado: ela só valeu naquela abertura.
    const db = new DatabaseSync(path.join(server.data, 'onedoor.db'), { readOnly: true });
    const kept = db.prepare('SELECT outside, inside FROM systems WHERE id = ?').get(system.id);
    db.close();
    assert.ok(!/lembrada|\/lista/.test(kept.outside + kept.inside), 'the screen the site went back to is not among the saved ones');
  } finally {
    view.close();
    await server.stop();
  }
});

test('a request the site refused reaches the person, the AI and the log, without its address', async () => {
  const server = await boot();
  const view = server.viewer();
  try {
    await view.ready();
    view.watch();
    const system = await server.add({ name: 'Atendimento', url: 'https://keeps.test/' });
    const { id } = await aiOpen(server, system);
    await settled(server, id);
    view.type('refused');
    view.type('refused-first');
    const notices = await until(() => {
      const found = view.seen.messages.filter((m) => m.t === 'notice' && m.code === 'site_refused');
      return found.length === 2 && found;
    }, 5000, 'the notices');
    assert.deepEqual(notices.map((m) => m.detail), [403, null]);
    const act = async (source) => ok(await server[source]('POST', `/api/openings/${id}/act`, { cmd: 'read', args: {} })).result.happened;
    // O pedido de uma pessoa não gasta o que é para a IA.
    assert.equal(await act('web'), undefined);
    assert.deepEqual(await act('api'), [{ refused: 'api.escola.test', status: 403 }, { refused: 'envio.escola.test' }]);
    assert.equal(await act('api'), undefined);
    assert.match(server.logs(), /\(Atendimento\): api\.escola\.test refused a request \(403\)\n/);
    assert.match(server.logs(), /\(Atendimento\): envio\.escola\.test refused a request\n/);
    // O comando explica o que fazer.
    view.type('refused');
    const plain = await server.command(['read', 'current', '--plain']);
    assert.match(plain.out, /^Acesse sua conta\n# happened: \[\{"refused":"api\.escola\.test","status":403\}\]\n# hint: The site turned a request of the page away\./);
    await leave(server, id);
  } finally {
    view.close();
    await server.stop();
  }
});

test('a system goes out by the exit chosen for it, or does not open', async () => {
  const server = await boot();
  const [vpn, other] = [await startProxy(server.port), await startProxy(server.port)];
  const view = server.viewer();
  const starts = () => server.fake().filter((e) => e.start).map((e) => e.exit);
  const end = (id) => until(() => view.seen.messages.find((m) => m.t === 'ended' && m.id === id), 15000, 'the news of the end');
  const choose = async (system, exit) => ok(await server.web('POST', `/api/systems/${system.id}`, { exit })).system;
  try {
    await view.ready();
    view.watch();
    const system = await server.add({ name: 'Escola', url: 'http://keeps.test/' });
    assert.deepEqual([system.exit, view.seen.state.exits], [null, []]);
    await leave(server, (await ready(server, (await open(server, system)).id)).id);
    const { exit } = ok(await server.web('POST', '/api/exits', { name: 'VPN', url: vpn.url }));
    await until(() => view.seen.state.exits.length, 5000, 'the exit on the open pages');
    const wrong = await server.web('POST', '/api/exits', { name: 'vpn', url: other.url });
    assert.deepEqual([wrong.status, wrong.body.error], [400, 'exit_name_taken']);
    assert.deepEqual(ok(await server.web('POST', `/api/exits/${exit.id}/check`, {})), { ok: true, exit: 'VPN', reached: null });
    assert.equal((await choose(system, 'VPN')).exit, 'VPN');
    assert.equal(ok(await server.web('POST', `/api/exits/${exit.id}/check`, {})).reached, 'Escola');
    const used = await server.web('POST', `/api/exits/${exit.id}/delete`, {});
    assert.deepEqual([used.status, used.body], [409, { error: 'exit_in_use', systems: ['Escola'] }]);

    // A saída de uma abertura é a do começo dela, também quando o "Já entrei" fecha o site e o abre de novo.
    const first = (await open(server, system)).id;
    assert.equal((await ready(server, first)).exit, 'VPN');
    ok(await server.web('POST', '/api/exits', { name: 'Outra', url: other.url }));
    await choose(system, 'Outra');
    view.type('login');
    await until(() => server.fake().some((e) => e.input && e.input.text === 'login'), 5000, 'typed login');
    ok(await server.web('POST', `/api/openings/${first}/signed-in`, {}));
    await leave(server, first);
    const second = (await open(server, system)).id;
    assert.equal((await ready(server, second)).exit, 'Outra');
    assert.deepEqual(starts(), [null, vpn.url, vpn.url, other.url]);

    // Ela caiu no meio do uso: o teste do "Já entrei" não reabre o site por outro caminho.
    view.type('logout');
    view.type('login');
    await until(() => server.fake().filter((e) => e.input && e.input.text === 'login').length === 2, 5000, 'typed login again');
    await other.close();
    const tested = await server.web('POST', `/api/openings/${second}/signed-in`, {});
    assert.deepEqual([tested.status, tested.body], [409, { error: 'exit_down', exit: 'Outra', reason: 'silent' }]);
    await closed(server);
    // E, na próxima abertura, nem há navegador.
    const third = (await open(server, system)).id;
    for (const id of [second, third]) {
      const { result, exit: by, reason } = await end(id);
      assert.deepEqual([result, by, reason], ['exit_down', 'Outra', 'silent']);
    }
    assert.deepEqual([starts().length, (await server.system('Escola')).state], [4, 'new']);
    assert.deepEqual(ok(await server.web('GET', '/api/history')).openings.slice(0, 2).map((o) => o.result), ['exit_down', 'exit_down']);
    assert.match(server.logs(), new RegExp(`opening ${third} failed: exit_down \\(Outra silent\\)`));
    // Sem saída escolhida, o sistema volta a sair por onde a máquina sai.
    await choose(system, '');
    await leave(server, (await ready(server, (await open(server, system)).id)).id);
    assert.equal(starts().at(-1), null);
  } finally {
    view.close();
    await server.stop();
    await vpn.close();
    await other.close();
  }
});

test('exits by the command: register, choose, check and the reason a system did not open', async () => {
  const server = await boot();
  const proxy = await startProxy(server.port);
  const run = async (...args) => {
    const { code, out, err } = await server.command(args);
    return { code, err, json: out.trim().startsWith('{') ? JSON.parse(out) : null };
  };
  const fine = async (...args) => {
    const reply = await run(...args);
    assert.equal(reply.code, 0, JSON.stringify(reply));
    return reply.json;
  };
  const wrong = async (code, error, ...args) => {
    const reply = await run(...args);
    assert.deepEqual([reply.code, reply.json && reply.json.error], [code, error], JSON.stringify(reply));
    return reply.json;
  };
  try {
    assert.deepEqual(await fine('exits'), { exits: [] });
    const { exit } = await fine('exits', 'add', '--name', 'VPN da Escola', '--url', proxy.url.replace('http://', ''));
    assert.deepEqual(exit, { id: exit.id, name: 'VPN da Escola', url: proxy.url, systems: [] });
    await wrong(1, 'exit_url_login', 'exits', 'add', '--name', 'Outra', '--url', 'http://ana:segredo@127.0.0.1:1');

    // Por número ou por um pedaço do nome, sem acento nem maiúscula.
    assert.equal((await fine('add', '--name', 'Loja', '--url', 'http://keeps.test/', '--exit', 'vpn')).system.exit, 'VPN da Escola');
    assert.equal((await fine('edit', 'loja', '--types', 'vendas')).system.exit, 'VPN da Escola');
    assert.equal((await fine('edit', 'loja', '--no-exit')).system.exit, null);
    assert.equal((await fine('edit', 'loja', '--exit', String(exit.id))).system.exit, 'VPN da Escola');
    assert.match((await wrong(1, 'exit_unknown', 'edit', 'loja', '--exit', 'nada')).hint, /onedoor exits/);
    await fine('exits', 'add', '--name', 'VPN reserva', '--url', 'socks5://127.0.0.1:1');
    assert.deepEqual((await wrong(1, 'exit_ambiguous', 'edit', 'loja', '--exit', 'vpn')).matches, ['VPN da Escola', 'VPN reserva']);
    assert.equal((await fine('exits', 'edit', 'reserva', '--name', 'Reserva')).exit.url, 'socks5://127.0.0.1:1');
    assert.deepEqual((await fine('exits', 'list')).exits.map((e) => [e.name, e.systems]), [['Reserva', []], ['VPN da Escola', ['Loja']]]);
    assert.deepEqual((await wrong(1, 'exit_in_use', 'exits', 'remove', 'escola')).systems, ['Loja']);
    await fine('exits', 'remove', 'reserva');

    assert.deepEqual(await fine('exits', 'check', 'escola'), { ok: true, exit: 'VPN da Escola', reached: 'Loja' });
    const opened = await fine('open', 'loja');
    assert.equal(opened.system.exit, 'VPN da Escola');
    await fine('close', String(opened.opening));
    await closed(server);

    await proxy.close();
    const checked = await wrong(1, 'exit_down', 'exits', 'check', 'escola');
    assert.deepEqual([checked.exit, checked.reason], ['VPN da Escola', 'silent']);
    assert.match(checked.hint, /did not answer/);
    const stuck = await wrong(1, 'not_opened', 'open', 'loja');
    assert.deepEqual([stuck.result, stuck.exit, stuck.reason, stuck.system], ['exit_down', 'VPN da Escola', 'silent', 'Loja']);
    assert.match(stuck.hint, /did not answer.*never goes another way.*only if the person asks/);

    const misused = [['add'], ['add', 'x'], ['edit', '1'], ['edit', '--name', 'x'], ['check'], ['check', '1', '--name', 'x'], ['list', '1'], ['nada']];
    for (const args of misused) assert.equal((await run('exits', ...args)).code, 2, args.join(' '));
    assert.equal((await run('edit', 'loja', '--exit', 'vpn', '--no-exit')).code, 2);
    assert.equal((await run('edit', 'loja', '--exit', '')).code, 2);
  } finally {
    await server.stop();
    await proxy.close();
  }
});

test('nothing of an opening stays on the disk: files deleted one by one, the cache and the end that confirms it', async () => {
  const server = await boot();
  const view = server.viewer();
  try {
    await view.ready();
    view.watch();
    // O que o navegador anotou em um perfil e o login não usa sai quando o serviço começa, se ele parou à força antes.
    const stale = path.join(server.data, 'profiles', '77');
    fs.mkdirSync(path.join(stale, 'BrowserMetrics'), { recursive: true });
    fs.mkdirSync(path.join(stale, 'Default', 'Local Storage'), { recursive: true });
    fs.writeFileSync(path.join(stale, 'Default', 'History'), 'endereços');
    fs.writeFileSync(path.join(stale, 'Default', 'Cookies'), 'login');
    view.close();
    await server.restart();
    assert.deepEqual([fs.readdirSync(stale), fs.readdirSync(path.join(stale, 'Default')).sort()], [['Default'], ['Cookies', 'Local Storage']]);
    const screen = server.viewer();
    await screen.ready();
    screen.watch();
    const end = (id) => until(() => screen.seen.messages.find((m) => m.t === 'ended' && m.id === id), 5000, 'the end');

    const system = await server.add({ name: 'Arquivos', url: 'https://keeps.test/' });
    let { id } = await open(server, system);
    await ready(server, id);
    const folder = path.join(server.data, 'tmp', `open-${id}`);
    assert.equal(server.fake().at(0).cache, path.join(folder, 'cache'), 'the cache of the browser lives with the files of the opening');
    const files = () => fs.readdirSync(path.join(folder, 'downloads'));
    const have = (count) => server.opening((o) => o && o.downloads.filter((d) => d.state === 'done').length === count, 5000, `${count} files`);
    const discard = (which, source = 'web') => server[source]('POST', `/api/openings/${id}/downloads/${which}/delete`, {});
    for (let count = 1; count <= 3; count++) {
      screen.type('download');
      await have(count);
    }
    // Um arquivo.
    const one = ok(await discard(2));
    assert.deepEqual([one.deleted, one.opening.downloads.map((d) => d.id), files()], [1, [1, 3], ['guid-1', 'guid-3']]);
    assert.equal((await server.web('GET', `/api/openings/${id}/downloads/2`)).body.error, 'no_download');
    const twice = await discard(2);
    assert.deepEqual([twice.status, twice.body.error], [404, 'no_download']);
    // Um que ainda está baixando não volta para a lista.
    screen.type('download-slow');
    await server.opening((o) => o && o.downloads.some((d) => d.state === 'running'), 5000, 'the slow one');
    assert.equal(ok(await discard(4)).deleted, 1);
    // O comando da IA.
    const cli = async (...args) => {
      const { code, out, err } = await server.command(['discard', String(id), ...args]);
      return { code, err, json: out.trim() ? JSON.parse(out) : null };
    };
    assert.deepEqual((await cli('--id', '1')).json, { deleted: 1, downloads: [{ id: 3, name: 'relatório de março.csv', state: 'done', size: 29 }] });
    assert.deepEqual([(await cli()).code, (await cli('--id', '3', '--all')).code, (await cli('--id', '9')).json.error], [2, 2, 'no_download']);
    assert.deepEqual([(await cli('--all')).json, (await cli('--all')).json], [{ deleted: 1, downloads: [] }, { deleted: 0, downloads: [] }]);
    assert.deepEqual([files(), server.fake().filter((e) => e.discard).map((e) => e.discard)], [[], [[2], [4], [1], [3]]]);
    // Sem arquivo nenhum, o fim não fala deles.
    await leave(server, id);
    assert.deepEqual([(await end(id)).files, fs.readdirSync(path.join(server.data, 'tmp'))], [0, []]);

    // O que restou é apagado no fim, com o cache junto, e quem usava fica sabendo.
    ({ id } = await open(server, system));
    await ready(server, id);
    screen.type('download');
    await have(1);
    assert.equal((await server.raw('web', 'POST', `/api/openings/${id}/files?name=foto.txt`, Buffer.from('oi'))).status, 200);
    await leave(server, id);
    assert.deepEqual([(await end(id)).files, fs.readdirSync(path.join(server.data, 'tmp'))], [2, []]);
    assert.deepEqual(fs.readdirSync(path.join(server.data, 'profiles', String(system.id), 'Default')), [], 'the tabs to reopen go away with the opening');
    screen.close();
  } finally {
    view.close();
    await server.stop();
  }
});
