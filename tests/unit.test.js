'use strict';
// Banco, reconhecimento das telas e o que depende da máquina, sem navegador.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { DatabaseSync } = require('node:sqlite');
const { openStore, Refusal, tidyExit } = require('../server/store');
const { reach } = require('../server/exits');
const { openClipboard } = require('../server/clipboard');
const session = require('../server/session');
const { createSecrets } = require('../server/secret');
const { createMailer, addresses, tidyAddress } = require('../server/mail');
const operate = require('../server/operate');
const native = require('../server/native');
const signin = require('../server/signin');
const { createLogins } = require('../server/logins');
const { createRefused, siteOf } = require('../server/refused');

const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'od-unit-'));
const refused = (code) => (error) => error instanceof Refusal && error.code === code;

test('store keeps systems with zero or many types', () => {
  const dir = temp();
  const store = openStore(path.join(dir, 'a.db'));
  const wa = store.add({ name: ' WhatsApp  Vendas ', url: 'web.whatsapp.com', types: 'Mensageria, WhatsApp, mensageria' });
  assert.equal(wa.name, 'WhatsApp Vendas');
  assert.equal(wa.url, 'https://web.whatsapp.com/');
  assert.deepEqual(wa.types, ['mensageria', 'whatsapp']);
  assert.equal(wa.state, 'new');
  const plainOne = store.add({ name: 'Sem tipo', url: 'http://10.0.0.1:8080/app' });
  assert.deepEqual(plainOne.types, []);
  assert.throws(() => store.add({ name: 'whatsapp vendas', url: 'https://x.test' }), refused('name_taken'));
  assert.throws(() => store.add({ name: 'WHATSAPP   VENDÁS', url: 'https://x.test' }), refused('name_taken'));
  assert.throws(() => store.add({ name: '', url: 'https://x.test' }), refused('name_required'));
  assert.throws(() => store.add({ name: 'x'.repeat(61), url: 'https://x.test' }), refused('name_too_long'));
  assert.throws(() => store.add({ name: 'A', url: '' }), refused('url_required'));
  assert.throws(() => store.add({ name: 'A', url: 'ftp://x.test' }), refused('url_invalid'));
  assert.throws(() => store.add({ name: 'A', url: 'https://user:pw@x.test' }), refused('url_invalid'));
  assert.throws(() => store.add({ name: 'A', url: 'https://x.test', types: 'a,b,c,d,e,f,g,h,i' }), refused('too_many_types'));
  assert.throws(() => store.add({ name: 'A', url: 'https://x.test', types: 'x'.repeat(31) }), refused('type_too_long'));
  assert.equal(store.systems().length, 2);
  store.close();
  fs.rmSync(dir, { recursive: true });
});

test('store finds a system by type and by a piece of its name', () => {
  const dir = temp();
  const store = openStore(path.join(dir, 'a.db'));
  store.add({ name: 'Escola Sul', url: 'https://a.test', types: 'turmas' });
  store.add({ name: 'Escola Clínica', url: 'https://b.test', types: 'turmas, saúde' });
  store.add({ name: 'Telegram', url: 'https://c.test', types: 'mensageria telegram' });
  assert.deepEqual(store.find({ type: 'turmas' }).map((s) => s.name), ['Escola Clínica', 'Escola Sul']);
  assert.deepEqual(store.find({ type: 'Turmas', name: 'sul' }).map((s) => s.name), ['Escola Sul']);
  assert.deepEqual(store.find({ name: 'CLINICA' }).map((s) => s.name), ['Escola Clínica']);
  assert.deepEqual(store.find({ type: 'saude' }).map((s) => s.name), ['Escola Clínica']);
  assert.deepEqual(store.find({ type: 'nada' }), []);
  assert.deepEqual(store.types(), ['mensageria-telegram', 'saude', 'turmas']);
  store.close();
  fs.rmSync(dir, { recursive: true });
});

test('store updates, forgets and removes without reusing ids', () => {
  const dir = temp();
  const store = openStore(path.join(dir, 'a.db'));
  const a = store.add({ name: 'A', url: 'https://a.test', types: 'um' });
  const b = store.add({ name: 'B', url: 'https://b.test' });
  assert.throws(() => store.update(b.id, { name: 'a' }), refused('name_taken'));
  const changed = store.update(a.id, { types: ['dois', 'três'] });
  assert.deepEqual(changed.types, ['dois', 'tres']);
  assert.equal(changed.name, 'A');
  store.saveScreens(a.id, { outside: [{ where: 'x', features: ['a'] }], inside: [{ where: 'y', features: ['b'] }], asks: true });
  store.setState(a.id, 'connected');
  assert.equal(store.system(a.id).asks, true);
  assert.equal(store.system(a.id).inside.length, 1);
  store.forget(a.id);
  const forgotten = store.system(a.id);
  assert.deepEqual([forgotten.state, forgotten.asks, forgotten.inside.length, forgotten.outside.length], ['new', false, 0, 0]);
  assert.equal(store.remove(b.id), true);
  assert.equal(store.remove(b.id), false);
  const c = store.add({ name: 'C', url: 'https://c.test' });
  assert.ok(c.id > b.id, 'a new system never takes the folder of a removed one');
  assert.throws(() => store.update(999, { name: 'x' }), refused('not_found'));
  store.close();
  fs.rmSync(dir, { recursive: true });
});

test('store records openings and closes the ones left by a stopped service', () => {
  const dir = temp();
  const file = path.join(dir, 'a.db');
  let store = openStore(file);
  const a = store.add({ name: 'A', url: 'https://a.test' });
  const first = store.ask(a, 'person');
  store.started(first, a.id);
  store.ended(first, 'closed', 512);
  const second = store.ask(a, 'ai');
  store.started(second, a.id);
  store.close();
  store = openStore(file);
  assert.equal(store.closeLeftovers(), 1);
  const [last, before] = store.history(10);
  assert.deepEqual([last.id, last.result, last.actor], [second, 'restart', 'ai']);
  assert.deepEqual([before.result, before.peakMb, before.name], ['closed', 512, 'A']);
  assert.ok(store.system(a.id).openedAt > 0);
  store.setSetting('mail', { to: ['a@b.test'] });
  assert.deepEqual(store.setting('mail'), { to: ['a@b.test'] });
  assert.equal(store.setting('nothing', 7), 7);
  store.close();
  fs.rmSync(dir, { recursive: true });
});

const shot = (url, items, password = false, title = '') => session.shape({ url, title, password, items });
const LOGIN = ['field:email E-mail', 'field:password Senha', 'button:Entrar', 'link:Esqueci minha senha', 'title:Acesse sua conta'];
const HOME = ['button:Sair', 'link:Alunos', 'link:Financeiro', 'title:Painel', 'button:Novo cadastro', 'link:3 mensagens novas'];

test('store refuses a database written by a newer version', () => {
  const dir = temp();
  const file = path.join(dir, 'a.db');
  const store = openStore(file);
  store.add({ name: 'A', url: 'https://a.test' });
  store.close();
  const db = new DatabaseSync(file);
  db.exec('PRAGMA user_version = 99');
  db.close();
  assert.throws(() => openStore(file), /newer version/);
  // O banco continua como estava: nada foi apagado nem recriado.
  const kept = new DatabaseSync(file);
  assert.equal(kept.prepare('SELECT COUNT(*) AS n FROM systems').get().n, 1);
  kept.close();
  fs.rmSync(dir, { recursive: true });
});

test('store reads the database of version 0.3 and loses nothing but the way out to the internet', () => {
  const dir = temp();
  const file = path.join(dir, 'a.db');
  const old = new DatabaseSync(file);
  // O esquema como a 0.3 o deixava.
  old.exec(`
    CREATE TABLE systems (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, key TEXT NOT NULL UNIQUE, url TEXT NOT NULL,
      vpn INTEGER NOT NULL DEFAULT 0, state TEXT NOT NULL DEFAULT 'new', asks INTEGER NOT NULL DEFAULT 0, outside TEXT NOT NULL DEFAULT '[]',
      inside TEXT NOT NULL DEFAULT '[]', created_at INTEGER NOT NULL, opened_at INTEGER, checked_at INTEGER);
    CREATE TABLE types (system_id INTEGER NOT NULL REFERENCES systems(id) ON DELETE CASCADE, type TEXT NOT NULL, PRIMARY KEY (system_id, type)) WITHOUT ROWID;
    CREATE TABLE openings (id INTEGER PRIMARY KEY AUTOINCREMENT, system_id INTEGER, system_name TEXT NOT NULL, actor TEXT NOT NULL,
      asked_at INTEGER NOT NULL, started_at INTEGER, ended_at INTEGER, result TEXT, peak_mb INTEGER);
    CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;
    CREATE TABLE notes (id INTEGER PRIMARY KEY AUTOINCREMENT, system_id INTEGER NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
      text TEXT NOT NULL, actor TEXT NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE logins (system_id INTEGER PRIMARY KEY REFERENCES systems(id) ON DELETE CASCADE, steps TEXT, refused TEXT, sealed TEXT,
      saved_at INTEGER, used_at INTEGER, paused TEXT, paused_at INTEGER) WITHOUT ROWID;
    INSERT INTO systems VALUES (7, 'Escola', 'escola', 'https://escola.test/', 1, 'connected', 1, '[{"where":"x","features":["a"]}]', '[{"where":"y","features":["b"]}]', 10, 20, 30);
    INSERT INTO systems VALUES (9, 'Caixa', 'caixa', 'https://caixa.test/', 0, 'login', 0, '[]', '[]', 11, NULL, NULL);
    INSERT INTO types VALUES (7, 'turmas'), (7, 'escola');
    INSERT INTO openings VALUES (3, 7, 'Escola', 'ai', 1, 2, 3, 'closed', 400), (4, 7, 'Escola', 'person', 4, NULL, 5, 'vpn_down', NULL);
    INSERT INTO settings VALUES ('address', '"https://portas.escola.test/"');
    INSERT INTO notes VALUES (1, 7, 'O relatório fica em Financeiro.', 'ai', 12);
    INSERT INTO logins VALUES (7, '[{"do":"fill"}]', NULL, 'c2VhbGVk', 13, 14, NULL, NULL);
    PRAGMA user_version = 1;
  `);
  old.close();
  // A segunda leitura já encontra o banco no formato novo.
  for (let turn = 0; turn < 2; turn++) {
    const store = openStore(file);
    const [cash, school] = store.systems();
    assert.deepEqual([school.id, school.name, school.url, school.state, school.asks, school.types, school.notes], [7, 'Escola', 'https://escola.test/', 'connected', true, ['escola', 'turmas'], 1]);
    assert.deepEqual([school.outside.length, school.inside.length, school.createdAt, school.openedAt, school.checkedAt], [1, 1, 10, 20, 30]);
    assert.deepEqual([cash.id, cash.state, 'vpn' in cash], [9, 'login', false]);
    assert.deepEqual([store.login(7).sealed, store.login(7).steps.length, store.setting('address')], ['c2VhbGVk', 1, 'https://portas.escola.test/']);
    assert.deepEqual(store.history(10).map((o) => o.result), ['start_failed', 'closed']);
    store.close();
  }
  const store = openStore(file);
  assert.equal(store.add({ name: 'Nova', url: 'https://nova.test' }).id, 10, 'the numbers go on from where they were');
  store.close();
  fs.rmSync(dir, { recursive: true });
});

test('session normalizes labels and addresses', () => {
  assert.equal(session.label('  3 Mensagens  NÃO lidas em 12/05/2026 '), '# mensagens nao lidas em #');
  assert.equal(session.place('https://a.test/app/?x=1#top'), 'https://a.test/app');
  assert.equal(session.place('https://a.test/#/alunos/lista?id=9'), 'https://a.test#/alunos/lista');
  assert.equal(session.place('nonsense'), '');
  const one = shot('https://a.test/login?next=%2F', [...LOGIN, 'button:Entrar', 'link:'], true);
  assert.equal(one.where, 'https://a.test/login');
  assert.equal(one.password, true);
  assert.equal(one.features.length, 5);
});

