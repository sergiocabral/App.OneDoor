'use strict';
// Operação da página por quem não a vê: leitura com uma referência por elemento e ações sobre as referências.
// É o que o comando das IAs usa. Roda dentro do processo de cada abertura e nunca registra o que foi digitado.
const fs = require('node:fs');
const path = require('node:path');
const { isDrawn, reach } = require('./drawn');

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const refuse = (code, message, extra) => Object.assign(new Error(message || code), { code, ...(extra ? { extra } : {}) });
const plain = (text) =>
  String(text ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
const INTERRUPTED = Symbol('interrupted');
const MODIFIERS = new Set(['Alt', 'Control', 'ControlOrMeta', 'Meta', 'Shift']);
// O atalho que no Windows e no Linux é com Control, no macOS é com Command. Quem opera escreve sempre Control.
const portable = (keys) => keys.replace(/\bControl(?=\+)/g, 'ControlOrMeta');
// Espaço que nenhum download pode consumir: o disco também é dos outros programas da máquina.
const RESERVE = 1024 * 1048576;

const stale = (ref) => `no element has the reference ${ref} now: take a new snapshot`;

function whole(value, low, high, fallback) {
  const number = Math.round(Number(value));
  return Number.isFinite(number) && value !== undefined && value !== null && value !== '' ? Math.min(Math.max(number, low), high) : fallback;
}

function address(raw) {
  let url;
  try {
    const text = String(raw ?? '').trim();
    url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : 'https://' + text);
  } catch {
    throw refuse('url_invalid');
  }
  if (!['http:', 'https:'].includes(url.protocol) || !url.hostname) throw refuse('url_invalid');
  return url.href;
}

