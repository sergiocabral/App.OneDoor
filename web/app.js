'use strict';
// Página da One Door: lista de sistemas, cadastro e a tela compartilhada do sistema aberto.

const $ = (id) => document.getElementById(id);
const touchDevice = matchMedia('(pointer: coarse)').matches;
const mac = /Mac|iPhone|iPad/.test(navigator.platform || '');

let state = null; // última situação recebida do servidor
let counted = false; // nessa situação, esta página conta entre as que veem a tela
let stateAt = 0;
let socket = null;
let inScreen = false; // esta página está mostrando a tela
let wanted = null; // abertura que esta página pediu e ainda não começou
let fresh = true; // a próxima situação é a primeira depois de conectar
const ended = new Map(); // aberturas que terminaram há pouco
let closing = null; // abertura que esta página mandou fechar
let deadline = 0; // quando o sistema fecha por falta de uso, no relógio daqui
let gotFrame = false;
let pendingEnd = null; // fim de abertura que esta página ainda não mostrou: { id, text, kind }
let veilKey = null;
let stripKey = null;
let declined = null; // abertura em que esta página já respondeu "Agora não" à oferta de guardar a senha

const ERRORS = {
  name_required: 'Dê um nome ao sistema.',
  name_too_long: 'O nome pode ter até 60 letras.',
  name_taken: 'Já existe um sistema com esse nome.',
  url_required: 'Informe o endereço.',
  url_invalid: 'Esse endereço não parece válido. Use algo como https://exemplo.com.br.',
  type_too_long: 'Cada tipo pode ter até 30 letras.',
  too_many_types: 'Use até 8 tipos.',
  system_open: 'Feche o sistema antes de fazer isso.',
  not_found: 'Esse item não existe mais. Atualize a página.',
  not_ready: 'O sistema ainda não está pronto. Tente de novo em instantes.',
  start_failed: 'Não deu para abrir o sistema. Tente de novo.',
  network: 'Sem conexão com a One Door. Confira a internet e tente de novo.',
  failed: 'Não deu certo. Tente de novo.',
  opening_closed: 'O sistema já foi fechado.',
  dialog_open: 'O site está mostrando um aviso. Responda o aviso primeiro.',
  note_required: 'Escreva a anotação.',
  note_too_long: 'A anotação pode ter até 1000 letras.',
  too_many_notes: 'Este sistema já tem 40 anotações. Remova alguma antes de anotar outra.',
  address_invalid: 'Um dos endereços não parece um e-mail.',
  too_many_addresses: 'Use até 10 endereços.',
  host_invalid: 'O nome do servidor não parece válido. Use algo como smtp.exemplo.com.br.',
  port_invalid: 'A porta é um número. Em geral, 587 ou 465.',
  user_invalid: 'O usuário não parece válido.',
  password_invalid: 'A senha não pode ter quebra de linha.',
  password_required: 'Para trocar o servidor ou o usuário, informe a senha de novo.',
  secret_unavailable: 'Não deu para guardar a senha: a pasta de dados da One Door não aceitou o arquivo da chave.',
  mail_not_configured: 'Ainda não há por onde enviar. Informe o servidor de envio e salve.',
  no_recipients: 'Para enviar o teste, informe um endereço em Quem recebe os avisos.',
  too_large: 'O arquivo passa do limite de envio.',
  disk_full: 'A máquina da One Door está com pouco espaço em disco.',
  file_required: 'Escolha o arquivo.',
  no_file_request: 'O site não está mais esperando o arquivo. Clique de novo no botão do site que pede o arquivo.',
  file_not_found: 'O arquivo não chegou inteiro. Envie de novo.',
  login_unknown: 'A One Door ainda não viu como se entra neste site. Abra o sistema, entre pela tela e clique em Já entrei.',
  login_not_saved: 'Não há usuário e senha guardados para este sistema.',
  login_password_required: 'Informe a senha.',
  exit_name_required: 'Dê um nome à saída.',
  exit_name_too_long: 'O nome da saída pode ter até 30 letras.',
  exit_name_taken: 'Já existe uma saída com esse nome.',
  exit_url_invalid: 'Esse endereço não parece o de um proxy. Use algo como http://127.0.0.1:8888 ou socks5://127.0.0.1:1080.',
  exit_url_login: 'A One Door não usa proxy com usuário e senha. Informe o endereço de um que não os peça.',
  exit_unknown: 'Essa saída não existe mais. Escolha outra.',
  value_invalid: 'Cada campo pode ter até 500 letras.',
  no_download: 'Esse arquivo não está mais disponível.',
  download_failed: 'Esse arquivo não está mais disponível.',
  login_pending: 'O login ainda não foi confirmado.',
};
// Por que o e-mail não saiu, na palavra de quem configura.
const MAIL = {
  auth: 'O servidor recusou o usuário ou a senha.',
  dns: 'Não encontrei o servidor de envio. Confira o nome.',
  connect: 'Não deu para conectar ao servidor de envio. Confira o nome e a porta.',
  tls: 'O servidor não aceitou a conexão segura. Confira a porta: em geral, 587 ou 465.',
  envelope: 'O servidor recusou o remetente ou um dos endereços.',
  secret: 'A senha guardada não abre mais. Digite a senha de novo e salve.',
  other: 'O envio falhou.',
};
// Por que uma saída para a internet não serviu.
const EXIT = {
  silent: (name) => `${name} não respondeu. Confira se a VPN ou o proxy está ligado na máquina da One Door e se o endereço está certo.`,
  protocol: (name) => `No endereço de ${name} não há um proxy desse tipo. Confira a porta e se ele começa com http:// ou socks5://.`,
  login: (name) => `${name} pede usuário e senha, e a One Door não os usa. Informe um proxy que não os peça.`,
  site: (name) => `${name} respondeu, mas não chegou ao site.`,
};
// Avisos da faixa acima da tela. "good" some sozinho.
const NOTES = {
  sign_in: ['Entre no sistema do jeito que ele pedir. Quando estiver dentro, clique em Já entrei.'],
  login_lost: ['Este sistema pediu login de novo. Entre e clique em Já entrei.', 'warn'],
  login_maybe: ['Da última vez este sistema pediu login. Se já estiver dentro, clique em Já entrei.'],
  try_again: ['Entre de novo e clique em Já entrei para testar outra vez.'],
  asks_always: ['Anotado: este site pede login a cada abertura. Entre de novo e clique em Já entrei.'],
  still_outside: ['A tela ainda parece a de login. Entre no sistema e clique em Já entrei de novo.', 'warn'],
  saved: ['Pronto. O login ficou guardado.', 'good'],
  saved_asks: ['Pronto. Lembre que este site pede login a cada abertura.', 'good'],
  already_in: ['Você já está dentro. O login está guardado.', 'good'],
  back_in: ['Login refeito.', 'good'],
  signed_alone: ['Entrei com o usuário e a senha guardados.', 'good'],
  learned_alone: ['Pronto. Vi como se entra neste site agora, e da próxima vez entro sozinha.', 'good'],
  not_learned: [
    'Você está dentro, mas não vi como entrou, e o usuário e a senha guardados continuam sem servir para a tela deste site. Da próxima vez, entre digitando os dois e clique em Já entrei.',
    'warn',
  ],
  confirm: ['Fechei e abri de novo. Você continua dentro do sistema?'],
  asked_again: ['O site pediu login de novo depois de reabrir.', 'warn'],
};
// O mesmo aviso de login, quando a entrada com o usuário e a senha guardados não resolveu.
const SIGNIN = {
  refused: 'O site não aceitou o usuário e a senha guardados. Troque a senha guardada ou entre pela tela e clique em Já entrei.',
  changed: 'A tela de entrada deste site mudou, e não consegui entrar sozinha. Entre pela tela e clique em Já entrei: assim eu aprendo o jeito novo.',
  unsure: 'Usei o usuário e a senha guardados, e o site mostrou outra tela. Se ele pedir um código, termine por aqui e clique em Já entrei.',
  paused: 'O site pediu login, e não estou entrando sozinha aqui desde a última vez que a entrada falhou. Troque a senha guardada, peça mais uma tentativa ou entre pela tela e clique em Já entrei.',
  secret: 'A senha guardada não abre mais nesta máquina. Guarde de novo ou entre pela tela e clique em Já entrei.',
};
// E quando o que a One Door faz para entrar é só clicar no botão do site, que lembra o usuário e a senha.
const SIGNIN_CLICK = {
  refused: 'Cliquei no botão de entrar do site, e ele não aceitou o usuário e a senha que lembrava. Entre pela tela e clique em Já entrei.',
  changed: 'Não consegui entrar pelo botão do site, como das outras vezes. Entre pela tela e clique em Já entrei: assim eu aprendo o jeito novo.',
  unsure: 'Cliquei no botão de entrar do site, e ele mostrou outra tela. Se ele pedir mais alguma coisa, termine por aqui e clique em Já entrei.',
  paused: 'O site pediu login, e não estou entrando sozinha aqui desde a última vez que a entrada falhou. Peça mais uma tentativa ou entre pela tela e clique em Já entrei.',
};
// A mesma explicação para quem está em Configurar: o que houve e o que fazer.
const PAUSED = {
  refused: 'O site não aceitou o usuário e a senha guardados, e parei de tentar. Se a senha mudou, troque aqui.',
  changed: 'A tela de entrada do site mudou, e parei de tentar. Informe de novo o usuário e a senha.',
  unsure:
    'Usei o usuário e a senha guardados, e o site mostrou uma tela que não conheço, como um pedido de código. Sem saber se ele aceitou, parei de entrar sozinha. Volto sozinha quando o sistema abrir já dentro, for usado e continuar dentro até fechar. Para voltar antes, clique em Tentar na próxima abertura.',
  retyped:
    'Uma entrada minha ficou em dúvida e, depois disso, alguém digitou a senha pela tela. Sem saber se a senha guardada ainda vale, parei de usá-la. Se ela continua a mesma, clique em Tentar na próxima abertura. Se mudou, troque aqui.',
  stopped: 'A entrada foi interrompida duas vezes seguidas, e parei de tentar. Para voltar, clique em Tentar na próxima abertura.',
  secret: 'A senha guardada não abre mais nesta máquina. Informe de novo.',
};
const PAUSED_CLICK = {
  unsure:
    'Cliquei no botão de entrar do site, e ele mostrou uma tela que não conheço. Sem saber se entrou, parei de tentar. Volto sozinha quando o sistema abrir já dentro, for usado e continuar dentro até fechar. Para voltar antes, clique em Tentar na próxima abertura.',
  other: 'Cliquei no botão de entrar do site e não entrei, e parei de tentar. Abra o sistema, entre pela tela e clique em Já entrei: assim eu aprendo de novo. Ou clique em Tentar na próxima abertura.',
};
const CANNOT = {
  code: 'Este site pede um código ou uma conferência a cada entrada. Isso só uma pessoa resolve.',
  keypad: 'Neste site a senha entra por um teclado desenhado na tela, e não consigo repetir isso.',
};
// Começo de endereço que não é de site, e o que ele abriria em um aparelho comum.
const APPS = { mailto: 'o programa de e-mail', tel: 'o telefone', sms: 'as mensagens do aparelho', whatsapp: 'o WhatsApp do aparelho' };
// Com uma saída escolhida, quem falhou pode ter sido ela, e não o site.
const loadFailed = (detail) =>
  state.opening && state.opening.exit && /^ERR_(PROXY|TUNNEL|SOCKS)_/.test(detail || '')
    ? `O site não abriu: a saída ${state.opening.exit} não chegou até ele (${detail}). Espere um instante e clique em Recarregar.`
    : `O site não abriu${detail ? ` (${detail})` : ''}. Confira o endereço em Configurar e clique em Recarregar.`;
