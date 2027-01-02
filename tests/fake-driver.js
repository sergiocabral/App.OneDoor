'use strict';
// Processo de abertura de mentira, para testar a fila e a página sem navegador.
// O endereço do sistema escolhe o comportamento: keeps, asks, same, dead, fail, slow, resume (mostra a tela de login enquanto
// retoma a sessão), greets (lembra o login como keeps e abre um aviso antes de tudo), late (lembra o login, e a primeira
// leitura demora) e passes (lembra o login e, quando ele acaba, mostra uma página de passagem antes da tela de login).
// "Digitar" uma palavra muda a tela: login entra, logout sai, crash derruba, alert abre um aviso, tab abre uma aba,
// enter entra com usuário e senha (enter-code pede também um código, e enter-more tem um campo a mais),
// press entra só com o botão do site, que já lembrava o usuário e a senha, password é alguém digitando em um campo de senha,
// half deixa o login pela metade, fall derruba o login e muda de página, account vai à página de trocar a senha,
// refused e refused-first são envios que o site recusou (com e sem código),
// file avisa que o site pediu um arquivo, ask deixa o pedido de arquivo esperando e download baixa um arquivo
// (download-fail falha, e download-slow leva 5 s).
// A senha guardada "volta" é a de um site que, ao pedir login no meio do uso, devolve quem entra a uma página de dentro que tem
// campo de senha e não se parece com as telas guardadas.
// A navegação "fault" falha como o sistema operacional falharia. Os comandos de quem opera sem ver a tela
// (snapshot, click, fill...) ficam registrados e devolvem respostas fixas.
const fs = require('node:fs');
const path = require('node:path');

const FRAME = Buffer.from('ffd8ffe000104a46494600010100000100010000ffd9', 'hex');
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
let job = null;
let kind = '';
let inside = false;
let casting = null;
let tabs = 1;
let dialog = 0;
let pending = null; // aviso do site ainda sem resposta
let coded = false; // depois da senha, o site pediu um código
let seen = null; // como alguém entrou nesta abertura
let downloads = 0;
let half = false; // alguém começou a entrar e o site ainda não terminou
let passing = false; // página de passagem, antes da tela de login
let account = false; // página de dentro que também tem campo de senha
let stuck = false; // o botão de entrar do site deixou de bastar: ele esqueceu o usuário e a senha
let returned = false; // depois de entrar no meio do uso, o site voltou para uma lista que tem campo de senha
const files = new Map(); // o que o site baixou, para apagar a pedido
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000001e221bc330000000049454e44ae426082', 'hex');
const emit = (event, data = {}) => process.connected && process.send({ event, ...data }, () => {});
const memory = () => path.join(job.profile, 'fake.json');
const record = (entry) => process.env.FAKE_LOG && fs.appendFileSync(process.env.FAKE_LOG, JSON.stringify(entry) + '\n');

// Os passos que o observador de verdade contaria: os campos preenchidos e o botão de entrar.
const STEPS = (labels) => [
  ...labels.map((label, at) => ({ do: 'fill', key: `f${at + 1}`, origin: `http://${kind}.test`, secret: label === 'Senha' || undefined, el: { tag: 'input', name: label, label } })),
  // Sem campo nenhum, o passo é o de um site que já lembra o usuário e a senha, e tem um nome só dele.
  { do: labels.length ? 'click' : 'press', last: true, origin: `http://${kind}.test`, el: { tag: 'button', text: 'Entrar' } },
];
// Entrar é um gesto de quem digita em um campo de senha, e o observador de verdade avisa.
const keyed = () => emit('keyed');

