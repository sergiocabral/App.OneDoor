'use strict';
// O que o Chromium mostra em janelas dele, fora da página: a lista de opções de um campo, a impressão, "abrir aplicativo",
// a chave de acesso, o aviso de campo obrigatório. A tela compartilhada leva só a página, então ninguém vê essas janelas,
// e algumas travam o sistema até alguém responder. Aqui cada uma passa a acontecer dentro da página, vira arquivo ou recado.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { fileName } = require('./operate');

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const brief = (error) => String((error && error.message) || error).split('\n')[0].slice(0, 300);

// Endereços que o próprio navegador abre. Qualquer outro começo (whatsapp:, mailto:, tel:) é de um aplicativo do aparelho.
const WEB = ['http', 'https', 'about', 'blob', 'data', 'javascript', 'chrome-extension'];
// Recursos que só funcionam em uma janela do navegador. Sem eles, o site usa o caminho comum: a senha no lugar da chave de
// acesso, o campo de arquivo no lugar do seletor, a página de login no lugar do aviso do Google.
const FEATURES = [
  ...['WebAuth', 'FedCm', 'FileSystemAccessLocal', 'GetDisplayMedia', 'DocumentPictureInPictureAPI'],
  // A escolha de um aparelho ligado à máquina, ou de uma cor da tela dela.
  ...['WebUSB', 'Serial', 'WebHID', 'EyeDropperAPI'],
];
// O idioma das partes que o Chromium desenha na página: a ordem de uma data (dia, mês, ano) e o aviso de campo obrigatório.
// O do Linux vem do ambiente, e o do Windows, da linha de comando. No Mac, é o idioma do próprio Mac.
const ENV = { LANGUAGE: 'pt_BR' };
const ARGS = ['--lang=pt-BR'];
const PREFERENCES = {
  // A janela de impressão travaria a página para sempre. Quem imprime é este arquivo, em PDF.
  printing: { enabled: false },
  // A pergunta "abrir o aplicativo?" também. Vale para o que escapa do aviso dentro da página, como um quadro.
  policy: { url_blocklist: ['*'], url_allowlist: WEB.map((scheme) => (/^https?$/.test(scheme) ? `${scheme}://*` : `${scheme}:*`)) },
  // "Salvar a senha?" e as sugestões do que já foi digitado aparecem em janelas que ninguém vê, e o Chromium ainda anota o
  // usuário digitado. Quem guarda usuário e senha é a One Door, e só quando alguém pede.
  credentials_enable_service: false,
  autofill: { profile_enabled: false, credit_card_enabled: false },
  // A cada login o Chromium perguntaria ao Google se aquela senha já vazou. Se vazou, ele pede para trocá-la em uma janela
  // que trava a aba: a página aparece, e nenhum clique funciona.
  profile: { password_manager_leak_detection: false },
};
// Tamanho da cópia que uma página manda para imprimir, e quantas impressões esperam a vez.
const COPY_LIMIT = 30e6;
const WAITING_LIMIT = 5;

const plainObject = (value) => !!value && typeof value === 'object' && !Array.isArray(value);
function merge(into, from) {
  for (const [key, value] of Object.entries(from)) {
    into[key] = plainObject(value) ? merge(plainObject(into[key]) ? into[key] : {}, value) : value;
  }
  return into;
}

