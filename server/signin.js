'use strict';
// Entrar sozinha: observa quais campos e botões servem para entrar em um site, sem guardar o que foi digitado, e repete
// esses passos com o usuário e a senha que alguém decidiu guardar. O código não conhece nenhum site.
const session = require('./session');
const { reach } = require('./drawn');

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const refuse = (code, message) => Object.assign(new Error(message || code), { code });
const plain = (text) =>
  String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

const EVENTS = 400; // acontecimentos lembrados de uma abertura
const SEEN = 6; // cliques de que se guarda a tela em que aconteceram
const VALUE = 500; // letras de um usuário ou de uma senha
const APPEAR = 15000; // espera por um campo que ainda não apareceu
const ANSWER = 30000; // espera pela resposta do site depois de enviar
const WHOLE = 120000; // a tentativa inteira

// ---- Dentro da página ----
// As funções abaixo viajam como texto e rodam na página: não enxergam nada deste arquivo.

// O que uma pessoa usaria para reconhecer um campo ou um botão: nome, rótulo, texto. Nunca o que está escrito no campo.
function LOOK() {
  const TEXT = /^(text|email|tel|number|password|url|date|)$/;
  const ACTS =
    'a[href], button, summary, input[type=submit], input[type=button], input[type=image], [role=button], [role=link], [role=tab], ' +
    '[role=option], [role=radio], [role=menuitem], [role=combobox], [role=checkbox], [role=switch], [onclick]';
  // Um endereço de e-mail na página é de alguém, e não ajuda a achar o campo.
  const clean = (text) =>
    String(text || '')
      .replace(/\S+@\S+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80) || undefined;
  // Tecla de um teclado desenhado pelo site ("7", "1 ou 5"): o texto dela diria a senha.
  const worded = (text) => (String(text || '').replace(/\b(ou|or|e|and)\b/gi, '').replace(/[^\p{L}]/gu, '').length > 1 ? clean(text) : undefined);
  const type = (el) => (el.getAttribute('type') || '').toLowerCase();
  const isField = (el) => (el.localName === 'input' && TEXT.test(type(el))) || el.localName === 'textarea';
  const isMark = (el) => el.localName === 'input' && /^(checkbox|radio)$/.test(type(el));
  const isPress = (el) => el.localName === 'button' || (el.localName === 'input' && /^(submit|button|image)$/.test(type(el)));
  const masks = (el) => el.type === 'password' || getComputedStyle(el).webkitTextSecurity !== 'none';
  // Campo de uma tela desenhada (drawn.js). Ele não tem id nem nome e pode só esconder a senha depois do clique.
  const isDrawn = (el) => el.getAttribute('data-semantics-role') === 'text-field';
  function shown(el) {
    const box = el.getBoundingClientRect();
    return box.width >= 2 && box.height >= 2 && box.right > 0 && el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  }
  function every() {
    const found = [];
    const visit = (root) => {
      for (const el of root.querySelectorAll('*')) {
        found.push(el);
        if (el.shadowRoot) visit(el.shadowRoot);
      }
    };
    visit(document);
    return found;
  }
  // Muitos sistemas antigos põem o nome do campo ao lado dele, sem ligar um ao outro.
  function beside(el) {
    for (let at = el, up = 0; at && up < 3; at = at.parentElement, up++) {
      for (let near = at.previousSibling; near; near = near.previousSibling) {
        const text = clean(near.nodeType === 3 ? near.data : near.innerText || (near.getAttribute && near.getAttribute('aria-label')));
        if (text) return text.length <= 40 ? text : undefined;
      }
    }
    return undefined;
  }
  function labelOf(el) {
    const root = el.getRootNode();
    const by = (el.getAttribute('aria-labelledby') || '').split(/\s+/).map((id) => (id && root.getElementById ? root.getElementById(id) : null));
    return (
      clean(el.getAttribute('aria-label')) ||
      clean(by.map((other) => (other ? other.innerText : '')).join(' ')) ||
      clean([...(el.labels || [])].map((label) => label.innerText).join(' ')) ||
      clean(el.getAttribute('placeholder')) ||
      clean(el.getAttribute('title')) ||
      beside(el)
    );
  }
  function describe(el) {
    const holds = isField(el) || isMark(el) || el.localName === 'select';
    const picture = holds ? null : el.querySelector('img[alt]');
    return {
      tag: el.localName,
      type: isPress(el) ? el.type : clean(type(el)),
      id: clean(el.id),
      name: clean(el.getAttribute('name')),
      // Em um campo desenhado, "on" e "off" só dizem se ele já foi usado.
      auto: isDrawn(el) && /^(on|off)$/.test(el.getAttribute('autocomplete')) ? undefined : clean(el.getAttribute('autocomplete')),
      role: clean(el.getAttribute('role')),
      hint: clean(el.getAttribute('placeholder')),
      label: holds ? labelOf(el) : worded(el.getAttribute('aria-label')),
      text: holds ? undefined : worded(el.localName === 'input' ? el.value : el.innerText || el.getAttribute('title') || (picture && picture.alt)),
      option: isMark(el) ? clean(el.getAttribute('value')) : undefined,
    };
  }
  return { ACTS, clean, type, isField, isMark, isDrawn, masks, shown, every, describe };
}

