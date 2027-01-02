'use strict';
// Processo de uma abertura: Chromium sem janela com o perfil do sistema, quadros da tela, teclado e mouse.
// Fala com o servidor só pelo canal entre processos. Nunca registra o que foi digitado.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const session = require('./session');
const { createOperator } = require('./operate');
const { createNative, prepare, ENV, ARGS, FEATURES } = require('./native');
const { openClipboard, HOST, PATIENCE } = require('./clipboard');
const { createSignin, WATCHER } = require('./signin');
const { DESCRIBE } = require('./drawn');
const { createRefused } = require('./refused');
const { HOW } = require('./browser');

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const refuse = (code, message) => Object.assign(new Error(message || code), { code });
const brief = (error) => String((error && error.message) || error).split('\n')[0].slice(0, 300);
const BUTTONS = ['left', 'middle', 'right'];
const NAMED = new Set(
  (
    'Enter Tab Backspace Delete Escape ArrowUp ArrowDown ArrowLeft ArrowRight Home End PageUp PageDown Insert ' +
    'Shift Control Alt Meta ContextMenu F1 F2 F3 F4 F5 F6 F7 F8 F9 F10 F11 F12'
  ).split(' '),
);
const PHYSICAL =
  /^(Key[A-Z]|Digit[0-9]|Numpad[0-9]|Minus|Equal|BracketLeft|BracketRight|Semicolon|Quote|Backquote|Backslash|Comma|Period|Slash|Space)$/;
const LANGUAGE = 'pt-BR';
const CURSORS = new Set(['default', 'pointer', 'text', 'move', 'grab', 'grabbing', 'not-allowed', 'crosshair', 'wait']);

let job = null;
let context = null;
let active = null;
let clipboard = null;
let stopping = false;
let failed = null; // motivo de a primeira carga não ter funcionado
const pages = [];
const held = new Set();
const dialogs = new Map();
let dialogSeq = 0;
// Avisa quem espera a página que o site abriu um aviso: até ele ser respondido, ela não responde a mais ninguém.
let shown = null;
let speaks = new Promise((resolve) => (shown = resolve));

const emit = (event, data = {}) => {
  if (process.connected) process.send({ event, ...data }, () => {});
};
// Leitura e ações por referência, para quem opera sem ver a tela.
const operator = createOperator({
  page: () => active,
  pages: () => pages,
  home: () => job.url,
  activate: (page) => activate(page),
  newTab: () => context.newPage(),
  dialogs,
  emit,
  downloadsDir: () => path.join(job.tmp, 'downloads'),
  filesLimit: () => (Number(job.filesMb) > 0 ? Number(job.filesMb) : 500) * 1048576,
});
// Os passos para entrar no site: observados quando alguém entra, repetidos quando a One Door entra sozinha.
const signin = createSignin({
  pages: () => pages,
  clear: async () => {
    for (const [id, dialog] of dialogs) if (dialog.type() === 'alert') await commands.dialog({ id, accept: true });
    return !dialogs.size;
  },
  write: (page, text) => write(page, text),
  release: () => apply({ t: 'release' }),
  home: () => go(job.url),
  settle: (args) => settle(args),
  steady: () => steady(),
  capture: () => capture(),
  sent: () => wire.count,
  busy: () => wire.busy(),
  asked: (since) => [...wire.asked].filter(([, at]) => at >= since).map(([where]) => where),
});
// O que o Chromium mostraria em janelas dele, que a tela compartilhada não alcança.
const native = createNative({
  context: () => context,
  hidden: hiddenPage,
  identity: () => identity,
  downloadsDir: () => path.join(job.tmp, 'downloads'),
  emit,
  saw: operator.saw,
  downloaded: operator.downloaded,
  also: `(tell) => ((${DESCRIBE})(), (${WATCHER})(tell))`,
  // Uma senha digitada por alguém também interessa a quem guarda a senha do sistema.
  heard: (data) => data.kind === 'signin' && signin.noted(data) && emit('keyed'),
});

// Os envios que o site recusou.
const refused = createRefused({ home: () => job.url, tell: (what) => emit('refused', what) });