// Preferências que o Chromium só lê do perfil. Escritas antes de ele subir, sem mexer nas outras.
function prepare(profile) {
  const file = path.join(profile, 'Default', 'Preferences');
  let saved = {};
  try {
    saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {}
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  fs.writeFileSync(file + '.tmp', JSON.stringify(merge(plainObject(saved) ? saved : {}, PREFERENCES)), { mode: 0o600 });
  fs.renameSync(file + '.tmp', file);
}

// ---- Dentro da página ----
// As funções abaixo viajam como texto e rodam na página: não enxergam nada deste arquivo.

// Mundo isolado: o site não vê estas variáveis, e o que ele mudou nas funções da página não chega aqui.
function INSIDE(bind, web, also) {
  const send = globalThis[bind];
  delete globalThis[bind];
  if (typeof send !== 'function') return;
  const tell = (data) => send(JSON.stringify(data));
  // O leitor de PDF do Chromium é uma página dele. Imprimir ali, pela impressora ou pelo Ctrl+P, é guardar o arquivo.
  if (location.protocol === 'chrome-extension:') {
    const onPrint = (event) => {
      const asked = event.type === 'click' ? event.composedPath().some((el) => el.id === 'print') : event.code === 'KeyP' && (event.ctrlKey || event.metaKey);
      if (!asked) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      tell({ kind: 'viewer' });
    };
    addEventListener('click', onPrint, true);
    addEventListener('keydown', onPrint, true);
    return;
  }
  const MARK = 'data-onedoor-list';

  // Lista de opções: na hora em que vai abrir, o campo passa a usar a lista que o Chromium desenha na própria página.
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(`select[${MARK}], select[${MARK}]::picker(select) { appearance: base-select !important; }
    select[${MARK}="bare"]::picker-icon { display: none !important; }
    input::-webkit-calendar-picker-indicator { display: none !important; }`);
  const dress = (root) => {
    if (root.adoptedStyleSheets && !root.adoptedStyleSheets.includes(sheet)) root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
  };
  const opens = (event) =>
    event.type === 'mousedown' ? event.button === 0 : [' ', 'Enter', 'F4'].includes(event.key) || (event.altKey && /^Arrow(Up|Down)$/.test(event.key));
  const onOpen = (event) => {
    const el = event.composedPath()[0];
    const list = el && el.closest ? el.closest('select') : null;
    if (!list || list.multiple || list.size > 1 || list.disabled || !opens(event) || list.hasAttribute(MARK)) return;
    dress(list.getRootNode());
    // Um campo com a seta desenhada pelo site ficaria com duas enquanto a lista está aberta.
    list.setAttribute(MARK, getComputedStyle(list).appearance === 'none' ? 'bare' : '');
    const timer = setInterval(() => {
      if (list.isConnected && list.matches(':open')) return;
      clearInterval(timer);
      list.removeAttribute(MARK);
    }, 250);
  };

  // Com a lista aberta, digitar procura a opção, com ou sem acento. A procura do navegador não serve: o primeiro espaço
  // já escolheria, e "São Pedro" pararia em "São".
  const plain = (text) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trimStart();
  let sought = '';
  let soughtAt = 0;
  const onSeek = (event) => {
    // Escolher, fechar ou andar pela lista encerra a procura: a próxima começa do zero.
    if (event.type === 'mousedown' || /^(Enter|Escape|Tab|Arrow|Home|End|Page)/.test(event.key)) sought = '';
    if (event.type === 'mousedown' || event.key.length !== 1 || event.ctrlKey || event.altKey || event.metaKey) return;
    const el = event.composedPath()[0];
    const list = el && el.closest ? el.closest(`select[${MARK}]`) : null;
    if (!list || !list.matches(':open')) return;
    if (performance.now() - soughtAt > 1500) sought = '';
    // Um espaço sozinho continua escolhendo a opção em que a pessoa está.
    if (event.key === ' ' && !sought) return;
    event.preventDefault();
    sought += plain(event.key) || ' ';
    soughtAt = performance.now();
    const options = [...list.options].filter((option) => !option.disabled);
    const from = (start) => options.find((option, at) => at > start && plain(option.text).startsWith(sought[0]));
    const found =
      options.find((option) => plain(option.text).startsWith(sought)) ||
      // A mesma letra de novo passa para a próxima opção que começa com ela.
      (new Set(sought).size === 1 && (from(options.indexOf(el)) || from(-1)));
    if (found) found.focus();
  };

  // Endereço de aplicativo: a navegação não acontece e a pessoa fica sabendo.
  const app = (url) => {
    const scheme = (/^([a-z][a-z0-9+.-]*):/i.exec(url) || [])[1];
    return scheme && !web.includes(scheme.toLowerCase()) ? scheme.toLowerCase() : null;
  };
  const onNavigate = (event) => {
    const scheme = app(event.destination.url);
    if (!scheme || !event.cancelable) return;
    event.preventDefault();
    tell({ kind: 'app', scheme });
  };
  // Um link que abriria em outra aba não passa por ali.
  const onLink = (event) => {
    const link = event.composedPath().find((el) => el.localName === 'a' && el.href);
    const scheme = link && !event.defaultPrevented && link.target && link.target !== '_self' ? app(link.href) : null;
    if (!scheme) return;
    event.preventDefault();
    tell({ kind: 'app', scheme });
  };

  // Campo obrigatório ou preenchido errado: o balão com o motivo não aparece na tela. Só conta o que veio de um clique ou de
  // um Enter: há sites que conferem o campo a cada letra, sem mostrar balão nenhum.
  let acted = -Infinity;
  const onAct = (event) => {
    if (event.isTrusted && (event.type !== 'keydown' || event.key === 'Enter')) acted = performance.now();
  };
  const onInvalid = (event) => {
    const el = event.composedPath()[0];
    if (performance.now() - acted > 1000) return;
    setTimeout(() => {
      // O navegador põe o foco no primeiro campo com problema, e o balão fala dele.
      if (event.defaultPrevented || el.getRootNode().activeElement !== el) return;
      const label = (el.labels && el.labels[0] && el.labels[0].innerText) || el.getAttribute('aria-label') || el.placeholder || '';
      acted = -Infinity;
      tell({ kind: 'field', label: label.replace(/\s+/g, ' ').trim().slice(0, 60), message: el.validationMessage.slice(0, 200) });
    });
  };

  // Quem mais quer ouvir esta página, pelo mesmo canal.
  const more = also && also(tell);
  const listen = () => {
    dress(document);
    if (more) more();
    for (const type of ['mousedown', 'keydown']) {
      addEventListener(type, onOpen, true);
      addEventListener(type, onSeek, true);
      addEventListener(type, onAct, true);
    }
    addEventListener('click', onAct, true);
    addEventListener('click', onLink);
    addEventListener('invalid', onInvalid, true);
    navigation.addEventListener('navigate', onNavigate);
  };
  listen();
  // Um documento reescrito pelo site (document.write) perde todos os ouvintes. A raiz nova avisa que é hora de pô-los de volta.
  new MutationObserver(listen).observe(document, { childList: true });
}

// O documento como ele está agora, em texto e sem programas, com o que foi digitado e desenhado nele. A senha fica de fora.
// Serve para imprimir em outra aba o que já mudou nesta.
function COPY(doc) {
  const rules = (sheet) => {
    try {
      return Array.prototype.map.call(sheet.cssRules, (rule) => rule.cssText).join('\n');
    } catch {
      return '';
    }
  };
  // Um desenho (canvas) ou uma imagem que só existe na memória desta página não iria na cópia.
  const picture = (el) => {
    if (el.localName === 'canvas') return el.toDataURL();
    const canvas = doc.createElement('canvas');
    canvas.width = el.naturalWidth;
    canvas.height = el.naturalHeight;
    canvas.getContext('2d').drawImage(el, 0, 0);
    return canvas.toDataURL();
  };
  const styled = (text) => {
    const style = doc.createElement('style');
    style.textContent = text;
    return style;
  };
  const twin = (root) => {
    const made = root.cloneNode(true);
    if (root.nodeType !== 1) return made;
    const from = [root, ...root.querySelectorAll('*')];
    const to = [made, ...made.querySelectorAll('*')];
    from.forEach((el, at) => {
      const other = to[at];
      const tag = el.localName;
      if (tag === 'script' || tag === 'noscript' || (tag === 'meta' && el.httpEquiv && !/^content-type$/i.test(el.httpEquiv))) other.remove();
      else if (tag === 'input') {
        if (el.type === 'checkbox' || el.type === 'radio') other.toggleAttribute('checked', el.checked);
        else if (el.type === 'password') other.removeAttribute('value');
        else if (el.type !== 'file') other.setAttribute('value', el.value);
      } else if (tag === 'textarea') other.textContent = el.value;
      else if (tag === 'option') other.toggleAttribute('selected', el.selected);
      else if (tag === 'iframe') other.removeAttribute('loading');
      else if (tag === 'style' && el.sheet && !el.textContent.trim()) other.textContent = rules(el.sheet);
      else if (tag === 'canvas' || tag === 'img') {
        try {
          if (tag === 'img') {
            other.removeAttribute('loading');
            if (el.src.startsWith('blob:')) other.src = picture(el);
          } else {
            const image = doc.createElement('img');
            for (const { name, value } of el.attributes) image.setAttribute(name, value);
            image.src = picture(el);
            other.replaceWith(image);
          }
        } catch {}
      }
      if (el.shadowRoot && tag !== 'canvas') {
        const shadow = doc.createElement('template');
        shadow.setAttribute('shadowrootmode', 'open');
        for (const child of el.shadowRoot.childNodes) shadow.content.append(twin(child));
        for (const sheet of el.shadowRoot.adoptedStyleSheets) shadow.content.append(styled(rules(sheet)));
        other.prepend(shadow);
      }
    });
    return made;
  };
  const page = twin(doc.documentElement);
  for (const sheet of doc.adoptedStyleSheets) page.append(styled(rules(sheet)));
  return (doc.doctype ? new XMLSerializer().serializeToString(doc.doctype) : '') + page.outerHTML;
}

// Um PDF aberto no navegador já é o arquivo: em vez de imprimir, baixa. Devolve falso se o documento não é um PDF.
function KEEP(doc) {
  if (doc.contentType !== 'application/pdf') return false;
  const link = doc.createElement('a');
  link.href = doc.location.href;
  link.download = '';
  doc.documentElement.append(link);
  link.click();
  link.remove();
  return true;
}

// Mundo do site: só o que precisa ser trocado na própria página, que é o window.print e o window.open.
function OUTSIDE(bind, web, copy, keep, limit) {
  const send = globalThis[bind];
  delete globalThis[bind];
  if (typeof send !== 'function' || location.protocol === 'chrome-extension:') return;
  const tell = (data) => send(JSON.stringify(data));
  const mine = new WeakSet();
  // O pagamento do navegador abre uma janela que trava a aba, e não há opção de abertura que o desligue. Sem ele, o site usa
  // o próprio formulário.
  delete globalThis.PaymentRequest;

  function print(win) {
    const doc = win.document;
    if (keep(doc)) return;
    win.dispatchEvent(new win.Event('beforeprint'));
    let html = '';
    let { title } = doc;
    try {
      html = copy(doc);
      title = title || document.title || top.document.title;
    } catch {}
    tell({ kind: 'print', whole: win === window && window === top, title, base: doc.baseURI, html: html.length > limit ? '' : html });
    win.dispatchEvent(new win.Event('afterprint'));
  }
  // A janela que o site acabou de abrir ainda não tem este programa, e ele pode mandar imprimi-la na mesma hora.
  function dress(win) {
    if (mine.has(win.print)) return;
    win.print = new Proxy(win.print, { apply: () => print(win) });
    mine.add(win.print);
  }
  dress(window);
  window.open = new Proxy(window.open, {
    apply(target, self, args) {
      const scheme = (/^\s*([a-z][a-z0-9+.-]*):/i.exec(String(args[0] ?? '')) || [])[1];
      if (scheme && !web.includes(scheme.toLowerCase())) {
        tell({ kind: 'app', scheme: scheme.toLowerCase() });
        return null;
      }
      const opened = Reflect.apply(target, self, args);
      try {
        if (opened) dress(opened);
      } catch {}
      return opened;
    },
  });

  // Ctrl+P, se o site não tiver uso próprio para ele.
  const onKey = (event) => {
    if (!event.isTrusted || event.code !== 'KeyP' || !(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
    setTimeout(() => event.defaultPrevented || window.print());
  };
  // O site já recebeu estes dois avisos no window.print daqui. Os do navegador, na hora do PDF, seriam repetidos.
  const once = (event) => event.isTrusted && event.stopImmediatePropagation();
  const listen = () => {
    addEventListener('keydown', onKey, true);
    addEventListener('beforeprint', once, true);
    addEventListener('afterprint', once, true);
  };
  listen();
  new MutationObserver(listen).observe(document, { childList: true });
}

// ---- Fora da página ----

// host: o que o processo da abertura empresta. context(), hidden() (uma aba que não aparece), identity() (como o navegador
// se apresenta), downloadsDir(), emit(evento,
// dados), saw(o que aconteceu), downloaded(arquivo) e, se alguém mais ouve as páginas, also (a função que roda nelas, em
// texto) e heard(o que ela contou).
function createNative(host) {
  // O nome muda a cada abertura e some da página antes de o site rodar.
  const bind = '_' + crypto.randomBytes(9).toString('hex');
  const sessions = new Map(); // aba ou quadro de outro site → canal com ele
  const ready = new WeakMap(); // aba → quando o canal dela ficou pronto
  const sources = [
    { worldName: 'onedoor', source: `(${INSIDE})(${JSON.stringify(bind)}, ${JSON.stringify(WEB)}, ${host.also || null})` },
    { source: `(${OUTSIDE})(${JSON.stringify(bind)}, ${JSON.stringify(WEB)}, ${COPY}, ${KEEP}, ${COPY_LIMIT})` },
  ];
  let line = Promise.resolve();
  let waiting = 0;
  let count = 0;
  let last = { html: null, at: 0 };

  async function join(target, page) {
    const cdp = await host.context().newCDPSession(target);
    sessions.set(target, cdp);
    cdp.on('Runtime.bindingCalled', (event) => event.name === bind && heard(target, page, event.payload));
    // Sem o Runtime ligado, o canal não aparece na página.
    await cdp.send('Runtime.enable');
    await cdp.send('Runtime.addBinding', { name: bind });
    await cdp.send('Page.enable');
    const identity = host.identity && host.identity();
    if (identity) await cdp.send('Emulation.setUserAgentOverride', identity);
    for (const script of sources) await cdp.send('Page.addScriptToEvaluateOnNewDocument', { ...script, runImmediately: true });
    return cdp;
  }

  // Chamado para cada aba, assim que ela aparece.
  function attach(page) {
    const work = start(page);
    ready.set(page, work);
    return work;
  }

  async function start(page) {
    page.on('close', () => {
      for (const target of [...sessions.keys()]) if (target === page || (target.page && target.page() === page)) sessions.delete(target);
    });
    // Quadro de outro site roda em outro processo e precisa do próprio canal. O do mesmo site já está no canal da aba.
    page.on('framenavigated', async (frame) => {
      if (frame === page.mainFrame()) return;
      const known = sessions.get(frame);
      if (known && (await known.send('Runtime.enable').then(() => true, () => false))) return;
      sessions.delete(frame);
      await join(frame, page).catch(() => {});
    });
    try {
      const cdp = await join(page, page);
      // Um site que pede a chave de acesso mesmo sem o recurso abriria a janela dela. Assim o pedido só fica sem resposta.
      await cdp.send('WebAuthn.enable', { enableUI: false });
    } catch (error) {
      if (!page.isClosed()) console.error('native', brief(error));
    }
  }

  function heard(target, page, payload) {
    let data;
    try {
      data = JSON.parse(payload);
    } catch {
      return;
    }
    if (data.kind === 'app') {
      const scheme = String(data.scheme).slice(0, 40);
      host.emit('note', { code: 'app_link', detail: scheme });
      host.saw({ app: scheme });
    } else if (data.kind === 'field') {
      const text = [data.label, data.message].filter(Boolean).join(': ');
      host.emit('note', { code: 'field_invalid', detail: text });
      host.saw({ field: text });
    } else if (data.kind === 'viewer' || (data.kind === 'print' && inViewer(target))) {
      viewer(target).catch((error) => console.error('pdf', brief(error)));
    } else if (data.kind === 'print') print(page, data);
    else if (host.heard) host.heard(data);
  }

  // O papel, dentro do leitor de PDF, é um quadro do endereço do site.
  function inViewer(target) {
    const up = target.parentFrame && target.parentFrame();
    return !!up && up.url().startsWith('chrome-extension:');
  }

  // O pedido veio de dentro do leitor de PDF. O arquivo é o do quadro, ou da aba, em que ele está.
  async function viewer(frame) {
    for (let up = frame.parentFrame && frame.parentFrame(); up; up = up.parentFrame()) {
      if (await up.evaluate(`(${KEEP})(document)`).catch(() => false)) return;
    }
  }

  // A impressão vira um PDF na lista de arquivos da abertura.
  function print(page, data) {
    // Site que manda imprimir duas vezes a mesma coisa, ao carregar e de novo pela janela que abriu esta.
    const again = data.html && data.html === last.html && Date.now() - last.at < 5000;
    last = { html: data.html, at: Date.now() };
    if (again || waiting >= WAITING_LIMIT) return;
    waiting++;
    const title = String(data.title || '').replace(/[\\/:*?"<>|]+/g, '-').trim();
    const name = fileName((title || 'Impressão').slice(0, 140) + '.pdf');
    const file = path.join(host.downloadsDir(), `print-${++count}.pdf`);
    let cancelled = false;
    // Uma por vez: o Chromium recusa a segunda.
    const made = (line = line
      .catch(() => {})
      .then(() => {
        if (!cancelled) return save(page, data, file);
        throw new Error('cancelled');
      }));
    made.catch((error) => console.error('print', brief(error))).finally(() => waiting--);
    host.emit('note', { code: 'print_started', detail: name });
    host.downloaded({
      suggestedFilename: () => name,
      path: () => made.then(() => file),
      cancel: async () => {
        cancelled = true;
      },
    });
  }

  async function save(page, data, file) {
    // A própria página, se continua como estava quando mandou imprimir. Muitos sites deixam nela só o recibo, imprimem e põem
    // o resto de volta, ou fecham a janela em seguida: aí vale a cópia.
    const now = () => Promise.race([page.evaluate(`(${COPY})(document)`).catch(() => null), sleep(5000)]);
    if (data.whole && !page.isClosed() && (!data.html || (await now()) === data.html)) return paper(sessions.get(page), file);
    if (!data.html) throw new Error('nothing to print');
    const sheet = await host.hidden();
    try {
      const cdp = await host.context().newCDPSession(sheet);
      await cdp.send('Emulation.setScriptExecutionDisabled', { value: true });
      await cdp.send('Network.enable');
      await cdp.send('Network.setBypassServiceWorker', { bypass: true });
      const base = String(data.base || '').split('#')[0];
      if (/^https?:/.test(base)) {
        // A cópia abre no endereço de onde saiu: as imagens e os estilos do site carregam com o login dele.
        const mine = (request) => request.isNavigationRequest() && request.frame() === sheet.mainFrame();
        await sheet.route(
          (url) => url.href.split('#')[0] === base,
          (route) => (mine(route.request()) ? route.fulfill({ contentType: 'text/html; charset=utf-8', body: data.html }) : route.fallback()),
        );
        await sheet.goto(base, { waitUntil: 'load', timeout: 20000 }).catch(() => {});
      } else await sheet.setContent(data.html, { waitUntil: 'load', timeout: 20000 }).catch(() => {});
      await Promise.race([sheet.evaluate('document.fonts.ready.then(() => true)').catch(() => {}), sleep(5000)]);
      await paper(cdp, file);
    } finally {
      await sheet.close().catch(() => {});
    }
  }

  async function paper(cdp, file) {
    const making = cdp.send('Page.printToPDF', {
      printBackground: true,
      preferCSSPageSize: true,
      paperWidth: 8.27, // A4
      paperHeight: 11.69,
      transferMode: 'ReturnAsStream',
    });
    making.catch(() => {});
    const made = await Promise.race([making, sleep(60000).then(() => Promise.reject(new Error('the page did not answer')))]);
    const out = fs.openSync(file, 'w', 0o600);
    try {
      for (;;) {
        const part = await cdp.send('IO.read', { handle: made.stream, size: 1048576 });
        fs.writeSync(out, Buffer.from(part.data, part.base64Encoded ? 'base64' : 'utf8'));
        if (part.eof) break;
      }
    } finally {
      fs.closeSync(out);
      await cdp.send('IO.close', { handle: made.stream }).catch(() => {});
    }
  }

  return { attach, attached: (page) => ready.get(page), session: (page) => sessions.get(page) };
}

module.exports = { createNative, prepare, merge, ENV, ARGS, FEATURES, PREFERENCES };