// Conta onde alguém digitou, escolheu e clicou, com os rótulos dos campos. Nunca manda um valor. Roda no mundo isolado de
// cada documento e devolve a função que põe os ouvintes, para quem precisar repô-los. "collect" é a leitura da tela que
// reconhece o login (session.js).
function WATCH(tell, look, collect) {
  // Um quadro sem origem não tem como ser reconhecido depois.
  const { origin } = self;
  if (origin === 'null') return () => {};
  const doc = Math.random().toString(36).slice(2, 12);
  const robot = /captcha|turnstile/i.test(location.href);
  const numbers = new WeakMap();
  const masked = new WeakSet(); // já escondeu o texto: o botão do olho troca o campo de senha para texto comum
  const typed = new WeakSet();
  let told = new WeakSet(); // já contado desde o último clique
  let last = 0;
  let looks = 0; // cliques deste documento que já levaram a tela junto
  let enteredAt = -Infinity;

  const hides = (el) => {
    if (look.masks(el)) masked.add(el);
    return masked.has(el);
  };
  const number = (el) => {
    if (!numbers.has(el)) numbers.set(el, ++last);
    return numbers.get(el);
  };
  const about = (el) => ({ n: number(el), ...look.describe(el), masked: masked.has(el) || undefined, typed: typed.has(el) || undefined });
  function report(on, el, extra) {
    const fields = look.every().filter((one) => look.isField(one) && look.shown(one));
    tell({
      kind: 'signin',
      on,
      doc,
      origin,
      at: Date.now(),
      robot: robot || undefined,
      waits: fields.filter(hides).length > 0,
      // Um campo de senha comum, à vista e em branco. O de uma tela desenhada só mostra o que tem depois de receber o clique.
      empty: fields.some((one) => hides(one) && !look.isDrawn(one) && one.value === '') || undefined,
      el: about(el),
      // Os campos à vista, e os que já têm alguma coisa escrita.
      fields: fields.slice(0, 40).map(number),
      form: fields.filter((one) => one.value !== '').slice(0, 12).map(about),
      ...extra,
    });
  }

  const onInput = (event) => {
    const el = event.composedPath()[0];
    if (!event.isTrusted || !look.isField(el)) return;
    typed.add(el);
    if (told.has(el)) return;
    told.add(el);
    report('type', el);
  };
  const onChange = (event) => {
    const el = event.composedPath()[0];
    if (el.localName === 'select') report('pick', el, { option: look.clean(el.selectedOptions[0] && el.selectedOptions[0].text) });
    else if (event.isTrusted && look.isMark(el)) report('pick', el, { checked: el.checked });
  };
  const points = (el) => !!el && getComputedStyle(el).cursor === 'pointer';
  const onClick = (event) => {
    if (!event.isTrusted) return;
    // O Enter em um campo aperta o botão do formulário: o clique que vem junto é o mesmo gesto.
    if (event.detail === 0 && performance.now() - enteredAt < 500) return;
    const path = event.composedPath().filter((el) => el.nodeType === 1);
    if (!path.length || path.some((el) => look.isField(el) || look.isMark(el) || /^(select|option|label)$/.test(el.localName))) return;
    const button = path.find((el) => el.matches(look.ACTS)) || path.find((el, at) => points(el) && !points(path[at + 1]));
    const act = button || path[0];
    const choice = /^(tab|option|radio|combobox|checkbox|switch)$/.test(act.getAttribute('role') || '') || undefined;
    report('click', act, {
      vague: !button || undefined,
      choice,
      // O que a tela mostrava na hora, para saber depois se o clique foi na tela de login. Só rótulos, e só nos primeiros
      // cliques em um botão de verdade: ler a página inteira a cada clique pesaria.
      seen: button && !choice && looks++ < 6 ? collect().items : undefined,
    });
    told = new WeakSet();
  };
  const onKey = (event) => {
    const el = event.composedPath()[0];
    if (!event.isTrusted || event.key !== 'Enter' || event.isComposing || !look.isField(el) || el.localName === 'textarea') return;
    enteredAt = performance.now();
    report('enter', el);
    told = new WeakSet();
  };
  return () => {
    addEventListener('input', onInput, true);
    addEventListener('change', onChange, true);
    addEventListener('click', onClick, true);
    addEventListener('keydown', onKey, true);
  };
}