// Sem janela, o Chromium se apresenta como "HeadlessChrome", e há sites que só aceitam um navegador comum. Aqui ele usa o
// nome de sempre, com a versão verdadeira. O começo é fixo em cada sistema: o próprio Chromium não conta mais que isso.
const SYSTEMS = {
  linux: ['Linux', 'X11; Linux x86_64'],
  darwin: ['macOS', 'Macintosh; Intel Mac OS X 10_15_7'],
  win32: ['Windows', 'Windows NT 10.0; Win64; x64'],
};
const [PLATFORM, SYSTEM] = SYSTEMS[process.platform] || SYSTEMS.linux;
const agentOf = (version) => `Mozilla/5.0 (${SYSTEM}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${version.split('.')[0]}.0.0.0 Safari/537.36`;
let identity = null; // o mesmo, por extenso, para o site que pergunta os detalhes

// A versão do sistema do jeito que um Chrome comum a diz: vazia no Linux, a comercial no macOS e, no Windows, a das funções
// que ele oferece, que cresce com o número da compilação.
function systemVersion() {
  if (process.platform === 'win32') {
    const build = Number(os.release().split('.')[2]);
    return [[26100, '19.0.0'], [22621, '15.0.0'], [22000, '14.0.0']].find(([from]) => build >= from)?.[1] || '10.0.0';
  }
  if (process.platform !== 'darwin') return '';
  const { stdout } = spawnSync('sw_vers', ['-productVersion'], { encoding: 'utf8', timeout: 5000 });
  return [...String(stdout || '').trim().split('.'), '0', '0'].slice(0, 3).join('.');
}

// brands: os nomes que o próprio navegador dá. Só um deles é a versão dele, e os outros não têm versão completa.
function describeBrowser(version, brands) {
  const full = ({ brand, version: major }) => ({ brand, version: major === version.split('.')[0] ? version : `${major}.0.0.0` });
  return {
    userAgent: agentOf(version),
    acceptLanguage: LANGUAGE,
    userAgentMetadata: {
      brands,
      fullVersionList: brands.map(full),
      platform: PLATFORM,
      platformVersion: systemVersion(),
      architecture: process.arch.startsWith('arm') ? 'arm' : 'x86',
      bitness: '64',
      wow64: false,
      model: '',
      mobile: false,
    },
  };
}

// O que faz o navegador sair só pela saída escolhida. Sem "<-loopback>", ele iria direto ao que é desta máquina, e a única
// exceção é o endereço da aba escondida, que não sai daqui. O som, a imagem e os dados de uma chamada (WebRTC) iriam por fora do
// proxy, com o endereço verdadeiro: a opção proíbe. O Chromium ignora em silêncio uma opção que não conhece, e o nome desta já
// mudou uma vez: um teste confere que ela vale.
const through = (exit) => ({
  how: exit ? { proxy: { server: exit, bypass: `<-loopback>,${HOST}` } } : {},
  args: exit ? ['--webrtc-ip-handling-policy=disable_non_proxied_udp'] : [],
});

// O fuso desta máquina, ou o que estiver em TZ. Um nome que o navegador não conhece o impediria de abrir.
function zone() {
  const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
  return !timeZone || timeZone === 'Etc/Unknown' ? undefined : timeZone;
}

