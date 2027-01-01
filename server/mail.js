'use strict';
// Avisos por e-mail: quem recebe, por onde o e-mail sai e o texto de cada aviso.
const net = require('node:net');
const os = require('node:os');
const { Refusal } = require('./store');

const SECRET = 'onedoor-mail';
const ADDRESS = /^[^\s@<>(),;:"\\]+@[^\s@<>(),;:"\\]+\.[^\s@<>(),;:"\\.]+$/;
const EMPTY = { to: [], host: '', port: 587, user: '', from: '', password: '' };
const IMPLICIT = new Set([465, 2465]);
// O que o nodemailer devolve, traduzido em um motivo que a página sabe explicar.
const REASONS = {
  EAUTH: 'auth',
  ENOAUTH: 'auth',
  EDNS: 'dns',
  ETIMEDOUT: 'connect',
  ECONNECTION: 'connect',
  ESOCKET: 'connect',
  ECONNREFUSED: 'connect',
  ETLS: 'tls',
  EENVELOPE: 'envelope',
};

// Por que o usuário e a senha guardados não resolveram, no texto do aviso.
const SIGNIN = {
  refused: 'O site não aceitou o usuário e a senha guardados. A One Door só volta a tentar quando alguém guardar outros.',
  changed: 'A tela de entrada do site mudou, e a One Door não conseguiu usar o usuário e a senha guardados.',
  unsure: 'A One Door digitou o usuário e a senha guardados, e o site mostrou uma tela que ela não conhece. Pode ser um pedido de código.',
  paused: 'A One Door não está entrando sozinha neste sistema desde a última vez que a entrada falhou.',
  secret: 'A senha guardada não abre mais nesta máquina.',
};
// E quando o que ela faz para entrar é só clicar no botão do site, que lembra o usuário e a senha.
const SIGNIN_CLICK = {
  refused: 'A One Door clicou no botão de entrar do site, e ele não aceitou o usuário e a senha que lembrava.',
  changed: 'A One Door não conseguiu entrar pelo botão do site, como das outras vezes.',
  unsure: 'A One Door clicou no botão de entrar do site, e ele mostrou uma tela que ela não conhece.',
  paused: SIGNIN.paused,
};

function addresses(raw) {
  const list = Array.isArray(raw) ? raw : String(raw ?? '').split(/[\s,;]+/);
  const seen = [];
  for (const item of list) {
    const address = String(item ?? '').trim();
    if (!address) continue;
    if (address.length > 254 || !ADDRESS.test(address)) throw new Refusal('address_invalid', { address: address.slice(0, 80) });
    if (!seen.some((other) => other.toLowerCase() === address.toLowerCase())) seen.push(address);
  }
  if (seen.length > 10) throw new Refusal('too_many_addresses');
  return seen;
}

// A própria máquina: só para ela a conexão pode seguir sem cifra.
const local = (host) => host === 'localhost' || host === '::1' || (net.isIPv4(host) && host.startsWith('127.'));

// Confere o que veio do formulário. Campo que não veio fica como estava.
function tidy(input, current) {
  const next = { ...current };
  if (input.to !== undefined) next.to = addresses(input.to);
  if (input.host !== undefined) {
    const host = String(input.host ?? '').trim().toLowerCase();
    if (host && (host.length > 253 || !/^[a-z0-9]([a-z0-9.:-]*[a-z0-9])?$/.test(host))) throw new Refusal('host_invalid');
    next.host = host;
  }
  if (input.port !== undefined && input.port !== '') {
    const port = Number(input.port);
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Refusal('port_invalid');
    next.port = port;
  }
  if (input.user !== undefined) {
    const user = String(input.user ?? '').trim();
    if (user.length > 254 || /[\r\n]/.test(user)) throw new Refusal('user_invalid');
    next.user = user;
  }
  if (input.from !== undefined) {
    const from = String(input.from ?? '').trim();
    if (from && addresses([from]).length !== 1) throw new Refusal('address_invalid');
    next.from = from;
  }
  return next;
}

function tidyAddress(raw) {
  const text = String(raw ?? '').trim();
  if (!text) return '';
  let url;
  try {
    url = new URL(text);
  } catch {
    throw new Refusal('url_invalid');
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || text.length > 300) throw new Refusal('url_invalid');
  return url.origin + url.pathname.replace(/\/+$/, '') + '/';
}

function createMailer({ store, secrets, log = () => {}, load = () => require('nodemailer') }) {
  const settings = () => ({ ...EMPTY, ...store.setting('mail', {}) });
  const sender = (cfg) => cfg.from || (ADDRESS.test(cfg.user) ? cfg.user : `onedoor@${os.hostname()}`);

  // O que a página e o comando podem ver. A senha nunca sai: só se sabe que existe.
  function view() {
    const cfg = settings();
    return {
      to: cfg.to,
      host: cfg.host,
      port: cfg.port,
      user: cfg.user,
      from: cfg.from,
      password: !!cfg.password,
      ready: !!cfg.host && cfg.to.length > 0,
      address: store.setting('address', ''),
    };
  }

  async function save(input) {
    const body = input && typeof input === 'object' ? input : {};
    // Tudo é conferido antes de gravar: um campo errado não deixa os outros salvos pela metade.
    const before = settings();
    const next = tidy(body, before);
    const address = body.address === undefined ? null : tidyAddress(body.address);
    const given = body.password !== undefined;
    // A senha guardada foi informada para um servidor e um usuário, e não segue para outros sem ser informada de novo.
    // Sem esta recusa, bastaria trocar o servidor e pedir um teste para recebê-la.
    const moved = next.host !== before.host || next.user !== before.user;
    if (!given && before.password && next.host && next.user && moved) throw new Refusal('password_required');
    if (given) {
      const password = String(body.password ?? '');
      if (password.length > 1000 || /[\r\n]/.test(password)) throw new Refusal('password_invalid');
      next.password = password ? await secrets.seal(SECRET, password) : '';
    }
    // Sem servidor não há a quem apresentar o usuário e a senha. Sem usuário não há login, e a senha não tem uso.
    if (!next.host) Object.assign(next, { user: '', password: '', port: EMPTY.port });
    if (!next.user) next.password = '';
    store.setSetting('mail', next);
    if (address !== null) store.setSetting('address', address);
    return view();
  }

  async function transport(cfg) {
    if (!cfg.host) throw new Refusal('mail_not_configured');
    const near = local(cfg.host);
    const pass = cfg.user && cfg.password ? await secrets.open(SECRET, cfg.password) : '';
    return load().createTransport({
      host: cfg.host,
      port: cfg.port,
      // Nas portas 465 e 2465 a conexão já começa cifrada. Nas outras, a cifra é pedida logo depois de conectar.
      secure: IMPLICIT.has(cfg.port),
      // Fora da própria máquina, a senha só viaja em conexão cifrada.
      requireTLS: !IMPLICIT.has(cfg.port) && !near,
      tls: { rejectUnauthorized: !near },
      auth: cfg.user ? { user: cfg.user, pass } : undefined,
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 20000,
      dnsTimeout: 8000,
      disableFileAccess: true,
      disableUrlAccess: true,
    });
  }

  // Erro do envio, sem nada que venha da senha: o código, o motivo e a primeira linha da resposta do servidor.
  function failure(error) {
    if (error instanceof Refusal) return error;
    // A senha guardada não abre mais (o arquivo da chave não é o mesmo): é preciso informá-la de novo.
    if (error.code === 'secret_unavailable') {
      log('mail failed: the saved password cannot be opened');
      return new Refusal('mail_failed', { reason: 'secret' });
    }
    const code = String(error.code || '');
    const detail = String(error.response || error.message || '')
      .split('\n')[0]
      .slice(0, 200);
    log(`mail failed: [${code || 'unknown'}] ${detail}`);
    return new Refusal('mail_failed', { reason: REASONS[code] || 'other', detail });
  }

  async function send({ subject, text, to }) {
    let carrier;
    try {
      const cfg = settings();
      const recipients = to && to.length ? to : cfg.to;
      // Sem ninguém para receber, a senha guardada nem é aberta.
      if (cfg.host && !recipients.length) throw new Refusal('no_recipients');
      carrier = await transport(cfg);
      await carrier.sendMail({ from: { name: 'One Door', address: sender(cfg) }, to: recipients, subject, text });
      return { to: recipients };
    } catch (error) {
      throw failure(error);
    } finally {
      if (carrier && carrier.close) carrier.close();
    }
  }

  // Só conversa com o servidor e apresenta o usuário e a senha. Não envia nada.
  async function check() {
    let carrier;
    try {
      const cfg = settings();
      carrier = await transport(cfg);
      await carrier.verify();
      return {};
    } catch (error) {
      throw failure(error);
    } finally {
      if (carrier && carrier.close) carrier.close();
    }
  }

  // A hora desta máquina, com o fuso escrito: quem lê pode estar em outro.
  const when = (time) =>
    new Date(time).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZoneName: 'short' });

  function test(to) {
    return send({
      to: to === undefined ? undefined : addresses(to),
      subject: 'One Door: teste dos avisos',
      text: [
        'Este é um teste dos avisos da One Door.',
        '',
        'Se você recebeu esta mensagem, os avisos estão chegando. A One Door escreve para este endereço quando uma IA tenta usar um sistema e encontra o login caído.',
        '',
        `Enviado em ${when(Date.now())}.`,
      ].join('\n'),
    });
  }

  // O aviso de login caído. Quem decide se ele sai (um por queda) é quem chama. "signin" diz por que o usuário e a senha
  // guardados não resolveram, e "click", que entrar ali era só clicar no botão do site.
  async function fallen(system, { reason, signin, click } = {}) {
    const why = (click ? SIGNIN_CLICK : SIGNIN)[signin] || null;
    // O aviso é opcional: com a lista em branco ele está desligado, haja ou não por onde enviar.
    if (!settings().to.length) throw new Refusal('no_recipients');
    const address = store.setting('address', '');
    return send({
      subject: `One Door: ${system.name} precisa de login`,
      text: [
        `O sistema "${system.name}" pediu login quando uma IA tentou usar, em ${when(Date.now())}.`,
        why,
        reason ? `O que a IA anotou: ${String(reason).replace(/\s+/g, ' ').trim().slice(0, 300)}` : null,
        '',
        'Para entrar de novo:',
        `1. Abra ${address || 'a página da One Door'}`,
        `2. Clique em Abrir no sistema "${system.name}".`,
        '3. Entre do jeito que o site pedir e clique em Já entrei.',
        why ? (click ? '4. Se a página oferecer, aceite que a One Door entre sozinha de novo.' : '4. Se a página oferecer, guarde o usuário e a senha de novo.') : null,
        '',
        'Enquanto isso, as IAs não conseguem usar este sistema. Este aviso sai uma vez por queda.',
      ]
        .filter((line) => line !== null)
        .join('\n'),
    });
  }

  return { view, save, check, test, fallen };
}

module.exports = { createMailer, addresses, tidyAddress };