test('session tells outside from inside on a site with a password', () => {
  const outside = [shot('https://a.test/login', LOGIN, true)];
  const inside = [shot('https://a.test/home', HOME)];
  assert.equal(session.judge(shot('https://a.test/login?x=2', LOGIN, true), outside, inside).verdict, 'outside');
  assert.equal(session.judge(shot('https://a.test/home', [...HOME.slice(0, 5), 'link:7 mensagens novas']), outside, inside).verdict, 'inside');
  // Outra página de dentro: metade do menu continua lá e não há campo de senha.
  assert.equal(session.judge(shot('https://a.test/alunos', ['button:Sair', 'link:Alunos', 'link:Financeiro', 'title:Alunos']), outside, inside).verdict, 'inside');
  // Página que não lembra nenhuma das duas.
  assert.equal(session.judge(shot('https://a.test/manutencao', ['title:Voltamos logo']), outside, inside).verdict, 'unsure');
});

test('session knows the second screen of a login that asks for the password apart', () => {
  // A tela de fora guardada pede só o usuário. Quando o site lembra dele, abre direto na da senha.
  const first = shot('https://a.test/entrar', ['title:Entrar', 'field:text Usuário', 'button:Continuar']);
  const second = shot('https://a.test/entrar/senha', ['title:Olá de novo', 'field:password Senha', 'button:Continuar'], true);
  const inside = [shot('https://a.test/home', HOME)];
  assert.equal(session.judge(second, [first], inside).verdict, 'outside');
  assert.equal(session.judge(shot('https://a.test/home', HOME), [first], inside).verdict, 'inside');
  // Quando a tela de dentro também tem campo de senha (trocar a senha, por exemplo), ele não prova nada.
  const profile = [shot('https://a.test/perfil', ['title:Perfil', 'field:password Senha atual', 'button:Salvar'], true)];
  assert.equal(session.judge(shot('https://a.test/outra', ['title:Outra', 'field:password Senha'], true), [first], profile).verdict, 'unsure');
});

test('session works when login and system share the same address', () => {
  const qr = ['title:Escaneie para entrar', 'link:Entrar com número de telefone', 'link:Precisa de ajuda?', 'button:Continuar conectado'];
  const chats = ['button:Nova conversa', 'button:Menu', 'field:div Pesquisar', 'title:Conversas', 'button:Status', 'button:Comunidades'];
  const outside = [shot('https://web.test/', qr)];
  const inside = [shot('https://web.test/', chats)];
  assert.equal(session.judge(shot('https://web.test/', qr), outside, inside).verdict, 'outside');
  assert.equal(session.judge(shot('https://web.test/', [...chats, 'button:Maria', 'button:João']), outside, inside).verdict, 'inside');
  assert.equal(session.judge(shot('https://web.test/', ['title:Carregando suas conversas']), outside, inside).verdict, 'unsure');
});

test('session stays in doubt when it cannot know', () => {
  const same = ['title:Portal', 'link:Ajuda', 'button:Continuar'];
  const outside = [shot('https://s.test/', same)];
  const inside = [shot('https://s.test/', same)];
  assert.equal(session.judge(shot('https://s.test/', same), outside, inside).verdict, 'unsure');
  assert.equal(session.judge(shot('https://s.test/', same), [], []).verdict, 'unsure');
  assert.equal(session.judge(null, outside, inside).verdict, 'unsure');
  // Só a tela de fora é conhecida: reconhece a própria tela de fora e duvida do resto.
  const login = [shot('https://a.test/login', LOGIN, true)];
  assert.equal(session.judge(shot('https://a.test/login', LOGIN, true), login, []).verdict, 'outside');
  assert.equal(session.judge(shot('https://a.test/home', HOME), login, []).verdict, 'unsure');
});

test('session says how much of one screen is inside another, and cannot tell a list that carries a password field', () => {
  const login = shot('https://a.test/login', LOGIN, true);
  // A tela de login inteira dentro de uma página maior, metade dela em outra, e nada em uma terceira.
  assert.equal(session.within(login, shot('https://a.test/portal', [...LOGIN, 'title:Portal', 'link:Ajuda', 'link:Contato', 'button:Continuar'], true)), 1);
  assert.equal(session.within(shot('https://a.test/meia', LOGIN.slice(0, 2)), shot('https://a.test/outra', [LOGIN[0], 'title:Outra'])), 0.5);
  assert.equal(session.within(login, shot('https://a.test/home', HOME)), 0);
  assert.equal(session.within(shot('https://a.test/vazia', []), login), 0);
  // Uma lista de dentro com o campo de senha que o site põe ali só para o navegador não oferecer a guardada. O menu está lá
  // e o campo também: pela tela não dá para saber. Em quem entra no meio do uso, quem decide é o endereço que o uso pediu.
  const list = shot('https://a.test/alunos', [...HOME.slice(0, 4), 'field:text Nome', 'field:password lembrada', 'button:Filtrar'], true);
  assert.equal(session.judge(list, [login], [shot('https://a.test/home', HOME)]).verdict, 'unsure');
  assert.equal(session.within(login, list), 0);
});

test('session does not conclude anything while the site shows a dialog', () => {
  const outside = [shot('https://a.test/qr', ['title:Leia o QR', 'button:Atualizar', 'link:Ajuda'])];
  const inside = [shot('https://a.test/home', HOME)];
  for (const address of ['https://a.test/qr', 'https://a.test/home']) {
    const behind = { ...shot(address, []), blocked: true };
    assert.equal(session.judge(behind, outside, inside).verdict, 'unsure', address);
  }
});

test('session keeps at most three examples and replaces look-alikes', () => {
  const a = shot('https://a.test/login', LOGIN, true);
  const again = shot('https://a.test/login', LOGIN, true);
  const b = shot('https://a.test/sso', ['button:Entrar com Google', 'title:Escolha uma conta']);
  let list = session.remember([], a);
  list = session.remember(list, again);
  assert.equal(list.length, 1);
  list = session.remember(list, b);
  list = session.remember(list, shot('https://a.test/c', ['title:C']));
  list = session.remember(list, shot('https://a.test/d', ['title:D']));
  assert.equal(list.length, 3);
  assert.equal(list[0].where, 'https://a.test/d');
  // A melhor comparação vale: um exemplo antigo não atrapalha o novo.
  const outside = [b, a];
  const inside = [shot('https://a.test/home', HOME)];
  assert.equal(session.judge(shot('https://a.test/sso', ['button:Entrar com Google', 'title:Escolha uma conta']), outside, inside).verdict, 'outside');
});

test('store keeps the notes of each system, who wrote each one and the limits', () => {
  const dir = temp();
  const store = openStore(path.join(dir, 'a.db'));
  const a = store.add({ name: 'A', url: 'https://a.test' });
  const b = store.add({ name: 'B', url: 'https://b.test' });
  assert.deepEqual([store.notes(a.id), a.notes], [[], 0]);
  const first = store.addNote(a.id, '  O relatório fica em Financeiro > Mensal.\r\nO botão Exportar demora.  ', 'ai');
  assert.deepEqual([first.text, first.actor], ['O relatório fica em Financeiro > Mensal.\nO botão Exportar demora.', 'ai']);
  assert.ok(Math.abs(first.at - Date.now()) < 5000);
  const second = store.addNote(a.id, 'Não clicar em Encerrar turma.', 'person');
  // Quem não é IA é pessoa: o campo não aceita outro valor.
  assert.equal(store.addNote(b.id, 'Do outro sistema', 'root').actor, 'person');
  assert.deepEqual(store.notes(a.id).map((n) => n.id), [first.id, second.id]);
  assert.deepEqual([store.system(a.id).notes, store.systems().map((s) => s.notes)], [2, [2, 1]]);
  assert.throws(() => store.addNote(a.id, '   ', 'ai'), refused('note_required'));
  assert.throws(() => store.addNote(a.id, 'x'.repeat(1001), 'ai'), refused('note_too_long'));
  assert.throws(() => store.addNote(999, 'x', 'ai'), refused('not_found'));
  assert.equal(store.addNote(a.id, 'x'.repeat(1000), 'ai').text.length, 1000);
  // Uma anotação só sai pelo sistema a que pertence.
  assert.equal(store.removeNote(b.id, first.id), false);
  assert.equal(store.removeNote(a.id, first.id), true);
  assert.equal(store.removeNote(a.id, first.id), false);
  assert.deepEqual(store.notes(a.id).map((n) => n.id).slice(0, 1), [second.id]);
  for (let i = store.notes(b.id).length; i < 40; i++) store.addNote(b.id, `nota ${i}`, 'ai');
  assert.throws(() => store.addNote(b.id, 'uma a mais', 'ai'), refused('too_many_notes'));
  // Excluir o sistema leva as anotações. Esquecer o login não.
  store.forget(a.id);
  assert.equal(store.notes(a.id).length, 2);
  store.remove(b.id);
  assert.deepEqual(store.notes(b.id), []);
  store.close();
  fs.rmSync(dir, { recursive: true });
});

test('store remembers that the login notice went out until the login is back', () => {
  const dir = temp();
  const file = path.join(dir, 'a.db');
  const store = openStore(file);
  const a = store.add({ name: 'A', url: 'https://a.test' });
  assert.equal(store.alerted(a.id), null);
  store.setState(a.id, 'login');
  store.setAlerted(a.id);
  const sent = store.alerted(a.id);
  assert.ok(Math.abs(sent - Date.now()) < 5000);
  store.setAlerted(a.id);
  assert.equal(store.alerted(a.id), sent, 'a second mark does not move the first');
  store.setState(a.id, 'login');
  assert.equal(store.alerted(a.id), sent);
  store.setState(a.id, 'connected');
  assert.equal(store.alerted(a.id), null, 'the login came back: the next fall warns again');
  store.setAlerted(a.id);
  store.forget(a.id);
  assert.equal(store.alerted(a.id), null);
  store.setAlerted(a.id);
  store.close();
  // O banco de uma versão anterior não tem estas tabelas: elas chegam sem mexer no resto nem na versão do esquema.
  const db = new DatabaseSync(file);
  db.exec('DROP TABLE notes; DROP TABLE alerts');
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, 2);
  db.close();
  const again = openStore(file);
  assert.deepEqual([again.system(a.id).name, again.notes(a.id), again.alerted(a.id)], ['A', [], null]);
  again.addNote(a.id, 'de volta', 'person');
  again.close();
  const kept = new DatabaseSync(file);
  assert.equal(kept.prepare('PRAGMA user_version').get().user_version, 2);
  kept.close();
  fs.rmSync(dir, { recursive: true });
});