async function open() {
  // O Playwright e o Chromium guardam os temporários nesta pasta, que o servidor apaga no fim da abertura.
  fs.mkdirSync(path.join(job.tmp, 'downloads'), { recursive: true, mode: 0o700 });
  for (const name of ['TMPDIR', 'TEMP', 'TMP']) process.env[name] = job.tmp;
  const { chromium } = require('playwright-core');
  const known = path.join(path.dirname(require.resolve('playwright-core/package.json')), 'browsers.json');
  const { browserVersion } = JSON.parse(fs.readFileSync(known, 'utf8')).browsers.find(({ name }) => name === 'chromium');
  // Sobra de um encerramento forçado. A fila garante um navegador por perfil.
  for (const lock of ['SingletonLock', 'SingletonCookie', 'SingletonSocket']) {
    fs.rmSync(path.join(job.profile, lock), { force: true });
  }
  prepare(job.profile);
  const way = through(job.exit);
  context = await chromium.launchPersistentContext(job.profile, {
    ...HOW,
    ...way.how,
    acceptDownloads: true,
    // O que o site baixa fica na pasta da abertura, que some quando ela termina.
    downloadsPath: path.join(job.tmp, 'downloads'),
    // Se uma página ou o navegador cair, o registro da queda leva um pedaço da memória: fica com os arquivos da abertura.
    env: { ...process.env, ...ENV, BREAKPAD_DUMP_LOCATION: path.join(job.tmp, 'crashes') },
    viewport: job.view,
    locale: LANGUAGE,
    timezoneId: zone(),
    // Sem a marca de automação, o site vê um Chromium comum. Com as barras de rolagem, quem vê a tela pode arrastá-las.
    ignoreDefaultArgs: ['--enable-automation', '--hide-scrollbars'],
    args: [
      ...ARGS,
      ...way.args,
      `--user-agent=${agentOf(browserVersion)}`,
      `--disable-blink-features=${['AutomationControlled', ...FEATURES].join(',')}`,
      `--disk-cache-dir=${job.cache}`,
      '--disk-cache-size=268435456',
    ],
    timeout: 40000,
  });
  // As abas com que o navegador nasceu são do site. A escondida vem depois e, em uma máquina lenta, pode ainda estar a
  // caminho quando o site abrir.
  const born = context.pages();
  context.on('close', () => {
    if (!stopping) process.exit(3);
  });
  context.on('request', wire.begin);
  context.on('requestfinished', wire.end);
  context.on('requestfailed', wire.end);
  context.on('requestfailed', refused.failed);
  context.on('response', refused.answered);
  context.on('page', async (page) => {
    // Uma aba só desta aplicação pode estar nascendo agora: espera saber qual é.
    if (hiding && (await hiding.catch(() => null)) === page) return;
    adopt(page);
  });
  await Promise.race([openOwn(browserVersion), sleep(PATIENCE)]).catch((error) => console.error('clipboard', brief(error)));
  await restoreCookies();
  for (const page of born) adopt(page);
  if (!pages.length) adopt(await context.newPage());
  await Promise.race([native.attached(active), sleep(PATIENCE)]);
  // A carga segue sozinha: quem está vendo a tela acompanha.
  go(job.url);
  setInterval(() => saveCookies().catch(() => {}), 60000).unref();
  return {};
}

// A aba escondida que fica aberta o tempo todo: é por ela que se cola um texto e se sabe o que o site copiou.
async function openOwn(version) {
  const page = await hiddenPage();
  clipboard = await openClipboard({ context, page, copied });
  identity = describeBrowser(version, await page.evaluate(() => navigator.userAgentData.brands));
}

function go(url) {
  failed = null;
  const page = active;
  return page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch((error) => {
    if (stopping || page.isClosed()) return;
    const text = brief(error);
    failed = (text.match(/ERR_[A-Z_]+/) || [text.includes('Timeout') ? 'TIMEOUT' : 'FAILED'])[0];
    emit('note', { code: 'load_failed', detail: failed });
  });
}

// Aba que não aparece na lista nem na tela, para um trabalho da própria aplicação.
let hiding = null;
async function hiddenPage() {
  hiding = context.newPage();
  const page = await hiding;
  // O Chromium põe a aba nova na frente, e a que está atrás para de desenhar.
  if (active && !active.isClosed()) await active.bringToFront().catch(() => {});
  return page;
}