function shot() {
  const base = `http://${kind}.test`;
  if (pending) return { where: base + (inside ? '/home' : '/login'), title: '', password: false, features: [], at: Date.now(), failed: null, blocked: true };
  if (coded && !inside) return { where: base + '/codigo', title: 'codigo', password: false, features: ['title:digite o codigo', 'field:text codigo', 'button:confirmar'], at: Date.now(), failed: null };
  const plain = (where, title, features, password = false) => ({ where: base + where, title, password, features, at: Date.now(), failed: null });
  if (half) return plain('/sync', 'sincronizando', ['title:sincronizando suas conversas', 'button:cancelar']);
  if (passing) return plain('/saiu', 'ate logo', ['title:sua sessao terminou', 'link:pagina inicial']);
  if (account && inside) return plain('/conta', 'conta', ['title:trocar a senha', 'field:password senha atual', 'field:password nova senha', 'button:salvar'], true);
  if (returned && inside) return plain('/lista', 'lista', ['title:alunos', 'field:text nome', 'field:password lembrada', 'button:filtrar', 'link:alunos'], true);
  const where = kind === 'same' || !inside ? base + '/login' : base + '/home';
  const out = ['field:email e-mail', 'field:password senha', 'button:entrar', 'link:esqueci minha senha', 'title:acesse sua conta'];
  const home = ['button:sair', 'link:alunos', 'link:financeiro', 'title:painel', 'button:novo cadastro', 'field:search buscar'];
  const same = ['title:portal', 'link:ajuda', 'button:continuar'];
  return {
    where: kind === 'same' ? base : where,
    title: inside ? 'painel' : 'entrar',
    password: kind !== 'same' && !inside,
    features: kind === 'same' ? same : inside ? home : out,
    at: Date.now(),
    failed: kind === 'dead' ? 'ERR_NAME_NOT_RESOLVED' : null,
  };
}

function page() {
  emit('page', {
    url: shot().where,
    tabs: Array.from({ length: tabs }, (_, index) => ({ title: `Aba ${index + 1}`, url: shot().where, active: index === tabs - 1 })),
  });
}

function typed(text) {
  if (text !== 'half') half = false;
  if (text === 'login') inside = true;
  else if (text === 'half') half = true;
  else if (text === 'fall') fall();
  else if (text === 'account') (account = true), emit('moved');
  else if (text === 'refused') emit('refused', { host: 'api.escola.test', status: 403 });
  else if (text === 'refused-first') emit('refused', { host: 'envio.escola.test', status: null });
  else if (text === 'enter') keyed(), enter({ steps: STEPS(['Usuário', 'Senha']) });
  else if (text === 'enter-code') keyed(), enter({ refused: 'code' });
  else if (text === 'enter-more') keyed(), enter({ steps: STEPS(['Escola', 'Usuário', 'Senha']) });
  else if (text === 'press') enter({ steps: STEPS([]) });
  else if (text === 'password') keyed();
  else if (text === 'logout') inside = coded = false;
  else if (text === 'crash') process.exit(1);
  else if (text === 'alert') ask();
  else if (text === 'tab') tabs++;
  else if (text === 'file') emit('note', { code: 'file_asked' });
  else if (text === 'ask') emit('asked', { on: true });
  else if (text === 'copy') emit('copied', { text: 'texto copiado' });
  else if (text === 'download' || text === 'download-fail') download(text === 'download');
  else if (text === 'download-slow') download(true, 5000);
  remember();
  page();
}
const remember = () => /^(keeps|greets|late|passes)$/.test(kind) && fs.writeFileSync(memory(), JSON.stringify({ inside, stuck }));
// O site derruba o login no meio do uso e leva a página para a tela de entrada.
function fall() {
  inside = coded = account = returned = false;
  emit('moved');
}
// Entrar com senha: o observador de verdade também lê a tela em que ela foi digitada.
function enter(login) {
  seen = { ...login, screen: shot() };
  inside = true;
}

function ask() {
  pending = { id: ++dialog, kind: 'confirm', message: 'Tem certeza?', value: '' };
  emit('dialog', pending);
}

// O site baixou um arquivo: ele aparece na pasta da abertura, como o navegador de verdade faz.
function download(works, takes = 150) {
  const id = ++downloads;
  const name = 'relatório de março.csv';
  emit('note', { code: 'download_started', detail: name });
  emit('download', { id, name, state: 'running', size: 0, path: null });
  if (!works) return emit('download', { id, name, state: 'failed', size: 0, path: null });
  const file = path.join(job.tmp, 'downloads', `guid-${id}`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, 'nome;nota\nAluno inventado;10\n');
  files.set(id, file);
  setTimeout(() => files.has(id) && emit('download', { id, name, state: 'done', size: fs.statSync(file).size, path: file }), takes);
}