test('secret seals with a key of its own and opens only under the same name', async () => {
  const dir = temp();
  const file = path.join(dir, 'dados', 'key');
  fs.mkdirSync(path.dirname(file));
  const secret = createSecrets(file);
  assert.equal(fs.existsSync(file), false, 'the key is born with the first secret');
  const sealed = await secret.seal('onedoor-test', 'sénha com espaço e "aspas"');
  assert.match(sealed, /^[A-Za-z0-9+/=]{40,}$/);
  assert.ok(!sealed.includes('espaço'));
  assert.equal(await secret.open('onedoor-test', sealed), 'sénha com espaço e "aspas"');
  assert.notEqual(await secret.seal('onedoor-test', 'sénha com espaço e "aspas"'), sealed, 'each sealing is different');
  await assert.rejects(secret.open('onedoor-other', sealed), { code: 'secret_unavailable' });
  await assert.rejects(secret.open('onedoor-test', sealed.slice(0, -8) + 'AAAAAAA='), { code: 'secret_unavailable' });
  await assert.rejects(secret.open('onedoor-test', 'isto não é um segredo'), { code: 'secret_unavailable' });
  await assert.rejects(secret.seal('Nome Inválido', 'x'), /invalid secret name/);
  // Só esta conta lê a chave. No Windows quem cuida disso é a pasta da conta.
  assert.equal(fs.statSync(file).size, 32);
  if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  // Outra execução abre o que esta guardou, e a cópia da pasta inteira também. Sem a chave, ou com outra, nada abre.
  assert.equal(await createSecrets(file).open('onedoor-test', sealed), 'sénha com espaço e "aspas"');
  const moved = path.join(dir, 'copia');
  fs.cpSync(path.dirname(file), moved, { recursive: true });
  assert.equal(await createSecrets(path.join(moved, 'key')).open('onedoor-test', sealed), 'sénha com espaço e "aspas"');
  await assert.rejects(createSecrets(path.join(dir, 'nada')).open('onedoor-test', sealed), { code: 'secret_unavailable' });
  assert.equal(fs.existsSync(path.join(dir, 'nada')), false, 'opening never makes a key');
  const other = createSecrets(path.join(dir, 'outra'));
  await other.seal('onedoor-test', 'x');
  await assert.rejects(other.open('onedoor-test', sealed), { code: 'secret_unavailable' });
  // Uma chave estragada não é trocada por outra em silêncio: isso perderia tudo o que ela guardava.
  fs.writeFileSync(path.join(moved, 'key'), 'curta');
  await assert.rejects(createSecrets(path.join(moved, 'key')).seal('onedoor-test', 'x'), { code: 'secret_unavailable' });
  assert.equal(fs.readFileSync(path.join(moved, 'key'), 'utf8'), 'curta');
  fs.rmSync(dir, { recursive: true });
});

// Segredos com uma chave só do teste, em uma pasta que some com ele.
function vault() {
  const dir = temp();
  test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return createSecrets(path.join(dir, 'key'));
}

// Banco de mentira e envio de mentira: o que interessa é o que o módulo de avisos decide.
function mailer(options = {}) {
  const kept = new Map();
  const made = [];
  const sent = [];
  const logs = [];
  const fake = {
    createTransport(config) {
      made.push(config);
      return {
        sendMail: async (message) => {
          if (options.fail) throw Object.assign(new Error('Invalid login: 535 5.7.8 credenciais recusadas\nsegunda linha'), options.fail);
          sent.push(message);
        },
        verify: async () => {
          if (options.fail) throw Object.assign(new Error('falhou'), options.fail);
          return true;
        },
        close() {},
      };
    },
  };
  const mail = createMailer({
    store: { setting: (key, fallback = null) => (kept.has(key) ? JSON.parse(kept.get(key)) : fallback), setSetting: (key, value) => kept.set(key, JSON.stringify(value)) },
    secrets: vault(),
    log: (line) => logs.push(line),
    load: () => fake,
  });
  return { mail, kept, made, sent, logs };
}

test('mail reads the addresses, the server and the address of the page', () => {
  assert.deepEqual(addresses(' ana@escola.test, Bia@Escola.test;ana@escola.test\nrui@x.test '), ['ana@escola.test', 'Bia@Escola.test', 'rui@x.test']);
  assert.deepEqual(addresses(['a@b.test', '', null]), ['a@b.test']);
  assert.deepEqual(addresses(''), []);
  for (const bad of ['ana', 'ana@escola', '@escola.test', 'ana@@escola.test', 'ana <ana@escola.test>', 'a@b.test.']) {
    assert.throws(() => addresses(bad), refused('address_invalid'), bad);
  }
  assert.throws(() => addresses(Array.from({ length: 11 }, (_, i) => `p${i}@x.test`)), refused('too_many_addresses'));
  assert.equal(tidyAddress(' https://portas.escola.test '), 'https://portas.escola.test/');
  assert.equal(tidyAddress('https://escola.test/onedoor//'), 'https://escola.test/onedoor/');
  assert.equal(tidyAddress(''), '');
  for (const bad of ['escola.test', 'ftp://escola.test', 'https://user:pw@escola.test']) assert.throws(() => tidyAddress(bad), refused('url_invalid'), bad);
});

test('mail keeps the password sealed and never shows it', async () => {
  const { mail, kept, made, sent } = mailer();
  assert.deepEqual(mail.view(), { to: [], host: '', port: 587, user: '', from: '', password: false, ready: false, address: '' });
  await assert.rejects(mail.test(), refused('mail_not_configured'));
  await assert.rejects(mail.check(), refused('mail_not_configured'));
  let view = await mail.save({ to: 'ana@escola.test, bia@escola.test', host: ' SMTP.Escola.test ', user: 'avisos@escola.test', password: 'segredo-do-envio', address: 'https://portas.escola.test' });
  assert.deepEqual(view, {
    to: ['ana@escola.test', 'bia@escola.test'],
    host: 'smtp.escola.test',
    port: 587,
    user: 'avisos@escola.test',
    from: '',
    password: true,
    ready: true,
    address: 'https://portas.escola.test/',
  });
  assert.ok(!JSON.stringify([...kept]).includes('segredo-do-envio'), 'the database holds only the sealed password');
  // Campo que não veio fica como estava, inclusive a senha.
  view = await mail.save({ port: 465, from: 'One.Door@escola.test' });
  assert.deepEqual([view.port, view.from, view.password, view.to.length], [465, 'One.Door@escola.test', true, 2]);
  await mail.test();
  assert.deepEqual([made[0].host, made[0].port, made[0].secure, made[0].auth], ['smtp.escola.test', 465, true, { user: 'avisos@escola.test', pass: 'segredo-do-envio' }]);
  assert.deepEqual([made[0].tls.rejectUnauthorized, made[0].disableFileAccess, made[0].disableUrlAccess], [true, true, true]);
  assert.deepEqual([sent[0].to, sent[0].from, sent[0].subject], [['ana@escola.test', 'bia@escola.test'], { name: 'One Door', address: 'One.Door@escola.test' }, 'One Door: teste dos avisos']);
  // Na porta 587 a conexão começa aberta e só segue cifrada. Sem cifra, só para a própria máquina.
  await mail.save({ port: 587 });
  await mail.test('rui@x.test');
  assert.deepEqual([made[1].secure, made[1].requireTLS, sent[1].to], [false, true, ['rui@x.test']]);
  // A senha guardada vale para o servidor e o usuário com que foi informada. Trocar um deles sem informá-la de novo
  // é recusado: de outro modo, bastaria trocar o servidor e pedir um teste para recebê-la.
  for (const change of [{ host: '127.0.0.1', port: 2525 }, { host: 'outro.escola.test' }, { user: 'outro@escola.test' }, { host: 'outro.escola.test', user: 'outro@escola.test', to: 'rui@x.test' }]) {
    await assert.rejects(mail.save(change), refused('password_required'), JSON.stringify(change));
  }
  view = mail.view();
  assert.deepEqual([view.host, view.port, view.user, view.password, view.to.length], ['smtp.escola.test', 587, 'avisos@escola.test', true, 2], 'a refused change keeps what was there');
  await mail.test('rui@x.test');
  assert.deepEqual([made.at(-1).host, made.at(-1).auth.pass], ['smtp.escola.test', 'segredo-do-envio']);
  assert.equal(made.every((m) => m.host === 'smtp.escola.test'), true, 'the password went to no other server');
  // Os mesmos valores, como a página manda a cada vez, não são uma troca.
  view = await mail.save({ host: ' SMTP.escola.test', user: 'avisos@escola.test', port: 587 });
  assert.equal(view.password, true);
  const before = made.length;
  await mail.save({ host: '127.0.0.1', port: 2525, password: 'segredo-do-envio' });
  await mail.check();
  assert.deepEqual([made[before].host, made[before].secure, made[before].requireTLS, made[before].tls.rejectUnauthorized], ['127.0.0.1', false, false, false]);
  // A porta 2465 começa cifrada, como a 465.
  await mail.save({ host: 'smtp.escola.test', port: 2465, password: 'segredo-do-envio' });
  await mail.check();
  assert.deepEqual([made[before + 1].secure, made[before + 1].requireTLS, made[before + 1].tls.rejectUnauthorized], [true, false, true]);
  // Sem usuário não há login no servidor, e a senha sai junto.
  view = await mail.save({ user: '' });
  assert.deepEqual([view.host, view.user, view.password], ['smtp.escola.test', '', false]);
  await mail.check();
  assert.equal(made.at(-1).auth, undefined);
  view = await mail.save({ user: 'avisos@escola.test', password: 'segredo-do-envio' });
  assert.equal(view.password, true);
  for (const [input, code] of [
    [{ host: 'smtp escola' }, 'host_invalid'],
    [{ port: 70000 }, 'port_invalid'],
    [{ port: 'abc' }, 'port_invalid'],
    [{ user: 'a\nb' }, 'user_invalid'],
    [{ from: 'sem arroba' }, 'address_invalid'],
    [{ to: 'ana' }, 'address_invalid'],
    [{ password: 'a\nb' }, 'password_invalid'],
    [{ address: 'escola' }, 'url_invalid'],
  ]) {
    await assert.rejects(mail.save(input), refused(code), JSON.stringify(input));
  }
  // Sem servidor, o usuário e a senha não têm a quem servir e saem junto.
  view = await mail.save({ host: '' });
  assert.deepEqual([view.host, view.user, view.password, view.port, view.ready], ['', '', false, 587, false]);
});

test('mail writes the login notice and explains why a message did not leave', async () => {
  const { mail, sent, made } = mailer();
  // Quem recebe é opcional: com a lista em branco, o aviso está desligado, e isso vem antes de faltar o servidor.
  await assert.rejects(mail.fallen({ id: 3, name: 'Escola Sul' }), refused('no_recipients'));
  await mail.save({ to: 'ana@escola.test' });
  await assert.rejects(mail.fallen({ id: 3, name: 'Escola Sul' }), refused('mail_not_configured'));
  await mail.save({ to: 'ana@escola.test', host: 'smtp.escola.test', user: 'avisos@escola.test', password: 'x', address: 'https://portas.escola.test/' });
  await mail.fallen({ id: 3, name: 'Escola Sul' }, { reason: 'A página  mostra\no QR de novo.' });
  const { subject, text } = sent[0];
  assert.equal(subject, 'One Door: Escola Sul precisa de login');
  assert.match(text, /^O sistema "Escola Sul" pediu login quando uma IA tentou usar, em \d\d\/\d\d\/\d{4},? \d\d:\d\d [A-Z][A-Za-z0-9+−:-]*\.\n/);
  assert.match(text, /\nO que a IA anotou: A página mostra o QR de novo\.\n/);
  assert.match(text, /1\. Abra https:\/\/portas\.escola\.test\/\n2\. Clique em Abrir no sistema "Escola Sul"\.\n3\. Entre do jeito que o site pedir e clique em Já entrei\./);
  assert.match(text, /Este aviso sai uma vez por queda\.$/);
  assert.deepEqual(sent[0].from, { name: 'One Door', address: 'avisos@escola.test' }, 'without a sender, the user is the sender');
  await mail.fallen({ id: 3, name: 'Escola Sul' });
  assert.doesNotMatch(sent[1].text, /anotou|guardad|\n4\./);
  // Quando havia usuário e senha guardados, o aviso diz por que eles não resolveram.
  await mail.fallen({ id: 3, name: 'Escola Sul' }, { signin: 'refused' });
  assert.match(sent[2].text, /\nO site não aceitou o usuário e a senha guardados\. .*\n/);
  assert.match(sent[2].text, /\n4\. Se a página oferecer, guarde o usuário e a senha de novo\.\n/);
  // Quando entrar era só clicar no botão do site, não há senha guardada para citar.
  await mail.fallen({ id: 3, name: 'Escola Sul' }, { signin: 'refused', click: true });
  assert.match(sent[3].text, /\nA One Door clicou no botão de entrar do site, e ele não aceitou o usuário e a senha que lembrava\.\n/);
  assert.match(sent[3].text, /\n4\. Se a página oferecer, aceite que a One Door entre sozinha de novo\.\n/);
  assert.doesNotMatch(sent[3].text, /guardad/);
  // Sem ninguém para receber, o servidor de envio nem é procurado, e a senha guardada continua fechada.
  await mail.save({ to: '' });
  const used = made.length;
  await assert.rejects(mail.fallen({ id: 3, name: 'Escola Sul' }), refused('no_recipients'));
  await assert.rejects(mail.test(), refused('no_recipients'));
  assert.deepEqual([made.length, sent.length], [used, 4]);
  assert.deepEqual([(await mail.test('rui@x.test')).to, made.length], [['rui@x.test'], used + 1], 'a test can go to an address that is not on the list');

  for (const [code, reason] of [['EAUTH', 'auth'], ['EDNS', 'dns'], ['ETIMEDOUT', 'connect'], ['ESOCKET', 'connect'], ['ETLS', 'tls'], ['EENVELOPE', 'envelope'], ['EOUTRO', 'other']]) {
    const broken = mailer({ fail: { code, response: '535 5.7.8 credenciais recusadas\nsegunda linha' } });
    await broken.mail.save({ to: 'ana@escola.test', host: 'smtp.escola.test', user: 'avisos@escola.test', password: 'senha-que-nao-pode-vazar' });
    const error = await broken.mail.test().catch((e) => e);
    assert.deepEqual([error.code, error.extra], ['mail_failed', { reason, detail: '535 5.7.8 credenciais recusadas' }], code);
    assert.ok(!JSON.stringify(broken.logs).includes('senha-que-nao-pode-vazar'));
    assert.match(broken.logs.at(-1), new RegExp(`^mail failed: \\[${code}\\] 535`));
    await assert.rejects(broken.mail.check(), refused('mail_failed'));
  }
});