const NOTICES = {
  load_failed: loadFailed,
  file_asked: () => 'O site pediu um arquivo. Clique em Arquivos para enviar.',
  download_started: (name) => `O site começou a baixar${name ? ` ${name}` : ' um arquivo'}. Ele aparece em Arquivos.`,
  download_done: (name) => `Download pronto${name ? `: ${name}` : ''}. Clique em Arquivos para baixar.`,
  download_failed: (name) => `O download${name ? ` de ${name}` : ''} falhou.`,
  download_too_large: (name) => `O download${name ? ` de ${name}` : ''} passou do limite de arquivos desta abertura e foi interrompido.`,
  page_crashed: () => 'A página travou. Clique em Recarregar.',
  print_started: () => 'Imprimindo em PDF. O arquivo aparece em Arquivos.',
  app_link: (scheme) => `O site tentou abrir ${APPS[scheme] || 'um aplicativo do aparelho'}. Aqui só funciona o que abre no navegador.`,
  field_invalid: (text) => text,
  site_said: (text) => (text ? `O site disse: ${text}` : ''),
  site_refused: (status) => `O site recusou um pedido desta tela${status ? ` (${status})` : ''}. Se continuar, ele pode estar bloqueando o endereço de internet ${state.opening && state.opening.exit ? `da saída ${state.opening.exit}` : 'da máquina da One Door'}.`,
};
const ENDED = {
  closed: (name) => [`${name} foi fechado.`, ''],
  idle: (name) => [`${name} fechou por falta de uso. O login continua guardado.`, ''],
  replaced: (name) => [`${name} foi fechado para abrir outro sistema.`, ''],
  memory: (name) => [`${name} passou do limite de memória e foi fechado.`, 'bad'],
  crashed: (name) => [`O navegador de ${name} parou de funcionar. Abra de novo.`, 'bad'],
  start_failed: (name) => [`Não deu para abrir ${name}. Tente de novo.`, 'bad'],
  exit_down: (name, { exit, reason }) => [
    `${name} não abriu: a saída ${exit} ${{ silent: 'não respondeu', site: 'não chegou ao site' }[reason] || 'não serve como proxy'}. Tente de novo em instantes ou escolha outra em Configurar.`,
    'bad',
  ],
  restart: () => ['A One Door foi reiniciada. Abra o sistema de novo.', 'bad'],
  not_found: () => ['O sistema foi excluído.', ''],
  login_required: (name) => [`${name} pediu login e a IA que ia usar fechou o sistema. Abra, entre de novo e clique em Já entrei.`, 'bad'],
};
const RESULTS = {
  closed: 'Fechado',
  idle: 'Fechou por falta de uso',
  replaced: 'Trocado por outro sistema',
  memory: 'Passou do limite de memória',
  crashed: 'O navegador parou',
  start_failed: 'Não abriu',
  exit_down: 'A saída para a internet não serviu',
  cancelled: 'Saiu da fila',
  restart: 'A One Door reiniciou',
  not_found: 'Sistema excluído',
  login_required: 'Pediu login',
};

function h(tag, props, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value === false || value == null) continue;
    if (key === 'class') el.className = value;
    else if (key === 'text') el.textContent = value;
    else if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (key in el) el[key] = value;
    else el.setAttribute(key, value);
  }
  for (const child of children.flat()) if (child != null && child !== false) el.append(child);
  return el;
}
// Troca o conteúdo de um elemento. Sem isto, um null na lista apareceria escrito na página.
function fill(el, ...children) {
  el.replaceChildren(...children.flat().filter((child) => child != null && child !== false));
}

async function api(path, body) {
  let response;
  try {
    response = await fetch(
      path,
      body === undefined
        ? { cache: 'no-store' }
        : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) },
    );
  } catch {
    throw Object.assign(new Error('network'), { code: 'network' });
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(data.error || 'failed'), { code: data.error || 'failed', data });
  return data;
}
function problem(error) {
  const data = error.data || {};
  if (error.code === 'mail_failed') {
    // A resposta do servidor ajuda quem configura, e só aparece quando o motivo não basta.
    const said = data.detail && ['other', 'envelope'].includes(data.reason) ? ` Resposta: ${data.detail}` : '';
    return (MAIL[data.reason] || MAIL.other) + said;
  }
  if (error.code === 'address_invalid' && data.address) return `${data.address} não parece um e-mail.`;
  if (error.code === 'too_large' && data.limitMb) return `Os arquivos de uma abertura podem somar até ${data.limitMb} MB.`;
  if (error.code === 'exit_down') return (EXIT[data.reason] || EXIT.silent)(data.exit);
  if (error.code === 'exit_in_use') return `Ainda ${data.systems.length > 1 ? 'saem' : 'sai'} por ela: ${data.systems.join(', ')}. Troque a saída em Configurar antes de excluir.`;
  return ERRORS[error.code] || ERRORS.failed;
}

let flashTimer = null;
function flash(text, kind) {
  const box = $('flash');
  clearTimeout(flashTimer);
  box.textContent = text;
  box.className = 'flash' + (kind ? ' ' + kind : '');
  box.hidden = !text;
  if (text) flashTimer = setTimeout(() => (box.hidden = true), 12000);
}

let toastTimer = null;
function toast(text) {
  if (!text) return;
  const box = $('toast');
  clearTimeout(toastTimer);
  box.textContent = text;
  box.hidden = false;
  toastTimer = setTimeout(() => (box.hidden = true), 7000);
}

function ago(time) {
  const seconds = Math.max(0, (state.now - time + (Date.now() - stateAt)) / 1000);
  if (seconds < 60) return 'agora';
  if (seconds < 3600) return `há ${Math.floor(seconds / 60)} min`;
  if (seconds < 86400) return `há ${Math.floor(seconds / 3600)} h`;
  const days = Math.floor(seconds / 86400);
  return days === 1 ? 'há 1 dia' : `há ${days} dias`;
}

const day = (time) =>
  new Date(time).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit' });

