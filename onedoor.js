#!/usr/bin/env node
'use strict';
// A One Door em um programa só: liga e desliga o serviço nesta máquina e leva até ele os pedidos de quem opera pelo terminal.
// É por aqui que uma IA abre um sistema, lê a página e age sobre ela. As respostas saem em JSON.
const OLDEST = 26;
if (Number(process.versions.node.split('.')[0]) < OLDEST) {
  console.error(`One Door needs Node.js ${OLDEST} or newer, and this is ${process.versions.node}. Get it at https://nodejs.org`);
  process.exit(1);
}
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { parseArgs } = require('node:util');
const place = require('./server/place');

const HELP = `Usage: onedoor <command> [arguments] [options]
Without "npm link", write: node onedoor.js <command>

This machine
  start [--port N] [--background]     Turn One Door on, in this terminal or, with --background, outside it. The page is
                                      only for this machine: http://127.0.0.1:${place.PORT}, or the port you choose.
  stop                                Turn it off. An open system is closed first and its login is kept.
  setup                               Download the browser and check that it opens, without turning One Door on. On Linux,
                                      when something is missing, it shows the command for the administrator.
  uninstall [--data]                  Remove from this machine what One Door put outside its own folder, like the browser.
                                      It asks whether to erase your data too: the logins, the saved passwords and the
                                      notes. With nobody at the terminal the data stays, unless you give --data.
  guide                               How an AI works with One Door, from turning it on to using a system. Read it first.

Systems
  list [--type TYPE] [--name PIECE]   Registered systems, all or by type and by a piece of the name.
  add --name NAME --url URL [--types a,b] [--exit EXIT]
  edit SYSTEM [--name NAME] [--url URL] [--types a,b] [--exit EXIT | --no-exit]
                                      --exit chooses by where the system reaches the internet, from the next opening on.
                                      --no-exit goes back to the way this machine goes.
  remove SYSTEM                       Delete the system and its saved login.
  forget SYSTEM                       Erase only the saved login, with the user and password if they are kept.
  login SYSTEM [--stdin | --forget | --resume]
                                      Without options, whether One Door signs in by itself there, and the fields the
                                      site asks for. The saved values never come back. --stdin saves them: one value
                                      per line, in the order of "fields". An empty line keeps the value already saved.
                                      "click": true means that the site remembers the user and the password and its
                                      own button is enough: there is no field, and --stdin with no line turns it on.
                                      --forget erases what is saved. --resume lets One Door try again after a failure
                                      made it stop: "paused" says which one. All of this is known only after
                                      somebody signs in once on the page or by this command.
  note SYSTEM [TEXT] [--stdin] [--remove N]
                                      Without TEXT, the notes of the system. With TEXT, one more note: what you
                                      learned about the system, so that nobody has to find it out again.
  exits [list]                        The other ways to the internet that a system can use, like the proxy of a VPN of
                                      this machine, and the systems that go through each one.
  exits add --name NAME --url http://HOST:PORT
  exits edit EXIT [--name NAME] [--url URL]
                                      The address of a proxy, http:// or socks5://, without user and password.
  exits check EXIT                    Ask it now whether it answers and reaches the site of a system that uses it.
  exits remove EXIT                   Refused while a system uses it.

Opening
  open SYSTEM [--wait] [--keep] [--timeout SECONDS]
  open --type TYPE [--name PIECE] ...  Open by type and by a piece of the name.
                                      Answers when the page is ready: the number of the opening, whether the login
                                      is there (verdict) and the notes. One system is open at a time: --wait takes
                                      a place in line. If the login fell, the answer is login_required and the
                                      opening ends; --keep keeps it open, to look or to sign in. "mail" says whether
                                      somebody was told by e-mail. If nobody was, tell the person yourself. "signin"
                                      says how the saved user and password did, when the site asked for them.
  status                              What is open now, who waits and how many screens are watching.
  close OPENING                       Close it. Always close when you finish.
  down OPENING [--reason TEXT] [--keep]
                                      You looked and the page asks for a login: mark the system, send the notice
                                      by e-mail, if somebody is set to receive it, and close. On a screen that a
                                      person opened it only marks the system: the person is looking at it. With a
                                      user and a password saved, One Door signs in instead, and "signin" is "entered".
  up OPENING                          You looked and the page is signed in: remember how it looks. Use it after
                                      signing in yourself, so that the next openings know that the login is there.
                                      "hint" says what One Door learned from that sign-in, when there is something.
  enter OPENING                       Sign in now with what One Door keeps for the system, even if a failure paused it.

Reading (OPENING is the number given by "open", or the word "current" for whatever is open now)
  snapshot OPENING [--ref REF] [--depth N] [--find TEXT] [--max CHARS] [--plain]
                                      The page as a tree of buttons, fields, links and texts, each with a reference
                                      like [ref=e12] or [ref=f1e12]. --ref shows one branch, --find only the lines
                                      with a text.
                                      "pdf": true means that the tab shows a PDF: keep it with press Control+P.
  read OPENING [--ref REF] [--max CHARS] [--plain]
                                      The visible text of the page, or of one element.
  screenshot OPENING [--ref REF] [--full] [--out FILE] [--force]
  tabs OPENING [--select N] [--close N] [--new URL]

Acting (REF comes from the last snapshot)
  click OPENING REF [--double] [--right] [--modifiers Control,Shift]
  fill OPENING REF [TEXT] [--stdin] [--enter] [--slowly]
                                      Replace the content of a field. --stdin reads the text from standard input,
                                      without the line break at its end: use it for passwords, so that they never
                                      appear in the command line.
  select OPENING REF OPTION...        Choose options of a list, by label or by value.
  press OPENING KEY [--ref REF]       Enter, Escape, Tab, ArrowDown, Control+A... Control+P keeps the page as a PDF,
                                      or the PDF that is open, for "download".
  scroll OPENING [--ref REF] [--down N | --up N | --to top|bottom]
                                      With only --ref, brings the element into view.
  goto OPENING URL|back|forward|reload|home
  eval OPENING [CODE] [--ref REF] [--stdin]
                                      Run JavaScript in the page: an expression or a function. With --ref the
                                      function receives the element.
  dialog OPENING accept|dismiss [--text TEXT]
                                      Answer an alert, a confirmation or a question of the site.
  upload OPENING FILE... [--ref REF]  Give files to the site: to the field or button of REF, or to the request
                                      the site has just made.
  download OPENING [--id N] [--out PATH] [--wait SECONDS] [--force] [--list]
                                      Save here a file the site downloaded. Without --id, the latest. PATH is a
                                      folder that already exists, or the new file.
  discard OPENING --id N | --all      Delete from the machine of One Door a file the site downloaded, or all of them.
                                      What is left is deleted when the opening ends.

Every answer brings in "happened" what took place meanwhile: a dialog, a tab, a download. "login": "entered" means
that the login fell and One Door signed in again: the page is another one, so read it before going on. "login":
"lost" means that it fell and stayed that way. "refused" is a site that turned a request away.

Service
  history [--limit N]                 Last openings and how each one ended.
  settings [show]                     Who receives the notices and through which server they leave.
  settings set [--to a@b,c@d] [--host HOST] [--port N] [--user USER] [--from ADDRESS] [--address URL]
               [--password-stdin]     Change what is given. The password comes only through standard input.
                                      --address is where people open the page. Behind a proxy it is required: One
                                      Door only answers to this machine and to that name.
  settings check                      Sign in to the mail server without sending anything.
  settings test [--to ADDRESS]        Send a test message.
  version                             Version, address, data folder and memory cap of the service that is running.

Answers are JSON on standard output. Exit codes: 0 answer, 1 refused or failed (the JSON says why),
2 invalid usage, 3 One Door is not running. A text that starts with a dash goes after "--" or through --stdin.
ONEDOOR_DATA changes the data folder, for "start" and for every other command. Default: ~/.onedoor.`;