const where = () => ({ url: shot().where, title: shot().title, tabs });
// Com um aviso do site aberto, a página não responde: quem opera recebe a recusa com o aviso dentro.
function operate(name, answer = () => ({})) {
  return async (args) => {
    record({ [name]: args });
    if (pending) throw Object.assign(new Error('the site is showing a dialog: answer it first'), { code: 'dialog_open', extra: { dialog: pending } });
    if (args.ref === 'e404') throw Object.assign(new Error('no element has the reference e404 now: take a new snapshot'), { code: 'ref_not_found' });
    return { ...(await answer(args)), ...where() };
  };
}

const commands = {
  async start(args) {
    job = args;
    kind = new URL(job.url).hostname.split('.')[0];
    record({ start: kind, view: job.view, cache: job.cache, exit: job.exit });
    if (kind === 'fail') throw Object.assign(new Error('no browser'), { code: 'browser_failed' });
    if (kind === 'slow') await sleep(1200);
    // O navegador de verdade guarda no cache uma cópia do que passou pela tela.
    fs.mkdirSync(job.cache, { recursive: true });
    fs.writeFileSync(path.join(job.cache, 'copia'), 'página que passou pela tela');
    // E anota no perfil as abas abertas, com o que foi digitado nelas.
    fs.mkdirSync(path.join(job.profile, 'Default', 'Sessions'), { recursive: true });
    fs.writeFileSync(path.join(job.profile, 'Default', 'Sessions', 'Tabs_1'), 'texto digitado');
    try {
      ({ inside, stuck = false } = JSON.parse(fs.readFileSync(memory(), 'utf8')));
      passing = kind === 'passes' && !inside;
    } catch {}
    page();
    if (kind === 'greets') ask();
    return {};
  },
  async settle() {
    await sleep(kind === 'late' ? 1200 : 50);
    return shot();
  },
  async steady() {
    await sleep(kind === 'passes' ? 700 : 100);
    if (kind === 'resume') inside = true;
    passing = false;
    return shot();
  },
  capture: async () => {
    if (pending) throw Object.assign(new Error('the site is showing a dialog'), { code: 'dialog_open' });
    return shot();
  },
  recorded: async (args) => {
    // Quantos rótulos tem cada tela de login que a fila mandou junto.
    record({ recorded: args.before.map((screen) => screen.length) });
    const login = seen;
    seen = null;
    return { login };
  },
  // A senha guardada escolhe como a tentativa termina. Sem campo nenhum, o passo é só o clique no botão do site: ele entra,
  // a não ser que o site tenha esquecido o usuário e a senha. "asked" só vem quando a abertura já esteve dentro: desde quando,
  // e em que endereço.
  async signin({ steps, values, home, asked }) {
    record({ signin: values, steps: steps.length, home: !!home, ...(asked ? { asked: [asked.since > 0, asked.where] } : {}) });
    const password = Object.values(values).at(-1) || '';
    await sleep(password.startsWith('demora') ? 1500 : 60);
    // "stuck" também pode dizer como o clique termina: recusado, ou com uma tela desconhecida em seguida.
    if (!steps.some((step) => step.do === 'fill') && stuck) {
      const result = stuck === true ? 'changed' : stuck;
      return { result, typed: true, shot: shot(), ...(result === 'unsure' ? { after: { same: true, fields: 0, hides: false, busy: false, late: false } } : {}) };
    }
    if (password === 'muda') return { result: 'changed', typed: false };
    if (password === 'errada') return { result: 'refused', typed: true, shot: shot() };
    if (password === 'codigo') return (coded = true), { result: 'unsure', typed: true, shot: shot(), after: { same: false, fields: 1, hides: false, busy: false, late: false } };
    inside = true;
    // A volta só é reconhecida com os endereços que o uso tinha pedido.
    returned = password === 'volta' && !!asked;
    remember();
    page();
    return { result: 'entered', typed: password !== 'sessao', shot: shot(), ...(returned ? { back: true } : {}) };
  },
  screen({ on }) {
    clearInterval(casting);
    casting = on ? setInterval(() => emit('frame', { data: FRAME, width: 1366, height: 768 }), 80) : null;
    if (on) emit('frame', { data: FRAME, width: 1366, height: 768 });
    return {};
  },
  async nav(args) {
    record({ nav: args.action });
    if (args.action === 'fault') throw Object.assign(new Error('the disk refused'), { code: 'EACCES' });
    return {};
  },
  async tab({ index, close }) {
    record({ tab: index, close: !!close });
    if (close && tabs > 1) tabs--;
    page();
    return {};
  },
  async dialog(args) {
    record({ dialog: args });
    if (args.id === undefined && !pending) throw Object.assign(new Error('the site is not showing a dialog'), { code: 'no_dialog' });
    pending = null;
    emit('dialog', { id: null });
    return { answered: 'confirm' };
  },
  snapshot: operate('snapshot', () => {
    const text = inside ? '- heading "Painel" [level=1] [ref=e2]\n- button "Sair" [ref=e3]' : '- textbox "E-mail" [ref=e2]\n- button "Entrar" [ref=e3]';
    return { snapshot: text, lines: 2, shown: 2, truncated: false };
  }),
  read: operate('read', () => ({ text: inside ? 'Painel' : 'Acesse sua conta', length: inside ? 6 : 16, truncated: false })),
  // Clicar no botão e9 abre um aviso do site no meio do comando.
  click: operate('click', (args) => {
    if (args.ref !== 'e9') return {};
    ask();
    return { interrupted: true, dialog: pending, happened: [{ dialog: pending.id, kind: 'confirm', message: 'Tem certeza?' }] };
  }),
  fill: operate('fill', (args) => {
    if (args.ref === 'e2' && args.text === 'entrar') typed('login');
    return {};
  }),
  select: operate('select', (args) => ({ selected: args.values })),
  press: operate('press'),
  scroll: operate('scroll', () => ({ scroll: { y: 300, height: 4000, view: 768 } })),
  // O endereço com "cai" derruba o login, como o site que não aceita recarregar a página.
  goto: operate('goto', (args) => (/cai/.test(args.url || '') && fall(), {})),
  eval: operate('eval', (args) => ({ result: args.code === 'document.title' ? shot().title : null })),
  screenshot: operate('screenshot', (args) => ({ data: PNG, ...(args.full ? { truncated: true } : {}) })),
  upload: operate('upload', (args) => {
    if (args.cancel) return (emit('asked', { on: false }), { files: 0 });
    record({ uploaded: args.files.map((file) => [path.basename(file), fs.readFileSync(file, 'utf8')]) });
    emit('asked', { on: false });
    return { files: args.files.length };
  }),
  async tabs(args) {
    record({ tabs: args });
    return { tabs: Array.from({ length: tabs }, (_, index) => ({ index, title: `Aba ${index + 1}`, url: shot().where, active: index === tabs - 1 })) };
  },
  async discard({ ids }) {
    record({ discard: ids });
    for (const id of ids) {
      fs.rmSync(files.get(id) || '', { force: true });
      files.delete(id);
    }
    return { erased: ids };
  },
  stop: async () => ({}),
};

process.on('message', async (message) => {
  if (message.cmd === 'input') {
    record({ input: message.args });
    if (message.args.t === 'x') typed(message.args.text);
    return;
  }
  let reply;
  try {
    reply = { id: message.id, ok: true, result: await commands[message.cmd](message.args || {}) };
  } catch (error) {
    reply = { id: message.id, ok: false, code: error.code || 'driver_error', message: error.message, extra: error.extra };
  }
  const leave = message.cmd === 'stop' || (message.cmd === 'start' && !reply.ok);
  if (message.id) process.send(reply, () => leave && process.exit(0));
  else if (leave) process.exit(0);
});
process.on('disconnect', () => process.exit(0));