// Nome de arquivo que serve em qualquer pasta: sem caminho e sem caracteres de controle. O Windows ainda recusa alguns
// sinais, um ponto no fim e os nomes que ele guarda para si, como "con" e "nul".
function fileName(raw, windows = process.platform === 'win32') {
  let name = path
    .basename(String(raw ?? '').replace(/\\/g, '/'))
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, 150);
  if (windows) name = name.replace(/[<>:"|?*]/g, '-').replace(/[. ]+$/, '').replace(/^(con|prn|aux|nul|com\d|lpt\d)(?=\.|$)/i, '_$1');
  return name && name !== '.' && name !== '..' ? name : 'arquivo';
}

// O erro do Playwright vira uma recusa curta: o código diz o que houve e o texto diz por quê.
// "typed" é o que foi digitado no comando: nenhuma linha que o contenha sai na resposta.
function failure(error, typed) {
  if (error && typeof error.code === 'string' && /^[a-z][a-z0-9_]*$/.test(error.code)) return error;
  const lines = String((error && error.message) || error)
    .replace(/\u001b\[[0-9;]*m/g, '')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !(typed && line.includes(typed)));
  const first = (lines[0] || 'failed').replace(/^[A-Za-z]+\.[A-Za-z]+: /, '').slice(0, 300);
  // Do registro do Playwright interessa a última linha que diz algo: as de espera e de nova tentativa não explicam nada.
  const log = lines
    .slice(lines.indexOf('Call log:') + 1)
    .map((line) => line.replace(/^- /, '').replace(/^\d+ × /, ''))
    .filter((line) => !/^(waiting \d+ms|retrying \w+ action.*)$/.test(line));
  const last = lines.includes('Call log:') && log.length ? log.at(-1) : '';
  if (/Invalid frame in aria-ref/.test(first) || /^waiting for locator\('aria-ref=/.test(last)) {
    return refuse('ref_not_found', 'the element is no longer on the page: take a new snapshot');
  }
  if (/Unknown key/.test(first)) return refuse('bad_key', first);
  if ((error && error.name === 'TimeoutError') || /Timeout \d+ms exceeded/.test(first)) return refuse('timeout', (last || first).slice(0, 240));
  const net = first.match(/net::(ERR_[A-Z_]+)/);
  if (net) return refuse('load_failed', net[1]);
  return refuse('action_failed', first);
}

// ---- Texto da leitura ----

const indent = (line) => line.length - line.trimStart().length;

// Só o galho de uma referência, com a margem ajustada.
function branch(lines, ref) {
  const mark = `[ref=${ref}]`;
  const start = lines.findIndex((line) => line.includes(mark));
  if (start < 0) throw refuse('ref_not_found', stale(ref));
  const base = indent(lines[start]);
  let end = start + 1;
  while (end < lines.length && indent(lines[end]) > base) end++;
  return lines.slice(start, end).map((line) => line.slice(base));
}

const shallow = (lines, depth) => lines.filter((line) => indent(line) / 2 < depth);

// Linhas que contêm o texto, cada uma com os elementos de que faz parte.
function matching(lines, find) {
  const needle = plain(find);
  const parent = new Array(lines.length).fill(-1);
  const open = [];
  lines.forEach((line, at) => {
    const level = indent(line);
    while (open.length && indent(lines[open.at(-1)]) >= level) open.pop();
    parent[at] = open.length ? open.at(-1) : -1;
    open.push(at);
  });
  const keep = new Set();
  lines.forEach((line, at) => {
    if (!plain(line).includes(needle)) return;
    for (let up = at; up >= 0 && !keep.has(up); up = parent[up]) keep.add(up);
  });
  return lines.filter((_, at) => keep.has(at));
}

// Corta em linha inteira quando passa do tamanho pedido.
function clip(lines, max) {
  let size = 0;
  let count = 0;
  for (const line of lines) {
    if (count && size + line.length + 1 > max) break;
    size += line.length + 1;
    count++;
  }
  return { text: lines.slice(0, count).join('\n'), shown: count, truncated: count < lines.length };
}

// Muitos sites desenham ícones com letras de uma fonte própria, em uma faixa de códigos sem significado. Para quem lê a página
// como texto, são só ruído.
const ICON = /[\u{e000}-\u{f8ff}\u{f0000}-\u{10ffff}]/u;
const ICONS = new RegExp(ICON, 'gu');
// A leitura sem os ícones. O elemento continua, com a referência dele, porque um botão que só tem ícone ainda pode ser clicado.
// Sai a linha de texto que não tinha mais nada.
function legible(lines) {
  return lines.flatMap((line) => {
    if (!ICON.test(line)) return [line];
    const { length } = line.match(/^\s*/)[0];
    const clean = line
      .slice(length)
      .replace(ICONS, ' ')
      .replace(/"((?:[^"\\]|\\.)*)"/g, (_, text) => `"${text.trim()}"`)
      .replace(/ {2,}/g, ' ')
      // O que vinha depois dos dois-pontos eram só ícones.
      .replace(/: (?:"" ?)?$/, '')
      // O nome do elemento também.
      .replace(/^(- '?[a-z]+) ""/i, '$1')
      .trimEnd();
    return clean === '- text' ? [] : [line.slice(0, length) + clean];
  });
}
// O texto corrido sem os ícones e sem as linhas que só tinham um.
const wording = (text) =>
  text
    .split('\n')
    .filter((line) => !ICON.test(line) || line.replace(ICONS, '').trim())
    .map((line) => (ICON.test(line) ? line.replace(ICONS, ' ').replace(/ {2,}/g, ' ').trim() : line))
    .join('\n');

// Roda dentro da página. O que está escrito em cada campo de senha, um item por campo.
const PASSWORDS = () => {
  const found = [];
  const visit = (root) => {
    for (const el of root.querySelectorAll('*')) {
      if (el.localName === 'input' && el.type === 'password') found.push(el.value);
      if (el.shadowRoot) visit(el.shadowRoot);
    }
  };
  visit(document);
  return found;
};
// Uma linha da leitura: o recuo, o elemento e o que vem depois dos dois-pontos. Um elemento com dois-pontos ou outro sinal no
// nome vem inteiro entre aspas simples.
function part(line) {
  const [, space, quoted, bare, value] = line.match(/^(\s*)- (?:'((?:[^']|'')*)'|((?:[^":]|"(?:[^"\\]|\\.)*")*))(?::(?: (.*))?)?$/) || [];
  const element = quoted ?? bare ?? '';
  const field = /^textbox\b/.test(element);
  return { space: (space || '').length, value, writes: field || element === 'text', ref: field ? (element.match(/.*\[ref=((?:f\d+)?e\d+)\]/) || [])[1] : undefined };
}
// Esconde o que está escrito nos campos de senha. "refs" são as referências deles, e "written", os textos, para um campo que
// veio sem referência.
function veil(lines, refs, written) {
  const tidy = (text) => text.replace(/\s+/g, ' ').trim();
  const secrets = new Set(written.map(tidy).filter(Boolean));
  let within = -1; // recuo do campo de senha em que a leitura está
  return lines.map((line) => {
    const { space, value, writes, ref } = part(line);
    if (space <= within) within = -1;
    if (refs.has(ref)) within = space;
    if (!writes || !value) return line;
    let text = value;
    try {
      if (value.startsWith('"')) text = JSON.parse(value);
    } catch {}
    return within >= 0 || secrets.has(tidy(text)) ? `${line.slice(0, -value.length)}(password hidden)` : line;
  });
}

// Roda dentro da página. Acha a lista que rola (o próprio elemento ou o primeiro que o contém e tem rolagem), leva-a a uma
// das pontas quando pedido e mede a página e a lista. Sem lista, vale a página.
const SCROLL = (el, edge) => {
  let box = el;
  while (box && box !== document.documentElement && box !== document.body) {
    const flow = getComputedStyle(box).overflowY;
    if (box.scrollHeight > box.clientHeight + 1 && (flow === 'auto' || flow === 'scroll')) break;
    box = box.parentElement;
  }
  const inner = box && box !== document.documentElement && box !== document.body ? box : null;
  if (edge) (inner || window).scrollTo(0, edge === 'top' ? 0 : (inner || document.documentElement).scrollHeight);
  const page = [Math.round(window.scrollY), document.documentElement.scrollHeight, window.innerHeight];
  return inner ? [...page, Math.round(inner.scrollTop), inner.scrollHeight, inner.clientHeight] : page;
};

// host: o que o processo da abertura empresta. page(), pages(), home(), activate(page), newTab(), dialogs,
// emit(evento, dados), downloadsDir() e filesLimit().
function createOperator(host) {
  const witnesses = new Set(); // comandos em andamento, que querem saber o que aconteceu enquanto rodavam
  const downloads = [];
  let downloadSeq = 0;
  let guard = null;
  let asked = null; // último pedido de arquivo do site
  let expecting = null; // comando que acabou de clicar e espera o pedido de arquivo

  const current = () => {
    const page = host.page();
    if (!page || page.isClosed()) throw refuse('no_page');
    return page;
  };
  const quick = (promise, ms = 1500, fallback = '') => Promise.race([promise.catch(() => fallback), sleep(ms).then(() => fallback)]);
  // Uma aba com um PDF não tem texto para ler. Quem opera precisa saber por que veio vazia: o caminho é guardar o arquivo.
  const noText = async (page, text) => (!text.trim() && (await quick(page.evaluate(() => document.contentType === 'application/pdf'), 1500, false)) ? { pdf: true } : {});

  function dialog() {
    const last = [...host.dialogs].at(-1);
    if (!last) return null;
    const [id, shown] = last;
    return { id, kind: shown.type(), message: shown.message().slice(0, 2000), value: shown.defaultValue() };
  }

  // Aviso do site, aba nova, download ou pedido de arquivo: quem está no meio de um comando fica sabendo.
  function saw(entry) {
    for (const witness of witnesses) {
      witness.seen.push(entry);
      if (entry.dialog !== undefined) witness.interrupt();
      if (entry.download !== undefined && witness.arrive) witness.arrive();
    }
  }

  async function where() {
    const page = host.page();
    if (!page || page.isClosed()) return { url: '', title: '', tabs: host.pages().length };
    // Com um aviso aberto a página não responde: o título fica para depois.
    return { url: page.url(), title: host.dialogs.size ? '' : await quick(page.title()), tabs: host.pages().length };
  }

  // Uma ação pode levar a outra página. Antes de responder, espera a carga que começou durante a ação.
  function navigation(page, witness) {
    let request = null;
    let arrive;
    const arrived = new Promise((resolve) => (arrive = resolve));
    const mine = (r) => {
      try {
        return r.isNavigationRequest() && r.frame() === page.mainFrame();
      } catch {
        return false;
      }
    };
    const onRequest = (r) => {
      if (!request && mine(r)) request = r;
    };
    const onFailed = (r) => r === request && arrive();
    // Só conta a chegada depois do pedido: uma troca de endereço dentro da página não é carga nova.
    const onNavigated = (frame) => request && frame === page.mainFrame() && arrive();
    page.on('request', onRequest);
    page.on('requestfailed', onFailed);
    page.on('framenavigated', onNavigated);
    // O clique virou download: não há página nova para esperar.
    witness.arrive = arrive;
    return {
      async settle() {
        await sleep(250);
        if (request && !page.isClosed()) {
          await Promise.race([arrived, sleep(10000)]);
          if (!page.isClosed()) await page.waitForLoadState('domcontentloaded', { timeout: 10000 }).catch(() => {});
          await sleep(150);
        }
        // A ação abriu outra aba, que passou a ser a da frente: a resposta fala dela.
        const front = host.page();
        if (front && front !== page && !front.isClosed()) await front.waitForLoadState('domcontentloaded', { timeout: 10000 }).catch(() => {});
      },
      stop() {
        page.off('request', onRequest);
        page.off('requestfailed', onFailed);
        page.off('framenavigated', onNavigated);
      },
    };
  }

  // Roda um comando. Um aviso do site (alert, confirm) trava a página: o comando para e conta que o aviso apareceu.
  async function run(work, { settle = true, typed } = {}) {
    const page = current();
    const open = dialog();
    if (open) throw refuse('dialog_open', 'the site is showing a dialog: answer it first', { dialog: open });
    let interrupt;
    const stopped = new Promise((resolve) => (interrupt = () => resolve(INTERRUPTED)));
    const witness = { seen: [], interrupt, arrive: null };
    witnesses.add(witness);
    const moving = settle ? navigation(page, witness) : null;
    try {
      const doing = Promise.resolve().then(() => work(page));
      // Se o aviso chegar antes, a ação fica pendente até alguém respondê-lo.
      doing.catch(() => {});
      let result = await Promise.race([doing, stopped]);
      if (result !== INTERRUPTED && moving) result = (await Promise.race([moving.settle(), stopped])) === INTERRUPTED ? INTERRUPTED : result;
      const state = await where();
      if (result === INTERRUPTED) return { interrupted: true, dialog: dialog(), ...state, happened: witness.seen };
      return { ...result, ...state, ...(witness.seen.length ? { happened: witness.seen } : {}) };
    } catch (error) {
      throw failure(error, typed);
    } finally {
      if (moving) moving.stop();
      witnesses.delete(witness);
    }
  }

  async function locate(ref) {
    const text = String(ref ?? '');
    if (!/^(f\d+)?e\d+$/.test(text)) throw refuse('bad_ref', 'a reference looks like e12 or f1e3 and comes from the snapshot');
    const locator = current().getByRef(text);
    const count = await locator.count().catch(() => 0);
    if (!count) throw refuse('ref_not_found', stale(text));
    return locator;
  }

  // ---- Downloads e arquivos pedidos pelo site ----

  function watch() {
    if (guard) return;
    guard = setInterval(() => {
      const running = downloads.filter((entry) => entry.state === 'running');
      if (!running.length) {
        clearInterval(guard);
        guard = null;
        return;
      }
      const dir = host.downloadsDir();
      let total = 0;
      let free = Infinity;
      try {
        for (const name of fs.readdirSync(dir)) total += fs.statSync(path.join(dir, name)).size;
        const disk = fs.statfsSync(dir);
        free = disk.bavail * disk.bsize;
      } catch {}
      if (total > host.filesLimit() || free < RESERVE) for (const entry of running) entry.cancel('too_large');
    }, 1000);
    guard.unref();
  }

  function downloaded(download) {
    const entry = { id: ++downloadSeq, name: fileName(download.suggestedFilename()), state: 'running', size: 0, path: null };
    const tell = () => host.emit('download', { id: entry.id, name: entry.name, state: entry.state, size: entry.size, path: entry.path });
    entry.cancel = (why) => {
      if (entry.state !== 'running') return;
      entry.state = why;
      download.cancel().catch(() => {});
      tell();
    };
    // Apagado a pedido: sai da lista e do disco. O que ainda estava baixando para, e o que sobrar dele vai junto.
    entry.erase = async () => {
      const running = entry.state === 'running';
      entry.state = 'erased';
      downloads.splice(downloads.indexOf(entry), 1);
      if (running) await download.cancel().catch(() => {});
      const file = entry.path || (await quick(download.path(), 5000, null));
      if (file) await fs.promises.rm(file, { force: true });
    };
    downloads.push(entry);
    tell();
    saw({ download: entry.id, name: entry.name });
    download.path().then(
      (file) => {
        if (entry.state !== 'running') return;
        entry.path = file;
        try {
          entry.size = fs.statSync(file).size;
        } catch {}
        entry.state = 'done';
        tell();
      },
      () => entry.state === 'running' && ((entry.state = 'failed'), tell()),
    );
    watch();
  }

  const setAsked = (value) => {
    if (!!asked !== !!value) host.emit('asked', { on: !!value });
    asked = value;
  };

  function fileAsked(chooser, page) {
    if (expecting) {
      const take = expecting;
      expecting = null;
      return take(chooser);
    }
    setAsked({ chooser, page });
    host.emit('note', { code: 'file_asked' });
    saw({ file: true });
  }

  // A página mudou de endereço: o pedido de arquivo que ela tinha feito não vale mais.
  function navigated(page) {
    if (asked && asked.page === page) setAsked(null);
  }

  // A leitura do Playwright traz o que está escrito em cada campo, sem separar os de senha. Quem diz que um campo é de senha
  // é ele mesmo, pela referência: comparar só os textos falharia enquanto alguém digita.
  async function conceal(page, lines) {
    const written = (await Promise.all(page.frames().slice(0, 40).map((frame) => quick(frame.evaluate(PASSWORDS), 1500, [])))).flat();
    if (!written.length) return lines;
    const refs = lines.map((line) => part(line).ref).filter(Boolean).slice(0, 80);
    const masks = (ref) => page.getByRef(ref).evaluate((el) => el.type === 'password', undefined, { timeout: 1500 });
    const masked = await Promise.all(refs.map((ref) => quick(masks(ref), 2000, true)));
    return veil(lines, new Set(refs.filter((ref, at) => masked[at])), written);
  }

  // ---- Comandos ----

  const commands = {
    // Apaga arquivos que o site baixou nesta abertura, pelos números.
    async discard({ ids } = {}) {
      const wanted = new Set((Array.isArray(ids) ? ids : []).map(Number));
      const found = downloads.filter((entry) => wanted.has(entry.id));
      await Promise.all(found.map((entry) => entry.erase()));
      return { erased: found.map((entry) => entry.id) };
    },

    snapshot: ({ ref, depth, find, max } = {}) =>
      run(
        async (page) => {
          if (ref !== undefined && !/^(f\d+)?e\d+$/.test(String(ref))) throw refuse('bad_ref');
          // A leitura é sempre da página inteira: uma leitura parcial invalidaria as referências do resto.
          let lines = legible(await conceal(page, (await page.ariaSnapshot({ mode: 'ai', timeout: 25000 })).split('\n')));
          if (ref !== undefined) lines = branch(lines, String(ref));
          if (depth !== undefined) lines = shallow(lines, whole(depth, 1, 500, 500));
          if (find !== undefined && String(find).trim()) lines = matching(lines, String(find));
          const cut = clip(lines, whole(max, 200, 2000000, 40000));
          return { snapshot: cut.text, lines: lines.length, shown: cut.shown, truncated: cut.truncated, ...(await noText(page, cut.text)) };
        },
        { settle: false },
      ),

    read: ({ ref, max } = {}) =>
      run(
        async (page) => {
          let text;
          if (ref !== undefined) text = await (await locate(ref)).innerText({ timeout: 8000 });
          else {
            const parts = [];
            for (const frame of page.frames().slice(0, 12)) {
              const body = await frame.locator('body').innerText({ timeout: 8000 }).catch(() => '');
              if (body.trim()) parts.push(frame === page.mainFrame() ? body : `[frame ${frame.url()}]\n${body}`);
            }
            text = parts.join('\n\n');
          }
          text = wording(text);
          const limit = whole(max, 200, 2000000, 40000);
          return { text: text.slice(0, limit), length: text.length, truncated: text.length > limit, ...(await noText(page, text)) };
        },
        { settle: false },
      ),

    click: ({ ref, button, double, modifiers } = {}) =>
      run(async () => {
        const keys = (Array.isArray(modifiers) ? modifiers : []).filter((key) => MODIFIERS.has(key)).map((key) => (key === 'Control' ? 'ControlOrMeta' : key));
        await (await locate(ref)).click({
          button: ['left', 'right', 'middle'].includes(button) ? button : 'left',
          clickCount: double ? 2 : 1,
          modifiers: keys,
          timeout: 8000,
        });
        return {};
      }),

    fill({ ref, text, enter, slowly } = {}) {
      const value = String(text ?? '');
      return run(
        async () => {
          if (value.length > (slowly ? 2000 : 100000)) throw refuse('too_large', 'the text is too long for this command');
          const locator = await locate(ref);
          if (await isDrawn(locator)) await reach(locator);
          if (slowly) {
            // Tecla por tecla, para os sites que só reagem ao teclado.
            await locator.fill('', { timeout: 8000 });
            await locator.pressSequentially(value, { delay: 20, timeout: 10000 + value.length * 40 });
          } else await locator.fill(value, { timeout: 8000 });
          if (enter) await locator.press('Enter', { timeout: 5000 });
          return {};
        },
        // O que foi digitado não volta em mensagem de erro.
        { typed: value },
      );
    },

    select: ({ ref, values } = {}) =>
      run(async () => {
        const wanted = (Array.isArray(values) ? values : [values]).filter((value) => value !== undefined && value !== null).map(String);
        if (!wanted.length) throw refuse('option_required');
        return { selected: await (await locate(ref)).selectOption(wanted, { timeout: 8000 }) };
      }),

    press: ({ key, ref } = {}) =>
      run(async (page) => {
        const name = portable(String(key ?? ''));
        if (!name || name.length > 60) throw refuse('bad_key', 'name a key, like Enter, Escape, ArrowDown or Control+A');
        if (ref !== undefined) await (await locate(ref)).press(name, { timeout: 8000 });
        else await page.keyboard.press(name);
        return {};
      }),

    scroll: ({ ref, by, to } = {}) =>
      run(
        async (page) => {
          const amount = whole(by, -20000, 20000, 0);
          const end = to === 'top' || to === 'bottom' ? to : null;
          if (to !== undefined && !end) throw refuse('unknown_action', 'scroll to top or to bottom');
          const locator = ref !== undefined ? await locate(ref) : null;
          if (!locator && !amount && !end) throw refuse('unknown_action', 'say how far to scroll, to which end, or to which element');
          // Sem referência, o alvo é a página. Com ela, a lista em que o elemento está.
          const target = locator || page.locator('html');
          if (locator && !amount && !end) await locator.scrollIntoViewIfNeeded({ timeout: 8000 });
          else if (!end) {
            // A roda age sobre o que está embaixo do ponteiro, como a lista de conversas de um site de mensagens.
            if (locator) await locator.hover({ timeout: 8000 });
            else {
              const size = page.viewportSize() || { width: 1366, height: 768 };
              await page.mouse.move(size.width / 2, size.height / 2);
            }
            await page.mouse.wheel(0, amount);
          }
          // O navegador rola aos poucos: a resposta sai quando a tela para.
          let now = await target.evaluate(SCROLL, end);
          for (let turn = 0; turn < 12; turn++) {
            await sleep(120);
            const next = await target.evaluate(SCROLL, null);
            const still = next.join() === now.join();
            now = next;
            if (still) break;
          }
          const [y, height, view, top, tall, seen] = now;
          return { scroll: { y, height, view, ...(top === undefined ? {} : { inner: { y: top, height: tall, view: seen } }) } };
        },
        { settle: false },
      ),

    goto: ({ url, action } = {}) =>
      run(async (page) => {
        const options = { waitUntil: 'domcontentloaded', timeout: 30000 };
        if (action !== undefined && !['back', 'forward', 'reload', 'home'].includes(action)) throw refuse('unknown_action');
        const target = action === undefined ? address(url) : action === 'home' ? host.home() : null;
        const go = () => (target ? page.goto(target, options) : action === 'back' ? page.goBack(options) : action === 'forward' ? page.goForward(options) : page.reload(options));
        try {
          await go();
        } catch (error) {
          const text = String((error && error.message) || error);
          if (/net::ERR_/.test(text)) {
            // O Chromium ainda vai pôr a página de erro na tela: o próximo comando espera por ela.
            await sleep(400);
            throw error;
          }
          // A página de erro de uma carga anterior chegou no meio desta: vale tentar de novo, uma vez.
          if (!/interrupted by another navigation to "chrome-error:/.test(text)) throw error;
          await sleep(400);
          await go();
        }
        return {};
      }),

    eval: ({ code, ref } = {}) =>
      run(async (page) => {
        const source = String(code ?? '');
        if (!source.trim()) throw refuse('code_required');
        // O texto pode ser uma expressão ou uma função. Com referência, a função recebe o elemento.
        const doing =
          ref !== undefined
            ? (await locate(ref)).evaluate(
                (el, text) => {
                  const value = (0, eval)(text);
                  return typeof value === 'function' ? value(el) : value;
                },
                source,
                { timeout: 20000 },
              )
            : page.evaluate((text) => {
                const value = (0, eval)(text);
                return typeof value === 'function' ? value() : value;
              }, source);
        doing.catch(() => {});
        let value;
        try {
          value = await Promise.race([doing, sleep(20000).then(() => Promise.reject(refuse('timeout', 'the code did not finish in 20 s')))]);
        } catch (error) {
          if (error.code === 'timeout') throw error;
          const found = failure(error);
          throw found.code === 'action_failed' ? refuse('eval_failed', found.message) : found;
        }
        const result = value === undefined ? null : value;
        if (JSON.stringify(result).length > 500000) throw refuse('too_large', 'the result is too large: return less');
        return { result };
      }),

    screenshot: ({ ref, full } = {}) =>
      run(
        async (page) => {
          if (ref !== undefined) return { data: await (await locate(ref)).screenshot({ type: 'png', timeout: 15000 }) };
          if (!full) return { data: await page.screenshot({ type: 'png', timeout: 15000 }) };
          // Página muito alta vira uma imagem que ninguém consegue abrir: corta em 12 mil pontos.
          const [width, height] = await page.evaluate(() => [document.documentElement.clientWidth, document.documentElement.scrollHeight]);
          const cut = height > 12000;
          const data = await page.screenshot({
            type: 'png',
            fullPage: true,
            timeout: 25000,
            ...(cut ? { clip: { x: 0, y: 0, width, height: 12000 } } : {}),
          });
          return { data, ...(cut ? { truncated: true } : {}) };
        },
        { settle: false },
      ),

    upload: ({ ref, files, cancel } = {}) =>
      run(async () => {
        if (cancel) {
          // A pessoa desistiu: o site recebe uma escolha vazia e para de esperar.
          if (asked && !asked.page.isClosed()) await asked.chooser.setFiles([], { timeout: 8000 }).catch(() => {});
          setAsked(null);
          return { files: 0 };
        }
        const list = (Array.isArray(files) ? files : []).map(String);
        if (!list.length) throw refuse('file_required');
        if (ref === undefined) {
          if (!asked || asked.page.isClosed()) {
            setAsked(null);
            throw refuse('no_file_request', 'the site did not ask for a file: give the reference of the field or of the button that asks for it');
          }
          const { chooser } = asked;
          setAsked(null);
          await chooser.setFiles(list, { timeout: 20000 });
          return { files: list.length };
        }
        const locator = await locate(ref);
        const direct = await locator.evaluate((el) => el instanceof HTMLInputElement && el.type === 'file').catch(() => false);
        if (direct) {
          await locator.setInputFiles(list, { timeout: 20000 });
          // O pedido que esperava nesta página foi atendido por aqui.
          if (asked && asked.page === current()) setAsked(null);
        } else {
          // Botão que abre a escolha de arquivo: clica e entrega o arquivo ao pedido que aparecer.
          const coming = new Promise((resolve) => (expecting = resolve));
          try {
            await locator.click({ timeout: 8000 });
            const chooser = await Promise.race([coming, sleep(6000).then(() => null)]);
            if (!chooser) throw refuse('no_file_request', 'the element did not ask for a file');
            await chooser.setFiles(list, { timeout: 20000 });
          } finally {
            expecting = null;
          }
        }
        return { files: list.length };
      }),

    async tabs({ select, close, open } = {}) {
      const pages = host.pages();
      const pick = (value) => {
        const page = pages[whole(value, 0, 1000, -1)];
        if (!page) throw refuse('no_tab');
        return page;
      };
      try {
        if (open !== undefined) {
          const url = address(open);
          const page = await host.newTab();
          await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
        } else if (close !== undefined) await pick(close).close({ runBeforeUnload: false });
        else if (select !== undefined) await host.activate(pick(select));
      } catch (error) {
        throw failure(error);
      }
      if (open !== undefined || close !== undefined || select !== undefined) await sleep(250);
      const list = [];
      for (const [index, page] of host.pages().entries()) {
        list.push({ index, title: (await quick(page.title())).slice(0, 120), url: page.url(), active: page === host.page() });
      }
      return { tabs: list };
    },
  };

  return { commands, saw, downloaded, fileAsked, navigated };
}

module.exports = { createOperator, failure, fileName, branch, shallow, matching, clip, veil, legible, wording };