// O que fazer depois de cada recusa, para quem lê só a resposta.
const HINTS = {
  busy: 'Another system is open. Wait in line with --wait, or use the opening that is open by its number.',
  dialog_open: 'The site is showing a dialog. Answer it with: onedoor dialog OPENING accept|dismiss',
  ref_not_found: 'The page changed. Take a new snapshot and use its references.',
  bad_ref: 'A reference looks like e12 or f1e12 and comes from the snapshot.',
  opening_closed: 'That opening has ended. Open the system again.',
  not_ready: 'The opening is not ready for commands yet: it is starting, or One Door is signing in. Try again in a few seconds. See: onedoor status',
  login_required: 'The site asks for a login, and a person signs in on the page. Open it again only with --keep: to look at the screen, or to sign in if the person asked you to.',
  ambiguous: 'More than one system matches. Use the number from: onedoor list',
  no_file_request: 'Give the reference of the file field, or of the button that asks for the file.',
  mail_not_configured: 'There is no mail server to send through. See: onedoor settings',
  password_required: 'The saved password stays with the server and the user it was given for. Give it again with --password-stdin.',
  no_recipients: 'Nobody is set to receive the notices, which is optional. To try the sending, give an address: onedoor settings test --to ADDRESS',
  timeout: 'It did not happen in time. Take a new snapshot and look at what is in the way.',
  login_unknown: 'One Door has not seen how to sign in there yet. Somebody signs in once with a user and a password, and then it knows the fields.',
  login_not_saved: 'There is no user and password saved for this system. See: onedoor login SYSTEM',
  login_password_required: 'The line of the password was empty and there is no password saved yet.',
  exit_unknown: 'There is no such exit. See them with: onedoor exits',
  exit_ambiguous: 'More than one exit matches. Use the number from: onedoor exits',
  exit_in_use: 'These systems go through it. Change the exit of each one first, with: onedoor edit SYSTEM --exit EXIT, or --no-exit',
};
// Por que uma saída para a internet não serviu, e o que fazer quando um sistema não abriu por causa dela.
const EXIT = {
  silent: 'The exit did not answer: the VPN or the proxy may be off, or the address may be wrong.',
  protocol: 'What answers at the address of the exit is not a proxy of that kind: the port may be wrong, or it takes socks5:// instead of http://, or the other way around.',
  login: 'The exit asks for a user and a password, and One Door does not use them.',
  site: 'The exit answered, but it did not reach the site.',
};
const STAY = 'One Door never goes another way by itself. Try again in a minute. If it goes on, tell the person. Change the exit of a system only if the person asks.';
// Como foi a entrada com o usuário e a senha guardados, quando ela não resolveu.
const SIGNIN = {
  refused: 'The site refused the saved user and password, and One Door will not present them again until somebody saves new ones.',
  changed: 'The login screen is not the one One Door knows. It learns the new one when somebody signs in.',
  unsure: 'The saved user and password were typed and the screen that came next is unknown: it may be asking for a code.',
  paused: 'One Door does not sign in by itself on this system since the last time it failed. See: onedoor login SYSTEM',
  secret: 'The saved password cannot be opened on this machine any more and has to be saved again.',
};
// E quando o que a One Door faz para entrar é só clicar no botão do site, que lembra o usuário e a senha: ela não guarda nem
// digita nenhum dos dois.
const SIGNIN_CLICK = {
  refused: 'One Door pressed the sign-in button of the site, which remembers the user and the password, and the site did not let it in. It will not press it again until somebody signs in.',
  unsure: 'One Door pressed the sign-in button of the site and the screen that came next is unknown: it may be asking for something else.',
};
const signinHint = ({ signin, click }) => (click && SIGNIN_CLICK[signin]) || SIGNIN[signin];