test('operate cuts the reading of the page without touching the references', () => {
  const lines = [
    '- generic [ref=e1]:',
    '  - heading "Pedidos" [level=1] [ref=e2]',
    '  - navigation [ref=e3]:',
    '    - link "Outra página" [ref=e4] [cursor=pointer]:',
    '      - /url: /operar/outra',
    '    - link "Baixar relatório" [ref=e6]:',
    '      - /url: /operar/relatorio.csv',
    '  - button "Salvar" [ref=e17]',
    '  - iframe [ref=e20]:',
    '    - button "Botão do quadro" [ref=f1e2]',
  ];
  assert.deepEqual(operate.branch(lines, 'e3'), [
    '- navigation [ref=e3]:',
    '  - link "Outra página" [ref=e4] [cursor=pointer]:',
    '    - /url: /operar/outra',
    '  - link "Baixar relatório" [ref=e6]:',
    '    - /url: /operar/relatorio.csv',
  ]);
  assert.deepEqual(operate.branch(lines, 'e17'), ['- button "Salvar" [ref=e17]']);
  assert.deepEqual(operate.branch(lines, 'f1e2'), ['- button "Botão do quadro" [ref=f1e2]']);
  // e1 não pode casar com e17: a referência é comparada inteira.
  assert.equal(operate.branch(lines, 'e1').length, lines.length);
  assert.throws(() => operate.branch(lines, 'e99'), { code: 'ref_not_found' });
  assert.deepEqual(operate.shallow(lines, 2).length, 5);
  assert.deepEqual(operate.shallow(lines, 1), ['- generic [ref=e1]:']);
  // A busca ignora acento e caixa e traz os elementos em volta, para a linha fazer sentido.
  assert.deepEqual(operate.matching(lines, 'RELATORIO'), [
    '- generic [ref=e1]:',
    '  - navigation [ref=e3]:',
    '    - link "Baixar relatório" [ref=e6]:',
    '      - /url: /operar/relatorio.csv',
  ]);
  assert.deepEqual(operate.matching(lines, 'nada disso'), []);
  assert.deepEqual(operate.clip(lines, 100000), { text: lines.join('\n'), shown: 10, truncated: false });
  const cut = operate.clip(lines, 70);
  assert.deepEqual([cut.shown, cut.truncated, cut.text], [2, true, lines.slice(0, 2).join('\n')]);
  assert.equal(operate.clip(lines, 1).shown, 1, 'at least one line always comes');
  assert.deepEqual(
    ['../../etc/passwd', 'C:\\Pastas\\relatório final.pdf', '', '..', 'a\u0000b.txt', 'x'.repeat(300)].map(operate.fileName).map((name) => (name.length > 40 ? name.length : name)),
    ['passwd', 'relatório final.pdf', 'arquivo', 'arquivo', 'ab.txt', 150],
  );
});

test('operate turns a browser error into a short refusal, without what was typed', () => {
  const error = (message, name = 'Error') => Object.assign(new Error(message), { name });
  const log = (...lines) => ['Call log:', ...lines.map((line) => `\u001b[2m  - ${line}\u001b[22m`)].join('\n');
  const hidden = error(`locator.click: Timeout 8000ms exceeded.\n${log("waiting for locator('aria-ref=e5')", 'locator resolved to <button id="oculto">Oculto</button>', 'attempting click action', '2 × waiting for element to be visible, enabled and stable')}`, 'TimeoutError');
  assert.deepEqual([operate.failure(hidden).code, operate.failure(hidden).message], ['timeout', 'waiting for element to be visible, enabled and stable']);
  // As linhas de espera e de nova tentativa não explicam nada: vale a última que diz o que impediu.
  const locked = error(`locator.fill: Timeout 8000ms exceeded.\n${log("waiting for locator('aria-ref=e7')", 'attempting fill action', '2 × waiting for element to be visible, enabled and editable', 'element is not enabled', 'retrying fill action', 'waiting 20ms', '15 × waiting for element to be visible, enabled and editable', 'element is not enabled', 'retrying fill action, attempt #3', 'waiting 500ms')}`, 'TimeoutError');
  assert.deepEqual([operate.failure(locked).code, operate.failure(locked).message], ['timeout', 'element is not enabled']);
  const gone = error(`locator.click: Timeout 8000ms exceeded.\n${log("waiting for locator('aria-ref=e20')")}`, 'TimeoutError');
  assert.equal(operate.failure(gone).code, 'ref_not_found');
  assert.equal(operate.failure(error('locator.click: Error: Invalid frame in aria-ref selector')).code, 'ref_not_found');
  assert.deepEqual([operate.failure(error('keyboard.press: Unknown key: "Tecla"')).code, operate.failure(error('keyboard.press: Unknown key: "Tecla"')).message], ['bad_key', 'Unknown key: "Tecla"']);
  const net = operate.failure(error(`page.goto: net::ERR_NAME_NOT_RESOLVED at http://x.invalid/\n${log('navigating to "http://x.invalid/"')}`));
  assert.deepEqual([net.code, net.message], ['load_failed', 'ERR_NAME_NOT_RESOLVED']);
  assert.deepEqual(operate.failure(error('page.evaluate: ReferenceError: nao is not defined\n    at eval')).message, 'ReferenceError: nao is not defined');
  // Uma recusa nossa passa como está.
  const ours = Object.assign(new Error('take a new snapshot'), { code: 'ref_not_found' });
  assert.equal(operate.failure(ours), ours);
  // O texto digitado aparece no registro do navegador. Ele não pode chegar à resposta.
  const typed = error(`locator.fill: Timeout 8000ms exceeded.\n${log("waiting for locator('aria-ref=e7')", 'locator resolved to <input disabled id="travado"/>', 'fill("senha-secreta-123")')}`, 'TimeoutError');
  const safe = operate.failure(typed, 'senha-secreta-123');
  assert.equal(safe.code, 'timeout');
  assert.ok(!safe.message.includes('senha-secreta-123'), safe.message);
  assert.ok(operate.failure(typed).message.includes('senha-secreta-123'), 'without the guard the text would be there');
});

test('native writes its preferences in the profile and leaves the others alone', () => {
  const dir = temp();
  const file = path.join(dir, 'Default', 'Preferences');
  const read = () => JSON.parse(fs.readFileSync(file, 'utf8'));
  // Perfil que ainda não existe.
  native.prepare(dir);
  assert.deepEqual([read().printing.enabled, read().policy.url_blocklist], [false, ['*']]);
  for (const address of ['http://*', 'https://*', 'about:*', 'blob:*', 'data:*']) assert.ok(read().policy.url_allowlist.includes(address), address);
  assert.deepEqual([read().credentials_enable_service, read().autofill.profile_enabled], [false, false], 'the browser itself keeps no user and no password');
  assert.equal(read().profile.password_manager_leak_detection, false, 'and asks nobody about them');
  assert.deepEqual(fs.readdirSync(path.dirname(file)), ['Preferences']);
  if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  // Perfil em uso: o que o Chromium guardou continua lá, e escrever de novo não muda nada.
  fs.writeFileSync(file, JSON.stringify({ profile: { name: 'Pessoa 1' }, printing: { enabled: true, sticky: 'x' }, policy: 'estranho' }));
  native.prepare(dir);
  const once = read();
  assert.deepEqual([once.profile, once.printing], [{ name: 'Pessoa 1', password_manager_leak_detection: false }, { enabled: false, sticky: 'x' }]);
  assert.deepEqual(once.policy.url_blocklist, ['*']);
  native.prepare(dir);
  assert.deepEqual(read(), once);
  // Arquivo estragado: o perfil abre mesmo assim, com as preferências daqui.
  for (const broken of ['{"meio', '[1]', 'null']) {
    fs.writeFileSync(file, broken);
    native.prepare(dir);
    assert.equal(read().printing.enabled, false);
  }
  assert.deepEqual(native.PREFERENCES.printing, { enabled: false }, 'the constant is not changed by the merge');
  fs.rmSync(dir, { recursive: true });
});

test('operate hides what is written in a password field', () => {
  const lines = [
    '- generic [ref=e1]:',
    '  - textbox "Usuário" [ref=e2]: ana@escola.test',
    // Lida no meio da digitação: o texto do campo já é outro, e a referência é que diz que ele é de senha.
    '  - textbox "Senha" [active] [ref=e3]: seg',
    '  - \'textbox "Senha: a mesma do \'\'portal\'\'" [ref=e4]\': "sénha: com \\"aspas\\""',
    '  - textbox "PIN" [ref=e5]:',
    '    - /placeholder: 4 números',
    '    - text: "1234"',
    '  - text: "1234"',
    '  - textbox "Sem referência": segredo 1',
    '  - text: o segredo 1 fica fora do campo',
    '  - button "segredo 1" [ref=e6]',
    '  - link "Ajuda" [ref=e7]:',
    '    - /url: /ajuda',
  ];
  const hidden = operate.veil(lines, new Set(['e3', 'e4', 'e5']), ['segredo', '', 'segredo  1']);
  assert.deepEqual(hidden, [
    ...lines.slice(0, 2),
    '  - textbox "Senha" [active] [ref=e3]: (password hidden)',
    '  - \'textbox "Senha: a mesma do \'\'portal\'\'" [ref=e4]\': (password hidden)',
    ...lines.slice(4, 6),
    '    - text: (password hidden)',
    // Fora do campo, um texto igual a outra senha continua lá.
    lines[7],
    '  - textbox "Sem referência": (password hidden)',
    ...lines.slice(9),
  ]);
  assert.deepEqual(operate.veil(lines, new Set(), []), lines);
});