function adopt(page) {
  if (pages.includes(page)) return;
  pages.push(page);
  native.attach(page);
  page.on('close', async () => {
    pages.splice(pages.indexOf(page), 1);
    if (stopping) return;
    // Sem nenhuma aba, a tela ficaria vazia: volta ao endereço do sistema.
    if (!pages.length) {
      const fresh = await context.newPage().catch(() => null);
      if (fresh) {
        adopt(fresh);
        go(job.url);
      }
    } else if (page === active) await activate(pages.at(-1));
    describe();
  });
  page.on('dialog', (dialog) => {
    if (dialog.type() === 'beforeunload') return dialog.accept().catch(() => {});
    // Enquanto a One Door entra sozinha, um aviso que só tem o OK ("senha inválida") é respondido, e o texto dele aparece.
    if (signin.dialog(dialog)) return emit('note', { code: 'site_said', detail: dialog.message().replace(/\s+/g, ' ').trim().slice(0, 200) });
    const id = ++dialogSeq;
    dialogs.set(id, dialog);
    shown();
    emit('dialog', { id, kind: dialog.type(), message: dialog.message().slice(0, 2000), value: dialog.defaultValue() });
    operator.saw({ dialog: id, kind: dialog.type(), message: dialog.message().slice(0, 300) });
  });
  // Com alguém ouvindo, o Chromium não abre a janela de arquivos da própria máquina: o pedido fica guardado.
  page.on('filechooser', (chooser) => operator.fileAsked(chooser, page));
  page.on('download', (download) => {
    emit('note', { code: 'download_started', detail: download.suggestedFilename().slice(0, 120) });
    operator.downloaded(download);
  });
  page.on('crash', () => emit('note', { code: 'page_crashed' }));
  page.on('framenavigated', (frame) => {
    // Um site de uma página só troca de endereço sem pedir página nenhuma.
    wire.went(frame.url());
    if (frame !== page.mainFrame()) return;
    operator.navigated(page);
    // Quem cuida da abertura confere se a página nova ainda é a de dentro.
    if (page === active) emit('moved');
    describe();
  });
  page.on('load', () => {
    // Uma carga que deu certo depois de uma que falhou: o servidor lê a tela de novo.
    if (failed && page === active && /^https?:/.test(page.url())) {
      failed = null;
      emit('note', { code: 'loaded' });
    }
    describe();
  });
  if (pages.length > 1) operator.saw({ tab: pages.length - 1, url: page.url() });
  if (pages.length > 1 || !active) activate(page).catch(() => {});
  describe();
}

// ---- Tela ----

let casting = false; // alguém está vendo
let cast = null;
let castWork = Promise.resolve();
let sending = 0;
let late = null;

function sendFrame(frame) {
  if (!process.connected) return;
  // Se o servidor estiver atrasado, só o quadro mais novo interessa.
  if (sending >= 2) {
    late = frame;
    return;
  }
  sending++;
  process.send({ event: 'frame', data: frame.data, width: frame.viewportWidth, height: frame.viewportHeight }, () => {
    sending--;
    if (late && sending < 2) {
      const next = late;
      late = null;
      sendFrame(next);
    }
  });
}

function syncCast() {
  castWork = castWork
    .then(async () => {
      const page = casting ? active : null;
      if (cast && cast.page !== page) {
        const old = cast;
        cast = null;
        await old.handle.dispose().catch(() => {});
      }
      if (page && !cast && !page.isClosed()) {
        const handle = await page.screencast.start({
          onFrame: (frame) => {
            if (active === page) sendFrame(frame);
          },
          size: job.view,
          quality: 72,
        });
        cast = { page, handle };
      }
    })
    .catch((error) => console.error('screen', brief(error)));
  return castWork;
}

async function activate(page) {
  if (!page || page === active) return;
  active = page;
  emit('moved');
  await page.bringToFront().catch(() => {});
  await syncCast();
  describe();
}

let describing = null;
function describe() {
  if (describing || stopping) return;
  describing = setTimeout(async () => {
    describing = null;
    const tabs = [];
    for (const page of pages) {
      tabs.push({ title: (await page.title().catch(() => '')).slice(0, 80), url: page.url(), active: page === active });
    }
    emit('page', { url: active ? active.url() : '', tabs });
  }, 150);
}

// ---- Mouse e teclado ----

const queue = [];
let pumping = false;
let click = { time: 0, x: 0, y: 0, button: '', count: 0, by: 0 };
// O botão do mouse que está apertado, por quem e em que aba. Todos veem a mesma tela: enquanto uma pessoa segura o botão, só
// ela move o ponteiro, e o clique de outra solta antes o que estava apertado. Sem isto, o navegador entenderia que a primeira
// arrastou alguma coisa até ali, e o segundo clique se perderia.
let pressed = null;
let pointer = null;
let shownCursor = 'default';

function input(event) {
  if (!event || typeof event.t !== 'string') return;
  const last = queue.at(-1);
  // Movimentos e rolagens seguidos viram um só, para a tela não ficar atrás da mão.
  if (last && last.t === event.t && event.t === 'm') queue[queue.length - 1] = event;
  else if (last && last.t === 'w' && event.t === 'w') {
    last.dx += Number(event.dx) || 0;
    last.dy += Number(event.dy) || 0;
    last.x = event.x;
    last.y = event.y;
  } else queue.push(event);
  pump();
}