// O que a One Door aprendeu, ou não, quando alguém confirmou que entrou.
const TAUGHT = {
  learned_alone: 'One Door saw how the sign-in went this time and does it by itself from now on.',
  not_learned:
    'One Door did not see how the sign-in went, and what it keeps does not fit the login screen of this site: the next opening asks for a login again. Tell the person: next time, sign in on the page by typing the user and the password, and click Já entrei.',
};

// O aviso por e-mail é opcional e pode falhar. Quando ninguém foi avisado, a dica começa pedindo à IA que conte à pessoa.
const UNTOLD = new Set(['off', 'not_configured', 'failed']);
function tell(mail, hint = '') {
  return [UNTOLD.has(mail) ? 'Nobody was told by e-mail: tell the person that this system needs a login.' : '', hint].filter(Boolean).join(' ');
}

function usage(message) {
  return Object.assign(new Error(message), { usage: true });
}

function query(values) {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(values)) {
    if (value !== undefined && value !== '' && value !== false) params.set(name, value === true ? '1' : value);
  }
  const text = params.toString();
  return text ? '?' + text : '';
}

// Um pedido ao serviço. "send" é um arquivo a enviar como corpo. "save" é onde gravar a resposta que não é JSON.
function call(method, pathname, { body, send, save, timeout = 75000 } = {}) {
  return new Promise((resolve, reject) => {
    const text = body === undefined ? null : JSON.stringify(body);
    const headers = {};
    if (text !== null) Object.assign(headers, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(text) });
    if (send) Object.assign(headers, { 'content-type': 'application/octet-stream', 'content-length': fs.statSync(send).size });
    const channel = place.channel();
    if (!channel) return reject(Object.assign(new Error('never started'), { code: 'ENOENT', service: true }));
    const req = http.request({ socketPath: channel, method, path: pathname, headers, timeout }, (res) => {
      const json = /^application\/json/.test(res.headers['content-type'] || '');
      if (save && res.statusCode === 200 && !json) {
        const out = fs.createWriteStream(save.file, { flags: save.force ? 'w' : 'wx', mode: 0o600 });
        let bytes = 0;
        res.on('data', (chunk) => (bytes += chunk.length));
        res.on('error', reject);
        out.on('error', reject);
        out.on('finish', () => resolve({ status: 200, headers: res.headers, bytes }));
        return res.pipe(out);
      }
      const parts = [];
      res.on('data', (chunk) => parts.push(chunk));
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, headers: res.headers, body: JSON.parse(Buffer.concat(parts).toString('utf8')) });
        } catch {
          reject(Object.assign(new Error('The service sent an answer that is not JSON.'), { code: 'BAD_ANSWER' }));
        }
      });
    });
    req.on('timeout', () => req.destroy(Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' })));
    req.on('error', (error) => reject(Object.assign(error, { service: true })));
    if (send) {
      fs.createReadStream(send)
        .on('error', (error) => req.destroy(error))
        .pipe(req);
    } else req.end(text === null ? undefined : text);
  });
}
const get = (pathname, options) => call('GET', pathname, options);
const post = (pathname, body = {}, options) => call('POST', pathname, { body, ...options });

function stdin() {
  return new Promise((resolve, reject) => {
    if (process.stdin.isTTY) return reject(usage('Nothing came through standard input.'));
    const parts = [];
    process.stdin.on('data', (chunk) => parts.push(chunk));
    process.stdin.on('error', reject);
    process.stdin.on('end', () => {
      try {
        // A quebra de linha que o terminal acrescenta no fim não faz parte do texto.
        resolve(decode(Buffer.concat(parts)).replace(/\r?\n$/, ''));
      } catch {
        reject(usage('The text did not arrive in UTF-8, so the letters with accents would change. In PowerShell, run this first: $OutputEncoding = [System.Text.UTF8Encoding]::new($false). In the Command Prompt: chcp 65001'));
      }
    });
  });
}

// O Windows pode pôr uma marca invisível no começo do texto, que sai aqui. Um texto em outra codificação falha: com as letras
// trocadas, uma senha certa seria recusada pelo site, e ninguém saberia por quê.
function decode(bytes) {
  const wide = bytes[0] === 0xff && bytes[1] === 0xfe;
  return new TextDecoder(wide ? 'utf-16le' : 'utf-8', { fatal: true }).decode(bytes);
}

function refusal(body, extra = {}) {
  const hint = body && body.error === 'exit_down' ? EXIT[body.reason] : HINTS[body && body.error];
  return { code: 1, body: { ...body, ...extra, ...(hint ? { hint } : {}) } };
}
const answer = (reply, shape) => (reply.status === 200 ? { code: 0, body: shape ? shape(reply.body) : reply.body } : refusal(reply.body));
const refused = (body) => Object.assign(new Error('refused'), { reply: refusal(body) });

function whole(value, name, low, high) {
  if (value === undefined) return undefined;
  if (!/^\d{1,9}$/.test(value) || Number(value) < low || Number(value) > high) throw usage(`--${name} takes a number from ${low} to ${high}.`);
  return Number(value);
}