// Uma pessoa entrando em um site de mentira. Conta os acontecimentos como o observador da página conta. "buttons" são os
// botões que a leitura da tela mostraria, e "drawn" é o campo de uma tela desenhada, que não diz o que tem escrito.
function someone() {
  const events = [];
  let time = 1000;
  let docs = 0;
  return {
    events,
    page(fields, origin = 'https://escola.test', buttons = []) {
      const doc = `d${++docs}`;
      const full = new Set(fields.filter((f) => f.full).map((f) => f.key));
      const typed = new Set();
      const seen = new Set(fields.filter((f) => !f.hidden).map((f) => f.key));
      const numbers = new Map(fields.map((f, at) => [f.key, at + 1]));
      const number = (key) => (numbers.has(key) || numbers.set(key, numbers.size + 1), numbers.get(key));
      const about = ({ key, full: _, hidden: __, drawn: ___, ...el }) => ({ n: number(key), tag: 'input', ...el, typed: typed.has(key) || undefined });
      const field = (key) => about(fields.find((f) => f.key === key));
      const items = () => [...fields.filter((f) => seen.has(f.key)).map((f) => `field:${f.type || 'text'} ${f.label || ''}`), ...buttons.map((text) => `button:${text}`)];
      const tell = (on, el, extra) => {
        const visible = fields.filter((f) => seen.has(f.key));
        const form = visible.filter((f) => full.has(f.key)).map(about);
        const empty = visible.some((f) => f.masked && !f.drawn && !full.has(f.key)) || undefined;
        events.push({ on, doc, origin, at: (time += 1000), waits: visible.some((f) => f.masked), empty, el, fields: visible.map((f) => number(f.key)), form, ...extra });
        return actions;
      };
      const other = (tag, el) => ({ n: number(`${tag} ${el.id || el.text || el.label}`), tag, ...el });
      const actions = {
        // O que a primeira leitura da abertura guardaria desta tela.
        first: () => session.shape({ items: items() }).features,
        type: (key) => (full.add(key), typed.add(key), tell('type', field(key))),
        enter: (key) => tell('enter', field(key)),
        // O observador manda a tela junto com o clique em um botão de verdade.
        click: (el, extra = {}) => tell('click', other('button', { type: 'button', ...el }), { ...(extra.vague || extra.choice ? {} : { seen: items() }), ...extra }),
        pick: (el, extra) => tell('pick', other(el.type ? 'input' : 'select', el), extra),
        show: (key) => (seen.add(key), actions),
        hide: (key) => (seen.delete(key), actions),
        // O próprio site escreveu no campo, como faz um teclado desenhado por ele.
        draw: (key) => (full.add(key), actions),
      };
      return actions;
    },
  };
}
const USER = { key: 'u', id: 'txtLogin', type: 'text', label: 'Usuário' };
const PASS = { key: 'p', id: 'txtSenha', type: 'password', masked: true, label: 'Senha' };
const MAIL = { key: 'm', id: 'email', type: 'email', label: 'E-mail' };
const CODE = { key: 'c', id: 'codigo', type: 'text', label: 'Código recebido' };
const GO = { text: 'Entrar', type: 'submit' };
const NEXT = { text: 'Continuar', type: 'submit' };
// Os passos em uma linha: "?" é o clique que só vale se o campo seguinte não estiver à vista, "*" é a senha e "!" envia.
const brief = (found) =>
  found &&
  (found.refused ||
    found.steps
      .map(({ do: what, key, secret, reveal, last, option, checked, el }) => {
        const marks = `${key || ''}${secret ? '*' : ''}${reveal ? '?' : ''}${last ? '!' : ''}`;
        return `${what}${marks ? ` ${marks}` : ''} ${el ? el.label || el.text || el.id : ''}${option ? `=${option}` : ''}${checked === undefined ? '' : `=${checked}`}`.trim();
      })
      .join(' | '));
const seen = (play) => {
  const person = someone();
  play(person);
  return brief(signin.tidy(person.events));
};

test('signin turns what a person did to get in into steps', () => {
  const simple = 'fill f1 Usuário | fill f2* Senha | click ! Entrar';
  const inside = (w) => w.page([]).click({ text: 'Alunos' });
  const cases = {
    'user, password and button': [(w) => (w.page([USER, PASS]).type('u').type('p').click(GO), inside(w)), simple],
    'Enter in the password': [(w) => w.page([USER, PASS]).type('u').type('p').enter('p'), 'fill f1 Usuário | fill f2* Senha | enter ! Senha'],
    'entered by itself after the last letter': [(w) => (w.page([USER, PASS]).type('u').type('p'), inside(w)), 'fill f1 Usuário | fill f2* Senha | enter !'],
    'eye icon and cookies on the way': [(w) => (w.page([USER, PASS]).type('u').type('p').click({ text: 'Mostrar senha' }).click(GO).click({ text: 'Aceitar cookies' }), inside(w)), simple],
    'wrong password on the same screen': [(w) => (w.page([USER, PASS]).type('u').type('p').click(GO).type('p').click(GO), inside(w)), simple],
    'wrong password, and the site brought the user back': [
      (w) => (w.page([USER, PASS]).type('u').type('p').click(GO), w.page([{ ...USER, full: true }, PASS]).type('p').click(GO), inside(w)),
      simple,
    ],
    'user and password on two pages': [
      (w) => (w.page([MAIL]).type('m').click(NEXT), w.page([PASS]).type('p').click(NEXT), inside(w)),
      'fill f1 E-mail | click ? Continuar | fill f2* Senha | click ! Continuar',
    ],
    'user and password on two screens of one page': [
      (w) => w.page([MAIL, { ...PASS, hidden: true }]).type('m').click(NEXT).hide('m').show('p').type('p').click(NEXT),
      'fill f1 E-mail | click ? Continuar | fill f2* Senha | click ! Continuar',
    ],
    'clicks to reach the login': [
      (w) => (w.page([]).click({ text: 'Aceitar' }).click({ text: 'Área do aluno' }), w.page([USER, PASS]).type('u').type('p').click(GO)),
      'click ? Aceitar | click ? Área do aluno | fill f1 Usuário | fill f2* Senha | click ! Entrar',
    ],
    'a list and a mark on the same screen': [
      (w) =>
        w
          .page([USER, PASS])
          .pick({ id: 'unidade', label: 'Unidade' }, { option: 'Centro' })
          .type('u')
          .type('p')
          .pick({ id: 'lembrar', label: 'Lembrar', type: 'checkbox' }, { checked: true })
          .click(GO),
      'pick Unidade=Centro | fill f1 Usuário | fill f2* Senha | pick Lembrar=true | click ! Entrar',
    ],
    'a list drawn by the site, after the password': [
      (w) =>
        w
          .page([USER, PASS])
          .type('u')
          .type('p')
          .click({ text: 'Unidade', role: 'combobox' }, { choice: true })
          .click({ text: 'Centro', role: 'option' }, { choice: true })
          .click(GO),
      'fill f1 Usuário | fill f2* Senha | click Unidade | click Centro | click ! Entrar',
    ],
    'a search before the login does not count': [
      (w) => (w.page([{ key: 's', type: 'text', label: 'Pesquisar' }]).type('s').click({ text: 'Buscar' }), w.page([USER, PASS]).type('u').type('p').click(GO)),
      'click ? Buscar | fill f1 Usuário | fill f2* Senha | click ! Entrar',
    ],
    'a code on the next screen stays out': [
      (w) => (w.page([USER, PASS]).type('u').type('p').click(GO), w.page([CODE]).type('c').click({ text: 'Confirmar' })),
      simple,
    ],
    'a code on the same screen cannot be repeated': [(w) => w.page([USER, PASS, CODE]).type('u').type('p').type('c').click(GO), 'code'],
    'a keypad drawn by the site cannot be repeated': [(w) => w.page([USER, { ...PASS, full: true }]).type('u').click(GO), 'keypad'],
    'changing the password is not signing in': [
      (w) => w.page([{ ...PASS, id: 'atual', label: 'Senha atual' }, { ...PASS, key: 'n', id: 'nova', label: 'Nova senha' }]).type('p').type('n').click({ text: 'Salvar' }),
      null,
    ],
    'only a code by e-mail': [(w) => (w.page([MAIL]).type('m').click({ text: 'Enviar código' }), w.page([CODE]).type('c').enter('c')), null],
    'nobody typed anything': [(w) => w.page([USER, PASS]).click({ text: 'Ajuda' }), null],
  };
  for (const [name, [play, expected]] of Object.entries(cases)) assert.equal(seen(play), expected, name);
});

// Uma tela desenhada, como a de um site feito em Flutter: três campos sem nome, que não dizem o que têm escrito, e os botões.
const DRAWN = [{ key: 'a', drawn: true }, { key: 'b', drawn: true }, { key: 'c', drawn: true }];
const PAINTED = ['VERSÃO ANTIGA', 'ENTRAR', 'Esqueci minha senha'];
const PRESS = { tag: 'flt-semantics', role: 'button', label: 'ENTRAR' };

test('signin learns the one click that got somebody in, when the site already remembers the user and the password', () => {
  const drawn = (w) => w.page(DRAWN, undefined, PAINTED);
  const plain = (w, fields) => w.page(fields, undefined, ['Entrar', 'Esqueci minha senha']);
  const inside = (w) => w.page([{ key: 's', type: 'text', label: 'Buscar' }], undefined, ['Cadastros', 'Relatórios', 'Confirmar', 'Sair']);
  const kept = [{ ...USER, full: true }, { ...PASS, full: true }];
  // Cada caso devolve a tela de login conhecida, ou várias. O que se aprende sai dos acontecimentos e delas.
  const cases = {
    'a drawn screen, and the button of the site': [(w, page = drawn(w)) => (page.click(PRESS), inside(w).click({ text: 'Cadastros' }), page.first()), 'press ! ENTRAR'],
    'a common form that the site brought filled': [(w, page = plain(w, kept)) => (page.click(GO), page.first()), 'press ! Entrar'],
    'a mark made on the way stays': [
      (w, page = plain(w, kept)) => (page.pick({ id: 'lembrar', label: 'Lembrar', type: 'checkbox' }, { checked: true }).click(GO), page.first()),
      'pick Lembrar=true | press ! Entrar',
    ],
    'clicked twice, it is one step': [(w, page = drawn(w)) => (page.click(PRESS).click(PRESS), page.first()), 'press ! ENTRAR'],
    // O teclado desenhado pelo site continua sem ter como repetir: o campo da senha estava em branco no primeiro clique.
    'a keypad that fills the password': [
      (w, page = plain(w, [{ ...USER, full: true }, PASS])) => (page.click({ text: '7' }).draw('p').click({ text: '2' }).click(GO), page.first()),
      'keypad',
    ],
    'a password field in blank in sight': [(w, page = w.page([USER, PASS], undefined, ['Entrar com outra conta'])) => (page.click({ text: 'Entrar com outra conta' }), page.first()), null],
    // A abertura começou dentro e quem clicou foi mais rápido que a leitura: vale a tela de login guardada do sistema.
    'a login screen the system already knew': [(w, page = drawn(w), home = inside(w)) => (page.click(PRESS), [home.first(), page.first()]), 'press ! ENTRAR'],
    'a click on a screen that is not the one of the login': [(w, page = drawn(w)) => (inside(w).click({ text: 'Acessar' }), page.first()), null],
    'a button that does not look like signing in': [(w, page = drawn(w)) => (page.click({ ...PRESS, label: 'VERSÃO ANTIGA' }), page.first()), null],
    'a button that closes a notice on the login screen': [(w, page = drawn(w)) => (page.click({ ...PRESS, label: 'OK' }), page.first()), null],
    // Com a senha à vista em um campo, o botão que a envia pode dizer outra coisa.
    'a common form whose button only goes on': [(w, page = plain(w, kept)) => (page.click(NEXT), page.first()), 'press ! Continuar'],
    'a drawn screen whose button only goes on': [(w, page = drawn(w)) => (page.click({ ...PRESS, label: 'Continuar' }), page.first()), null],
    'somebody typed something': [(w, page = drawn(w)) => (page.type('a').click(PRESS), page.first()), null],
    'a click that hit no button': [(w, page = drawn(w)) => (page.click(PRESS, { vague: true }), page.first()), null],
    'nobody knows which screen the opening found': [(w, page = drawn(w)) => (page.click(PRESS), null), null],
  };
  for (const [name, [play, expected]] of Object.entries(cases)) {
    const person = someone();
    const first = play(person);
    assert.equal(brief(signin.tidy(person.events, first && (Array.isArray(first[0]) ? first : [first]))), expected, name);
  }

  // O passo leva só o que descreve o botão. Sem campo, não há o que guardar nem o que passar adiante. Ele tem um nome só
  // dele, "press": uma versão anterior, que não conhece esta receita, apertaria um "click" a cada abertura sem contar a
  // tentativa, e um nome que ela não conhece não faz nada nela.
  const person = someone();
  const page = drawn(person);
  page.click(PRESS);
  const { steps } = signin.tidy(person.events, [page.first()]);
  assert.deepEqual(steps, [{ do: 'press', last: true, origin: 'https://escola.test', el: { tag: 'flt-semantics', type: 'button', role: 'button', label: 'ENTRAR' } }]);
  assert.deepEqual([signin.clickOnly(steps), signin.fieldsOf(steps), signin.assemble(steps, { f1: 'sobra' })], [true, [], {}]);
  const typed = someone();
  typed.page([USER, PASS]).type('u').type('p').click(GO);
  const known = signin.tidy(typed.events).steps;
  assert.equal(signin.clickOnly(known), false);
  // Diante dos passos com usuário e senha, o clique sozinho é só uma parte: eles continuam valendo enquanto servirem.
  assert.deepEqual([signin.covers(known, steps), signin.covers(steps, known), signin.covers(steps, steps)], [true, false, false]);
  assert.deepEqual([signin.carry({ steps: known, values: { f1: 'ana', f2: 'x' } }, steps), signin.carry({ steps, values: {} }, steps)], [null, {}]);
});