function size(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1048576) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1048576).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} MB`;
}

function shortAddress(address) {
  try {
    const url = new URL(address);
    return url.host + (url.pathname === '/' ? '' : url.pathname);
  } catch {
    return '';
  }
}

// ---- Conversa com o servidor ----

const tell = (message) => socket && socket.readyState === 1 && socket.send(JSON.stringify(message));

function connect() {
  socket = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws');
  socket.binaryType = 'blob';
  socket.onopen = () => {
    $('offline').hidden = true;
    fresh = true;
    if (inScreen) tell({ t: 'watch', on: true });
  };
  socket.onmessage = (event) => {
    if (typeof event.data !== 'string') return paint(event.data);
    let message;
    try {
      message = JSON.parse(event.data);
    } catch {
      return;
    }
    heard(message);
  };
  socket.onclose = () => {
    $('offline').hidden = false;
    setTimeout(connect, 1500);
  };
}

function heard(message) {
  if (message.t === 'state') {
    const first = !state;
    const reconnected = fresh && !first;
    fresh = false;
    const before = state && state.opening;
    state = message.state;
    counted = !!message.you;
    stateAt = Date.now();
    const open = state.opening;
    // Navegador novo (outra abertura, ou o mesmo sistema reaberto para o teste): a imagem antiga não vale mais.
    const restarted = open && before && open.state !== before.state && (open.state === 'starting' || open.state === 'testing');
    if (open && (!before || before.id !== open.id || restarted)) gotFrame = false;
    deadline = open && open.closesIn != null ? Date.now() + open.closesIn * 1000 : 0;
    if (wanted && open && open.id === wanted) {
      wanted = null;
      enter();
    } else if (wanted && reconnected && !state.waiting.some((w) => w.id === wanted)) {
      // A página ficou sem conexão (celular bloqueado, por exemplo) e o pedido saiu da fila.
      wanted = null;
      flash('Seu pedido saiu da fila porque esta página ficou sem conexão. Clique em Abrir de novo.', 'bad');
    }
    if (first && location.hash === '#tela') {
      if (open) enter();
      else history.replaceState(null, '', location.pathname);
    }
    render();
  } else if (message.t === 'cursor') $('view').style.cursor = message.value;
  else if (message.t === 'notice') toast(NOTICES[message.code] ? NOTICES[message.code](message.detail) : '');
  else if (message.t === 'clip') clip(message.text);
  else if (message.t === 'ended') {
    ended.set(message.id, message);
    if (ended.size > 20) ended.delete(ended.keys().next().value);
    finished(message);
  }
}

// Uma abertura terminou. Quem estava nela, ou esperando por ela, fica sabendo o motivo. Quem mandou fechar já sabe, e só
// recebe a confirmação de que os arquivos saíram do disco.
function finished(end) {
  const watching = inScreen && state && state.opening && state.opening.id === end.id;
  const own = closing === end.id;
  const mine = watching || own || wanted === end.id;
  if (wanted === end.id) wanted = null;
  if (mine && (!own || end.files) && ENDED[end.result]) {
    const [text, kind] = ENDED[end.result](end.name, end);
    const files = end.files > 1 ? ' Os arquivos desta abertura foram apagados.' : ' O arquivo desta abertura foi apagado.';
    pendingEnd = { id: end.id, text: text + (end.files ? files : ''), kind };
  }
  // Quem está na tela vê o aviso quando ela sair de cena ou trocar de sistema.
  if (!inScreen) showEnd();
}

function showEnd() {
  if (!pendingEnd) return;
  flash(pendingEnd.text, pendingEnd.kind);
  pendingEnd = null;
}

// ---- Lista de sistemas ----

// Com o usuário e a senha guardados, e sem falha desde então.
const alone = ({ login }) => login.saved && !login.paused;
// Quando entrar é só clicar no botão do site, aceitar a oferta não pede valor nenhum.
const armAlone = (system) => api(`/api/systems/${system.id}/login`, { values: {} });

// O que vale para o sistema além do estado do login: os tipos, a saída para a internet e a entrada automática.
function chips(system) {
  const { login, types, asks, exit } = system;
  return [
    ...types.map((type) => h('span', { class: 'chip', text: type })),
    exit ? h('span', { class: 'chip exit', text: `Sai por ${exit}` }) : null,
    alone(system) && !asks ? h('span', { class: 'chip alone', text: 'Entra sozinha' }) : null,
    // O contrário de "Entra sozinha": o motivo e o que fazer estão em Configurar.
    login.saved && login.paused ? h('span', { class: 'chip stopped', text: login.paused === 'refused' && !login.click ? 'Senha recusada' : 'Não entra sozinha' }) : null,
  ].filter(Boolean);
}

function pill(system) {
  const open = state.opening;
  if (open && open.system === system.id && open.state !== 'closing') return ['open', 'Aberto agora'];
  if (system.state === 'new') return ['new', 'Novo, sem login'];
  if (system.asks && alone(system)) return ['connected', 'Entra sozinha'];
  if (system.asks) return ['asks', 'Pede login toda vez'];
  if (system.state === 'connected') return ['connected', 'Conectado'];
  return ['login', 'Precisa de login'];
}

function render() {
  if (!state) return;
  $('version').textContent = `· v${state.version}`;
  renderNow();
  renderList();
  renderScreen();
  if (redraw) redraw();
}

function renderNow() {
  const box = $('now');
  const open = state.opening;
  const queued = state.waiting.find((w) => w.id === wanted);
  box.hidden = !open && !queued;
  if (box.hidden) return;
  const parts = [];
  if (open) {
    let title = `Aberto agora: ${open.name}`;
    if (open.state === 'starting') title = `Abrindo ${open.name}…`;
    else if (open.state === 'closing') title = `Fechando ${open.name}…`;
    else if (open.state === 'testing') title = `Testando o login de ${open.name}…`;
    else if (open.state === 'signing') title = `Entrando em ${open.name}…`;
    const detail = [open.actor === 'ai' ? 'Aberto por uma IA' : 'Aberto por uma pessoa'];
    if (open.since) detail.push(ago(open.since));
    if (state.watching) detail.push(state.watching === 1 ? '1 tela vendo' : `${state.watching} telas vendo`);
    const others = state.waiting.filter((w) => w.id !== wanted);
    parts.push(
      h(
        'div',
        { class: 'text' },
        h('h2', { text: title }),
        h('p', { text: detail.join(' · ') }),
        others.length ? h('p', { text: `Na fila: ${others.map((w) => w.name).join(', ')}` }) : null,
      ),
      h(
        'div',
        { class: 'actions' },
        h('button', { type: 'button', text: 'Ver tela', onclick: enter }),
        open.state === 'closing' ? null : h('button', { type: 'button', class: 'danger', text: 'Fechar', onclick: () => closeOpening(open) }),
      ),
    );
  }
  if (queued) {
    parts.push(
      h(
        'div',
        { class: 'text' },
        h('h2', { text: `Você está na fila para abrir ${queued.name}` }),
        h('p', { text: 'A tela abre sozinha quando chegar a vez. Deixe esta página aberta.' }),
      ),
      h(
        'div',
        { class: 'actions' },
        h('button', {
          type: 'button',
          class: 'light',
          text: 'Sair da fila',
          onclick: () => {
            const id = wanted;
            wanted = null;
            api(`/api/openings/${id}/close`, {}).catch(() => {});
            render();
          },
        }),
      ),
    );
  }
  fill(box, parts);
}

function renderList() {
  const list = $('list');
  $('count').textContent = String(state.systems.length);
  if (!state.systems.length) {
    fill(
      list,
      h(
        'div',
        { class: 'empty' },
        h('strong', { text: 'Nenhum sistema cadastrado' }),
        'Clique em Adicionar sistema, informe o endereço da página de login e entre uma vez.',
      ),
    );
    return;
  }
  const open = state.opening;
  fill(
    list,
    state.systems.map((system) => {
      const [kind, label] = pill(system);
      const isOpen = open && open.system === system.id && open.state !== 'closing';
      const marks = chips(system);
      return h(
        'div',
        { class: 'row' },
        h(
          'div',
          null,
          h('strong', { text: system.name }),
          h('small', { text: shortAddress(system.url) }),
          marks.length ? h('div', { class: 'chips' }, marks) : null,
        ),
        h(
          'div',
          null,
          h('span', { class: `pill ${kind}`, text: label }),
          h('small', { text: system.openedAt ? `Aberto pela última vez ${ago(system.openedAt)}` : 'Nunca aberto' }),
        ),
        h(
          'div',
          { class: 'actions' },
          h('button', { type: 'button', text: isOpen ? 'Ver tela' : 'Abrir', onclick: () => (isOpen ? enter() : openSystem(system)) }),
          h('button', { type: 'button', class: 'light', text: 'Configurar', onclick: () => systemForm(system) }),
        ),
      );
    }),
  );
}

async function openSystem(system, how = {}) {
  try {
    const { opening } = await api('/api/open', { system: system.id, ...how });
    hide();
    // A situação chega por outro caminho, antes ou depois desta resposta.
    wanted = opening.id;
    if (ended.has(opening.id)) finished(ended.get(opening.id));
    else if (state.opening && state.opening.id === wanted) {
      wanted = null;
      return enter();
    }
    render();
  } catch (error) {
    if (error.code === 'busy' && error.data.opening) return askBusy(system, error.data.opening);
    hide();
    flash(problem(error), 'bad');
  }
}

function askBusy(system, busy) {
  const ai = busy.actor === 'ai';
  show(
    h('h2', { id: 'dialog-title', text: `${busy.name} está aberto agora` }),
    h('p', {
      text: ai
        ? `Uma IA está usando ${busy.name}. Só um sistema fica aberto por vez. Trocar agora interrompe o trabalho dela.`
        : `Só um sistema fica aberto por vez. Você pode esperar ${busy.name} fechar ou trocar agora.`,
    }),
    h(
      'div',
      { class: 'buttons' },
      h('button', { type: 'button', class: 'light left', text: 'Cancelar', onclick: hide }),
      h('button', { type: 'button', class: 'light', text: 'Trocar agora', onclick: () => openSystem(system, { replace: true }) }),
      h('button', { type: 'button', text: 'Esperar a vez', onclick: () => openSystem(system, { wait: true }) }),
    ),
  );
}

// "how" traz o que a pessoa já respondeu: fechar para todos (all) e fechar com o login pela metade (anyway).
async function closeOpening(open, how = {}) {
  if (!how.all && !how.anyway && open.state !== 'starting') {
    const others = state.watching > (counted ? 1 : 0);
    if (open.actor === 'ai' || others) {
      return show(
        h('h2', { id: 'dialog-title', text: `Fechar ${open.name}?` }),
        h('p', {
          text:
            open.actor === 'ai'
              ? 'Uma IA está usando este sistema. Fechar interrompe o trabalho dela.'
              : 'Outras telas estão vendo este sistema. Fechar encerra para todos. O login continua guardado.',
        }),
        h(
          'div',
          { class: 'buttons' },
          h('button', { type: 'button', class: 'light', text: 'Cancelar', onclick: hide }),
          h('button', { type: 'button', class: 'danger', text: 'Fechar para todos', onclick: () => closeOpening(open, { all: true }) }),
        ),
      );
    }
  }
  hide();
  closing = open.id;
  try {
    // O servidor olha a tela antes de fechar, e recusa se alguém começou a entrar e ainda não confirmou.
    await api(`/api/openings/${open.id}/close`, { ask: !how.anyway });
  } catch (error) {
    if (error.code !== 'not_found') closing = null;
    if (error.code === 'login_pending') return askHalfway(open, error.data.note);
    if (error.code !== 'not_found') flash(problem(error), 'bad');
  }
}

// Fechar logo depois de entrar pode perder o login: alguns sites ainda estão gravando o que precisam para lembrar dele.
function askHalfway(open, note) {
  show(
    h('h2', { id: 'dialog-title', text: `O login de ${open.name} ainda não foi confirmado` }),
    h('p', {
      text: 'Se você já entrou, espere o site terminar de carregar e clique em Já entrei. Fechando agora, ele pode pedir login de novo na próxima vez.',
    }),
    h(
      'div',
      { class: 'buttons' },
      h('button', { type: 'button', class: 'light left', text: 'Continuar aqui', onclick: hide }),
      h('button', { type: 'button', class: 'danger', text: 'Fechar assim mesmo', onclick: () => closeOpening(open, { anyway: true }) }),
      h('button', {
        type: 'button',
        text: 'Já entrei',
        onclick: () => {
          hide();
          enter();
          confirmLogin(open.id, note === 'confirm');
        },
      }),
    ),
  );
}

// "Já entrei". Depois do teste de fechar e abrir de novo, falta só a resposta de que a pessoa continua dentro.
async function confirmLogin(id, tested) {
  const button = $('signed');
  button.disabled = true;
  try {
    await api(`/api/openings/${id}/${tested ? 'confirm' : 'signed-in'}`, tested ? { inside: true } : {});
  } catch (error) {
    // O teste pode demorar mais do que um proxy no caminho espera. Ele continua, e a tela mostra o resultado.
    const testing = state.opening && state.opening.id === id && state.opening.state === 'testing';
    if (error.code !== 'network' && !testing) toast(problem(error));
  }
  button.disabled = false;
}

// ---- Janelas ----

const dialog = $('dialog');
let redraw = null; // a janela aberta quer ser redesenhada quando a situação mudar
function show(...content) {
  dialog.className = '';
  redraw = null;
  fill($('content'), content);
  if (!dialog.open) dialog.showModal();
  // Ao abrir, o navegador põe o foco no primeiro campo. No celular isso abriria o teclado em cima da janela.
  const focused = document.activeElement;
  if (touchDevice && focused && dialog.contains(focused) && /^(INPUT|TEXTAREA)$/.test(focused.tagName)) focused.blur();
}
// A janela fechou sobre a tela de um sistema: o teclado volta para ele. Com um aviso do site na frente, vale o campo de resposta.
function handBack() {
  if (dialog.open) return; // outra janela já abriu no lugar
  redraw = null;
  if (inScreen && !touchDevice && $('veil').hidden) typing.focus({ preventScroll: true });
}
dialog.addEventListener('close', handBack);
function hide() {
  if (!dialog.open) return;
  dialog.close();
  handBack();
}
dialog.addEventListener('click', (event) => event.target === dialog && hide());

// Ações que apagam pedem um segundo clique.
function twice(button, label, run) {
  let armed = false;
  let timer = null;
  const first = button.textContent;
  button.addEventListener('click', () => {
    if (!armed) {
      armed = true;
      button.textContent = label;
      timer = setTimeout(() => {
        armed = false;
        button.textContent = first;
      }, 5000);
      return;
    }
    clearTimeout(timer);
    button.disabled = true;
    run();
  });
  return button;
}

function systemForm(system) {
  const editing = !!system;
  const name = h('input', { type: 'text', value: editing ? system.name : '', maxLength: 60, autocomplete: 'off', id: 'f-name' });
  const address = h('input', {
    type: 'text',
    value: editing ? system.url : '',
    placeholder: 'https://',
    autocomplete: 'off',
    autocapitalize: 'off',
    spellcheck: false,
    inputMode: 'url',
    id: 'f-url',
  });
  const types = h('input', {
    type: 'text',
    value: editing ? system.types.join(', ') : '',
    autocomplete: 'off',
    autocapitalize: 'off',
    spellcheck: false,
    id: 'f-types',
  });
  // Só há o que escolher quando alguém cadastrou uma saída em Configurações.
  const exits = state.exits || [];
  const exit = exits.length
    ? h(
        'select',
        { id: 'f-exit' },
        h('option', { value: '', text: 'A da máquina da One Door' }),
        exits.map((way) => h('option', { value: way.name, text: way.name })),
      )
    : null;
  if (exit && editing) exit.value = system.exit || '';
  const trouble = h('div', { class: 'problem', role: 'alert', hidden: true });
  const save = h('button', { type: 'submit', text: editing ? 'Salvar' : 'Adicionar' });
  const fail = (error) => {
    trouble.textContent = problem(error);
    trouble.hidden = false;
  };
  const known = (state.types || []).map((type) =>
    h('button', {
      type: 'button',
      text: type,
      onclick: () => {
        const have = types.value
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean);
        if (!have.includes(type)) types.value = [...have, type].join(', ');
      },
    }),
  );
  const parts = [
    h('h2', { id: 'dialog-title', text: editing ? `Configurar ${system.name}` : 'Adicionar sistema' }),
    editing ? null : h('p', { text: 'Qualquer site serve. Depois de adicionar, clique em Abrir e entre uma vez.' }),
    h('label', { for: 'f-name' }, 'Nome', h('small', { text: 'Como você chama este acesso. Exemplo: WhatsApp Vendas.' }), name),
    h('label', { for: 'f-url' }, 'Endereço', h('small', { text: 'A página onde você faz o login.' }), address),
    h(
      'label',
      { for: 'f-types' },
      'Tipos (opcional)',
      h('small', {
        text: 'Separe com vírgula. Exemplo: mensageria, whatsapp. O tipo diz quais automações valem para o sistema. Sem tipo, ele é genérico.',
      }),
      types,
    ),
    known.length ? h('div', { class: 'suggest' }, known) : null,
    exit
      ? h(
          'label',
          { for: 'f-exit' },
          'Saída para a internet',
          h('small', { text: 'Por onde o navegador chega a este site. Uma troca vale na próxima vez que ele abrir, e o site pode pedir login de novo.' }),
          exit,
        )
      : null,
    trouble,
    h(
      'div',
      { class: 'buttons' },
      h('button', { type: 'button', class: 'light', text: 'Cancelar', onclick: hide }),
      save,
    ),
  ];
  if (editing) {
    const busy = (state.opening && state.opening.system === system.id) || state.waiting.some((w) => w.system === system.id);
    const act = async (path, done) => {
      try {
        await api(path, {});
        hide();
        flash(done, 'good');
      } catch (error) {
        fail(error);
      }
    };
    const forget = twice(h('button', { type: 'button', class: 'danger', text: 'Esquecer login', disabled: busy }), 'Confirmar: apagar o login', () =>
      act(`/api/systems/${system.id}/forget`, `O login de ${system.name} foi apagado. Abra o sistema para entrar de novo.`),
    );
    const remove = twice(h('button', { type: 'button', class: 'danger', text: 'Excluir sistema', disabled: busy }), 'Confirmar: excluir', () =>
      act(`/api/systems/${system.id}/delete`, `${system.name} foi excluído.`),
    );
    const retest = system.asks
      ? h('button', {
          type: 'button',
          class: 'light',
          text: 'Testar de novo',
          onclick: async () => {
            try {
              await api(`/api/systems/${system.id}`, { asks: false });
              hide();
              flash('Na próxima vez que você clicar em Já entrei, o teste de fechar e abrir roda de novo.', 'good');
            } catch (error) {
              fail(error);
            }
          },
        })
      : null;
    const notes = h('div', { class: 'notes' });
    const note = h('textarea', { class: 'field', id: 'f-note', rows: 2, maxLength: 1000, 'aria-label': 'Nova anotação' });
    // O problema de uma anotação aparece junto dela, e não lá em cima, perto do Salvar.
    const noteTrouble = h('div', { class: 'problem', role: 'alert', hidden: true });
    const noteFail = (error) => {
      noteTrouble.textContent = problem(error);
      noteTrouble.hidden = false;
    };
    const drawNotes = (list) =>
      fill(
        notes,
        list.map((n) =>
          h(
            'div',
            { class: 'note' },
            h('p', { text: n.text }),
            h(
              'div',
              null,
              h('small', { text: `${n.actor === 'ai' ? 'Anotado por uma IA' : 'Anotado por uma pessoa'} em ${day(n.at)}` }),
              h('button', {
                type: 'button',
                class: 'link',
                text: 'Remover',
                onclick: () => api(`/api/systems/${system.id}/notes/${n.id}/delete`, {}).then((found) => drawNotes(found.notes), noteFail),
              }),
            ),
          ),
        ),
      );
    api(`/api/systems/${system.id}/notes`).then((found) => drawNotes(found.notes), () => {});
    const addNote = h('button', {
      type: 'button',
      class: 'light',
      text: 'Anotar',
      onclick: async () => {
        noteTrouble.hidden = true;
        try {
          drawNotes((await api(`/api/systems/${system.id}/notes`, { text: note.value })).notes);
          note.value = '';
        } catch (error) {
          noteFail(error);
        }
      },
    });
    parts.push(
      aloneZone(system, fail),
      h(
        'div',
        { class: 'zone' },
        h('h3', { text: 'Anotações' }),
        h('p', { text: 'O que vale lembrar sobre este sistema: onde fica cada coisa, o que evitar. As IAs leem as anotações cada vez que abrem o sistema, e também anotam o que descobrem.' }),
        notes,
        note,
        noteTrouble,
        h('div', { class: 'buttons' }, addNote),
      ),
      h(
        'div',
        { class: 'zone' },
        h('h3', { text: 'Login guardado' }),
        h('p', {
          text: busy
            ? 'Feche o sistema para apagar o login ou excluir o cadastro.'
            : system.asks
              ? 'Este site pede login a cada abertura. Esquecer login apaga o que está guardado, inclusive o usuário e a senha. O cadastro fica.'
              : 'Esquecer login apaga o que está guardado neste navegador, inclusive o usuário e a senha. O cadastro fica.',
        }),
        h('div', { class: 'buttons' }, retest, forget, remove),
      ),
    );
  }
  const form = h('form', {
    onsubmit: async (event) => {
      event.preventDefault();
      save.disabled = true;
      trouble.hidden = true;
      try {
        const body = { name: name.value, url: address.value, types: types.value, ...(exit ? { exit: exit.value } : {}) };
        await api(editing ? `/api/systems/${system.id}` : '/api/systems', body);
        hide();
        flash(
          editing ? 'Cadastro salvo.' : `${name.value.trim()} foi adicionado. Clique em Abrir para fazer o primeiro login.`,
          'good',
        );
      } catch (error) {
        fail(error);
      }
      save.disabled = false;
    },
  });
  form.append(...parts.filter(Boolean));
  show(form);
  if (!editing) name.focus();
}

// Em Configurar: se a One Door entra sozinha neste sistema, por que não, e o que dá para fazer.
function aloneZone(system, fail) {
  const { login } = system;
  const run = (path, done) => async () => {
    try {
      await api(`/api/systems/${system.id}/login/${path}`, {});
      hide();
      flash(done, 'good');
    } catch (error) {
      fail(error);
    }
  };
  const change = (text) => h('button', { type: 'button', class: 'light', text, disabled: !login.can, onclick: () => loginForm(system) });
  // Só o clique no botão do site: não há usuário nem senha guardados aqui, e nada para trocar.
  const { click } = login;
  const drop = () =>
    click
      ? twice(h('button', { type: 'button', class: 'danger', text: 'Parar de entrar sozinha' }), 'Confirmar: parar', run('forget', `A One Door não entra mais sozinha em ${system.name}.`))
      : twice(h('button', { type: 'button', class: 'danger', text: 'Apagar a senha' }), 'Confirmar: apagar', run('forget', `O usuário e a senha de ${system.name} foram apagados.`));
  const resume = () => h('button', { type: 'button', class: 'light', text: 'Tentar na próxima abertura', onclick: run('resume', 'Na próxima vez que o site pedir login, a One Door tenta de novo.') });
  let text;
  let buttons = [];
  if (login.saved && login.paused) {
    text = click ? PAUSED_CLICK[login.paused] || PAUSED_CLICK.other : `${PAUSED[login.paused] || PAUSED.stopped}${login.why ? ` ${CANNOT[login.why] || ''}` : ''}`;
    buttons = click ? [drop(), resume()] : [drop(), resume(), change('Trocar a senha')];
  } else if (login.saved) {
    text = click
      ? 'Quando o site pede login, a One Door clica no botão de entrar dele. O usuário e a senha ficam com o site, que lembra os dois.'
      : 'Quando o site pede login, a One Door entra com o usuário e a senha guardados.';
    buttons = click ? [drop()] : [drop(), change('Trocar a senha')];
  } else if (login.can && click) {
    text = 'A One Door já viu como se entra neste site: basta o botão de entrar dele, porque o site lembra o usuário e a senha. Se você quiser, ela clica sozinha quando o site pedir login.';
    const arm = async () => {
      try {
        await armAlone(system);
        hide();
        flash(`Pronto. Quando ${system.name} pedir login, a One Door entra sozinha.`, 'good');
      } catch (error) {
        fail(error);
      }
    };
    buttons = [h('button', { type: 'button', class: 'light', text: 'Entrar sozinha', onclick: arm })];
  } else if (login.can) {
    text = 'A One Door já viu como se entra neste site. Guarde o usuário e a senha, e ela entra sozinha quando o site pedir login.';
    buttons = [change('Guardar usuário e senha')];
  } else if (login.why) text = CANNOT[login.why];
  else {
    text =
      'Em um site com usuário e senha, a One Door pode entrar sozinha. Para aprender, ela precisa ver um login: abra o sistema, entre pela tela e clique em Já entrei. Se você já está dentro, saia do site antes. QR e código não têm o que guardar.';
  }
  return h('div', { class: 'zone' }, h('h3', { text: 'Entrar sozinha' }), h('p', { text }), buttons.length ? h('div', { class: 'buttons' }, buttons) : null);
}

// Mais uma tentativa com a senha guardada. A situação que chega do servidor conta o resto.
const signIn = (open) => api(`/api/openings/${open.id}/signin`, {});

// O usuário e a senha de um sistema, com os nomes que o próprio site usa. Só entram: nenhuma resposta os traz de volta.
async function loginForm(system) {
  let login;
  try {
    ({ login } = await api(`/api/systems/${system.id}/login`));
  } catch (error) {
    return (inScreen ? toast : flash)(problem(error), 'bad');
  }
  const inputs = login.fields.map((field, at) => [
    field,
    h('input', {
      type: field.secret ? 'password' : 'text',
      id: `l-${at}`,
      maxLength: 500,
      autocomplete: field.secret ? 'new-password' : 'off',
      autocapitalize: 'off',
      spellcheck: false,
      placeholder: login.saved && !(login.paused === 'changed' || login.paused === 'secret') ? 'Guardado. Deixe em branco para manter.' : '',
    }),
  ]);
  const reveal = h('input', {
    type: 'checkbox',
    id: 'l-reveal',
    onchange: () => {
      for (const [field, input] of inputs) if (field.secret) input.type = reveal.checked ? 'text' : 'password';
    },
  });
  const trouble = h('div', { class: 'problem', role: 'alert', hidden: true });
  const save = h('button', { type: 'submit', text: 'Guardar' });
  const form = h(
    'form',
    {
      autocomplete: 'off',
      onsubmit: async (event) => {
        event.preventDefault();
        save.disabled = true;
        trouble.hidden = true;
        try {
          await api(`/api/systems/${system.id}/login`, { values: Object.fromEntries(inputs.map(([field, input]) => [field.key, input.value])) });
          hide();
          const open = state.opening;
          // O site está pedindo login agora: a senha nova já é usada.
          if (inScreen && open && open.system === system.id && open.state === 'open' && open.verdict !== 'inside') {
            await signIn(open).catch((error) => toast(problem(error)));
          } else (inScreen ? toast : flash)(`Pronto. Quando ${system.name} pedir login, a One Door entra sozinha.`, 'good');
        } catch (error) {
          trouble.textContent = problem(error);
          trouble.hidden = false;
        }
        save.disabled = false;
      },
    },
    h('h2', { id: 'dialog-title', text: login.saved ? 'Trocar o usuário e a senha' : 'Guardar usuário e senha' }),
    h('p', {
      text: `São os dados de entrada de ${system.name}. Quando o site pedir login, a One Door digita e entra. Eles ficam cifrados na máquina dela e não voltam a aparecer aqui.`,
    }),
    inputs.map(([field, input]) => h('label', { for: input.id }, field.label, input)),
    h('label', { class: 'choice', for: 'l-reveal' }, reveal, h('span', { text: 'Mostrar a senha enquanto digito' })),
    trouble,
    h('div', { class: 'buttons' }, h('button', { type: 'button', class: 'light', text: 'Cancelar', onclick: hide }), save),
  );
  show(form);
  if (!touchDevice && inputs.length) inputs[0][1].focus();
}

function showHelp() {
  show(
    h('h2', { id: 'dialog-title', text: 'Como usar' }),
    h(
      'ol',
      { class: 'steps' },
      h('li', { text: 'Adicionar sistema: dê um nome e informe o endereço da página de login. Qualquer site serve.' }),
      h('li', { text: 'Abrir: a tela do sistema aparece aqui. Entre do jeito que o site pedir: senha, QR ou código.' }),
      h('li', {
        text: 'Já entrei: a One Door fecha, abre de novo e pergunta se você continua dentro. Assim ela aprende a reconhecer quando o login cai.',
      }),
      h('li', {
        text: 'Entrar sozinha: depois de um login com usuário e senha, a One Door oferece guardar os dois. Quando o site pedir login, ela entra sem ajuda. Se ele recusar, ela tenta uma vez só e avisa.',
      }),
      h('li', { text: 'Sair por uma VPN: cadastre a saída em Configurações e, no Configurar do sistema, escolha por qual delas ele chega ao site.' }),
      h('li', { text: `Um sistema fica aberto por vez. Sem uso por ${Math.round(state.idleSeconds / 60)} minutos, ele fecha sozinho e o login continua guardado.` }),
      h('li', { text: 'Todos que estão nesta página veem e usam a mesma tela.' }),
      h('li', {
        text: 'Arquivos: quando o site baixa ou pede um arquivo, o botão Arquivos aparece na tela do sistema. O que o site manda imprimir vira um PDF ali. Quando o sistema fecha, os arquivos são apagados.',
      }),
      h('li', {
        text: 'As IAs usam os mesmos sistemas, pelo terminal da máquina da One Door. Para uma delas aprender, peça que rode "node onedoor.js guide" na pasta do programa.',
      }),
      h('li', {
        text: 'Quando uma IA encontra um login caído, a One Door avisa por e-mail quem estiver em Configurações, se houver alguém. Sai um aviso por queda.',
      }),
      h('li', {
        text: 'No celular: um dedo rola a página, um toque clica, segurar e arrastar seleciona, dois dedos aproximam. O botão Teclado abre o teclado.',
      }),
    ),
    h('div', { class: 'buttons' }, h('button', { type: 'button', text: 'Entendi', onclick: hide })),
  );
}

async function showHistory() {
  let openings;
  try {
    ({ openings } = await api('/api/history?limit=60'));
  } catch (error) {
    return flash(problem(error), 'bad');
  }
  const when = (time) =>
    new Date(time).toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  const lasted = (o) => {
    if (!o.startedAt) return '';
    const seconds = Math.round((o.endedAt - o.startedAt) / 1000);
    return seconds < 90 ? `${seconds} s` : `${Math.round(seconds / 60)} min`;
  };
  show(
    h('h2', { id: 'dialog-title', text: 'Histórico' }),
    h('p', { text: 'As últimas aberturas, no horário deste aparelho.' }),
    openings.length
      ? h(
          'div',
          { class: 'scroll' },
          h(
            'table',
            { class: 'log' },
            h('thead', null, h('tr', null, ['Quando', 'Sistema', 'Quem abriu', 'Tempo', 'Como terminou'].map((text) => h('th', { text })))),
            h(
              'tbody',
              null,
              openings.map((o) =>
                h(
                  'tr',
                  null,
                  h('td', { text: when(o.startedAt || o.askedAt) }),
                  h('td', { class: 'name', text: o.name }),
                  h('td', { text: o.actor === 'ai' ? 'IA' : 'Pessoa' }),
                  h('td', { text: lasted(o) }),
                  h('td', { text: RESULTS[o.result] || o.result || '' }),
                ),
              ),
            ),
          ),
        )
      : h('p', { text: 'Nenhuma abertura ainda.' }),
    h('div', { class: 'buttons' }, h('button', { type: 'button', text: 'Fechar', onclick: hide })),
  );
  dialog.className = 'wide';
}

const plain = { autocomplete: 'off', autocapitalize: 'off', spellcheck: false };

// As saídas que um sistema pode usar no lugar da que a máquina da One Door tem. Cada botão vale na hora, sem o Salvar da janela.
// "keep" é para ele: guarda o que foi digitado aqui e ainda não foi adicionado.
function exitsZone(exits) {
  const name = h('input', { type: 'text', id: 's-exit', maxLength: 30, ...plain });
  const address = h('input', { type: 'text', id: 's-exit-url', placeholder: 'http://127.0.0.1:8888', inputMode: 'url', ...plain });
  const list = h('div', { class: 'notes' });
  const trouble = h('div', { class: 'problem', role: 'alert', hidden: true });
  const done = h('div', { class: 'done', role: 'status', hidden: true });
  const add = h('button', { type: 'button', class: 'light' });
  const cancel = h('button', { type: 'button', class: 'link', text: 'Cancelar', onclick: () => edit(null) });
  let editing = null;
  function edit(exit) {
    editing = exit;
    name.value = exit ? exit.name : '';
    address.value = exit ? exit.url : '';
    add.textContent = exit ? 'Salvar saída' : 'Adicionar saída';
    cancel.hidden = !exit;
    if (exit) address.focus();
  }
  const draw = (found) =>
    fill(
      list,
      found.map((exit) =>
        h(
          'div',
          { class: 'note' },
          h('p', null, h('strong', { text: exit.name }), ` ${exit.url}`),
          h(
            'div',
            null,
            h('small', { text: exit.systems.length ? `Usada por ${exit.systems.join(', ')}` : 'Nenhum sistema sai por ela' }),
            h(
              'span',
              null,
              h('button', { type: 'button', class: 'link', text: 'Testar', onclick: () => run(() => check(exit)) }),
              h('button', { type: 'button', class: 'link', text: 'Alterar', onclick: () => edit(exit) }),
              twice(h('button', { type: 'button', class: 'link', text: 'Excluir' }), 'Confirmar', () => run(() => drop(exit))),
            ),
          ),
        ),
      ),
    );
  const refresh = async () => draw((await api('/api/exits')).exits);
  async function keep() {
    if (!name.value.trim() && !address.value.trim()) return null;
    const { exit } = await api(editing ? `/api/exits/${editing.id}` : '/api/exits', { name: name.value, url: address.value });
    edit(null);
    await refresh();
    return exit;
  }
  async function check(exit) {
    const { reached } = await api(`/api/exits/${exit.id}/check`, {});
    return reached ? `${exit.name} respondeu e chegou ao endereço de ${reached}.` : `${exit.name} respondeu. Agora, no Configurar de cada sistema, escolha quais saem por ela.`;
  }
  async function drop(exit) {
    await api(`/api/exits/${exit.id}/delete`, {});
    if (editing && editing.id === exit.id) edit(null);
    await refresh();
    return `${exit.name} foi excluída.`;
  }
  async function run(work) {
    add.disabled = true;
    trouble.hidden = done.hidden = true;
    try {
      done.textContent = await work();
      done.hidden = false;
    } catch (error) {
      trouble.textContent = problem(error);
      trouble.hidden = false;
    }
    add.disabled = false;
  }
  // Sem nada digitado, o servidor diz o que falta.
  add.addEventListener('click', () => run(async () => check((await keep()) || (await api('/api/exits', {})).exit)));
  for (const input of [name, address]) {
    input.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      add.click();
    });
  }
  edit(null);
  draw(exits);
  const zone = h(
    'div',
    { class: 'zone' },
    h('h3', { text: 'Saídas para a internet' }),
    h('p', {
      text: 'Se a máquina da One Door tem uma VPN que oferece um proxy, cadastre o endereço dele aqui. Depois, no Configurar de cada sistema, escolha quais saem por ela. Os outros continuam como estão.',
    }),
    list,
    h('label', { for: 's-exit' }, 'Nome', h('small', { text: 'Como ela aparece em Configurar. Exemplo: VPN Brasil.' }), name),
    h('label', { for: 's-exit-url' }, 'Endereço do proxy', h('small', { text: 'Começa com http:// ou socks5:// e termina com a porta. Sem usuário e senha.' }), address),
    trouble,
    done,
    h('div', { class: 'buttons' }, add, cancel),
  );
  return { zone, keep };
}

async function showSettings() {
  let settings;
  let folder;
  let exits;
  try {
    [{ settings }, { data: folder }, { exits }] = await Promise.all([api('/api/settings'), api('/api/version'), api('/api/exits')]);
  } catch (error) {
    return flash(problem(error), 'bad');
  }
  const ways = exitsZone(exits);
  const to = h('input', { type: 'text', id: 's-to', value: settings.to.join(', '), inputMode: 'email', ...plain });
  const address = h('input', { type: 'text', id: 's-address', value: settings.address || location.origin + '/', inputMode: 'url', ...plain });
  const host = h('input', { type: 'text', id: 's-host', value: settings.host, placeholder: 'smtp.exemplo.com.br', ...plain });
  const port = h('input', { type: 'text', id: 's-port', value: String(settings.port), inputMode: 'numeric', ...plain });
  const user = h('input', { type: 'text', id: 's-user', value: settings.user, ...plain });
  const password = h('input', {
    type: 'password',
    id: 's-password',
    autocomplete: 'new-password',
    placeholder: settings.password ? 'Guardada. Deixe em branco para manter.' : '',
  });
  const from = h('input', { type: 'text', id: 's-from', value: settings.from, inputMode: 'email', ...plain });
  const trouble = h('div', { class: 'problem', role: 'alert', hidden: true });
  const done = h('div', { class: 'done', role: 'status', hidden: true });
  const save = h('button', { type: 'submit', text: 'Salvar' });
  const test = h('button', { type: 'button', class: 'light left', text: 'Enviar teste' });
  const via = (now) => (now.host ? `O e-mail sai pelo servidor ${now.host}.` : 'Sem servidor informado, nenhum e-mail sai.');
  const route = h('p', { class: 'hint', text: via(settings) });
  const store = async () => {
    const body = { to: to.value, address: address.value, host: host.value, port: port.value, user: user.value, from: from.value };
    // A senha só viaja quando foi digitada. Em branco, a guardada continua valendo.
    if (password.value) body.password = password.value;
    const saved = (await api('/api/settings', body)).settings;
    password.value = '';
    password.placeholder = saved.password ? 'Guardada. Deixe em branco para manter.' : '';
    route.textContent = via(saved);
    return saved;
  };
  const run = async (work) => {
    save.disabled = test.disabled = true;
    trouble.hidden = done.hidden = true;
    try {
      await work();
    } catch (error) {
      trouble.textContent = problem(error);
      trouble.hidden = false;
    }
    save.disabled = test.disabled = false;
  };
  test.addEventListener('click', () =>
    run(async () => {
      await store();
      const { sent } = await api('/api/settings/test', {});
      done.textContent = `Teste enviado para ${sent.join(', ')}. Confira a caixa de entrada e a de spam.`;
      done.hidden = false;
    }),
  );
  const form = h(
    'form',
    {
      onsubmit: (event) => {
        event.preventDefault();
        run(async () => {
          await ways.keep();
          await store();
          hide();
          flash('Configurações salvas.', 'good');
        });
      },
    },
    h('h2', { id: 'dialog-title', text: 'Configurações' }),
    h('p', { text: 'Quando uma IA tenta usar um sistema e encontra o login caído, a One Door pode avisar por e-mail. Sai um aviso por queda.' }),
    h('label', { for: 's-to' }, 'Quem recebe os avisos (opcional)', h('small', { text: 'Um ou mais e-mails, separados por vírgula. Em branco, nenhum aviso sai.' }), to),
    h('label', { for: 's-address' }, 'Endereço desta página', h('small', { text: 'Vai no aviso, para a pessoa saber onde entrar.' }), address),
    h(
      'div',
      { class: 'zone' },
      h('h3', { text: 'Servidor de envio' }),
      route,
      h(
        'div',
        { class: 'pair' },
        h('label', { for: 's-host' }, 'Servidor', host),
        h('label', { for: 's-port' }, 'Porta', port),
      ),
      h('label', { for: 's-user' }, 'Usuário', user),
      h('label', { for: 's-password' }, 'Senha', h('small', { text: 'Fica cifrada na máquina da One Door e não aparece de novo.' }), password),
      h('label', { for: 's-from' }, 'Remetente (opcional)', h('small', { text: 'O e-mail que aparece como remetente. Em branco, vale o usuário.' }), from),
    ),
    ways.zone,
    h(
      'div',
      { class: 'zone' },
      h('h3', { text: 'Seus dados' }),
      h('p', { class: 'hint' }, 'Os logins, as senhas guardadas e as anotações ficam no computador da One Door, na pasta ', h('code', { text: folder }), '.'),
    ),
    trouble,
    done,
    h('div', { class: 'buttons' }, test, h('button', { type: 'button', class: 'light', text: 'Cancelar', onclick: hide }), save),
  );
  show(form);
}

// Arquivos da abertura: o que o site baixou e o que ele pediu.
function showFiles() {
  const first = state.opening;
  if (!first) return;
  const id = first.id;
  const list = h('div', { class: 'files' });
  const send = h('div', { class: 'zone' });
  const trouble = h('div', { class: 'problem', role: 'alert', hidden: true });
  const fail = (error) => {
    trouble.textContent = problem(error);
    trouble.hidden = false;
  };
  const STATES = { running: 'Baixando…', failed: 'O download falhou', too_large: 'Passou do limite e foi interrompido' };
  const close = h('button', { type: 'button', text: 'Fechar', onclick: hide });
  let listKey = null;
  let sendKey = null;
  // Um arquivo pelo número, ou todos ("all").
  const discard = (which) => {
    trouble.hidden = true;
    api(`/api/openings/${id}/downloads/${which}/delete`, {}).catch((error) => {
      fail(error);
      listKey = null;
      draw();
    });
  };
  const remove = (which, text, label) => twice(h('button', { type: 'button', class: 'light', text }), label, () => discard(which));
  const draw = () => {
    const open = state.opening;
    if (!open || open.id !== id || open.state === 'closing') return hide();
    const files = JSON.stringify(open.downloads);
    // Refazer a lista a cada situação desarmaria o segundo clique de Excluir.
    if (files !== listKey) {
      listKey = files;
      fill(
        list,
        open.downloads.length
          ? [...open.downloads].reverse().map((file) =>
              h(
                'div',
                { class: 'file' },
                h('div', null, h('strong', { text: file.name }), h('small', { text: file.state === 'done' ? size(file.size) : STATES[file.state] || '' })),
                h(
                  'span',
                  null,
                  file.state === 'done'
                    ? h('a', { class: 'button', href: `/api/openings/${id}/downloads/${file.id}`, download: file.name, text: 'Baixar' })
                    : null,
                  remove(file.id, 'Excluir', 'Confirmar'),
                ),
              ),
            )
          : h('p', { class: 'hint', text: 'Nenhum arquivo baixado.' }),
        open.downloads.length > 1 ? h('div', { class: 'buttons' }, remove('all', 'Excluir todos', 'Confirmar: excluir todos')) : null,
      );
    }
    // A escolha do arquivo não pode ser desfeita a cada atualização da tela.
    if (sendKey === open.asked) return;
    sendKey = open.asked;
    // Com um pedido do site, o botão principal da janela é o de enviar.
    close.className = open.asked ? 'light' : '';
    if (!open.asked) {
      return fill(
        send,
        h('h3', { text: 'Enviar ao site' }),
        h('p', { text: 'Para enviar um arquivo, clique na tela no botão do site que pede o arquivo. O pedido aparece aqui.' }),
      );
    }
    const pick = h('input', { type: 'file', multiple: true, id: 'u-files', 'aria-label': 'Arquivo para o site' });
    const go = h('button', { type: 'button', text: 'Enviar ao site' });
    const quit = h('button', {
      type: 'button',
      class: 'light',
      text: 'Não enviar',
      onclick: () => api(`/api/openings/${id}/act`, { cmd: 'upload', args: { cancel: true } }).catch(fail),
    });
    go.addEventListener('click', async () => {
      trouble.hidden = true;
      if (!pick.files.length) return fail({ code: 'file_required' });
      go.disabled = quit.disabled = true;
      go.textContent = 'Enviando…';
      try {
        const files = [];
        for (const file of pick.files) {
          let response;
          try {
            response = await fetch(`/api/openings/${id}/files?name=${encodeURIComponent(file.name)}`, {
              method: 'POST',
              headers: { 'content-type': 'application/octet-stream' },
              body: file,
            });
          } catch {
            throw Object.assign(new Error('network'), { code: 'network' });
          }
          const data = await response.json().catch(() => ({}));
          // O proxy no caminho também tem um teto, e responde sem JSON.
          const code = data.error || (response.status === 413 ? 'too_large' : 'failed');
          if (!response.ok) throw Object.assign(new Error(code), { code, data });
          files.push(data.file);
        }
        await api(`/api/openings/${id}/act`, { cmd: 'upload', args: { files } });
        hide();
        toast(files.length === 1 ? 'Arquivo entregue ao site.' : 'Arquivos entregues ao site.');
      } catch (error) {
        fail(error);
        go.disabled = quit.disabled = false;
        go.textContent = 'Enviar ao site';
      }
    });
    fill(send, h('h3', { text: 'Enviar ao site' }), h('p', { text: 'O site está pedindo um arquivo. Escolha e envie.' }), pick, h('div', { class: 'buttons' }, quit, go));
  };
  show(
    h('h2', { id: 'dialog-title', text: 'Arquivos' }),
    h('p', { text: 'O que o site baixou aparece aqui. Os arquivos são apagados quando o sistema fecha.' }),
    list,
    send,
    trouble,
    h('div', { class: 'buttons' }, close),
  );
  redraw = draw;
  draw();
}

// ---- Tela do sistema ----

const view = $('view');
const stage = $('stage');
const typing = $('typing');
const canvas = view.getContext('2d', { alpha: false });
let zoom = 1;
let panX = 0;
let panY = 0;
// Uma faixa ou uma barra que surge ou some empurra a imagem. Quem já ia clicar mirou na posição de antes: por um instante é
// ela que vale, para o clique não cair em outro botão do site.
const AIM = 300;
let where = null; // onde a imagem está
let pushed = { from: null, at: -Infinity };

const live = () => inScreen && state && state.opening && state.opening.state === 'open' && !state.opening.dialog;

// Com a tela aberta, o resto da página sai de cena também para o teclado e os leitores de tela.
function behind(hidden) {
  for (const part of document.querySelectorAll('body > header, body > main, body > footer')) part.hidden = hidden;
}

function enter() {
  if (inScreen || !state || !state.opening) return;
  inScreen = true;
  gotFrame = false;
  veilKey = stripKey = null;
  zoom = 1;
  panX = panY = 0;
  $('screen').hidden = false;
  behind(true);
  flash('');
  document.body.style.overflow = 'hidden';
  if (location.hash !== '#tela') history.pushState(null, '', '#tela');
  tell({ t: 'watch', on: true });
  tall();
  render();
  if (!touchDevice) typing.focus({ preventScroll: true });
}

function leaveScreen() {
  if (!inScreen) return;
  inScreen = false;
  tell({ t: 'release' });
  tell({ t: 'watch', on: false });
  $('screen').hidden = true;
  $('toast').hidden = true;
  behind(false);
  document.body.style.overflow = '';
  if (location.hash === '#tela') history.replaceState(null, '', location.pathname);
  render();
}

function tall() {
  const port = window.visualViewport;
  document.documentElement.style.setProperty('--tall', `${port ? port.height : innerHeight}px`);
  if (inScreen) {
    scrollTo(0, 0);
    fit();
  }
}

function fit() {
  const width = stage.clientWidth;
  const height = stage.clientHeight;
  if (!width || !height) return;
  const scale = Math.min(width / view.width, height / view.height, 1.5);
  const w = Math.floor(view.width * scale);
  const hgt = Math.floor(view.height * scale);
  const was = where;
  view.style.width = `${w}px`;
  view.style.height = `${hgt}px`;
  view.style.left = `${Math.floor((width - w) / 2)}px`;
  view.style.top = `${touchDevice ? 0 : Math.floor((height - hgt) / 2)}px`;
  place();
  if (was && gotFrame && ['left', 'top', 'width'].some((side) => Math.abs(where[side] - was[side]) > 2)) {
    pushed = { from: performance.now() - pushed.at < AIM ? pushed.from : was, at: performance.now() };
  }
}

function place() {
  zoom = Math.min(Math.max(zoom, 1), 5);
  panX = Math.min(0, Math.max(stage.clientWidth * (1 - zoom), panX));
  panY = Math.min(0, Math.max(stage.clientHeight * (1 - zoom), panY));
  $('pane').style.transform = `translate(${panX}px, ${panY}px) scale(${zoom})`;
  where = view.getBoundingClientRect();
}

let painting = false;
let nextFrame = null;
async function paint(blob) {
  if (!inScreen) return;
  if (painting) {
    nextFrame = blob;
    return;
  }
  painting = true;
  try {
    const image = await createImageBitmap(blob);
    if (view.width !== image.width || view.height !== image.height) {
      view.width = image.width;
      view.height = image.height;
      fit();
    }
    canvas.drawImage(image, 0, 0);
    image.close();
    if (!gotFrame) {
      gotFrame = true;
      renderScreen();
    }
  } catch {}
  painting = false;
  if (nextFrame) {
    const blob2 = nextFrame;
    nextFrame = null;
    paint(blob2);
  }
}

function act(cmd, args) {
  const open = state.opening;
  if (!open) return Promise.resolve();
  return api(`/api/openings/${open.id}/act`, { cmd, args }).catch((error) => toast(problem(error)));
}

function spinner(title, detail) {
  return [h('div', { class: 'spinner' }), h('div', { text: title }), detail ? h('p', { text: detail }) : null];
}

function siteDialog(open) {
  const d = open.dialog;
  const titles = { alert: 'Aviso do site', confirm: 'O site pergunta', prompt: 'O site pede um texto' };
  const input = d.kind === 'prompt' ? h('input', { type: 'text', value: d.value || '', id: 'site-answer' }) : null;
  const answer = (accept) => act('dialog', { id: d.id, accept, text: input ? input.value : undefined });
  return [
    h(
      'form',
      {
        class: 'card',
        onsubmit: (event) => {
          event.preventDefault();
          answer(true);
        },
      },
      h('h3', { text: titles[d.kind] || 'Aviso do site' }),
      h('p', { text: d.message }),
      input,
      h(
        'div',
        { class: 'buttons' },
        d.kind === 'alert' ? null : h('button', { type: 'button', class: 'light', text: 'Cancelar', onclick: () => answer(false) }),
        h('button', { type: 'submit', text: 'OK' }),
      ),
    ),
  ];
}

function renderScreen() {
  if (!inScreen || !state) return;
  const open = state.opening;
  if (!open) {
    leaveScreen();
    return showEnd();
  }
  // Outro sistema entrou no lugar: a tela continua, com o aviso do que fechou.
  if (pendingEnd && pendingEnd.id !== open.id) {
    toast(pendingEnd.text);
    pendingEnd = null;
  }
  const system = state.systems.find((s) => s.id === open.system);
  $('screen-name').textContent = open.name;
  $('screen-address').textContent = shortAddress(open.url);

  const ready = open.state === 'open';
  for (const id of ['go-back', 'go-reload', 'go-home']) $(id).disabled = !ready;
  $('close').disabled = open.state === 'closing';
  $('keys').hidden = !touchDevice || !ready;
  // Só aparece quando há o que fazer: um arquivo baixado ou um pedido do site.
  $('files').hidden = !ready || !(open.downloads.length || open.asked);
  $('files').className = open.asked ? '' : 'light';
  const code = open.note && open.note.code;
  const sure = system && system.state === 'connected' && open.verdict === 'inside';
  // O botão aparece junto com a primeira leitura da tela, quando a One Door já sabe se há login a fazer.
  $('signed').hidden = !ready || !open.verdict || sure || code === 'confirm' || code === 'asked_again';

  // Abas, quando o site abre mais de uma.
  const tabs = $('tabs');
  tabs.hidden = !ready || open.tabs.length < 2;
  if (!tabs.hidden) {
    fill(
      tabs,
      open.tabs.map((tab, index) =>
        h(
          'div',
          { class: 'tab' + (tab.active ? ' active' : '') },
          h('button', { type: 'button', text: tab.title || shortAddress(tab.url) || 'Aba', onclick: () => act('tab', { index }) }),
          h('button', { type: 'button', class: 'x', text: '×', 'aria-label': 'Fechar aba', onclick: () => act('tab', { index, close: true }) }),
        ),
      ),
    );
  }
  renderStrip();

  let key = null;
  let content = null;
  if (open.dialog) {
    key = `dialog-${open.dialog.id}`;
    content = () => siteDialog(open);
  } else if (open.state === 'starting') {
    key = 'starting';
    content = () => spinner(`Abrindo ${open.name}…`);
  } else if (open.state === 'testing') {
    key = 'testing';
    content = () => spinner('Testando o login', 'Espero o site terminar de carregar, fecho e abro de novo para ver se o login ficou guardado.');
  } else if (open.state === 'signing') {
    key = 'signing';
    // Quando entrar é só clicar no botão do site, não há usuário nem senha guardados aqui.
    const how = system && system.login.click ? 'pelo botão do site, que lembra o usuário e a senha' : 'com o usuário e a senha guardados';
    content = () => spinner(`Entrando em ${open.name}…`, `O site pediu login. A One Door está entrando ${how}.`);
  } else if (open.state === 'closing') {
    key = 'closing';
    content = () => spinner('Fechando…');
  } else if (!gotFrame) {
    key = 'loading';
    content = () => spinner('Carregando a tela…');
  }
  if (key !== veilKey) {
    veilKey = key;
    const veil = $('veil');
    veil.hidden = !key;
    fill(veil, content ? content() : []);
    const first = veil.querySelector('input, button[type=submit]');
    if (first) first.focus();
    else if (key && touchDevice) typing.blur(); // durante uma espera não há onde digitar
    else if (!key && !touchDevice && !dialog.open) typing.focus({ preventScroll: true });
  }
  fit();
}

function renderStrip() {
  const strip = $('strip');
  const open = state && state.opening;
  if (!inScreen || !open || open.state !== 'open') {
    strip.hidden = true;
    stripKey = null;
    return;
  }
  const code = open.note && open.note.code;
  const system = state.systems.find((s) => s.id === open.system);
  let key;
  let build;
  if (deadline) {
    const seconds = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
    key = `idle-${seconds}`;
    build = () => [
      'warn',
      `Vai fechar em ${seconds} s por falta de uso. O login continua guardado.`,
      h('button', { type: 'button', text: 'Mais tempo', onclick: () => api(`/api/openings/${open.id}/more-time`, {}).catch(() => {}) }),
    ];
  } else if (code === 'confirm' || code === 'asked_again') {
    key = code;
    const answer = (body) => api(`/api/openings/${open.id}/confirm`, body).catch((error) => toast(problem(error)));
    build = () =>
      code === 'confirm'
        ? [
            '',
            NOTES.confirm[0],
            h('button', { type: 'button', text: 'Estou dentro', onclick: () => answer({ inside: true }) }),
            h('button', { type: 'button', class: 'light', text: 'Pediu login', onclick: () => answer({ inside: false }) }),
            h('button', { type: 'button', class: 'link', text: 'Este site pede login toda vez', onclick: () => answer({ inside: false, always: true }) }),
          ]
        : [
            'warn',
            NOTES.asked_again[0],
            h('button', { type: 'button', text: 'Entrar e testar de novo', onclick: () => answer({ inside: false }) }),
            h('button', { type: 'button', class: 'light', text: 'Este site pede login toda vez', onclick: () => answer({ inside: false, always: true }) }),
            h('button', { type: 'button', class: 'link', text: 'Na verdade estou dentro', onclick: () => answer({ inside: true }) }),
          ];
  } else if (code === 'load_failed') {
    key = `load-${open.note.detail}`;
    build = () => ['warn', loadFailed(open.note.detail)];
  } else if (code === 'login_lost' || code === 'login_maybe') {
    const saved = system && system.login.saved;
    // Quando entrar é só clicar no botão do site, não há senha guardada aqui para trocar.
    const click = !!(saved && system.login.click);
    // Sem tentativa agora há pouco, vale mais uma. Depois de uma recusa, o que resolve é trocar a senha guardada.
    const retry = saved && (!open.signin || open.signin === 'paused');
    const change = saved && !click && ['refused', 'paused', 'secret'].includes(open.signin);
    key = `${code}-${open.signin}-${retry}-${change}-${click}`;
    build = () => [
      NOTES[code][1] || '',
      (click ? SIGNIN_CLICK : SIGNIN)[open.signin] || NOTES[code][0],
      change ? h('button', { type: 'button', text: 'Trocar a senha guardada', onclick: () => loginForm(system) }) : null,
      retry ? h('button', { type: 'button', class: 'light', text: click ? 'Tentar entrar sozinha' : 'Usar a senha guardada', onclick: () => signIn(open).catch((error) => toast(problem(error))) }) : null,
    ];
  } else if (open.learned && system && declined !== open.id) {
    // O login deu certo, e a One Door viu em quais campos: é a hora de oferecer.
    const again = system.login.saved;
    // Ou viu que bastou o botão do site, que lembra o usuário e a senha: aí não há valor nenhum para informar.
    const click = !again && !!system.login.click;
    const doubt = ['unsure', 'retyped'].includes(system.login.paused);
    key = `learned-${again}-${system.asks}-${code === 'asks_always'}-${click}-${doubt}`;
    const accept = async () => {
      try {
        await armAlone(system);
        // O site está pedindo login agora: a One Door já entra.
        if (open.state === 'open' && open.verdict !== 'inside') await signIn(open);
        else toast(`Pronto. Quando ${system.name} pedir login, a One Door entra sozinha.`);
      } catch (error) {
        toast(problem(error));
      }
    };
    build = () => [
      'good',
      click
        ? 'Pronto. Neste site bastou o botão de entrar, porque ele lembra o usuário e a senha. Quer que a One Door clique nele sozinha quando o site pedir login?'
        : again
          ? doubt
            ? 'Pronto. Como alguém digitou a senha pela tela, não sei se a guardada ainda vale. Quer guardar a de agora?'
            : 'Pronto. A senha guardada antes parou de funcionar. Quer guardar a nova?'
          : code === 'asks_always'
            ? 'Anotado: este site pede login a cada abertura. Guarde o usuário e a senha, e a One Door entra sozinha.'
            : system.asks
              ? 'Pronto. Este site pede login a cada abertura, e a One Door pode entrar sozinha.'
              : 'Pronto. O login ficou guardado. Se ele vencer, a One Door pode entrar sozinha.',
      click
        ? h('button', { type: 'button', text: 'Entrar sozinha', onclick: accept })
        : h('button', { type: 'button', text: again ? 'Trocar a senha guardada' : 'Guardar usuário e senha', onclick: () => loginForm(system) }),
      h('button', { type: 'button', class: 'light', text: 'Agora não', onclick: () => ((declined = open.id), renderStrip()) }),
    ];
  } else if (code && NOTES[code]) {
    // "click": o que a One Door fez para entrar foi clicar no botão do site.
    const pressed = code === 'signed_alone' && open.note.detail === 'click';
    key = `${code}-${pressed}`;
    build = () => [NOTES[code][1] || '', pressed ? 'Entrei pelo botão do site, que lembra o usuário e a senha.' : NOTES[code][0]];
  }
  if (key === stripKey) return;
  stripKey = key || null;
  strip.hidden = !key;
  if (!key) return fit();
  const [kind, text, ...found] = build();
  const buttons = found.filter(Boolean);
  strip.className = 'strip' + (kind ? ' ' + kind : '');
  fill(strip, h('span', { class: 'text', text }), buttons.length ? h('div', { class: 'actions' }, buttons) : null);
  fit();
}

// ---- Mouse ----

function at(event, box = view.getBoundingClientRect()) {
  return {
    x: Math.round(((event.clientX - box.left) * view.width) / box.width),
    y: Math.round(((event.clientY - box.top) * view.height) / box.height),
  };
}
// O ponto do site em que a pessoa mirou ao apertar.
const aimed = (event) => at(event, performance.now() - pushed.at < AIM ? pushed.from : undefined);

let moveTimer = null;
let lastMove = null;
function sendMove(point) {
  lastMove = point;
  if (moveTimer) return;
  moveTimer = setTimeout(() => {
    moveTimer = null;
    tell({ t: 'm', ...lastMove });
  }, 33);
}
// O movimento que esperava a vez não pode chegar depois do botão: com ele apertado, o site veria um arrasto.
function dropMove() {
  clearTimeout(moveTimer);
  moveTimer = null;
}

let rolling = null;
function roll(point, dx, dy) {
  if (!rolling) {
    rolling = { dx: 0, dy: 0 };
    setTimeout(() => {
      const sum = rolling;
      rolling = null;
      tell({ t: 'w', x: sum.x, y: sum.y, dx: Math.round(sum.dx), dy: Math.round(sum.dy) });
    }, 33);
  }
  rolling.dx += dx;
  rolling.dy += dy;
  rolling.x = point.x;
  rolling.y = point.y;
}

// Clique em andamento: sem sair do lugar, o mouse solta no mesmo ponto em que apertou, mesmo que a imagem ande no meio.
let pressed = null;
view.addEventListener('pointerdown', (event) => {
  if (!live()) return;
  event.preventDefault();
  if (event.pointerType !== 'mouse') return fingerDown(event);
  view.setPointerCapture(event.pointerId);
  typing.focus({ preventScroll: true });
  pressed = { x: event.clientX, y: event.clientY, point: aimed(event) };
  dropMove();
  tell({ t: 'd', ...pressed.point, b: event.button });
});
view.addEventListener('pointermove', (event) => {
  if (!live()) return;
  if (event.pointerType !== 'mouse') return fingerMove(event);
  if (pressed && Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) <= 3) return;
  pressed = null;
  sendMove(at(event));
});
for (const kind of ['pointerup', 'pointercancel']) {
  view.addEventListener(kind, (event) => {
    if (event.pointerType !== 'mouse') return fingerUp(event, kind === 'pointercancel');
    const point = pressed ? pressed.point : at(event);
    pressed = null;
    dropMove();
    if (live() && kind === 'pointerup') tell({ t: 'u', ...point, b: event.button });
  });
}
view.addEventListener('contextmenu', (event) => event.preventDefault());
view.addEventListener(
  'wheel',
  (event) => {
    if (!live()) return;
    event.preventDefault();
    const unit = event.deltaMode === 1 ? 40 : event.deltaMode === 2 ? 600 : 1;
    roll(at(event), event.deltaX * unit, event.deltaY * unit);
  },
  { passive: false },
);

// ---- Toque: um dedo rola, um toque clica, segurar arrasta, dois dedos aproximam ----

const fingers = new Map();
let gesture = null;
let glide = null;

function stopGlide() {
  if (glide) cancelAnimationFrame(glide);
  glide = null;
}

function fingerDown(event) {
  stopGlide();
  try {
    view.setPointerCapture(event.pointerId);
  } catch {}
  fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  if (fingers.size === 1) {
    const start = { x: event.clientX, y: event.clientY };
    const mine = { kind: 'tap', id: event.pointerId, start, last: start, time: performance.now(), speed: { x: 0, y: 0 }, point: aimed(event) };
    mine.hold = setTimeout(() => {
      if (gesture !== mine || mine.kind !== 'tap') return;
      mine.kind = 'drag';
      tell({ t: 'd', ...mine.point, b: 0 });
      if (navigator.vibrate) navigator.vibrate(12);
    }, 450);
    gesture = mine;
  } else if (fingers.size === 2) {
    if (gesture) {
      clearTimeout(gesture.hold);
      if (gesture.kind === 'drag') tell({ t: 'u', ...gesture.point, b: 0 });
    }
    const [a, b] = [...fingers.values()];
    gesture = {
      kind: 'pinch',
      span: Math.hypot(a.x - b.x, a.y - b.y) || 1,
      mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
      zoom,
      panX,
      panY,
    };
  }
}

function fingerMove(event) {
  if (!fingers.has(event.pointerId) || !gesture) return;
  const now = { x: event.clientX, y: event.clientY };
  fingers.set(event.pointerId, now);
  if (gesture.kind === 'pinch') {
    if (fingers.size < 2) return;
    const [a, b] = [...fingers.values()];
    const box = stage.getBoundingClientRect();
    const next = Math.min(Math.max(gesture.zoom * ((Math.hypot(a.x - b.x, a.y - b.y) || 1) / gesture.span), 1), 5);
    const grow = next / gesture.zoom;
    panX = (a.x + b.x) / 2 - box.left - (gesture.mid.x - box.left - gesture.panX) * grow;
    panY = (a.y + b.y) / 2 - box.top - (gesture.mid.y - box.top - gesture.panY) * grow;
    zoom = next;
    return place();
  }
  if (event.pointerId !== gesture.id) return;
  if (gesture.kind === 'tap') {
    if (Math.hypot(now.x - gesture.start.x, now.y - gesture.start.y) <= 10) return;
    clearTimeout(gesture.hold);
    gesture.kind = 'scroll';
    gesture.last = now;
    gesture.time = performance.now();
    return;
  }
  if (gesture.kind === 'scroll') {
    const time = performance.now();
    const elapsed = Math.max(time - gesture.time, 1);
    const ratio = view.width / view.getBoundingClientRect().width;
    const dx = (gesture.last.x - now.x) * ratio;
    const dy = (gesture.last.y - now.y) * ratio;
    gesture.speed = { x: 0.7 * (dx / elapsed) + 0.3 * gesture.speed.x, y: 0.7 * (dy / elapsed) + 0.3 * gesture.speed.y };
    gesture.last = now;
    gesture.time = time;
    roll(at(event), dx, dy);
  } else if (gesture.kind === 'drag') {
    gesture.point = at(event);
    sendMove(gesture.point);
  }
}

function fingerUp(event, cancelled) {
  if (!fingers.delete(event.pointerId) || !gesture) return;
  if (gesture.kind === 'pinch') {
    if (!fingers.size) gesture = null;
    return;
  }
  if (event.pointerId !== gesture.id) return;
  const done = gesture;
  gesture = null;
  clearTimeout(done.hold);
  if (done.kind === 'drag') {
    dropMove();
    tell({ t: 'm', ...done.point });
    tell({ t: 'u', ...done.point, b: 0 });
  } else if (cancelled) return;
  else if (done.kind === 'tap') {
    tell({ t: 'm', ...done.point });
    tell({ t: 'd', ...done.point, b: 0 });
    tell({ t: 'u', ...done.point, b: 0 });
  } else if (done.kind === 'scroll' && performance.now() - done.time < 80) {
    // A página continua rolando um pouco depois que o dedo sai, como em qualquer celular.
    let { x, y } = done.speed;
    if (Math.hypot(x, y) < 0.3) return;
    const point = at(event);
    let last = performance.now();
    const step = (time) => {
      const elapsed = Math.min(time - last, 50);
      last = time;
      roll(point, x * elapsed, y * elapsed);
      const drag = Math.pow(0.995, elapsed);
      x *= drag;
      y *= drag;
      glide = Math.hypot(x, y) > 0.05 && live() ? requestAnimationFrame(step) : null;
    };
    glide = requestAnimationFrame(step);
  }
}

// ---- Teclado ----
// Um campo invisível recebe o que a pessoa digita, com acento e teclado de celular, e manda o texto pronto.

const MARK = ' ';
const PASTE = 60000; // letras que uma colagem leva
const QUIET = new Set(['Dead', 'Process', 'Unidentified', 'Compose', 'AltGraph', 'CapsLock', 'NumLock', 'ScrollLock', 'F11', 'F12']);
let typed = ''; // parte do texto em composição que já foi enviada
let composing = false;

function resetTyping() {
  typing.value = MARK;
  typed = '';
  try {
    typing.setSelectionRange(1, 1);
  } catch {}
}

function tap(key, code) {
  tell({ t: 'k', a: 'down', key, code });
  tell({ t: 'k', a: 'up', key, code });
}

function syncTyping() {
  const value = typing.value;
  if (value === '' && !composing) {
    // O marcador sumiu: a pessoa apagou para trás no teclado do celular.
    tap('Backspace');
    return resetTyping();
  }
  const now = value.startsWith(MARK) ? value.slice(MARK.length) : value;
  const before = Array.from(typed);
  const after = Array.from(now);
  let same = 0;
  while (same < before.length && same < after.length && before[same] === after[same]) same++;
  const back = before.length - same;
  const added = after.slice(same).join('');
  if (back) tell({ t: 'x', back, text: '' });
  // Ninguém digita duas linhas de uma vez: é o teclado do celular colando.
  if (/\n[^\n]/.test(added)) tell({ t: 'p', text: added.slice(0, PASTE) });
  else
    added.split('\n').forEach((line, index) => {
      if (index) tap('Enter');
      if (line) tell({ t: 'x', back: 0, text: line });
    });
  typed = now;
  if (!composing) resetTyping();
}

typing.addEventListener('compositionstart', () => (composing = true));
typing.addEventListener('compositionend', () => {
  composing = false;
  setTimeout(syncTyping, 0);
});
typing.addEventListener('input', () => live() && syncTyping());
// O texto colado vai inteiro, com as linhas que tem: linha por linha, um site de mensagens enviaria cada uma.
typing.addEventListener('paste', (event) => {
  // O Windows separa as linhas com dois caracteres, e um site espera um.
  const text = (event.clipboardData ? event.clipboardData.getData('text/plain') : '').replace(/\r\n?/g, '\n');
  if (!live() || !text) return;
  event.preventDefault();
  if (text.length > PASTE) toast('O texto é muito grande. Só o começo foi colado.');
  tell({ t: 'p', text: text.slice(0, PASTE) });
});
typing.addEventListener('focus', () => {
  resetTyping();
  renderKeys();
});
typing.addEventListener('blur', () => {
  tell({ t: 'release' });
  renderKeys();
});
addEventListener('blur', () => tell({ t: 'release' }));

const named = (event) => (mac && event.key === 'Meta' ? 'Control' : event.key);

typing.addEventListener('keydown', (event) => {
  if (!live() || event.isComposing || event.keyCode === 229 || QUIET.has(event.key)) return;
  if (event.key.length === 1) {
    const command = event.ctrlKey || event.metaKey;
    // Letra comum, ou símbolo feito com AltGr: chega como texto pelo campo.
    if (!command || event.altKey || event.getModifierState('AltGraph')) return;
    if (event.key.toLowerCase() === 'v') return; // colar: o texto daqui chega pelo aviso de colagem
    event.preventDefault();
    // Copiar e recortar são teclas como as outras: o texto que o navegador de lá copiar volta em "clip".
    return tap(event.key, event.code);
  }
  if (event.key === 'Insert' && event.shiftKey) return; // o outro atalho de colar
  event.preventDefault();
  tell({ t: 'k', a: 'down', key: named(event), code: event.code });
});
typing.addEventListener('keyup', (event) => {
  if (event.key.length === 1 || QUIET.has(event.key)) return;
  tell({ t: 'k', a: 'up', key: named(event), code: event.code });
});

function clip(text) {
  if (text && navigator.clipboard) navigator.clipboard.writeText(text).catch(() => {});
}

function renderKeys() {
  $('keys').textContent = document.activeElement === typing ? 'Esconder teclado' : 'Teclado';
}

// ---- Botões ----

$('add').addEventListener('click', () => systemForm(null));
$('help').addEventListener('click', showHelp);
$('settings').addEventListener('click', showSettings);
$('files').addEventListener('click', showFiles);
$('history').addEventListener('click', showHistory);
$('leave').addEventListener('click', () => (location.hash === '#tela' ? history.back() : leaveScreen()));
$('go-back').addEventListener('click', () => act('nav', { action: 'back' }));
$('go-reload').addEventListener('click', () => act('nav', { action: 'reload' }));
$('go-home').addEventListener('click', () => act('nav', { action: 'home' }));
$('close').addEventListener('click', () => state.opening && closeOpening(state.opening));
$('keys').addEventListener('click', () => (document.activeElement === typing ? typing.blur() : typing.focus({ preventScroll: true })));
$('signed').addEventListener('click', () => state.opening && confirmLogin(state.opening.id));
// Um botão não tira o foco do campo que recebe o teclado. No celular o teclado fecharia, o texto do botão Teclado mudaria, e
// os outros podiam trocar de linha antes de o toque valer: ele cairia fora.
$('screen').addEventListener('mousedown', (event) => {
  if (document.activeElement === typing && event.target.closest('button')) event.preventDefault();
});
// No computador, o teclado volta para a tela depois de qualquer clique nos botões.
$('screen').addEventListener('click', (event) => {
  if (touchDevice || dialog.open || event.target.closest('#veil')) return;
  typing.focus({ preventScroll: true });
});

addEventListener('popstate', () => inScreen && location.hash !== '#tela' && leaveScreen());
addEventListener('resize', tall);
if (window.visualViewport) visualViewport.addEventListener('resize', tall);
setInterval(() => {
  if (wanted) tell({ t: 'seen', id: wanted });
}, 8000);
setInterval(() => {
  if (inScreen && deadline) renderStrip();
}, 500);
// Tela aberta e sem imagem: pede de novo o último quadro.
setInterval(() => {
  if (inScreen && !gotFrame && state && state.opening && state.opening.state === 'open') tell({ t: 'watch', on: true });
}, 2000);
setInterval(() => state && !inScreen && !dialog.open && render(), 30000);

tall();
connect();