// Procura nesta página o campo ou o botão descrito. Devolve o mais parecido, se ele for parecido o bastante.
function FIND(want, look) {
  const plain = (text) =>
    String(text || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
  const same = (a, b) => !!a && !!b && plain(a).replace(/\d+/g, '#') === plain(b).replace(/\d+/g, '#');
  const all = look.every();
  const fields = all.filter((el) => look.isField(el) && look.shown(el));
  const secrets = fields.filter(look.masks);
  const open = fields.filter((el) => !look.masks(el));
  let pool;
  if (want.do === 'fill' || want.do === 'enter') {
    // A senha só entra em um campo que esconde o texto, se era assim quando foi gravado. O usuário, só em um que mostra.
    // Sem nenhum à vista, pode ser um desenhado que ainda não recebeu o clique: quem digita confere de novo antes de escrever.
    pool = !want.secret ? open : !want.masked ? fields : secrets.length ? secrets : fields.filter(look.isDrawn);
    const code = new RegExp(want.code);
    pool = pool.filter((el) => !el.disabled && !Object.values(look.describe(el)).some((text) => code.test(plain(text))));
  } else if (want.do === 'pick') pool = all.filter((el) => el.localName === want.tag && (el.localName === 'select' || look.type(el) === want.type));
  else pool = all.filter((el) => (el.matches(look.ACTS) || el.localName === want.tag) && !look.isField(el) && look.shown(el)).slice(0, 1500);

  let best = { el: null, score: 0 };
  for (const el of pool) {
    const seen = look.describe(el);
    let score = 0;
    // Um número que muda a cada visita ("campo-12", "campo-15") ainda vale alguma coisa.
    for (const key of ['id', 'name']) if (want[key] && seen[key]) score += seen[key] === want[key] ? 4 : same(seen[key], want[key]) ? 2 : 0;
    for (const key of ['label', 'text']) if (same(seen[key], want[key])) score += 4;
    for (const key of ['hint', 'auto', 'option']) if (same(seen[key], want[key])) score += 2;
    if (seen.tag === want.tag && seen.type === want.type && seen.role === want.role) score += 1;
    if (want.do === 'fill' || want.do === 'enter') {
      if (!want.strict && want.secret && want.masked && secrets.length === 1) score += 4;
      if (!want.strict && !want.secret && open.length === 1) score += 3;
      // Um campo desenhado pode não ter rótulo nenhum. Aí só resta o lugar dele na tela. Isso serve para escrever na tela de
      // login, e não para dizer que ela continua ali: a de dentro também tem campos.
      if (fields.indexOf(el) === want.place) score += look.isDrawn(el) && !want.label && !want.strict ? 4 : 1;
    } else if (want.last && /^(submit|image)$/.test(seen.type || '') && secrets.some((secret) => secret.form && secret.form === el.form)) score += 3;
    if (score > best.score) best = { el, score };
  }
  return best.score >= 4 ? best : { el: null, score: 0 };
}

// As duas partes que rodam na página, já com o que elas têm em comum. O Chromium recebe a primeira como texto. A segunda
// precisa ser uma função de verdade, porque o Playwright não chama um texto.
const WATCHER = `(tell) => (${WATCH})(tell, (${LOOK})(), ${session.collect})`;
const FINDER = new Function('want', `return (${FIND})(want, (${LOOK})());`);
const MASKS = new Function('el', `return (${LOOK})().masks(el);`);

// ---- Dos acontecimentos aos passos ----

const says = (el, pattern) => [el.id, el.name, el.auto, el.label, el.hint].some((text) => text && pattern.test(plain(text)));
// Um código que muda a cada vez não tem o que guardar. "Código da escola" ou "código do cliente" não são desses.
const CODE =
  /captcha|one-time|\botp\b|\b2fa\b|\btotp\b|\btoken\b|\bsms\b|verificacao|autenticacao|autenticador|codigo (de|do) (seguranca|acesso|e-?mail|aplicativo|app)\b|codigo (recebido|enviado)/;
const isCode = (el) => says(el, CODE);
// Um campo que esconde o que se digita é uma senha, a não ser que ele peça um código.
const isSecret = (el) => (!!el.masked && !isCode(el)) || says(el, /senha|passw|\bpwd\b|\bpin\b/);
const isIdentity = (el) =>
  /^(email|tel)$/.test(el.type || '') ||
  says(el, /usuario|user|login|e-?mail|cpf|cnpj|matricula|telefone|celular|conta|empresa|unidade|escola|codigo|identifica|acesso|registro/);
const isEye = (el) => says({ label: el.label, hint: el.text }, /(mostrar|exibir|ocultar|esconder|ver|show|hide)\b.*(senha|password)/);
// O mesmo campo ou botão, visto em outro documento.
const alike = (a, b) =>
  a.tag === b.tag &&
  !!a.masked === !!b.masked &&
  ((!!a.id && a.id === b.id) || (!!a.name && a.name === b.name) || (!a.id && !a.name && !!(a.label || a.text) && a.label === b.label && a.text === b.text));

// Quanto um clique ou um Enter se parece com o de entrar. Entre os que têm a mesma nota, vale o último.
function asSubmit({ on, el, vague, choice }) {
  if (on === 'enter') return 3;
  if (isEye(el) || choice) return 0;
  if (/^(submit|image)$/.test(el.type || '') || /^(entrar|acessar|login|logar|continuar|avancar|prosseguir|confirmar|enviar|ok|sign in|log ?in|submit|next)\b/.test(plain(el.text || el.label))) return 3;
  return vague ? 1 : el.text || el.label ? 2 : 1;
}

// Em uma tela desenhada, o botão de uma receita que só tem o clique precisa dizer que é o de entrar. "OK", "Continuar" e
// "Confirmar" também fecham avisos e existem dentro do sistema.
const ENTERS = /^(entrar|acessar|logar|autenticar|conectar|iniciar sessao|(fazer |efetuar )?log ?in|log ?on|sign ?in|enter)\b/;

// Ninguém digitou uma senha. Quando bastou clicar no botão de entrar, é porque o site já lembrava o usuário e a senha, e o
// clique é o passo inteiro. Só vale o clique dado em uma tela de login conhecida ("before", os rótulos de cada uma: a que a
// abertura encontrou e as guardadas do sistema), em um botão de entrar, sem nada digitado e sem um campo de senha em branco
// à vista. Em um teclado desenhado pelo site também ninguém digita a senha, e não há como repetir: nele alguém digitou o
// usuário, ou o campo estava em branco um clique antes.
function pressed(events, sent, before) {
  const typed = events.some((event) => event.on === 'type' || event.on === 'enter');
  if (sent >= 0 && (typed || events.slice(0, sent + 1).some((event) => event.empty))) return { refused: 'keypad' };
  const known = (Array.isArray(before) ? before : []).filter(Array.isArray).map((screen) => new Set(screen));
  const there = (event) => {
    const items = Array.isArray(event.seen) ? event.seen.filter((item) => typeof item === 'string') : [];
    const { features } = session.shape({ items });
    return features.length >= 2 && known.some((screen) => features.filter((feature) => screen.has(feature)).length / features.length >= 0.7);
  };
  // Com a senha à vista em um campo da página, o clique que a envia é o de entrar, diga o botão o que disser. Em uma tela
  // desenhada nenhum campo mostra isso, e só resta o que o botão diz.
  const named = (event) => (event.form.some(isSecret) ? asSubmit(event) === 3 : !isEye(event.el) && !event.choice && ENTERS.test(plain(event.el.text || event.el.label)));
  const enters = (event) => event.on === 'click' && !event.vague && !event.robot && !event.empty && named(event) && there(event);
  const at = typed ? -1 : events.findLastIndex(enters);
  if (at < 0) return sent < 0 ? null : { refused: 'keypad' };
  const click = events[at];
  // Opções marcadas antes, na mesma tela: a unidade em uma lista, "manter conectado".
  const picks = new Map();
  events.slice(0, at).forEach((event) => {
    if (event.on !== 'pick' || event.doc !== click.doc || isEye(event.el)) return;
    const { origin, checked, option } = event;
    picks.set(event.el.n, { do: 'pick', origin, checked, option, el: keep(event.el, event.fields) });
  });
  // O passo se chama "press", e não "click". Uma versão anterior a esta não conhece os passos que só têm o clique: com
  // "click" ela apertaria o botão a cada abertura, sem contar a tentativa. Com um nome que ela não conhece, não faz nada.
  return { steps: [...[...picks.values()].slice(-6), { do: 'press', last: true, origin: click.origin, el: keep(click.el, click.fields) }] };
}

// Os passos para entrar, a partir do que aconteceu na tela. Devolve { steps }, { refused } quando não há como repetir, ou
// null quando não se viu como alguém entrou. "before" são as telas de login conhecidas, cada uma com os rótulos dela.
function tidy(events, before) {
  const holds = (event) => (event.on === 'click' || event.on === 'enter') && event.form.some(isSecret);
  const keyed = events.findIndex((event) => event.on === 'type' && isSecret(event.el));
  const sent = events.findIndex(holds);
  if (keyed < 0) return pressed(events, sent, before);
  // Quem errou tentou de novo na mesma tela. O primeiro gesto em uma tela que não pede senha já é de depois do login, mesmo
  // que ela peça um código.
  const from = sent < 0 ? keyed : sent;
  const left = events.findIndex((event, at) => at > from && (!event.waits || (isCode(event.el) && !event.form.some(isSecret))));
  const all = left < 0 ? events : events.slice(0, left);

  const written = all.findLastIndex((event) => event.on === 'type');
  let submit = -1;
  all.forEach((event, at) => {
    if (at > written && holds(event) && (submit < 0 || asSubmit(event) >= asSubmit(all[submit]))) submit = at;
  });
  const screen = all[submit < 0 ? written : submit];
  const wanted = screen.form.filter((el) => isSecret(el) || el.typed || isIdentity(el));
  const secrets = wanted.filter(isSecret);
  // Cadastro ou troca de senha: não é por aí que se entra.
  if (!secrets.length || (secrets.length > 1 && secrets.some((el) => says(el, /nova|confirm|repet|repit|\bnew\b/)))) return null;
  if (wanted.some(isCode) || all.some((event) => event.robot)) return { refused: 'code' };

  // Cada passo entra na posição do acontecimento que o originou.
  const entries = [];
  const fill = (at, { doc, origin, fields }, el) => entries.push({ at, doc, n: el.n, step: { do: 'fill', origin, secret: isSecret(el) || undefined, el: keep(el, fields) } });
  const lastTyped = (n) => all.findLastIndex((event) => event.on === 'type' && event.doc === screen.doc && event.el.n === n);
  const typedHere = wanted.map((el) => lastTyped(el.n)).filter((at) => at >= 0);
  const firstHere = typedHere.length ? Math.min(...typedHere) : written;
  // Um campo que o site já trouxe preenchido vem antes dos que foram digitados.
  wanted.forEach((el) => fill(lastTyped(el.n) >= 0 ? lastTyped(el.n) : firstHere - 0.5, screen, el));

  // Telas anteriores: o usuário vai em uma, a senha em outra.
  let earlier = [];
  all.slice(0, firstHere).forEach((event, at) => {
    if (event.on !== 'type' || isSecret(event.el) || wanted.some((el) => alike(el, event.el))) return;
    earlier = earlier.filter((old) => !alike(old.event.el, event.el));
    earlier.push({ at, event });
  });
  // Uma busca feita antes não é do login. Um campo sem nome conhecido só serve quando a tela da senha não tem o usuário.
  const named = earlier.filter(({ event }) => isIdentity(event.el));
  const complete = wanted.some((el) => !isSecret(el));
  for (const { at, event } of (named.length || complete ? named : earlier).slice(-2)) fill(at, event, event.el);
  entries.sort((a, b) => a.at - b.at);

  // Cliques no caminho. Um que fez o próximo campo aparecer só é repetido se o campo não estiver à vista.
  const fills = [...entries];
  const clicks = [];
  all.forEach((event, at) => {
    if ((event.on !== 'click' && event.on !== 'enter') || at === submit || event.vague || isEye(event.el)) return;
    if (!event.choice && event.form.some(isSecret)) return;
    if (!(event.el.id || event.el.name || event.el.text || event.el.label)) return;
    const next = fills.find((entry) => entry.at > at);
    const seen = !next || (event.doc === next.doc && event.fields.includes(next.n));
    // Com o próximo campo já à vista, um Enter ou o próprio botão de entrar só fez o site reclamar que faltava algo.
    if (seen && (event.on === 'enter' || (!next && !event.choice) || (submit >= 0 && alike(event.el, all[submit].el)))) return;
    const step = { do: event.on, origin: event.origin, reveal: !seen || undefined, el: keep(event.el, event.fields) };
    const twin = clicks.findIndex((old) => old.next === next && alike(old.step.el, step.el));
    if (twin >= 0) clicks.splice(twin, 1);
    clicks.push({ at, next, time: event.at, step });
  });
  const start = fills[0].at;
  const startTime = (all[Math.ceil(start)] || screen).at;
  const lead = clicks.filter((click) => click.at < start && startTime - click.time < 120000).slice(-3);
  entries.push(...lead, ...clicks.filter((click) => click.at > start).slice(-8));

  // Opções marcadas nas mesmas telas: a unidade em uma lista, "lembrar de mim".
  const docs = new Set(fills.map((entry) => entry.doc));
  const picks = new Map();
  all.forEach((event, at) => {
    if (event.on !== 'pick' || !docs.has(event.doc) || isEye(event.el)) return;
    const { origin, checked, option } = event;
    picks.set(`${event.doc} ${event.el.n}`, { at, step: { do: 'pick', origin, checked, option, el: keep(event.el, event.fields) } });
  });
  entries.push(...[...picks.values()].slice(-6));

  entries.sort((a, b) => a.at - b.at);
  const steps = entries.map((entry) => entry.step);
  steps.filter((step) => step.do === 'fill').forEach((step, at) => (step.key = `f${at + 1}`));
  steps.push(submit < 0 ? { do: 'enter', last: true } : { do: all[submit].on, last: true, origin: screen.origin, el: keep(all[submit].el, screen.fields) });
  return { steps };
}

// O que fica de um campo ou botão. O número dele no documento só servia para montar os passos.
function keep({ n, typed, ...el }, fields) {
  const place = fields.indexOf(n);
  return { ...el, ...(place >= 0 ? { place } : {}) };
}

// Passos sem campo nenhum: o site já lembra o usuário e a senha, e entrar é só clicar no botão dele.
const clickOnly = (steps) => Array.isArray(steps) && !steps.some((step) => step.do === 'fill');

// Os campos que a pessoa preenche para guardar, com os nomes que o site usa.
function fieldsOf(steps) {
  return steps
    .filter((step) => step.do === 'fill')
    .map(({ key, secret, el }) => {
      const label = String(el.label || el.hint || '').replace(/[\s:*]+$/, '');
      return secret ? { key, secret: true, label: /senha|password|frase|chave|\bpin\b/.test(plain(label)) ? label : 'Senha' } : { key, secret: false, label: label || 'Usuário' };
    });
}

// Os passos novos são só uma parte dos antigos? É o que acontece quando o site lembra o usuário e pede apenas a senha, ou
// lembra os dois e só espera o clique no botão. Os antigos continuam valendo, porque a repetição pula o que o site não
// pedir. Quem decide trocá-los mesmo assim, quando eles acabaram de não servir para a tela, são os logins guardados.
function covers(old, steps) {
  const fills = (list) => list.filter((step) => step.do === 'fill');
  const before = fills(old);
  const after = fills(steps);
  const kin = (a, b) => a.origin === b.origin && !a.secret === !b.secret && (alike(a.el, b.el) || (!!a.el.label && a.el.label === b.el.label));
  return after.length < before.length && after.every((step) => before.some((other) => kin(step, other)));
}

// Os valores guardados com passos antigos, para os passos novos. Só quando os campos são os mesmos, no mesmo site:
// uma senha nunca passa sozinha para outro endereço.
function carry(old, steps) {
  const fills = (list) => list.filter((step) => step.do === 'fill');
  const before = fills(old.steps);
  const after = fills(steps);
  if (before.length !== after.length || before.some((step, at) => !step.secret !== !after[at].secret || step.origin !== after[at].origin)) return null;
  const values = {};
  before.forEach((step, at) => {
    if (old.values[step.key] !== undefined) values[after[at].key] = old.values[step.key];
  });
  return values;
}

// Junta o que a pessoa informou ao que já estava guardado. Campo em branco mantém o valor guardado ou fica de fora.
function assemble(steps, input, old) {
  const kept = (old && carry(old, steps)) || {};
  const values = {};
  for (const { key, secret } of fieldsOf(steps)) {
    const given = String((input && input[key]) ?? '');
    const text = secret ? given : given.trim();
    if (text.length > VALUE || /[\r\n\0]/.test(text)) throw refuse('value_invalid');
    if (text) values[key] = text;
    else if (kept[key] !== undefined) values[key] = kept[key];
    else if (secret) throw refuse('login_password_required');
  }
  return values;
}

// ---- Fora da página, no processo da abertura ----

// Um quadro sem endereço próprio (about:blank, about:srcdoc) é do site que o contém.
const originOf = (frame) => {
  const address = frame.url();
  if (/^about:/.test(address) && frame.parentFrame()) return originOf(frame.parentFrame());
  try {
    return new URL(address).origin;
  } catch {
    return 'null';
  }
};
const within = (promise, ms, fallback = null) => Promise.race([promise.catch(() => fallback), sleep(ms).then(() => fallback)]);

// host: o que o processo da abertura empresta. pages(), clear() (responde os avisos do site que só têm o OK e diz
// se não sobrou nenhum), write(aba, texto), release() (solta as teclas presas), home() (volta ao endereço do sistema),
// settle({ max }), steady() (a tela depois que os pedidos do site acabam), capture(), sent() (quantos pedidos o site já fez),
// busy() (se ainda espera resposta de algum que muda a tela) e asked(desde) (os endereços de página que o site pediu ou
// mostrou desde aquele instante).
function createSignin(host) {
  let events = [];
  let turn = null; // tentativa em andamento
  let screen = null; // a tela em que alguém começou a entrar
  let looking = false;

  // Um acontecimento contado pela página. Os gestos da própria tentativa não contam. Devolve se alguém acabou de digitar em
  // um campo de senha: quem guarda uma senha em dúvida precisa saber que outra pode ter entrado.
  function noted(event) {
    if (turn || !event.el || !Array.isArray(event.form) || !Array.isArray(event.fields)) return false;
    if (!screen && !looking && event.on === 'type' && event.waits && !isCode(event.el)) look();
    events.push(event);
    // A tela de cada clique só interessa nos últimos.
    if (event.seen) for (const old of events.filter((one) => one.seen).slice(0, -SEEN)) delete old.seen;
    // O login costuma estar no começo da abertura, ou acabou de acontecer: quando a lista enche, sai o que está no meio.
    if (events.length > EVENTS) events.splice(EVENTS / 2, 1);
    return event.on === 'type' && isSecret(event.el);
  }

  // A tela que tem o campo da senha é a de fora, com certeza. Ela é lida na primeira letra, antes de o site seguir adiante.
  async function look() {
    looking = true;
    const shot = await within(host.capture(), 5000);
    if (shot && shot.password) screen = shot;
    looking = false;
  }

  // O que se viu do login desde a última pergunta. "before" são as telas de login conhecidas, cada uma com os rótulos dela.
  function recorded({ before } = {}) {
    const found = tidy(events, before);
    const seen = found && screen ? { ...found, screen } : found;
    events = [];
    screen = null;
    return seen;
  }

  async function seek(frame, want) {
    const handle = await within(frame.evaluateHandle(FINDER, want), 5000);
    if (!handle) return null;
    const score = await within(handle.evaluate((found) => found.score), 5000, 0);
    const el = score ? await within(handle.getProperty('el'), 5000) : null;
    handle.dispose().catch(() => {});
    return el && el.asElement() ? { el: el.asElement(), score } : null;
  }

  // Procura nas abas, da mais nova para a mais antiga, e só em quadros do mesmo endereço em que o passo foi gravado.
  async function find(mine, step, ms = 0) {
    const want = { ...step.el, do: step.do, secret: step.secret, last: step.last, strict: step.strict, code: CODE.source };
    const until = Date.now() + ms;
    for (;;) {
      for (const page of [...host.pages()].reverse()) {
        let best = null;
        for (const frame of page.isClosed() ? [] : page.frames().slice(0, 40)) {
          if (originOf(frame) !== step.origin) continue;
          const found = await seek(frame, want);
          if (found && (!best || found.score > best.score)) best = { ...found, page };
        }
        if (best) return best;
      }
      if (Date.now() >= until || mine.stopped) return null;
      await sleep(250);
    }
  }

  // O que está no campo é o texto? Uma máscara pode ter acrescentado pontos e traços, e um campo de senha pode ter limite.
  const has = (el, value, secret) =>
    within(
      el.evaluate(
        (field, [text, exact]) => {
          const only = (raw) => raw.normalize('NFD').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();
          if (field.value === text) return true;
          if (exact) return field.maxLength > 0 && field.value.length === field.maxLength && text.startsWith(field.value);
          return only(text) !== '' && only(field.value) === only(text);
        },
        [value, !!secret],
      ),
      5000,
      null,
    );

  // Digita como uma pessoa: clica no campo, apaga o que havia e escreve tecla por tecla, para as máscaras reagirem.
  async function put(mine, { el, page }, value, { secret, el: known }) {
    // O site já lembrava o usuário.
    if (!secret && (await has(el, value))) return true;
    await reach(el);
    // Agora é para valer: um campo que escondia o texto na gravação e mostra agora não recebe a senha.
    if (secret && known.masked && !(await within(el.evaluate(MASKS), 5000))) return false;
    await el.selectText({ timeout: 2000 }).catch(() => el.focus().catch(() => {}));
    if (mine.stopped) return false;
    if (secret) mine.typed = true;
    await host.write(page, value);
    let there = await has(el, value, secret);
    if (there === false && !mine.stopped) {
      await el.fill(value, { timeout: 5000 }).catch(() => {});
      there = await has(el, value, secret);
    }
    // Sem resposta, o campo sumiu: o site seguiu sozinho depois da última letra.
    return there !== false;
  }

  // O campo do passo, até ele aparecer. Se o site lembrou o usuário e já pede só a senha, não há o que escrever nele. Se ele
  // retomou a sessão enquanto isso, não há mais nada a fazer.
  async function field(mine, step, secret, judge) {
    const until = Date.now() + APPEAR;
    for (;;) {
      const found = await find(mine, step, 1000);
      if (found || mine.stopped || Date.now() >= until) return { found };
      if (step !== secret && (await find(mine, secret))) return { skip: true };
      const shot = await within(host.capture(), 5000);
      if (shot && judge(shot) === 'inside') return { shot };
    }
  }

  async function press({ el }, step) {
    if (step.do === 'enter') return el.press('Enter', { timeout: 5000 }).catch(() => {});
    if (step.do === 'click') return el.click({ timeout: 5000 }).catch(() => {});
    if (step.el.tag === 'select') return el.selectOption({ label: step.option }, { timeout: 5000 }).catch(() => {});
    // A caixa costuma ser um desenho do site por cima de um campo escondido, em que o mouse não chega.
    return within(el.evaluate((box, on) => box.checked === on || box.click(), step.checked), 5000);
  }

  // Envia. "alone" é a receita que só tem o clique: nela quem apresenta a senha é o próprio site, neste clique, e por isso ele
  // conta como a senha digitada. Devolve se alguma coisa foi apertada.
  async function submit(mine, step, secret, alone) {
    const found = step.do === 'click' || step.do === 'press' ? await find(mine, step, 5000) : null;
    // Primeiro só confere se dá para clicar. Assim um clique que falhou não vira uma segunda tentativa.
    const works = found && (await found.el.click({ trial: true, timeout: 5000 }).then(() => true, () => false));
    if (mine.stopped) return false;
    if (works) {
      if (alone) mine.typed = true;
      await found.el.click({ timeout: 5000 }).catch(() => {});
      return true;
    }
    if (secret) await secret.el.press('Enter', { timeout: 5000 }).catch(() => {});
    return !!secret;
  }

  // Que tela veio depois da senha, para o log: sem nada do site, só se o endereço é o mesmo, se o uso já o tinha pedido, se ela
  // se parece com uma de login e que campos tem.
  const sight = (shot, screens, late, asked, like) => ({
    same: screens.some((old) => old.where === shot.where),
    asked,
    like,
    fields: shot.features.filter((feature) => feature.startsWith('field:')).length,
    hides: !!shot.password,
    busy: host.busy(),
    late,
  });

  // Espera o site responder. Entrou quando a tela é a de dentro. Foi recusada quando ele continua pedindo a mesma senha.
  // "back" são os endereços para onde o site pode voltar e as telas de login guardadas, e explica-se mais abaixo.
  async function outcome(mine, judge, secret, screens, sent, back) {
    const until = Date.now() + ANSWER;
    let last = '';
    let calm = 0;
    for (;;) {
      await sleep(500);
      if (mine.stopped) return { result: 'unsure' };
      const shot = await within(host.capture(), 10000);
      const late = Date.now() > until;
      if (!shot) {
        if (late) return { result: 'unsure' };
        continue;
      }
      if (judge(shot) === 'inside') {
        const settled = await host.settle({ max: 8000 }).catch(() => null);
        if (settled && judge(settled) === 'inside') return { result: 'entered', shot: settled };
      }
      // Uma tela que só pede um código também tem um campo que esconde o texto. Por isso o campo precisa ser o mesmo.
      const asks = screens.some((old) => session.alike(old, shot) >= 0.7) || (!!secret && !!(await find(mine, { ...secret, strict: true })));
      const now = JSON.stringify([shot.where, shot.features, asks]);
      // Com um pedido ainda sem resposta, a tela parada não quer dizer nada.
      calm = now === last && !host.busy() ? calm + 1 : 0;
      last = now;
      if (calm < (asks ? 8 : 12) && !late) continue;
      if (!asks || host.busy()) {
        // Quem perde o login no meio do uso costuma ser levado de volta à página que tinha pedido, e ela pode não se parecer
        // com nenhuma tela de dentro guardada, ou ter um campo que esconde o texto. Vale como entrada quando a senha foi
        // apresentada, o site respondeu e parou em um endereço que o uso tinha pedido de dentro, e essa tela não é uma de
        // login: não está no endereço de nenhuma, não tem o campo da senha e não traz dentro dela o que uma tem.
        const asked = back.wanted.has(shot.where.toLowerCase());
        const login = [...back.outside, ...screens].some((old) => old.where === shot.where || session.within(old, shot) >= 0.4);
        const still = calm >= 12 && !host.busy();
        if (asked && !login && !asks && still && secret && mine.typed && host.sent() > sent) return { result: 'entered', shot, back: true };
        return { result: 'unsure', shot, after: sight(shot, screens, late, asked, login) };
      }
      // Se o site não fez nenhum pedido, a senha não chegou a ser enviada: o botão de entrar é outro.
      return { result: host.sent() > sent ? 'refused' : 'changed', shot };
    }
  }

  async function attempt(mine, { steps, values, outside = [], inside = [], home, asked }) {
    const fills = steps.filter((step) => step.do === 'fill');
    const secret = fills.findLast((step) => step.secret);
    const judge = (shot) => session.judge(shot, outside, inside).verdict;
    // Para onde o site pode voltar depois de entrar: o endereço em que a abertura estava dentro e os que o uso pediu desde
    // então. A lista fecha agora, antes de a senha ser apresentada: o que o site pedir depois dela não prova nada.
    const wanted = new Set(asked ? [asked.where, ...host.asked(asked.since)].filter(Boolean).map((where) => where.toLowerCase()) : []);
    if (!(await host.clear())) return { result: 'unsure' };
    // Quem pediu a tentativa no meio do uso pode estar em outra página do site.
    if (home && !(await find(mine, steps[0], 1500)) && !(fills.length && (await find(mine, fills[0])))) {
      await within(host.home(), 20000);
      await host.settle({ max: 12000 });
    }
    // Um site que ainda está retomando a sessão mostra a tela de login por um instante. A senha só entra se a tela ficar.
    const shot = await host.steady();
    if (judge(shot) === 'inside') return { result: 'entered', shot };
    host.release();
    const screens = []; // as telas de login por que a tentativa passou
    let filled = null; // o campo da senha, depois de preenchido
    let sent = host.sent();
    for (const [at, step] of steps.entries()) {
      if (mine.stopped) return { result: 'unsure' };
      if (step.last) {
        // Sem campo para preencher, a tela de login é a de agora, e sem o clique nada foi apresentado ao site.
        const alone = !fills.length;
        const screen = alone ? await within(host.capture(), 5000) : null;
        if (screen) screens.push(screen);
        sent = host.sent();
        if (!(await submit(mine, step, filled, alone)) && alone) return { result: mine.stopped ? 'unsure' : 'changed' };
        break;
      }
      if (step.do === 'fill') {
        if (values[step.key] === undefined) continue;
        const { found, skip, shot: entered } = await field(mine, step, secret, judge);
        if (entered) return { result: 'entered', shot: entered };
        if (skip) continue;
        if (!found) return { result: 'changed' };
        const screen = await within(host.capture(), 5000);
        if (screen) screens.push(screen);
        if (!(await put(mine, found, values[step.key], step))) return { result: 'changed' };
        if (step === secret) filled = found;
        continue;
      }
      const next = steps.slice(at).find((other) => other.do === 'fill');
      if (step.reveal && next && (await find(mine, next, 2500))) continue;
      const found = await find(mine, step, step.reveal ? 5000 : 1500);
      if (found) await press(found, step);
    }
    return outcome(mine, judge, secret, screens, sent, { wanted, outside });
  }

  // Uma tentativa. Devolve o resultado (entered, refused, changed ou unsure), a tela em que parou e se a senha chegou a
  // ser apresentada ao site ("typed"): digitada aqui, ou enviada por ele mesmo no clique de uma receita que só tem o clique.
  // Em dúvida, "after" descreve a tela que veio depois. "back" diz que a entrada foi reconhecida pela volta a uma página que
  // o uso tinha pedido. Nenhum texto do Playwright sai daqui: ele repete o que foi digitado.
  async function enter(args) {
    if (turn) throw refuse('not_ready');
    const mine = { stopped: false, typed: false };
    const stopped = new Promise((resolve) => {
      mine.stop = () => {
        mine.stopped = true;
        resolve({ result: 'unsure' });
      };
    });
    turn = mine;
    events = [];
    const limit = setTimeout(mine.stop, WHOLE);
    try {
      const end = await Promise.race([attempt(mine, args).catch(() => ({ result: mine.typed ? 'unsure' : 'changed' })), stopped]);
      // A senha recusada não fica escrita no campo, à vista de quem lê a página.
      if (end.result !== 'entered' && mine.typed && !mine.stopped) {
        const secret = args.steps.findLast((step) => step.do === 'fill' && step.secret);
        const found = secret ? await find(mine, secret) : null;
        // Um campo comum, que já é de outra tela, não é tocado.
        const holds = found && ((await within(found.el.evaluate(MASKS), 2000)) || (await has(found.el, args.values[secret.key], true)));
        if (holds) await found.el.fill('', { timeout: 2000 }).catch(() => {});
      }
      return { ...end, typed: mine.typed };
    } finally {
      clearTimeout(limit);
      mine.stopped = true;
      turn = null;
    }
  }

  // Um aviso do site no meio da tentativa. O que só tem o botão OK é respondido aqui, e devolve true. Uma pergunta para a
  // tentativa: quem responde é quem está usando o sistema.
  function dialog(shown) {
    if (!turn) return false;
    if (shown.type() === 'alert') {
      shown.accept().catch(() => {});
      return true;
    }
    turn.stop();
    return false;
  }

  return { noted, recorded, enter, dialog };
}

module.exports = { createSignin, tidy, fieldsOf, clickOnly, covers, carry, assemble, WATCHER, FINDER };