test('signin names the fields, joins the values and never carries a password to another address', () => {
  const steps = (user, pass, origin) => {
    const person = someone();
    person.page([user, pass], origin).type('u').type('p').click(GO);
    return signin.tidy(person.events).steps;
  };
  const known = steps(USER, PASS);
  assert.deepEqual(signin.fieldsOf(known), [
    { key: 'f1', secret: false, label: 'Usuário' },
    { key: 'f2', secret: true, label: 'Senha' },
  ]);
  // O nome que o site dá, sem os dois-pontos. Um campo de senha sem nome conhecido vira "Senha".
  assert.deepEqual(signin.fieldsOf(steps({ ...USER, label: 'CPF ou e-mail: *' }, { ...PASS, label: undefined, hint: '••••' })).map((f) => f.label), ['CPF ou e-mail', 'Senha']);
  assert.deepEqual(signin.fieldsOf(steps({ ...USER, label: undefined }, { ...PASS, label: 'Senha de acesso' })).map((f) => f.label), ['Usuário', 'Senha de acesso']);

  assert.deepEqual(signin.assemble(known, { f1: ' ana ', f2: ' com espaço ' }), { f1: 'ana', f2: ' com espaço ' });
  const old = { steps: known, values: { f1: 'ana', f2: 'velha' } };
  assert.deepEqual(signin.assemble(known, { f1: '', f2: 'nova' }, old), { f1: 'ana', f2: 'nova' });
  assert.deepEqual(signin.assemble(known, {}, old), old.values);
  assert.deepEqual(signin.assemble(known, { f2: 'só a senha' }), { f2: 'só a senha' }, 'a user left blank stays out');
  assert.throws(() => signin.assemble(known, { f1: 'ana' }), { code: 'login_password_required' });
  assert.throws(() => signin.assemble(known, { f1: 'ana', f2: 'a\nb' }), { code: 'value_invalid' });
  assert.throws(() => signin.assemble(known, { f1: 'ana', f2: 'x'.repeat(501) }), { code: 'value_invalid' });

  // O site mudou os nomes dos campos: os valores passam. Em outro endereço, ou com outros campos, não.
  const renamed = steps({ ...USER, id: 'login-novo' }, { ...PASS, id: 'senha-nova', label: 'Senha' });
  assert.deepEqual(signin.carry(old, renamed), old.values);
  assert.equal(signin.carry(old, steps(USER, PASS, 'https://outro.test')), null);
  const only = someone();
  only.page([PASS]).type('p').click(GO);
  const short = signin.tidy(only.events).steps;
  assert.equal(signin.carry(old, short), null);
  // O site lembrou o usuário e pediu só a senha: os passos completos continuam valendo.
  assert.equal(signin.covers(known, short), true);
  assert.equal(signin.covers(short, known), false);
  assert.equal(signin.covers(known, renamed), false);
});

test('logins keep the values sealed and stop presenting a password that failed', async () => {
  const dir = temp();
  const file = path.join(dir, 'a.db');
  const store = openStore(file);
  const logs = [];
  const secrets = vault();
  const logins = createLogins({ store, secrets, log: (line) => logs.push(line) });
  const { id } = store.add({ name: 'Escola', url: 'https://escola.test' });
  const steps = (user = USER, origin) => {
    const person = someone();
    person.page([user, PASS], origin).type('u').type('p').click(GO);
    // Como chegam do processo da abertura: em JSON.
    return JSON.parse(JSON.stringify(signin.tidy(person.events).steps));
  };
  const known = steps();
  assert.deepEqual(logins.view(id), { can: false, why: null, fields: [], saved: false, savedAt: null, usedAt: null, paused: null, pausedAt: null });
  await assert.rejects(logins.save(id, { f2: 'x' }), refused('login_unknown'));
  assert.throws(() => logins.resume(id), refused('login_not_saved'));

  await logins.learn(id, { refused: 'code' });
  assert.deepEqual([logins.view(id).can, logins.view(id).why, logins.offers(id)], [false, 'code', false]);
  await logins.learn(id, { steps: known });
  assert.deepEqual([logins.view(id).can, logins.view(id).why, logins.offers(id), logins.ready(id)], [true, null, true, false]);
  const saved = await logins.save(id, { f1: 'ana', f2: 'sénha-guardada' });
  assert.deepEqual([saved.saved, saved.paused, logins.offers(id), logins.ready(id)], [true, null, false, true]);
  assert.ok(!JSON.stringify(saved).includes('sénha'), 'the values never come back');

  // Uma tentativa que deu certo.
  let login = await logins.begin(id);
  assert.deepEqual([login.values, login.steps, login.before], [{ f1: 'ana', f2: 'sénha-guardada' }, known, null]);
  logins.finish(id, { result: 'entered', typed: true }, login.before);
  assert.deepEqual([logins.view(id).paused, logins.view(id).usedAt > 0], [null, true]);
  // Nada foi digitado: não gasta nem prova nada.
  login = await logins.begin(id);
  logins.finish(id, { result: 'changed', typed: false }, login.before);
  assert.equal(logins.ready(id), true);
  // Recusada: para, e só volta com um pedido ou com outra senha.
  login = await logins.begin(id);
  logins.finish(id, { result: 'refused', typed: true }, login.before);
  assert.deepEqual([logins.view(id).paused, logins.ready(id), logins.ready(id, true), logins.offers(id)], ['refused', false, true, true]);
  assert.equal(logins.resume(id).paused, null);
  store.pauseLogin(id, 'refused');
  assert.equal((await logins.save(id, { f2: 'outra' })).paused, null);
  assert.deepEqual((await logins.begin(id)).values, { f1: 'ana', f2: 'outra' }, 'a blank field keeps what was there');
  // A máquina caiu no meio: vale mais uma vez, e na segunda para.
  assert.deepEqual([logins.view(id).paused, logins.ready(id)], [null, true]);
  await logins.begin(id);
  assert.deepEqual([logins.view(id).paused, logins.ready(id)], ['stopped', false]);

  // O site mudou os campos de nome: os valores passam, e a pausa fica. Em outro endereço, é preciso informar de novo.
  await logins.learn(id, { steps: steps({ ...USER, id: 'novo' }) });
  assert.deepEqual([logins.view(id).saved, logins.view(id).paused], [true, 'stopped']);
  logins.proved(id);
  assert.equal(logins.ready(id), true);
  await logins.learn(id, { steps: steps(USER, 'https://outro.test') });
  assert.deepEqual([logins.view(id).paused, logins.ready(id)], ['changed', false]);

  // Nada legível no banco nem no log.
  store.close();
  for (const name of fs.readdirSync(dir)) assert.ok(!/guardada|outra/.test(fs.readFileSync(path.join(dir, name), 'latin1')), name);
  assert.ok(!/guardada|outra/.test(logs.join('\n')) && logs.some((line) => line === 'saved login of Escola: refused'));

  // Cifra que não abre nesta máquina: pausa e diz por quê. Apagar deixa os passos. Esquecer o login leva tudo.
  const again = openStore(file);
  const later = createLogins({ store: again, secrets, log: (line) => logs.push(line) });
  again.saveLogin(id, 'bm90IGEgc2VjcmV0');
  assert.equal(await later.begin(id), null);
  assert.deepEqual([later.view(id).paused, logs.at(-1)], ['secret', 'the saved login of Escola cannot be opened on this machine']);
  assert.deepEqual([later.forget(id).saved, later.view(id).can, later.view(id).paused], [false, true, null]);
  again.forget(id);
  assert.equal(later.view(id).can, false);
  again.close();
  fs.rmSync(dir, { recursive: true });
});