// Sistema pelo número ou por um pedaço do nome. Mais de um com o mesmo pedaço é recusado.
function selector(text) {
  if (text === undefined || text === '') throw usage('Say which system: its number or a piece of its name. See: onedoor list');
  return /^\d+$/.test(text) ? { system: Number(text) } : { name: text };
}
async function systemId(text) {
  const pick = selector(text);
  if (pick.system !== undefined) return pick.system;
  const found = await get('/api/systems' + query({ name: pick.name }));
  if (found.status !== 200) throw refused(found.body);
  const { systems } = found.body;
  if (systems.length === 1) return systems[0].id;
  throw refused(systems.length ? { error: 'ambiguous', matches: systems.map((s) => s.name) } : { error: 'not_found' });
}

// Saída para a internet, do mesmo jeito: pelo número ou por um pedaço do nome.
async function exitOf(text) {
  if (!text) throw usage('Say which exit: its number or a piece of its name. See: onedoor exits');
  const number = /^\d+$/.test(text);
  const known = await get('/api/exits' + (number ? '' : query({ name: text })));
  if (known.status !== 200) throw refused(known.body);
  const found = known.body.exits.filter((exit) => !number || exit.id === Number(text));
  if (found.length === 1) return found[0];
  throw refused(found.length ? { error: 'exit_ambiguous', matches: found.map((exit) => exit.name) } : { error: 'exit_unknown' });
}

// Abertura pelo número. "current" é a que estiver aberta agora, seja de quem for.
async function openingId(text) {
  if (/^\d+$/.test(text)) return Number(text);
  if (text !== 'current') throw usage(`Not an opening: ${text}. Use the number given by "onedoor open", or the word current.`);
  const state = await get('/api/state');
  if (state.status !== 200) throw refused(state.body);
  if (!state.body.opening) throw refused({ error: 'nothing_open' });
  return state.body.opening.id;
}

// O que fazer quando o login cai no meio do uso ou o site recusa um pedido.
const NEWS = {
  entered: 'The login fell during the use and One Door signed in again. The page is another one: take a new snapshot. If this happens after "goto" or "reload", this site drops the login when the page reloads: go through its menus.',
  lost: (id) => `The login fell during the use. If the page asks for a login, run: onedoor down ${id}`,
  refused: 'The site turned a request of the page away. If it does not go on, the site may be blocking the internet address that this system goes out from.',
};
function news(id, happened = []) {
  const { login, signin, click } = happened.findLast((entry) => entry.login) || {};
  if (login === 'entered') return NEWS.entered;
  if (login) return [signinHint({ signin, click }), NEWS.lost(id)].filter(Boolean).join(' ');
  return happened.some((entry) => entry.refused) ? NEWS.refused : '';
}

// Se o login cair, a One Door entra de novo antes de responder, e isso leva o tempo do site.
async function act(opening, cmd, args) {
  const id = await openingId(opening);
  return answer(await post(`/api/openings/${id}/act`, { cmd, args }, { timeout: 200000 }), ({ result }) => {
    const hint = news(id, result.happened);
    return hint ? { ...result, hint } : result;
  });
}

// Só o texto, sem o JSON em volta. As últimas linhas dizem se ele veio cortado e o que aconteceu enquanto isso.
function plainText(reply, field, note) {
  if (reply.code !== 0) return reply;
  const { truncated, happened, hint } = reply.body;
  const more = [truncated && `# cut: ${note(reply.body)}`, happened && `# happened: ${JSON.stringify(happened)}`, hint && `# hint: ${hint}`];
  return { code: 0, text: [reply.body[field], ...more.filter(Boolean)].join('\n') };
}

// O que se sabe do login em uma abertura, e o próximo passo de quem a opera. fresh: ninguém entrou naquele sistema ainda.
const extras = ({ mail, signin, click }) => ({ ...(mail ? { mail } : {}), ...(signin ? { signin, ...(click ? { click: true } : {}) } : {}) });
const outlook = (opening) => ({ verdict: opening.verdict, url: opening.url, ...(opening.dialog ? { dialog: opening.dialog } : {}), ...extras(opening) });
function advice({ id, verdict, mail, signin, click, dialog }, fresh = false) {
  if (dialog) return `The site is showing a dialog. Answer it with: onedoor dialog ${id} accept|dismiss`;
  // Com só o clique guardado, quem lembra o usuário e a senha é o site.
  const entered = signin !== 'entered' ? '' : click ? ' by the sign-in button of the site, which remembers the user and the password' : ' with the saved user and password';
  if (verdict === 'inside') return `Signed in${entered}. Read the page with: onedoor snapshot ${id}`;
  const said = signinHint({ signin, click });
  const how = said ? `${said} ` : '';
  if (verdict === 'outside') return tell(mail, `${how}The site asks for a login. Sign in if you can and then run: onedoor up ${id}. If not, run: onedoor close ${id}`);
  if (fresh) {
    return `Nobody has signed in here yet. Look at the page (onedoor snapshot ${id}). If it asks for a login, sign in only if the person asked you to. If not, run: onedoor close ${id} and ask the person to sign in on the page. When it is signed in, or needs no login, run: onedoor up ${id}`;
  }
  return `${how}Could not tell whether the login is there. Look at the page (onedoor snapshot ${id}). If it asks for a login, run: onedoor down ${id}. If it is signed in, run: onedoor up ${id}`;
}

const flag = { type: 'boolean' };
const text = { type: 'string' };