async function pump() {
  if (pumping) return;
  pumping = true;
  while (queue.length) {
    const event = queue.shift();
    try {
      await apply(event);
    } catch {
      // Página fechando ou tecla que o Chromium não conhece: o próximo evento segue.
    }
  }
  pumping = false;
  feel();
}

function point(event) {
  const x = Math.min(Math.max(Number(event.x) || 0, 0), job.view.width - 1);
  const y = Math.min(Math.max(Number(event.y) || 0, 0), job.view.height - 1);
  pointer = { x, y };
  return pointer;
}

// O atalho que no Windows e no Linux é com Ctrl, no macOS é com Command. A página sempre manda Control.
const COMMAND = process.platform === 'darwin' ? 'Meta' : 'Control';
function keyOf(event) {
  const key = String(event.key || '');
  const code = String(event.code || '');
  if (key.length === 1) return PHYSICAL.test(code) ? code : key;
  if (key === 'Control') return COMMAND;
  return NAMED.has(key) ? key : null;
}

const another = (event) => pressed && event.by !== undefined && pressed.by !== event.by;
async function lift() {
  const { page, button, count } = pressed;
  pressed = null;
  if (!page.isClosed()) await page.mouse.up({ button, clickCount: count });
}

async function apply(event) {
  const page = active;
  if (!page || page.isClosed()) return;
  const { mouse, keyboard } = page;
  if (event.t === 'm') {
    if (another(event)) return;
    const at = point(event);
    return mouse.move(at.x, at.y);
  }
  if (event.t === 'd') {
    if (pressed) await lift();
    const at = point(event);
    const button = BUTTONS[event.b] || 'left';
    await mouse.move(at.x, at.y);
    const again =
      click.button === button && click.by === event.by && Date.now() - click.time < 500 && Math.hypot(at.x - click.x, at.y - click.y) < 6;
    click = { time: Date.now(), x: at.x, y: at.y, button, count: again ? Math.min(click.count + 1, 3) : 1, by: event.by };
    pressed = { page, button, count: click.count, by: event.by };
    return mouse.down({ button, clickCount: click.count });
  }
  if (event.t === 'u') {
    // Quem já foi solto pelo clique de outra pessoa não solta de novo.
    if (!pressed || another(event)) return;
    const at = point(event);
    await mouse.move(at.x, at.y);
    return lift();
  }
  if (event.t === 'w') {
    if (another(event)) return;
    const at = point(event);
    await mouse.move(at.x, at.y);
    const limit = (n) => Math.min(Math.max(Number(n) || 0, -4000), 4000);
    return mouse.wheel(limit(event.dx), limit(event.dy));
  }
  if (event.t === 'k') {
    const key = keyOf(event);
    if (!key) return;
    if (event.a === 'down') {
      held.add(key);
      return keyboard.down(key);
    }
    held.delete(key);
    return keyboard.up(key);
  }
  if (event.t === 'x') {
    const back = Math.min(Math.max(Number(event.back) || 0, 0), 200);
    for (let i = 0; i < back; i++) await keyboard.press('Backspace');
    const text = String(event.text || '').slice(0, 20000);
    if (text) await write(page, text);
    return;
  }
  if (event.t === 'p') {
    // O Windows separa as linhas com dois caracteres, e um site espera um.
    const text = String(event.text || '').replace(/\r\n?/g, '\n').slice(0, 60000);
    if (text) await paste(page, text);
    return;
  }
  if (event.t === 'release') {
    if (pressed && !another(event)) await lift().catch(() => {});
    for (const key of [...held]) {
      held.delete(key);
      await keyboard.up(key).catch(() => {});
    }
    return;
  }
}