test('logins take the click that got somebody in only over steps that just failed, and drop a doubt only with proof', async () => {
  const dir = temp();
  const store = openStore(path.join(dir, 'a.db'));
  const logs = [];
  const logins = createLogins({ store, secrets: vault(), log: (line) => logs.push(line) });
  const { id } = store.add({ name: 'Ponto', url: 'https://escola.test' });
  const json = (steps) => JSON.parse(JSON.stringify(steps));
  const typed = (user = USER) => {
    const person = someone();
    person.page([user, PASS]).type('u').type('p').click(GO);
    return json(signin.tidy(person.events).steps);
  };
  const press = (label = 'ENTRAR') => [{ do: 'press', last: true, origin: 'https://escola.test', el: { tag: 'flt-semantics', role: 'button', label } }];
  const state = () => {
    const { can, click, saved, paused, fields } = logins.view(id);
    return [can, !!click, saved, paused, fields.length];
  };

  // Sem nada guardado, o clique aprendido é só uma oferta. Aceitar não pede valor nenhum.
  assert.equal(await logins.learn(id, { steps: press() }), null);
  assert.deepEqual([state(), logins.offers(id), logins.ready(id)], [[true, true, false, null, 0], true, false]);
  await logins.save(id, {});
  assert.deepEqual([state(), logins.offers(id), logins.ready(id), await logins.begin(id)], [[true, true, true, null, 0], false, true, { steps: press(), values: {}, before: null }]);
  logins.finish(id, { result: 'entered', typed: true }, null);

  // O clique falhou uma vez: para, como a senha recusada. O mesmo clique, dado por alguém que entrou, solta a pausa.
  logins.finish(id, { result: 'changed', typed: true }, (await logins.begin(id)).before);
  assert.deepEqual([state(), logins.ready(id)], [[true, true, true, 'changed', 0], false]);
  assert.equal(await logins.learn(id, { steps: press() }), 'alone');
  assert.deepEqual([state(), await logins.learn(id, { steps: press() })], [[true, true, true, null, 0], null]);
  // Foi preciso digitar: só o clique estava guardado, e falta a pessoa informar o usuário e a senha.
  assert.equal(await logins.learn(id, { steps: typed() }), null);
  assert.deepEqual([state(), logins.offers(id)], [[true, false, false, null, 2], true]);
  await logins.save(id, { f1: 'ana', f2: 'sénha-guardada' });

  // Com o usuário e a senha guardados e sem falha agora há pouco, o clique sozinho não toma o lugar deles.
  assert.equal(await logins.learn(id, { steps: press() }), null);
  assert.deepEqual([state(), (await logins.begin(id)).values], [[true, false, true, null, 2], { f1: 'ana', f2: 'sénha-guardada' }]);
  logins.finish(id, { result: 'changed', typed: false }, null);
  // Eles acabaram de não servir para a tela, sem nem serem apresentados: o que a pessoa fez para entrar vale mais. O usuário
  // e a senha saem, porque não têm mais onde entrar.
  assert.equal(await logins.learn(id, { steps: press() }, { stale: true }), 'alone');
  assert.deepEqual([state(), await logins.begin(id)], [[true, true, true, null, 0], { steps: press(), values: {}, before: null }]);
  logins.finish(id, { result: 'entered', typed: true }, null);
  assert.ok(logs.includes('saved login of Ponto: the button of the site is enough from now on'));

  // Passos novos com os mesmos campos: os valores passam. Só a pausa que dizia que a tela era outra sai junto.
  await logins.learn(id, { steps: typed() });
  await logins.save(id, { f1: 'ana', f2: 'sénha-guardada' });
  store.pauseLogin(id, 'changed');
  assert.equal(await logins.learn(id, { steps: typed({ ...USER, id: 'novo' }) }), 'alone');
  assert.deepEqual([state(), (await logins.begin(id)).values], [[true, false, true, null, 2], { f1: 'ana', f2: 'sénha-guardada' }]);
  logins.finish(id, { result: 'refused', typed: true }, null);
  assert.equal(await logins.learn(id, { steps: typed({ ...USER, id: 'outro' }) }), null);
  assert.equal(logins.view(id).paused, 'refused', 'new steps do not prove that the password is right');
  assert.equal(await logins.learn(id, { steps: typed({ ...USER, id: 'mais' }) }, { stale: true }), null, 'not even when the old ones did not fit the screen');
  // Sem pausa, os passos que não serviram para a tela dão lugar aos novos, e a próxima entrada já é sozinha.
  store.pauseLogin(id, null);
  assert.equal(await logins.learn(id, { steps: typed({ ...USER, id: 'quarto' }) }, { stale: true }), 'alone');
  assert.equal(await logins.learn(id, { steps: typed({ ...USER, id: 'quinto' }) }), null, 'new steps seen in a common opening say nothing to anybody');
  assert.deepEqual((await logins.begin(id)).values, { f1: 'ana', f2: 'sénha-guardada' });
  logins.finish(id, { result: 'refused', typed: true }, null);

  // A dúvida sai quando a fila diz que o sistema abriu dentro, foi usado e ficou dentro. A recusa não, nem a dúvida em que
  // alguém digitou outra senha.
  assert.equal(logins.settled(id), false);
  store.pauseLogin(id, 'unsure');
  assert.deepEqual([logins.settled(id), logins.view(id).paused, logins.view(id).usedAt > 0], [true, null, true]);
  assert.equal(logs.at(-1), 'saved login of Ponto: the system opened signed in, was used and stayed in, so the site had taken it');
  assert.deepEqual([logins.retyped(id), logins.view(id).paused], [false, null], 'with no doubt, a typed password changes nothing');
  store.pauseLogin(id, 'unsure');
  assert.deepEqual([logins.retyped(id), logins.view(id).paused, logins.settled(id)], [true, 'retyped', false]);
  logins.proved(id);
  assert.deepEqual([logins.view(id).paused, logins.ready(id), logins.offers(id)], ['retyped', false, true]);
  assert.equal(logins.resume(id).paused, null);

  // O log de uma dúvida diz que tela veio depois, sem nada do site.
  logins.finish(id, { result: 'unsure', typed: true, after: { same: true, fields: 2, hides: true, busy: true, late: true } }, (await logins.begin(id)).before);
  assert.equal(logs.at(-1), 'saved login of Ponto: unsure (then came the same address, 2 kind(s) of field, one that hides the text, the site still answering, after the whole wait)');
  // Em outro endereço, diz se o uso já o tinha pedido e se a tela parece uma de login. E diz quando a entrada foi reconhecida
  // pela volta a uma página pedida.
  const before = async () => (await logins.begin(id)).before;
  store.pauseLogin(id, null);
  logins.finish(id, { result: 'unsure', typed: true, after: { same: false, asked: false, like: false, fields: 4, hides: true } }, await before());
  assert.equal(logs.at(-1), 'saved login of Ponto: unsure (then came another address, 4 kind(s) of field, one that hides the text)');
  store.pauseLogin(id, null);
  logins.finish(id, { result: 'unsure', typed: true, after: { same: false, asked: true, like: true, fields: 2, hides: true } }, await before());
  assert.equal(logs.at(-1), 'saved login of Ponto: unsure (then came an address the use had asked for, like a sign-in screen, 2 kind(s) of field, one that hides the text)');
  store.pauseLogin(id, null);
  logins.finish(id, { result: 'entered', typed: true, back: true }, await before());
  assert.deepEqual([logs.at(-1), logins.view(id).paused], ['saved login of Ponto: entered (the site went back to a page the use had asked for)', null]);
  assert.ok(!/guardada/.test(logs.join('\n')));
  store.close();
  fs.rmSync(dir, { recursive: true });
});

test('no refusal answers with a status that a proxy in front of the page swallows', () => {
  // Um proxy troca as respostas 502 e 504 pela página de erro dele, e o motivo da recusa, que vem no corpo, se perde.
  for (const file of ['main.js', 'main.md']) {
    const text = fs.readFileSync(path.join(__dirname, '..', 'server', file), 'utf8');
    const codes = file.endsWith('.js') ? [...text.match(/const STATUS = \{([\s\S]*?)\n\};/)[1].matchAll(/:\s*(\d{3}),/g)] : [...text.matchAll(/^\| `\w+` \| (\d{3}) \|/gm)];
    assert.ok(codes.length >= 15, `${file} lists the refusals`);
    assert.deepEqual(codes.map(([, code]) => code).filter((code) => code === '502' || code === '504'), [], file);
  }
});

test('operate leaves the icons out of the reading and keeps every reference', () => {
  const [one, two, far] = ['\ue001', '\uf054', '\u{f0123}'];
  const lines = [
    `- generic [ref=e1]: ${one}`,
    `- link "${one} Aplicativos" [ref=e2] [cursor=pointer]:`,
    `  - text: ${one}`,
    `- link "Painel de vendas ${two}" [ref=e3]:`,
    `- text: ${one} ${two} ${far}`,
    `- text: Olá ${one} mundo`,
    `  - button "${one} ${far}" [disabled] [ref=e4]`,
    `- generic [active] [ref=e5]: ${one} ${two}`,
    `- 'link "${one} a: b" [ref=e6]':`,
    `- textbox "Nome: \\"x\\" ${two}" [ref=e7]: valor`,
    `- paragraph [ref=e8]: "${one} prazo: dois dias"`,
    `- paragraph [ref=e9]: "${one}"`,
    '- heading "Sem  ícone" [level=1] [ref=e10]',
  ];
  assert.deepEqual(operate.legible(lines), [
    '- generic [ref=e1]',
    '- link "Aplicativos" [ref=e2] [cursor=pointer]:',
    '- link "Painel de vendas" [ref=e3]:',
    '- text: Olá mundo',
    '  - button [disabled] [ref=e4]',
    '- generic [active] [ref=e5]',
    '- \'link "a: b" [ref=e6]\':',
    '- textbox "Nome: \\"x\\"" [ref=e7]: valor',
    '- paragraph [ref=e8]: "prazo: dois dias"',
    '- paragraph [ref=e9]',
    '- heading "Sem  ícone" [level=1] [ref=e10]',
  ]);
  assert.equal(operate.wording(`Início\n${one}\n  ${two} Vendas ${one} do mês\n\nfim`), 'Início\nVendas do mês\n\nfim');
});

test('clipboard does not take for a copy the text that left from here, not even with the line breaks of Windows', async () => {
  // Uma aba de mentira. Como no Windows, o que se escreve volta com dois caracteres em cada quebra de linha.
  let kept = '';
  let changed;
  const page = {
    route: async () => {},
    goto: async () => {},
    exposeFunction: async (name, run) => (changed = run),
    evaluate: async (work, value) => {
      if (value !== undefined) return (kept = value.replace(/\n/g, '\r\n')) && true;
      return /readText/.test(String(work)) ? kept : undefined;
    },
  };
  const copies = [];
  const clipboard = await openClipboard({ context: { grantPermissions: async () => {} }, page, copied: (text) => copies.push(text) });
  assert.equal(await clipboard.write('bom dia\nsegue o recado'), true);
  await changed();
  assert.deepEqual(copies, []);
  kept = 'código 1\r\nsegunda linha';
  await changed();
  assert.deepEqual(copies, ['código 1\nsegunda linha']);
});

test('refused tells once a minute, per address, that the site turned a request away', () => {
  const sites = {
    'https://app.exemplo.com.br/login': 'exemplo.com.br',
    'https://www.exemplo.com.br/': 'exemplo.com.br',
    'https://api.app.exemplo.com/v2': 'exemplo.com',
    'https://exemplo.com': 'exemplo.com',
    'http://10.0.0.7:8080/x': '10.0.0.7',
    'http://localhost:3000/': 'localhost',
    'about:blank': '',
    nada: '',
  };
  for (const [address, site] of Object.entries(sites)) assert.equal(siteOf(address), site, address);

  let time = 0;
  const told = [];
  const refused = createRefused({ home: () => 'https://app.exemplo.com.br/', tell: (what) => told.push(what), now: () => time });
  const request = (url, { method = 'POST', type = 'fetch', error = null } = {}) => ({ url: () => url, method: () => method, resourceType: () => type, failure: () => error && { errorText: error } });
  const answer = (status, url = 'https://api.exemplo.com.br/codigo?para=ana', { content = 'text/html', ...how } = {}) =>
    refused.answered({ status: () => status, headers: () => ({ 'content-type': content }), request: () => request(url, how) });
  // O que não é recusa, ou não impede o trabalho de ninguém.
  answer(200);
  answer(401);
  answer(500);
  answer(403, undefined, { content: 'application/json; charset=utf-8' });
  answer(403, undefined, { method: 'GET' });
  answer(403, undefined, { type: 'image' });
  answer(403, 'https://medidor.test/ponto');
  refused.failed(request('https://api.exemplo.com.br/codigo', { error: 'net::ERR_ABORTED' }));
  refused.failed(request('https://api.exemplo.com.br/codigo', { error: 'net::ERR_CONNECTION_RESET' }));
  refused.failed(request('https://medidor.test/ponto', { error: 'net::ERR_FAILED' }));
  assert.deepEqual(told, []);
  // A recusa com código, e a do navegador, que não chegou a enviar. Só o nome do site sai daqui.
  answer(403);
  answer(429);
  refused.failed(request('https://api.exemplo.com.br/codigo', { error: 'net::ERR_FAILED' }));
  refused.failed(request('https://envio.exemplo.com.br/codigo', { error: 'net::ERR_FAILED' }));
  assert.deepEqual(told, [{ host: 'api.exemplo.com.br', status: 403 }, { host: 'envio.exemplo.com.br', status: null }]);
  time = 61000;
  answer(451, undefined, { type: 'document' });
  assert.deepEqual(told.at(-1), { host: 'api.exemplo.com.br', status: 451 });
});