const COMMANDS = {
  // Estes cinco falam com quem está no terminal, e não em JSON.
  start: {
    options: { port: text, background: flag },
    run: async ({ values }) => ({ code: await require('./server/start').start(call, { port: whole(values.port, 'port', 1, 65535), background: !!values.background }) }),
  },
  stop: { run: async () => ({ code: await require('./server/start').stop(call) }) },
  setup: { options: { browser: text }, run: async ({ values }) => ({ code: (await require('./server/browser').setup(values)) ? 0 : 1 }) },
  uninstall: { options: { data: flag }, run: async ({ values }) => ({ code: await require('./server/uninstall').uninstall(call, values) }) },
  // Sem o cabeçalho, que só as ferramentas leem, e com o caminho inteiro dos arquivos que ele cita.
  guide: {
    run: async () => {
      const guide = fs.readFileSync(path.join(__dirname, 'skills', 'onedoor', 'SKILL.md'), 'utf8');
      return { code: 0, text: guide.replace(/^---\n[\s\S]*?\n---\n+/, '').replaceAll('](../../', `](${__dirname}${path.sep}`) };
    },
  },

  list: {
    options: { type: text, name: text },
    run: async ({ values }) => answer(await get('/api/systems' + query({ type: values.type, name: values.name }))),
  },
  status: {
    // A situação completa traz também o cadastro, que já sai em "list".
    run: async () => answer(await get('/api/state'), (state) => ({ opening: state.opening, waiting: state.waiting, watching: state.watching })),
  },
  history: {
    options: { limit: text },
    run: async ({ values }) => answer(await get('/api/history' + query({ limit: whole(values.limit, 'limit', 1, 500) }))),
  },
  version: { run: async () => answer(await get('/api/version')) },

  add: {
    options: { name: text, url: text, types: text, exit: text },
    run: async ({ values }) => {
      if (!values.name || !values.url) throw usage('add takes --name and --url.');
      const body = { name: values.name, url: values.url, types: values.types || '' };
      if (values.exit !== undefined) body.exit = (await exitOf(values.exit)).name;
      return answer(await post('/api/systems', body));
    },
  },
  edit: {
    options: { name: text, url: text, types: text, exit: text, 'no-exit': flag },
    positionals: 1,
    run: async ({ values, positionals }) => {
      if (values.exit !== undefined && values['no-exit']) throw usage('edit takes --exit or --no-exit, not both.');
      const body = {};
      for (const key of ['name', 'url', 'types']) if (values[key] !== undefined) body[key] = values[key];
      if (values['no-exit']) body.exit = '';
      if (values.exit !== undefined) body.exit = (await exitOf(values.exit)).name;
      if (!Object.keys(body).length) throw usage('edit takes at least one of --name, --url, --types, --exit and --no-exit.');
      return answer(await post(`/api/systems/${await systemId(positionals[0])}`, body));
    },
  },
  remove: { positionals: 1, run: async ({ positionals }) => answer(await post(`/api/systems/${await systemId(positionals[0])}/delete`)) },
  forget: { positionals: 1, run: async ({ positionals }) => answer(await post(`/api/systems/${await systemId(positionals[0])}/forget`)) },
  login: {
    options: { stdin: flag, forget: flag, resume: flag },
    positionals: 1,
    run: async ({ values, positionals }) => {
      const how = ['stdin', 'forget', 'resume'].filter((key) => values[key]);
      if (how.length > 1) throw usage('login takes one of --stdin, --forget and --resume.');
      const id = await systemId(positionals[0]);
      if (how.length && !values.stdin) return answer(await post(`/api/systems/${id}/login/${how[0]}`));
      const known = await get(`/api/systems/${id}/login`);
      if (known.status !== 200 || !how.length) return answer(known);
      const { fields } = known.body.login;
      // Um valor por linha, na ordem dos campos. Só a quebra de linha é tirada: um espaço pode fazer parte da senha.
      // Sem campo nenhum, o botão do site basta, e não há linha para ler.
      const lines = fields.length ? (await stdin()).split('\n').map((line) => line.replace(/\r$/, '')) : [];
      if (fields.length && lines.length !== fields.length) {
        throw usage(`Give ${fields.length} line(s), in this order: ${fields.map((field) => field.label).join(', ')}.`);
      }
      return answer(await post(`/api/systems/${id}/login`, { values: Object.fromEntries(fields.map((field, at) => [field.key, lines[at]])) }));
    },
  },
  note: {
    options: { stdin: flag, remove: text },
    positionals: [1, 2],
    run: async ({ values, positionals }) => {
      const id = await systemId(positionals[0]);
      const remove = whole(values.remove, 'remove', 1, 999999999);
      if (remove !== undefined) return answer(await post(`/api/systems/${id}/notes/${remove}/delete`));
      const note = values.stdin ? await stdin() : positionals[1];
      if (note === undefined) return answer(await get(`/api/systems/${id}/notes`));
      return answer(await post(`/api/systems/${id}/notes`, { text: note }));
    },
  },
  exits: {
    options: { name: text, url: text },
    positionals: [0, 2],
    run: async ({ values, positionals }) => {
      const [what = 'list', which] = positionals;
      const given = Object.keys(values).length > 0;
      if (what === 'list' && which === undefined && !given) return answer(await get('/api/exits'));
      if (what === 'add' && which === undefined) {
        if (!values.name || !values.url) throw usage('exits add takes --name and --url.');
        return answer(await post('/api/exits', values));
      }
      if (!['edit', 'check', 'remove'].includes(what)) throw usage('exits takes list, add, edit, check or remove. Only the last three say which exit.');
      if ((what === 'edit') !== given) throw usage(given ? 'Only exits add and exits edit take --name and --url.' : 'exits edit takes at least one of --name and --url.');
      const { id } = await exitOf(which);
      const action = { edit: '', check: '/check', remove: '/delete' }[what];
      return answer(await post(`/api/exits/${id}${action}`, values));
    },
  },

  open: {
    options: { type: text, name: text, wait: flag, keep: flag, timeout: text },
    positionals: [0, 1],
    run: async ({ values, positionals }) => {
      if (positionals.length && (values.type || values.name)) throw usage('Give the system, or --type and --name, not both.');
      if (!positionals.length && !values.type && !values.name) throw usage('Say which system: its number, a piece of its name, or --type.');
      const target = positionals.length ? selector(positionals[0]) : { type: values.type, name: values.name };
      const until = Date.now() + (whole(values.timeout, 'timeout', 5, 86400) || 900) * 1000;
      const asked = await post('/api/open', { ...target, wait: !!values.wait, keep: !!values.keep });
      if (asked.status !== 200) return refusal(asked.body);
      let { opening } = asked.body;
      let told = false;
      // A resposta vem quando a página está pronta e a One Door já sabe dizer se o login está lá.
      while (opening.state !== 'closed' && !(opening.state === 'open' && opening.verdict)) {
        if (opening.state === 'queued' && !told) {
          told = true;
          console.error(`Waiting in line (place ${opening.position}).`);
        }
        if (Date.now() > until) {
          await post(`/api/openings/${opening.id}/close`).catch(() => {});
          return refusal({ error: 'timeout', detail: 'the system did not open in time and the request was withdrawn' });
        }
        // A consulta espera a situação mudar, mas não além do prazo de quem chamou.
        const left = Math.ceil((until - Date.now()) / 1000);
        const next = await get(`/api/openings/${opening.id}?wait=${Math.min(25, Math.max(1, left))}&rev=${opening.rev}`);
        if (next.status !== 200) return refusal(next.body);
        opening = next.body.opening;
      }
      const found = await get(`/api/systems/${opening.system}`);
      const system = found.status === 200 ? found.body.system : { id: opening.system, name: opening.name };
      const notes = found.status === 200 ? found.body.notes.map((n) => ({ id: n.id, text: n.text })) : [];
      if (opening.state === 'closed') {
        // As anotações vêm também aqui: elas podem dizer o que fazer com a tela de login daquele site.
        const error = opening.result === 'login_required' ? 'login_required' : 'not_opened';
        const { exit, reason, status } = opening;
        const reply = refusal({ error, result: opening.result, system: opening.name, ...(reason ? { exit, reason, status } : {}), ...extras(opening), notes });
        const hint = tell(opening.mail, [signinHint(opening), reason && `${EXIT[reason]} ${STAY}`, reply.body.hint].filter(Boolean).join(' '));
        if (hint) reply.body.hint = hint;
        return reply;
      }
      return { code: 0, body: { opening: opening.id, system, ...outlook(opening), notes, hint: advice(opening, system.state === 'new') } };
    },
  },
  close: {
    positionals: 1,
    run: async ({ positionals }) => answer(await post(`/api/openings/${await openingId(positionals[0])}/close`)),
  },
  down: {
    options: { reason: text, keep: flag },
    positionals: 1,
    run: async ({ values, positionals }) => {
      const id = await openingId(positionals[0]);
      // Com a senha guardada, a One Door entra antes de responder, e isso leva o tempo do site.
      const reply = await post(`/api/openings/${id}/down`, { reason: values.reason, keep: !!values.keep }, { timeout: 200000 });
      return answer(reply, (body) => {
        const hint = body.verdict === 'inside' ? advice({ id, ...body }) : tell(body.mail, signinHint(body));
        return hint ? { ...body, hint } : body;
      });
    },
  },
  up: {
    positionals: 1,
    run: async ({ positionals }) => {
      const id = await openingId(positionals[0]);
      return answer(await post(`/api/openings/${id}/confirm`, { inside: true }), ({ opening }) => {
        // Quem entrou usou usuário e senha, e a One Door viu em quais campos. Ou bastou o botão do site, e não há campo.
        const offer = `One Door can sign in by itself next time. If the person wants it, run: onedoor login ${opening.system} --stdin, with one line for each field that "onedoor login ${opening.system}" shows. With no field, the button of the site is enough, and there is nothing to type.`;
        const hint = opening.learned ? offer : TAUGHT[opening.note && opening.note.code];
        return { opening: opening.id, ...outlook(opening), ...(hint ? { hint } : {}) };
      });
    },
  },
  enter: {
    positionals: 1,
    run: async ({ positionals }) => {
      const id = await openingId(positionals[0]);
      const asked = await post(`/api/openings/${id}/signin`);
      if (asked.status !== 200) return refusal(asked.body);
      let { opening } = asked.body;
      while (opening.state === 'signing') {
        const reply = await get(`/api/openings/${id}?wait=25&rev=${opening.rev}`);
        if (reply.status !== 200) return refusal(reply.body);
        opening = reply.body.opening;
      }
      if (opening.state === 'closed') return refusal({ error: 'opening_closed', result: opening.result });
      return { code: 0, body: { opening: opening.id, ...outlook(opening), hint: advice(opening) } };
    },
  },

  snapshot: {
    options: { ref: text, depth: text, find: text, max: text, plain: flag },
    positionals: 1,
    run: async ({ values, positionals }) => {
      const args = { ref: values.ref, depth: whole(values.depth, 'depth', 1, 500), find: values.find, max: whole(values.max, 'max', 200, 2000000) };
      const reply = await act(positionals[0], 'snapshot', args);
      const note = (body) => `showing ${body.shown} of ${body.lines} lines. Narrow it with --ref, --depth or --find, or raise --max.`;
      return values.plain ? plainText(reply, 'snapshot', note) : reply;
    },
  },
  read: {
    options: { ref: text, max: text, plain: flag },
    positionals: 1,
    run: async ({ values, positionals }) => {
      const reply = await act(positionals[0], 'read', { ref: values.ref, max: whole(values.max, 'max', 200, 2000000) });
      const note = (body) => `showing the first ${body.text.length} of ${body.length} characters. Read one element with --ref, or raise --max.`;
      return values.plain ? plainText(reply, 'text', note) : reply;
    },
  },
  screenshot: {
    options: { ref: text, full: flag, out: text, force: flag },
    positionals: 1,
    run: async ({ values, positionals }) => {
      const id = await openingId(positionals[0]);
      const stamp = new Date().toISOString().slice(11, 19).replace(/:/g, '');
      const file = path.resolve(values.out || `onedoor-${id}-${stamp}.png`);
      if (!values.force && fs.existsSync(file)) throw usage(`${file} already exists. Choose another --out, or pass --force.`);
      const reply = await get(`/api/openings/${id}/screenshot` + query({ ref: values.ref, full: !!values.full }), { save: { file, force: !!values.force } });
      if (reply.body) return refusal(reply.body);
      return { code: 0, body: { file, bytes: reply.bytes, ...(reply.headers['x-onedoor-truncated'] ? { truncated: true } : {}) } };
    },
  },
  tabs: {
    options: { select: text, close: text, new: text },
    positionals: 1,
    run: async ({ values, positionals }) =>
      act(positionals[0], 'tabs', { select: whole(values.select, 'select', 0, 1000), close: whole(values.close, 'close', 0, 1000), open: values.new }),
  },

  click: {
    options: { double: flag, right: flag, middle: flag, modifiers: text },
    positionals: 2,
    run: async ({ values, positionals }) =>
      act(positionals[0], 'click', {
        ref: positionals[1],
        double: !!values.double,
        button: values.right ? 'right' : values.middle ? 'middle' : 'left',
        modifiers: values.modifiers ? values.modifiers.split(',').map((key) => key.trim()) : [],
      }),
  },
  fill: {
    options: { stdin: flag, enter: flag, slowly: flag },
    positionals: [2, 3],
    run: async ({ values, positionals }) => {
      if (!!values.stdin === (positionals[2] !== undefined)) throw usage('fill takes the text as the last argument, or --stdin.');
      const value = values.stdin ? await stdin() : positionals[2];
      return act(positionals[0], 'fill', { ref: positionals[1], text: value, enter: !!values.enter, slowly: !!values.slowly });
    },
  },
  select: {
    positionals: [3, 40],
    run: async ({ positionals }) => act(positionals[0], 'select', { ref: positionals[1], values: positionals.slice(2) }),
  },
  press: {
    options: { ref: text },
    positionals: 2,
    run: async ({ values, positionals }) => act(positionals[0], 'press', { key: positionals[1], ref: values.ref }),
  },
  scroll: {
    options: { ref: text, down: text, up: text, to: text },
    positionals: 1,
    run: async ({ values, positionals }) => {
      const down = whole(values.down, 'down', 1, 20000);
      const up = whole(values.up, 'up', 1, 20000);
      if ([down, up, values.to].filter((value) => value !== undefined).length > 1) throw usage('scroll takes one of --down, --up and --to.');
      if (values.to !== undefined && !['top', 'bottom'].includes(values.to)) throw usage('--to takes top or bottom.');
      if (down === undefined && up === undefined && values.to === undefined && values.ref === undefined) {
        throw usage('scroll takes --down N, --up N, --to top|bottom, or --ref REF to bring an element into view.');
      }
      return act(positionals[0], 'scroll', { ref: values.ref, by: down !== undefined ? down : up !== undefined ? -up : undefined, to: values.to });
    },
  },
  goto: {
    positionals: 2,
    run: async ({ positionals }) => {
      const where = positionals[1];
      return act(positionals[0], 'goto', ['back', 'forward', 'reload', 'home'].includes(where) ? { action: where } : { url: where });
    },
  },
  eval: {
    options: { ref: text, stdin: flag },
    positionals: [1, 2],
    run: async ({ values, positionals }) => {
      if (!!values.stdin === (positionals[1] !== undefined)) throw usage('eval takes the code as the last argument, or --stdin.');
      return act(positionals[0], 'eval', { code: values.stdin ? await stdin() : positionals[1], ref: values.ref });
    },
  },
  dialog: {
    options: { text },
    positionals: 2,
    run: async ({ values, positionals }) => {
      if (!['accept', 'dismiss'].includes(positionals[1])) throw usage('dialog takes accept or dismiss.');
      return act(positionals[0], 'dialog', { accept: positionals[1] === 'accept', text: values.text });
    },
  },
  upload: {
    options: { ref: text },
    positionals: [2, 20],
    run: async ({ values, positionals }) => {
      const files = positionals.slice(1).map((file) => path.resolve(file));
      for (const file of files) if (!fs.existsSync(file) || !fs.statSync(file).isFile()) throw usage(`Not a file: ${file}`);
      const id = await openingId(positionals[0]);
      const tokens = [];
      for (const file of files) {
        const sent = await call('POST', `/api/openings/${id}/files` + query({ name: path.basename(file) }), { send: file, timeout: 600000 });
        if (sent.status !== 200) return refusal(sent.body, { file });
        tokens.push(sent.body.file);
      }
      return act(String(id), 'upload', { ref: values.ref, files: tokens });
    },
  },
  download: {
    options: { id: text, out: text, wait: text, force: flag, list: flag },
    positionals: 1,
    run: async ({ values, positionals }) => {
      const id = await openingId(positionals[0]);
      const number = whole(values.id, 'id', 1, 999999999);
      const until = Date.now() + (whole(values.wait, 'wait', 0, 3600) ?? 120) * 1000;
      let every = null; // de quanto em quanto tempo dizer ao serviço que a abertura está em uso
      let told = Date.now();
      for (;;) {
        const status = await get(`/api/openings/${id}`);
        if (status.status !== 200) return refusal(status.body);
        const { downloads, state, result } = status.body.opening;
        if (state === 'closed') return refusal({ error: 'opening_closed', result });
        if (values.list) return { code: 0, body: { downloads } };
        const entry = number === undefined ? downloads.at(-1) : downloads.find((d) => d.id === number);
        if (!entry) return refusal({ error: 'no_download', detail: 'the site has not downloaded that file in this opening' });
        if (entry.state === 'running') {
          if (Date.now() > until) return refusal({ error: 'timeout', detail: 'the download is still running', download: entry });
          // Quem espera um arquivo está usando o sistema: sem isto, o prazo sem uso fecharia a abertura no meio do download.
          if (every === null) {
            const state = await get('/api/state');
            every = Math.max(1, Math.min(60, (state.status === 200 && Number(state.body.idleSeconds) / 3) || 60)) * 1000;
          }
          if (Date.now() - told >= every) {
            told = Date.now();
            await post(`/api/openings/${id}/more-time`).catch(() => {});
          }
          await new Promise((done) => setTimeout(done, 700));
          continue;
        }
        if (entry.state !== 'done') return refusal({ error: 'download_failed', download: entry });
        const wanted = path.resolve(values.out || entry.name);
        const file = fs.existsSync(wanted) && fs.statSync(wanted).isDirectory() ? path.join(wanted, entry.name) : wanted;
        if (!values.force && fs.existsSync(file)) throw usage(`${file} already exists. Choose another --out, or pass --force.`);
        const reply = await get(`/api/openings/${id}/downloads/${entry.id}`, { save: { file, force: !!values.force }, timeout: 600000 });
        if (reply.body) return refusal(reply.body);
        return { code: 0, body: { file, bytes: reply.bytes, name: entry.name, id: entry.id } };
      }
    },
  },

  discard: {
    options: { id: text, all: flag },
    positionals: 1,
    run: async ({ values, positionals }) => {
      const number = whole(values.id, 'id', 1, 999999999);
      if ((number === undefined) === !values.all) throw usage('discard takes --id N or --all. See the files with: onedoor download OPENING --list');
      const id = await openingId(positionals[0]);
      return answer(await post(`/api/openings/${id}/downloads/${number ?? 'all'}/delete`), ({ deleted, opening }) => ({ deleted, downloads: opening.downloads }));
    },
  },

  settings: {
    options: { to: text, host: text, port: text, user: text, from: text, address: text, 'password-stdin': flag },
    positionals: [0, 1],
    run: async ({ values, positionals }) => {
      const what = positionals[0] || 'show';
      const given = Object.keys(values);
      if (what === 'show' && !given.length) return answer(await get('/api/settings'));
      if (what === 'check' && !given.length) return answer(await post('/api/settings/check'));
      if (what === 'test' && given.every((key) => key === 'to')) return answer(await post('/api/settings/test', values.to ? { to: values.to } : {}));
      if (what !== 'set') throw usage('settings takes show, set, check or test. Only "set" changes something, and "test" accepts --to.');
      if (!given.length) throw usage('settings set takes at least one option.');
      const body = {};
      for (const key of ['to', 'host', 'user', 'from', 'address']) if (values[key] !== undefined) body[key] = values[key];
      if (values.port !== undefined) body.port = whole(values.port, 'port', 1, 65535);
      // A senha só chega pela entrada padrão: na linha de comando, outras contas da máquina a veriam.
      if (values['password-stdin']) body.password = await stdin();
      return answer(await post('/api/settings', body));
    },
  },
};