// Um texto curto entra tecla por tecla: campo de data, máscara de CPF e busca que reage ao teclado não percebem um texto que
// aparece pronto. O resto (frase longa, emoji, letra digitada com um atalho apertado) entra de uma vez.
const TYPED = /^[\x20-\x7e\u00a1-\u024f€–]{1,60}$/;
// Com Shift apertado, o Chromium trocaria estes por outros: a tecla é a do teclado americano, e o texto já veio pronto.
const UNSHIFTED = /[a-z0-9`\-=[\]\\;',./]/;
async function write(page, text) {
  const cdp = native.session(page);
  const command = ['Control', 'Alt', 'Meta'].some((key) => held.has(key)) || (held.has('Shift') && UNSHIFTED.test(text));
  if (!cdp || command || !TYPED.test(text)) return page.keyboard.insertText(text);
  for (const char of text) {
    if (char <= '~') await page.keyboard.type(char);
    else {
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: char, text: char, unmodifiedText: char });
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: char });
    }
  }
}

// Colar: o texto vai para a área de transferência deste navegador, e o Ctrl+V é de verdade. É assim que um editor de
// mensagens, que envia com Enter, mantém as linhas em uma mensagem só, e que uma lista comprida entra na hora.
async function paste(page, text) {
  if (!clipboard || !(await clipboard.write(text).catch(() => false))) return page.keyboard.insertText(text);
  const mine = !held.has(COMMAND);
  if (mine) await page.keyboard.down(COMMAND);
  try {
    await page.keyboard.press('KeyV');
  } finally {
    if (mine) await page.keyboard.up(COMMAND);
  }
}

// O navegador pôs um texto na área de transferência: por Ctrl+C, Ctrl+X ou um botão "Copiar" do site.
function copied(text) {
  emit('copied', { text });
  operator.saw({ copied: text.slice(0, 20000) });
}

// Diz à página qual cursor mostrar: a mão sobre um link, o traço sobre um campo.
let feeling = false;
async function feel() {
  if (feeling || !pointer || !casting || !active || active.isClosed()) return;
  feeling = true;
  const at = pointer;
  try {
    const cursor = await active.evaluate(([x, y]) => {
      const el = document.elementFromPoint(x, y);
      if (!el) return 'default';
      const style = getComputedStyle(el).cursor;
      if (style !== 'auto') return style;
      return el.isContentEditable || /^(input|textarea)$/i.test(el.tagName) ? 'text' : 'default';
    }, [at.x, at.y]);
    const value = CURSORS.has(cursor) ? cursor : 'default';
    if (value !== shownCursor) emit('cursor', { value: (shownCursor = value) });
  } catch {}
  await sleep(120);
  feeling = false;
  if (pointer !== at) feel();
}

// ---- Login guardado ----

// Cookies sem validade somem quando o Chromium fecha. Guardá-los mantém o login de sites que só usam esse tipo.
async function saveCookies() {
  if (!context) return;
  const cookies = (await context.cookies()).filter((cookie) => cookie.expires === -1);
  const temp = job.cookies + '.tmp';
  fs.writeFileSync(temp, JSON.stringify({ at: Date.now(), cookies }), { mode: 0o600 });
  fs.renameSync(temp, job.cookies);
}

async function restoreCookies() {
  let saved;
  try {
    saved = JSON.parse(fs.readFileSync(job.cookies, 'utf8')).cookies;
  } catch {
    return;
  }
  const present = await context.cookies();
  const missing = saved.filter(
    (cookie) =>
      cookie.expires === -1 &&
      !present.some((p) => p.name === cookie.name && p.domain === cookie.domain && p.path === cookie.path),
  );
  if (missing.length) await context.addCookies(missing).catch((error) => console.error('cookies', brief(error)));
}

async function measure(page) {
  return page.evaluate(() => {
    // As barras de carregamento à vista, com o ponto em que estão. Uma barra cheia já terminou.
    const bars = [...document.querySelectorAll('progress, [role=progressbar], [aria-busy=true]')].slice(0, 200).flatMap((el) => {
      const box = el.getBoundingClientRect();
      const inside = box.width > 1 && box.height > 1 && box.bottom > 0 && box.right > 0 && box.top < innerHeight && box.left < innerWidth;
      if (!inside || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return [];
      const at = el.localName === 'progress' ? el.getAttribute('value') : el.getAttribute('aria-valuenow');
      const full = el.localName === 'progress' ? el.max : Number(el.getAttribute('aria-valuemax') ?? 100);
      return at !== null && Number(at) >= full ? [] : [at ?? ''];
    });
    return [
      location.href,
      document.readyState,
      document.querySelectorAll('*').length,
      document.body ? document.body.innerText.length : 0,
      bars.join(' ') + (bars.length ? ';' : ''),
    ];
  });
}

// Os pedidos do site que mudam a tela: página, código e dados. Um canal que ele deixa aberto não conta para sempre.
const wire = {
  open: new Map(),
  count: 0,
  last: 0,
  asked: new Map(), // cada endereço de página que o site pediu ou mostrou, em qualquer quadro, e quando foi a última vez
  begin(request) {
    if (!['document', 'script', 'xhr', 'fetch'].includes(request.resourceType())) return;
    wire.count++;
    wire.last = Date.now();
    wire.open.set(request, { since: Date.now(), heavy: request.method() !== 'GET' || request.isNavigationRequest() });
    if (request.isNavigationRequest()) wire.went(request.url());
  },
  // Só o endereço, sem a parte que muda a cada visita, e nunca o que veio na página. Fica na memória deste processo: quem
  // entra sozinha no meio do uso precisa saber para onde o site pode voltar.
  went(address) {
    const where = /^https?:/i.test(address) ? session.place(address).toLowerCase() : '';
    if (!where) return;
    wire.asked.delete(where);
    wire.asked.set(where, Date.now());
    if (wire.asked.size > 300) wire.asked.delete(wire.asked.keys().next().value);
  },
  end(request) {
    if (wire.open.delete(request)) wire.last = Date.now();
  },
  some: (check) => [...wire.open.values()].some((one) => Date.now() - one.since < 15000 && check(one)),
  // Há quanto tempo o site não pede nada nem espera resposta.
  calm: () => (wire.some(() => true) ? 0 : Date.now() - wire.last),
  // Um envio ou uma página nova ainda sem resposta. Uma consulta que o site repete sem parar fica de fora.
  busy: () => wire.some((one) => one.heavy),
};

// A tela de login pode ser passageira: um site que retoma a sessão a mostra enquanto espera a própria resposta. Devolve a
// tela depois que os pedidos acabam.
async function steady({ max = 8000 } = {}) {
  const until = Date.now() + max;
  while (Date.now() < until && wire.calm() < 1500 && !dialogs.size && !stopping) await sleep(150);
  return dialogs.size ? behind() : capture();
}

// Quantas voltas iguais bastam para dizer que a página parou, a meio segundo cada. Com uma barra de carregamento à vista a
// página ainda vai mudar: só depois de uns 6 s sem andar, e sem pedido em andamento, ela conta como enfeite.
const STILL = 3;
const STUCK = 12;

// Espera a página parar de mudar e devolve como ela ficou. Se o site abriu um aviso, não há o que ler até a resposta.
async function settle({ max = 20000 } = {}) {
  const until = Date.now() + max;
  let last = null;
  let calm = 0;
  await sleep(400);
  while (Date.now() < until && !stopping) {
    if (dialogs.size) return behind();
    const page = active;
    const now = page && !page.isClosed() ? await Promise.race([measure(page).catch(() => null), speaks]) : null;
    const same =
      now &&
      last &&
      now[0] === last[0] &&
      now[1] === 'complete' &&
      Math.abs(now[2] - last[2]) <= 3 &&
      Math.abs(now[3] - last[3]) <= 20 &&
      now[4] === last[4];
    calm = same ? calm + 1 : 0;
    const enough = !now || !now[4] ? calm >= STILL : calm >= STUCK && wire.calm() >= 1500;
    if (enough || (failed && calm >= 1)) {
      const shot = await Promise.race([capture().catch(() => null), speaks]);
      // Tela parada e quase vazia costuma ser a de "carregando": espera mais um pouco.
      if (shot && (failed || shot.features.length >= 2)) return shot;
      calm = 0;
    }
    last = now;
    await sleep(500);
  }
  return capture().catch((error) => {
    if (error.code === 'dialog_open') return behind();
    throw error;
  });
}

const behind = () => ({ ...session.shape({ url: active ? active.url() : '' }), failed: null, blocked: true });

async function capture() {
  const page = active;
  if (!page || page.isClosed()) throw refuse('no_page');
  const shot = dialogs.size ? null : await Promise.race([picture(page), speaks]);
  if (!shot) throw refuse('dialog_open', 'the site is showing a dialog: answer it first');
  return shot;
}

async function picture(page) {
  // A hora da leitura é a do começo dela, antes de o endereço ser lido: se o site troca de endereço enquanto ela anda, a troca
  // fica depois desta leitura, e não antes.
  const at = Date.now();
  const raw = { url: page.url(), title: await page.title().catch(() => ''), password: false, items: [] };
  for (const frame of page.frames().slice(0, 12)) {
    const part = await frame.evaluate(session.collect).catch(() => null);
    if (!part) continue;
    raw.password = raw.password || part.password;
    raw.items.push(...part.items);
  }
  return { ...session.shape(raw), at, failed };
}

async function stop() {
  if (stopping) return {};
  stopping = true;
  await saveCookies().catch(() => {});
  if (!context) return {};
  // O navegador grava o login ao fechar, e em uma máquina ocupada isso leva mais que uns segundos. Com o servidor do outro lado,
  // é ele quem decide que já demorou demais. Sem ele, o limite é daqui.
  const closing = context.close().catch(() => {});
  await (process.connected ? closing : Promise.race([closing, sleep(6000)]));
  return {};
}

const commands = {
  async start(args) {
    if (job) throw refuse('already_started');
    job = args;
    try {
      return await open();
    } catch (error) {
      throw refuse(error.code || 'browser_failed', brief(error));
    }
  },
  settle,
  steady,
  capture,
  screen({ on, fresh }) {
    casting = !!on;
    if (casting) describe();
    return syncCast().then(() => {
      // Página parada não gera quadro novo: uma foto serve de quadro.
      if (casting && fresh && active && !active.isClosed()) {
        const page = active;
        page
          .screenshot({ type: 'jpeg', quality: 72, timeout: 5000 })
          .then((data) => active === page && sendFrame({ data, viewportWidth: job.view.width, viewportHeight: job.view.height }))
          .catch(() => {});
      }
      return {};
    });
  },
  async nav({ action }) {
    const page = active;
    if (action === 'back') await page.goBack({ waitUntil: 'commit', timeout: 15000 }).catch(() => {});
    else if (action === 'forward') await page.goForward({ waitUntil: 'commit', timeout: 15000 }).catch(() => {});
    else if (action === 'reload') await page.reload({ waitUntil: 'commit', timeout: 15000 }).catch(() => {});
    else if (action === 'home') go(job.url);
    else throw refuse('unknown_action');
    return {};
  },
  async tab({ index, close }) {
    const page = pages[Number(index)];
    if (!page) throw refuse('no_tab');
    if (close) await page.close({ runBeforeUnload: false }).catch(() => {});
    else await activate(page);
    return {};
  },
  // Responde um aviso do site. Sem o número, vale o que está aberto: é assim que o comando das IAs responde.
  async dialog({ id, accept, text }) {
    const which = id === undefined ? [...dialogs.keys()].at(-1) : id;
    const dialog = dialogs.get(which);
    if (!dialog) {
      if (id === undefined) throw refuse('no_dialog', 'the site is not showing a dialog');
      return {};
    }
    dialogs.delete(which);
    if (!dialogs.size) speaks = new Promise((resolve) => (shown = resolve));
    await (accept ? dialog.accept(text === undefined ? undefined : String(text)) : dialog.dismiss()).catch(() => {});
    emit('dialog', { id: null });
    return { answered: dialog.type() };
  },
  ...operator.commands,
  // O que se viu do login nesta abertura, sem nenhum valor. Só pode ser perguntado uma vez.
  recorded: (args) => ({ login: signin.recorded(args) }),
  signin: signin.enter,
  stop,
};

process.on('message', async (message) => {
  if (!message || typeof message.cmd !== 'string') return;
  if (message.cmd === 'input') return input(message.args);
  const run = Object.hasOwn(commands, message.cmd) ? commands[message.cmd] : null;
  let reply;
  try {
    if (!run) throw refuse('unknown_command');
    if (!job && message.cmd !== 'start' && message.cmd !== 'stop') throw refuse('not_started');
    reply = { id: message.id, ok: true, result: await run(message.args || {}) };
  } catch (error) {
    reply = { id: message.id, ok: false, code: error.code || 'driver_error', message: brief(error), extra: error.extra };
  }
  const leave = message.cmd === 'stop' || (message.cmd === 'start' && !reply.ok);
  if (message.id && process.connected) process.send(reply, () => leave && process.exit(0));
  else if (leave) process.exit(0);
});
// Sem o servidor não há quem veja a tela: fecha guardando o login.
process.on('disconnect', () => stop().finally(() => process.exit(0)));
process.on('unhandledRejection', (error) => console.error('unhandled', brief(error)));