test('store keeps the exits to the internet and which system goes through each one', () => {
  const dir = temp();
  const store = openStore(path.join(dir, 'a.db'));
  const escola = store.add({ name: 'Escola', url: 'escola.test' });
  assert.deepEqual([escola.exit, store.exits(), store.exitOf(escola.id)], [null, [], null]);

  const vpn = store.addExit({ name: '  VPN   da Escola ', url: '127.0.0.1:8888' });
  assert.deepEqual(vpn, { id: vpn.id, name: 'VPN da Escola', url: 'http://127.0.0.1:8888', systems: [] });
  assert.throws(() => store.addExit({ name: 'vpn da ESCÓLA', url: '127.0.0.1:8889' }), refused('exit_name_taken'));
  assert.throws(() => store.addExit({ name: ' ', url: '127.0.0.1:8889' }), refused('exit_name_required'));
  assert.throws(() => store.addExit({ name: 'x'.repeat(31), url: '127.0.0.1:8889' }), refused('exit_name_too_long'));
  const other = store.addExit({ name: 'x'.repeat(30), url: 'socks5://127.0.0.1:1080' });
  assert.deepEqual(store.exits().map((exit) => exit.id), [vpn.id, other.id]);
  assert.deepEqual(store.exits('ESCOLA').map((exit) => exit.id), [vpn.id]);

  // O sistema escolhe pelo nome, e uma mudança que não fala da saída não mexe nela.
  const banco = store.add({ name: 'Banco', url: 'banco.test', exit: 'vpn da escola' });
  assert.equal(banco.exit, 'VPN da Escola');
  assert.deepEqual(store.exitOf(banco.id), { ...vpn, systems: ['Banco'] });
  assert.equal(store.update(banco.id, { url: 'https://novo.banco.test' }).exit, 'VPN da Escola');
  assert.throws(() => store.add({ name: 'Loja', url: 'loja.test', exit: 'outra' }), refused('exit_unknown'));
  assert.throws(() => store.update(escola.id, { name: 'Escola Sul', exit: 'outra' }), refused('exit_unknown'));
  assert.deepEqual(store.systems().map((system) => system.name), ['Banco', 'Escola'], 'nothing is half done');

  // Em uso ela não sai: os sistemas dela iriam por outro caminho sem ninguém pedir.
  store.update(escola.id, { exit: 'VPN da Escola' });
  assert.throws(() => store.removeExit(vpn.id), (error) => refused('exit_in_use')(error) && assert.deepEqual(error.extra, { systems: ['Banco', 'Escola'] }) === undefined);
  const moved = store.updateExit(vpn.id, { name: 'VPN nova' });
  assert.deepEqual([moved.url, moved.systems, store.system(banco.id).exit], ['http://127.0.0.1:8888', ['Banco', 'Escola'], 'VPN nova']);
  assert.throws(() => store.updateExit(vpn.id, { name: 'x'.repeat(30) }), refused('exit_name_taken'));
  assert.throws(() => store.updateExit(vpn.id, { url: 'nada' }), refused('exit_url_invalid'));
  assert.throws(() => store.updateExit(99, { name: 'x' }), refused('not_found'));
  store.remove(banco.id);
  for (const none of ['', null]) {
    store.update(escola.id, { exit: 'VPN nova' });
    assert.equal(store.update(escola.id, { exit: none }).exit, null);
  }
  store.removeExit(vpn.id);
  assert.throws(() => store.removeExit(vpn.id), refused('not_found'));
  assert.deepEqual(store.exits().map((exit) => exit.id), [other.id]);
  store.close();
  fs.rmSync(dir, { recursive: true });
});

test('store takes as an exit only the address of a proxy, without user and password', () => {
  const good = {
    '127.0.0.1:8888': 'http://127.0.0.1:8888',
    ' http://127.0.0.1:8888/ ': 'http://127.0.0.1:8888',
    'HTTP://Proxy.Escola.test:3128': 'http://proxy.escola.test:3128',
    'http://127.0.0.1:80': 'http://127.0.0.1:80',
    'socks5://localhost:1080': 'socks5://localhost:1080',
    'socks5://[::1]:1080': 'socks5://[::1]:1080',
    'vpn_casa:8888': 'http://vpn_casa:8888',
  };
  for (const [given, kept] of Object.entries(good)) assert.equal(tidyExit(given), kept, given);
  const bad = ['', 'proxy', '127.0.0.1', 'http://127.0.0.1', 'https://127.0.0.1:8888', 'socks4://127.0.0.1:1080', 'ftp://127.0.0.1:21', 'http://127.0.0.1:0'];
  // O navegador recebe o endereço na linha de comando, e ali estes diriam outra coisa: mais de um caminho, ou outra opção.
  const sly = ['http://127.0.0.1:8888,direct://', 'http=127.0.0.1:1;https=127.0.0.1:2', '127.0.0.1:8888 --no-sandbox', '--no-sandbox:80', 'http://127.0.0.1:8888/x', 'http://[::1:80', 'http://[:::]:80'];
  for (const given of [...bad, ...sly, 'http://127.0.0.1:70000', undefined]) assert.throws(() => tidyExit(given), refused('exit_url_invalid'), String(given));
  for (const given of ['http://ana:segredo@127.0.0.1:8888', 'ana@127.0.0.1:8888']) assert.throws(() => tidyExit(given), refused('exit_url_login'), given);
});

test('store opens the database of version 1.2, which knew no exits, and that version still opens this one', () => {
  const dir = temp();
  const file = path.join(dir, 'a.db');
  let store = openStore(file);
  const before = store.add({ name: 'Escola', url: 'escola.test', types: 'turmas' });
  store.addNote(before.id, 'uma anotação', 'ai');
  store.close();
  // As duas tabelas são tudo o que a 1.3 acrescentou.
  const db = new DatabaseSync(file);
  db.exec('DROP TABLE system_exits; DROP TABLE exits;');
  db.close();
  store = openStore(file);
  assert.deepEqual(store.system(before.id), { ...before, notes: 1 });
  store.addExit({ name: 'VPN', url: '127.0.0.1:8888' });
  assert.equal(store.update(before.id, { exit: 'VPN' }).exit, 'VPN');
  store.close();
  const after = new DatabaseSync(file);
  assert.equal(after.prepare('PRAGMA user_version').get().user_version, 2, 'an older program refuses only a newer schema');
  after.close();
  fs.rmSync(dir, { recursive: true });
});

// Uma saída de mentira: para cada pedaço que chega, uma resposta. Sem resposta ela se cala, e com null ela desliga.
async function startWay(...answers) {
  const heard = [];
  const sockets = new Set();
  const server = net.createServer((socket) => {
    sockets.add(socket);
    socket.on('error', () => {});
    socket.on('data', (chunk) => {
      heard.push(chunk);
      const answer = answers[heard.length - 1];
      if (answer === null) socket.destroy();
      else if (answer) socket.write(typeof answer === 'string' ? answer : Buffer.from(answer));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const stop = () => new Promise((resolve) => (sockets.forEach((socket) => socket.destroy()), server.close(resolve)));
  return { port, heard, stop, line: () => heard[0].toString('latin1').split('\r\n')[0] };
}
// O que se descobre ao perguntar a uma saída: nada a dizer, se ela serve, ou por que não serve.
async function asked(scheme, answers, site, ms = 5000) {
  const way = await startWay(...answers);
  const problem = await reach({ name: 'VPN', url: `${scheme}://127.0.0.1:${way.port}` }, site, ms).then(() => null, (error) => (refused('exit_down')(error) ? error.extra : error));
  await way.stop();
  if (!problem) return { problem, way };
  const { exit, ...why } = problem;
  assert.equal(exit, 'VPN', String(problem));
  return { problem: why, way };
}

test('an http exit is asked for the site itself, because an open port proves nothing', async () => {
  const open = await asked('http', ['HTTP/1.1 200 Connection established\r\n\r\n'], 'https://escola.test/entrar');
  assert.deepEqual([open.problem, open.way.line()], [null, 'CONNECT escola.test:443 HTTP/1.1']);
  const other = await asked('http', ['HTTP/1.0 200 OK\r\n\r\n'], 'https://escola.test:8443/');
  assert.deepEqual([other.problem, other.way.line()], [null, 'CONNECT escola.test:8443 HTTP/1.1']);
  // Sem um site cifrado a alcançar, basta que ela fale HTTP.
  for (const site of ['http://escola.test/', undefined]) {
    const plain = await asked('http', ['HTTP/1.1 400 Bad Request\r\n\r\n'], site);
    assert.deepEqual([plain.problem, plain.way.line()], [null, 'OPTIONS * HTTP/1.1']);
  }
  const https = 'https://escola.test/';
  assert.deepEqual((await asked('http', ['HTTP/1.1 503 Service Unavailable\r\n\r\n'], https)).problem, { reason: 'site', status: 503 });
  for (const site of [https, undefined]) {
    assert.deepEqual((await asked('http', ['HTTP/1.1 407 Proxy Authentication Required\r\n\r\n'], site)).problem, { reason: 'login' });
    assert.deepEqual((await asked('http', ['SSH-2.0-OpenSSH_9.6\r\n'], site)).problem, { reason: 'protocol' });
    // A porta atende e ninguém responde, como a de um contêiner cujo programa não subiu.
    assert.deepEqual((await asked('http', [null], site)).problem, { reason: 'silent' });
    assert.deepEqual((await asked('http', [], site, 300)).problem, { reason: 'silent' });
  }
});

test('a socks5 exit is asked by the name of the site, and never for a user', async () => {
  const fine = [5, 0, 0, 1, 0, 0, 0, 0, 0, 0];
  const open = await asked('socks5', [[5, 0], fine], 'https://escola.test/entrar');
  assert.equal(open.problem, null);
  assert.deepEqual(open.way.heard.map((chunk) => chunk.toString('hex')), ['050100', `050100030b${Buffer.from('escola.test').toString('hex')}01bb`]);
  const plain = await asked('socks5', [[5, 0], fine], 'http://[::1]:8080/');
  assert.deepEqual([plain.problem, plain.way.heard[1].toString('hex')], [null, '05010003033a3a311f90']);
  assert.equal((await asked('socks5', [[5, 0]])).problem, null, 'without a site, the greeting is enough');
  const site = 'https://escola.test/';
  assert.deepEqual((await asked('socks5', [[5, 255]], site)).problem, { reason: 'login' });
  assert.deepEqual((await asked('socks5', ['HTTP/1.1 400 Bad Request\r\n\r\n'], site)).problem, { reason: 'protocol' });
  assert.deepEqual((await asked('socks5', [[5, 0], [5, 4, 0, 1, 0, 0, 0, 0, 0, 0]], site)).problem, { reason: 'site', status: 4 });
  // Quem saudou está no ar: se desliga ou se cala depois, é ao site que ele não chega. O do "ssh -D" faz assim.
  assert.deepEqual((await asked('socks5', [[5, 0], null], site)).problem, { reason: 'site' });
  assert.deepEqual((await asked('socks5', [[5, 0]], site, 300)).problem, { reason: 'site' });
  for (const answers of [[null], []]) assert.deepEqual((await asked('socks5', answers, site, 300)).problem, { reason: 'silent' });
});

test('an exit where nobody is listening is silent, and an answer in pieces is still an answer', async () => {
  const gone = await startWay();
  await gone.stop();
  for (const scheme of ['http', 'socks5']) {
    await assert.rejects(reach({ name: 'VPN', url: `${scheme}://127.0.0.1:${gone.port}` }, 'https://escola.test/'), (error) => refused('exit_down')(error) && error.extra.reason === 'silent');
  }
  const slow = net.createServer((socket) => {
    socket.on('error', () => {});
    socket.once('data', () => {
      socket.write('HTTP/1.');
      setTimeout(() => socket.write('1 200 OK\r\n\r\n'), 100);
    });
  });
  await new Promise((resolve) => slow.listen(0, '127.0.0.1', resolve));
  await reach({ name: 'VPN', url: `http://127.0.0.1:${slow.address().port}` }, 'https://escola.test/');
  await new Promise((resolve) => slow.close(resolve));
});

test('the manual of the command shows the same help that the command prints', () => {
  const program = path.join(__dirname, '..', 'onedoor.js');
  const manual = fs.readFileSync(path.join(__dirname, '..', 'onedoor.md'), 'utf8').replace(/\r\n/g, '\n');
  assert.equal(manual.split('```text\n')[1].split('\n```')[0], execFileSync(process.execPath, [program, 'help'], { encoding: 'utf8' }).trim());
});