async function main(argv) {
  const [name, ...rest] = argv;
  if (!name || ['help', '-h', '--help'].includes(name)) {
    console.log(HELP);
    return name ? 0 : 2;
  }
  const command = Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : null;
  if (!command) throw usage(`Unknown command: ${name}. Run: onedoor help`);
  let parsed;
  try {
    parsed = parseArgs({ args: rest, options: command.options || {}, allowPositionals: true, strict: true });
  } catch (error) {
    throw usage(error.message);
  }
  const [least, most] = Array.isArray(command.positionals) ? command.positionals : [command.positionals || 0, command.positionals || 0];
  if (parsed.positionals.length < least || parsed.positionals.length > most) throw usage(`Wrong number of arguments for ${name}. Run: onedoor help`);
  let reply;
  try {
    reply = await command.run(parsed);
  } catch (error) {
    if (!error.reply) throw error;
    reply = error.reply;
  }
  if (reply.text !== undefined) console.log(reply.text);
  else if (reply.body !== undefined) console.log(JSON.stringify(reply.body, null, 2));
  return reply.code;
}

main(process.argv.slice(2)).then(
  (code) => (process.exitCode = code),
  (error) => {
    if (error.usage) {
      console.error(error.message);
      process.exitCode = 2;
    } else if (error.service && ['ENOENT', 'ECONNREFUSED', 'EACCES', 'EPERM', 'ETIMEDOUT', 'ECONNRESET', 'EPIPE'].includes(error.code)) {
      const mine = error.code === 'EACCES' || error.code === 'EPERM' ? 'It was turned on by another account of this machine: use the same one.' : 'Turn it on with: node onedoor.js start --background';
      console.error(`One Door is not running with the data folder ${place.data} (${error.code}). ${mine}`);
      process.exitCode = 3;
    } else {
      console.error(error.message);
      process.exitCode = 1;
    }
  },
);
