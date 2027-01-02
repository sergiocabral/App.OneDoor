'use strict';
// Fila: um sistema aberto por vez, quem espera, o prazo sem uso e o estado do login de cada sistema.
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const session = require('./session');
const { Refusal } = require('./store');
const { covers, clickOnly } = require('./signin');
const { fileName } = require('./operate');
const { sweep } = require('./leftovers');
const { reach } = require('./exits');

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
// Para o log: o código da falha e, quando existe, o motivo.
const why = (error) => (error.code && error.message && error.message !== error.code ? `${error.code}: ${error.message}` : error.code || error.message);
// Quem acabou de entrar sozinha não tenta de novo: outro "fora" logo em seguida é engano de leitura, e não uma sessão vencida.
const AGAIN = 300000;
// O login que cai no meio do uso: por quanto tempo uma mudança de página é acompanhada, e quantas vezes a One Door entra de
// novo sozinha dentro de um período. Um site que derruba o login sem parar não recebe a senha sem parar.
const FOLLOW = 15000;
const FALLS = { times: 3, within: 600000 };
// Quanto um pedido de IA espera a One Door entrar de novo, antes de responder que a abertura não está pronta.
const PATIENCE = 60000;
// Avisos que somem sozinhos depois de alguns segundos.
const PASSING = new Set(['saved', 'saved_asks', 'already_in', 'back_in', 'signed_alone', 'learned_alone']);
// Como a entrada com a senha guardada termina quando ela não serve para a tela que o site mostra.
const UNFIT = ['changed', 'paused', 'secret'];
// Os comandos com que alguém usa o site, e não só olha para ele.
const USES = new Set(['click', 'fill', 'select', 'press', 'goto', 'upload', 'nav']);
// Falhas de quem ainda está abrindo que têm um nome próprio. As outras são "start_failed".
const NAMED = new Set(['not_found', 'exit_down']);
// Aviso de login caído que não saiu por escolha ou por falta de configuração, e não por defeito.
const UNSENT = {
  no_recipients: { result: 'off', cause: 'nobody is set to receive the notices' },
  mail_not_configured: { result: 'not_configured', cause: 'there is no mail server to send through' },
};

function createQueue({ store, logins, dataDir, launch, limits, notify = () => Promise.reject(new Refusal('mail_not_configured')), log = () => {} }) {
  const events = new EventEmitter();
  events.setMaxListeners(0);
  const waiting = [];
  const recent = new Map(); // o que só se sabe de uma abertura que já terminou: se o aviso saiu, e a saída que não serviu
  const alerting = new Map(); // avisos em andamento, para dois pedidos não virarem dois e-mails
  let current = null;
  let watchers = 0;
  const now = () => Date.now();
  const changed = () => events.emit('change');
  const profileOf = (id) => path.join(dataDir, 'profiles', String(id));
  const cookiesOf = (id) => path.join(dataDir, 'profiles', `${id}.cookies.json`);
  // Arquivos temporários de cada abertura ficam no disco. O /tmp da máquina pode ser memória.
  const tempOf = (id) => path.join(dataDir, 'tmp', `open-${id}`);

  function make(system, actor, keep) {
    return {
      id: store.ask(system, actor),
      system: system.id,
      name: system.name,
      actor,
      keep: actor === 'ai' && !!keep, // a IA pediu para ficar com a tela mesmo se o login tiver caído
      exit: null, // por onde ela sai, quando não é pelo caminho desta máquina
      lost: null, // por que essa saída não serviu
      mail: null, // o que houve com o aviso de login caído
      signin: null, // como terminou a entrada com a senha guardada
      typed: false, // e se ela chegou a ser apresentada ao site
      signedAt: 0, // e quando
      doubt: false, // a senha guardada foi digitada e não se sabe se o site aceitou
      fresh: false, // a abertura não começou dentro: uma senha digitada nela é um login
      atLogin: false, // a tela que a abertura encontrou é a de login
      seen: null, // como alguém entrou nesta abertura, ainda sem confirmação de que deu certo
      learned: false, // e, confirmado, dá para guardar o usuário e a senha
      taught: null, // o aviso do que se aprendeu, ou não, com a entrada desta queda
      deciding: false, // a primeira leitura saiu, mas ainda falta decidir o que fazer com o login caído
      downloads: [], // arquivos que o site baixou nesta abertura
      asked: false, // o site pediu um arquivo e ainda espera
      uploads: 0,
      handled: false, // alguém já clicou ou digitou nesta abertura
      acted: false, // ou agiu no site por um comando
      began: false, // a abertura começou dentro, sem ninguém ter mexido, e o login não caiu desde então
      insideAt: 0, // desde quando a abertura está dentro, pela última leitura que disse isso
      insideWhere: '', // e em que endereço
      back: null, // a tela para a qual o site voltou depois de a One Door entrar no meio do uso
      movedAt: 0, // última mudança de página ainda não conferida
      following: null, // conferência em andamento
      falls: [], // quando o login caiu no meio do uso
      news: [], // o que aconteceu entre dois comandos, para a próxima resposta a uma IA
      state: 'queued',
      seenAt: now(),
      activeAt: now(),
      startedAt: null,
      note: null,
      verdict: null,
      page: { url: '', tabs: [] },
      dialog: null,
      blind: false, // a primeira leitura encontrou um aviso do site na frente
      driver: null,
      before: null, // tela logo depois de abrir
      signed: null, // tela na hora do "Já entrei"
      retest: null, // tela depois de fechar e abrir de novo
      ending: null,
      restarting: false,
      warned: false,
      checkedAt: 0,
      result: null,
    };
  }

  // Conta as mudanças que interessam a quem espera uma abertura: o estado, o resultado da leitura e o aviso.
  function rev(o) {
    const mark = JSON.stringify([o.state, o.deciding ? null : o.verdict, o.note && o.note.code]);
    if (mark !== o.mark) {
      o.mark = mark;
      o.rev = (o.rev || 0) + 1;
    }
    return o.rev;
  }

  function view(o) {
    if (!o) return null;
    const left = limits.idleMs - (now() - o.activeAt);
    return {
      id: o.id,
      rev: rev(o),
      system: o.system,
      name: o.name,
      actor: o.actor,
      exit: o.exit && o.exit.name,
      state: o.state,
      since: o.startedAt,
      note: o.note,
      verdict: o.deciding ? null : o.verdict,
      url: o.page.url,
      tabs: o.page.tabs,
      dialog: o.dialog,
      downloads: o.downloads.slice(-50).map(({ id, name, state, size }) => ({ id, name, state, size })),
      asked: o.asked,
      mail: o.mail,
      signin: o.signin,
      ...how(o),
      learned: o.learned && logins.offers(o.system),
      closesIn: o.warned && o.state === 'open' ? Math.max(0, Math.ceil(left / 1000)) : null,
      position: o.state === 'queued' ? waiting.indexOf(o) + 1 : null,
      result: o.result,
    };
  }

  // Como foi a entrada com o que está guardado. "click": o que está guardado é só o clique no botão do site, que lembra o
  // usuário e a senha.
  const how = (o) => (o.signin ? { signin: o.signin, ...(logins.view(o.system).click ? { click: true } : {}) } : {});

  const find = (id) => (current && current.id === Number(id) ? current : waiting.find((w) => w.id === Number(id))) || null;

  function need(id) {
    const o = current && current.id === Number(id) ? current : null;
    if (!o) {
      if (waiting.some((w) => w.id === Number(id))) throw new Refusal('not_ready', { state: 'queued' });
      // Quem opera por número precisa saber que a abertura acabou, e como.
      const old = store.opening(id);
      if (old && old.endedAt) throw new Refusal('opening_closed', { result: old.result });
      throw new Refusal('not_found');
    }
    if (o.state !== 'open' || o.ending) throw new Refusal('not_ready', { state: o.state });
    return o;
  }

  function say(o, code, detail) {
    o.note = code ? { code, detail: detail || null, at: now() } : null;
  }

  // Pedido de abertura. Devolve a abertura em andamento, a vez na fila ou recusa com "busy".
  function ask({ system: id, actor = 'person', wait = false, replace = false, keep = false }) {
    const system = store.system(id);
    if (!system) throw new Refusal('not_found');
    if (actor === 'person') {
      // Todos veem a mesma tela: pedir um sistema já aberto é entrar nela.
      if (current && !current.ending && current.system === system.id) return view(current);
      const mine = waiting.find((w) => w.system === system.id && w.actor === 'person');
      if (mine) {
        mine.seenAt = now();
        return view(mine);
      }
    }
    if (!current && !waiting.length) {
      const o = make(system, actor, keep);
      begin(o);
      return view(o);
    }
    if (!wait && !replace) throw new Refusal('busy', { opening: view(current || waiting[0]) });
    const o = make(system, actor, keep);
    if (replace) {
      waiting.unshift(o);
      if (current) finish(current, 'replaced');
    } else waiting.push(o);
    changed();
    return view(o);
  }

  async function begin(o) {
    current = o;
    o.state = 'starting';
    o.activeAt = now();
    changed();
    try {
      const system = store.system(o.system);
      if (!system) throw new Refusal('not_found');
      // Vale até o fim da abertura: se alguém trocar a saída no meio, a troca fica para a próxima.
      o.exit = store.exitOf(system.id);
      await start(o, system, 'open');
      store.started(o.id, system.id);
      o.startedAt = now();
      changed();
      const shot = await o.driver.call('settle', { max: limits.settleMs }, limits.settleMs + 15000);
      if (o.ending) return;
      // Uma IA não lê QR nem recebe código: quem cuida do sistema é avisado. Ela só recebe a resposta depois
      // de decidido o destino da abertura, para não começar a usar uma tela que vai fechar.
      o.deciding = o.actor === 'ai';
      await first(o, shot);
      if (o.ending) return;
      if (o.deciding && o.verdict === 'outside') await fallen(o);
      o.deciding = false;
      changed();
    } catch (error) {
      o.deciding = false;
      // Processo que morreu: quem decide o motivo (memória ou falha) é o aviso de saída dele.
      if (o.ending || error.code === 'driver_gone') return;
      fail(o, error, 'failed');
    }
  }

  // Uma abertura que não conseguiu ligar o navegador, no começo ou ao reabrir para o teste. Devolve como ela terminou.
  function fail(o, error, when) {
    const result = NAMED.has(error.code) ? error.code : 'start_failed';
    if (result === 'exit_down') o.lost = error.extra;
    log(`opening ${o.id} ${when}: ${why(error)}${o.lost ? ` (${Object.values(o.lost).join(' ')})` : ''}`);
    finish(o, result);
    return result;
  }

  async function start(o, system, state) {
    // A saída escolhida serve? Sem ela o sistema não abre. Ir por outro caminho mostraria ao site um endereço que ninguém
    // escolheu, e quem está usando não saberia.
    if (o.exit) await reach(o.exit, system.url);
    fs.mkdirSync(profileOf(system.id), { recursive: true, mode: 0o700 });
    await erase(tempOf(o.id));
    // Alguém pode ter fechado enquanto a pasta era limpa. Um navegador ligado agora ficaria sem dono.
    if (o.ending) throw new Refusal('opening_closed');
    const driver = launch({ id: o.id, profile: profileOf(system.id) }, (event) => o.driver === driver && heard(o, event));
    o.driver = driver;
    // Navegador novo: a imagem, os arquivos, o pedido e o aviso do anterior ficaram com ele. Isto vem antes de ligar o novo,
    // que já conta o que acontece enquanto liga.
    o.page = { url: system.url, tabs: [] };
    o.dialog = null;
    o.blind = false;
    o.downloads = [];
    o.asked = false;
    o.movedAt = 0;
    events.emit('blank');
    driver.done.then((end) => {
      if (o.driver === driver && !o.ending && !o.restarting) finish(o, end.oom ? 'memory' : 'crashed', end);
    });
    await driver.call(
      'start',
      {
        id: o.id,
        profile: profileOf(system.id),
        cookies: cookiesOf(system.id),
        url: system.url,
        exit: o.exit && o.exit.url,
        tmp: tempOf(o.id),
        // O cache do navegador guarda cópia do que passou pela tela, até de um PDF. Fica com os arquivos e some com eles.
        cache: path.join(tempOf(o.id), 'cache'),
        view: limits.view,
        filesMb: limits.filesMb,
      },
      limits.startMs,
    );
    o.state = state;
    o.activeAt = now();
    if (watchers) driver.send('screen', { on: true });
    changed();
  }

  function heard(o, event) {
    if (event.event === 'frame') events.emit('frame', event.data);
    else if (event.event === 'page') {
      o.page = { url: String(event.url || ''), tabs: event.tabs || [] };
      changed();
    } else if (event.event === 'dialog') {
      o.dialog = event.id ? { id: event.id, kind: event.kind, message: event.message, value: event.value } : null;
      changed();
      if (!o.dialog && o.blind) reread(o);
    } else if (event.event === 'download') {
      const entry = { id: event.id, name: fileName(event.name), state: String(event.state), size: Number(event.size) || 0, path: event.path || null };
      const at = o.downloads.findIndex((d) => d.id === entry.id);
      if (at < 0) o.downloads.push(entry);
      else o.downloads[at] = entry;
      if (o.downloads.length > 200) o.downloads.shift();
      if (entry.state !== 'running') events.emit('notice', { code: `download_${entry.state}`, detail: entry.name });
      changed();
    } else if (event.event === 'asked') {
      o.asked = !!event.on;
      changed();
    } else if (event.event === 'moved') {
      if (o.state === 'open') o.movedAt = now();
    } else if (event.event === 'refused') {
      // Só o nome do site e o código: o endereço completo pode trazer dados.
      const host = String(event.host || '');
      const status = Number(event.status) || null;
      log(`opening ${o.id} (${o.name}): ${host} refused a request${status ? ` (${status})` : ''}`);
      report(o, { refused: host, ...(status ? { status } : {}) });
      events.emit('notice', { code: 'site_refused', detail: status });
    } else if (event.event === 'keyed') {
      // Alguém digitou uma senha pela tela: se a guardada estava em dúvida, ela passa a esperar uma pessoa.
      if (logins.retyped(o.system)) changed();
    } else if (event.event === 'cursor') events.emit('cursor', event.value);
    else if (event.event === 'copied') events.emit('copied', String(event.text || ''));
    else if (event.event === 'note') {
      if (event.code === 'loaded') reread(o);
      else events.emit('notice', { code: event.code, detail: event.detail || null });
    }
  }

  // Algo que uma IA precisa saber e que não aconteceu dentro de um comando dela. Vai na próxima resposta.
  function report(o, entry) {
    o.news.push(entry);
    if (o.news.length > 20) o.news.shift();
  }

  // A primeira leitura do site nesta abertura. Com a tela de login à vista e a senha guardada, a One Door já entra.
  async function first(o, shot) {
    o.blind = !!shot.blocked;
    read(o, shot);
    if (shot.failed || o.blind) return;
    o.before = shot;
    o.fresh = true;
    const known = store.system(o.system)?.outside.length;
    // A tela encontrada é a de login quando a leitura diz isso. Em um sistema que ainda não tem com o que comparar, também,
    // desde que ninguém tenha mexido antes: quem foi mais rápido que a leitura já pode estar em outra tela.
    o.atLogin = o.verdict === 'outside' || (!known && !o.handled);
    // Em dúvida, a tela pode ser só de passagem, como a página que alguns sites mostram ao perceber que a sessão acabou.
    // Quando há com o que comparar, vale olhar mais uma vez.
    let late = false;
    if (o.verdict === 'unsure' && known) {
      const again = await o.driver.call('steady', {}, 25000).catch(() => null);
      if (o.ending) return;
      if (again && !again.blocked && !again.failed) {
        read(o, again);
        late = o.handled;
        if (!late) {
          o.before = again;
          o.atLogin = o.verdict === 'outside';
        }
      }
    }
    // Quem foi mais rápido que esta leitura já entrou, e o que se viu desse login também vale. Sem ninguém ter mexido, o
    // sistema abriu já dentro. Isso ainda não prova que o site aceitou uma senha guardada que tinha ficado em dúvida: há
    // sites que mostram a tela de dentro com a sessão vencida. A prova é a abertura ser usada e chegar ao fim assim.
    if (o.verdict === 'inside') {
      o.began = !o.handled;
      await proven(o);
    }
    // Quem já está digitando na tela de login não é interrompido.
    if (o.verdict === 'outside' && !late) await enter(o);
    // Sem tentativa, a IA só recebe "login caído" se a tela continuar pedindo depois que o site termina de carregar.
    if (o.ending || o.actor !== 'ai' || o.verdict !== 'outside' || !['paused', null].includes(o.signin)) return;
    const later = await o.driver.call('steady', {}, 25000);
    if (!o.ending) read(o, later);
  }

  // O site não tinha aberto e agora abriu (a pessoa recarregou), ou havia um aviso dele na frente e alguém respondeu: a
  // primeira leitura é refeita.
  async function reread(o) {
    const again = () => o.state === 'open' && !o.ending && (o.blind || (o.note && o.note.code === 'load_failed'));
    if (o.rereading || !again()) return;
    o.rereading = true;
    try {
      const shot = await o.driver.call('settle', { max: limits.settleMs }, limits.settleMs + 15000);
      if (again()) await first(o, shot);
    } catch {}
    o.rereading = false;
  }

  // O que uma tela é: a de dentro, a de fora, ou não se sabe. A tela para a qual o site voltou depois de a One Door entrar
  // no meio do uso é de dentro até o fim da abertura, mesmo que tenha um campo que esconde o texto. Nada dela fica guardado.
  function look(o, system, shot) {
    if (o.back && shot.where === o.back.where && session.alike(shot, o.back) >= 0.5) return 'inside';
    return session.judge(shot, system.outside, system.inside).verdict;
  }
  // Uma leitura disse que a abertura está dentro: daqui em diante, o que o uso pedir ao site é pedido de dentro.
  function within(o, shot) {
    o.verdict = 'inside';
    o.insideAt = (shot && shot.at) || now();
    o.insideWhere = (shot && shot.where) || '';
  }

  // Compara a tela com as guardadas e ajusta o estado do sistema e o aviso de quem está vendo.
  function read(o, shot) {
    const system = store.system(o.system);
    if (!system) return;
    if (shot.failed) {
      o.verdict = 'unsure';
      say(o, 'load_failed', shot.failed);
      return changed();
    }
    const found = look(o, system, shot);
    o.verdict = found;
    if (found === 'inside') {
      within(o, shot);
      if (system.state !== 'connected') store.setState(system.id, 'connected');
      say(o, null);
    } else if (found === 'outside') {
      o.began = false;
      if (system.state === 'connected') store.setState(system.id, 'login');
      say(o, system.state === 'new' ? 'sign_in' : 'login_lost');
    } else if (system.state === 'new') say(o, 'sign_in');
    else if (system.state === 'login') say(o, 'login_maybe');
    else say(o, null);
    changed();
  }

  // O site pediu login e há usuário e senha guardados: a One Door entra sozinha, em uma tentativa. "asked" é alguém pedindo
  // mais uma, e "home" volta antes ao endereço do sistema se a tela de login não estiver à vista.
  async function enter(o, { asked = false, home = false } = {}) {
    const system = store.system(o.system);
    if (!system || o.state !== 'open' || o.ending || !logins.view(system.id).saved) return;
    if (!logins.ready(system.id, asked)) {
      o.signin = 'paused';
      o.typed = false;
      return;
    }
    // Neste estado ninguém digita nem clica: a tela é da tentativa.
    o.state = 'signing';
    say(o, null);
    changed();
    // Desde quando a abertura estava dentro, e onde: o que o uso pediu ao site nesse tempo diz para onde ele pode voltar
    // depois de entrar. Uma abertura que não chegou a estar dentro não tem isso.
    const used = o.insideAt ? { since: o.insideAt, where: o.insideWhere } : null;
    o.insideAt = 0;
    o.insideWhere = '';
    let end = { result: 'secret', typed: false };
    const login = await logins.begin(system.id);
    if (login && !o.ending) {
      const { steps, values, before } = login;
      try {
        end = await o.driver.call('signin', { steps, values, outside: system.outside, inside: system.inside, home, asked: used }, limits.signMs);
      } catch (error) {
        // O navegador fechou no meio. A marca de tentativa interrompida, escrita antes, continua valendo.
        if (o.ending || error.code === 'driver_gone') return;
        end = { result: 'unsure', typed: true };
      }
      if (o.ending) return;
      logins.finish(system.id, end, before);
    }
    if (o.ending) return;
    o.state = 'open';
    o.activeAt = now();
    o.signedAt = now();
    o.signin = end.result;
    o.typed = !!end.typed;
    o.doubt = end.result === 'unsure' && end.typed;
    // O site voltou para uma página que o uso tinha pedido: ela é de dentro, mesmo sem se parecer com as telas guardadas.
    o.back = end.result === 'entered' && end.back && end.shot ? end.shot : null;
    if (end.shot) read(o, end.shot);
    if (end.result === 'entered') {
      // Daqui em diante, uma senha digitada nesta abertura é outra coisa, como trocar a própria senha.
      o.fresh = false;
      // O site só estava retomando a sessão, e nada foi digitado: é uma abertura comum. "click": bastou o botão do site.
      if (end.typed) say(o, 'signed_alone', login && clickOnly(login.steps) ? 'click' : null);
      else o.signin = null;
    } else {
      if (end.result !== 'changed') o.verdict = end.result === 'unsure' ? 'unsure' : 'outside';
      say(o, o.verdict === 'outside' ? 'login_lost' : 'login_maybe');
    }
    changed();
  }

  // Mais uma tentativa com a senha guardada, a pedido de quem está usando. Responde na hora: o estado conta o resto.
  function signIn(id) {
    const o = need(id);
    if (!logins.view(o.system).saved) throw new Refusal('login_not_saved');
    touch(o);
    o.fresh = true;
    o.began = false;
    enter(o, { asked: true, home: true }).catch((error) => {
      log(`opening ${o.id} failed while signing in: ${why(error)}`);
      if (o.state === 'signing') o.state = 'open';
      changed();
    });
    return view(o);
  }

  // Pergunta ao navegador o que ele viu do login. Em uma abertura que já começou dentro, uma senha digitada é outra coisa,
  // como trocar a própria senha.
  async function recall(o) {
    if (!o.fresh || !o.driver) return;
    try {
      // As telas de login conhecidas dizem se um clique foi dado em uma delas ou já dentro do sistema: a que a abertura
      // encontrou, quando era a de login, e as guardadas deste sistema.
      const system = store.system(o.system);
      const before = [...(o.before && o.atLogin ? [o.before] : []), ...(system ? system.outside : [])].map((shot) => shot.features);
      const { login } = await o.driver.call('recorded', { before }, 4000);
      if (!login) return;
      const { seen } = o;
      if (!(seen && seen.steps && login.steps && covers(seen.steps, login.steps))) o.seen = login;
    } catch {}
  }

  // As telas de login desta abertura, diferentes da de dentro: a da primeira leitura e aquela em que a senha foi digitada.
  // Em um site lento, alguém pode entrar antes da primeira leitura. Aí ela mostra outra coisa, e não vale.
  function entrances(o, inside) {
    const typed = o.seen && o.seen.screen;
    const first = o.before && !(typed && typed.at <= o.before.at) ? o.before : null;
    return [first, typed].filter((shot) => shot && session.alike(shot, inside) < 0.5);
  }
  const addAll = (list, shots) => shots.reduce((kept, shot) => session.remember(kept, shot), list);

  // A senha guardada não serviu para a tela desta queda e nem chegou a ser apresentada: o que alguém fizer para entrar vale
  // mais do que ela.
  const unfit = (o) => o.fresh && !o.typed && UNFIT.includes(o.signin);

  // O login está confirmado: o que se viu dele passa a valer para entrar sozinha.
  async function proven(o) {
    const { fresh } = o;
    const stale = unfit(o);
    await recall(o);
    const { seen, doubt } = o;
    o.seen = null;
    o.doubt = false;
    o.fresh = false;
    // A tela que acabou de servir para entrar é a de fora, mesmo que o site tenha mudado desde a última vez.
    const system = store.system(o.system);
    if (seen && seen.screen && system && !system.inside.some((shot) => session.alike(shot, seen.screen) >= 0.5)) {
      store.saveScreens(system.id, { outside: session.remember(system.outside, seen.screen) });
    }
    // Ninguém digitou outra senha: foi a guardada que entrou, com a ajuda de quem respondeu o que o site pediu em seguida.
    let how = null;
    if (doubt && !(seen && seen.steps)) logins.proved(o.system);
    else if (seen) {
      how = await logins.learn(o.system, seen, { stale });
      o.learned = !!seen.steps;
    }
    // O que quem está vendo precisa saber desta entrada. A One Door já entra sozinha pelo jeito novo, sem mais nada a pedir.
    // Ou alguém entrou e não se viu como: a senha guardada continua sem servir para a tela deste site, e a próxima abertura
    // pediria login de novo sem dizer por quê. O aviso vale até a próxima queda, mesmo que a pessoa confirme outra vez.
    if (fresh) o.taught = how === 'alone' ? 'learned_alone' : stale && o.signin === 'changed' && !(seen && seen.steps) ? 'not_learned' : null;
    if (o.taught) say(o, o.taught);
    changed();
  }

  // O aviso de login caído sai uma vez por queda. Devolve o que houve com ele.
  // Só um aviso que saiu fica registrado: os outros resultados deixam a próxima abertura de IA tentar de novo.
  function alert(system, info) {
    if (store.alerted(system.id)) return Promise.resolve('already_sent');
    if (!alerting.has(system.id)) {
      alerting.set(
        system.id,
        Promise.resolve()
          .then(() => notify(system, info))
          .then(
            () => {
              store.setAlerted(system.id);
              log(`login alert sent for ${system.name}`);
              return 'sent';
            },
            (error) => {
              const { result, cause } = UNSENT[error.code] || { result: 'failed', cause: why(error) };
              log(`login alert for ${system.name} not sent: ${cause}`);
              return result;
            },
          )
          .finally(() => alerting.delete(system.id)),
      );
    }
    return alerting.get(system.id);
  }

  // Login caído encontrado por uma IA: o aviso sai e, se ela não pediu para ficar com a tela, a abertura termina.
  async function fallen(o, reason) {
    const system = store.system(o.system);
    if (!system) return;
    o.mail = await alert(system, { reason, signin: o.signin, click: !!logins.view(system.id).click });
    changed();
    if (!o.keep && !o.ending) await finish(o, 'login_required');
  }

  // ---- O login que cai no meio do uso ----

  // Há sites que derrubam o login quando a página recarrega, ou depois de um tempo. A cada mudança de página com alguém
  // dentro, a tela é conferida até se saber se continua a de dentro. Um pedido por vez.
  function follow(o) {
    if (!o.following) o.following = glance(o).catch(() => {}).finally(() => (o.following = null));
    return o.following;
  }
  // A página mudou e ainda não se sabe se ela continua dentro.
  const moving = (o) => o.movedAt > 0 && o.verdict === 'inside' && o.state === 'open' && !o.ending;

  async function glance(o) {
    const system = store.system(o.system);
    if (!moving(o) || !system) return;
    // Sem nenhuma tela de login guardada, não há o que reconhecer.
    if (!system.outside.length) return void (o.movedAt = 0);
    const moved = o.movedAt;
    const looked = now();
    // Uma página de dentro também pode ter campo de senha, como a de trocar a própria senha. Só conta a tela que se parece
    // com uma de login já vista neste sistema, ou que está no endereço dela.
    const known = (shot) =>
      system.outside.some(
        (old) => session.alike(old, shot) >= 0.4 || (old.where === shot.where && !system.inside.some((one) => one.where === old.where)),
      );
    const verdict = (shot) => (shot.failed ? 'unsure' : look(o, system, shot));
    const fell = (shot) => verdict(shot) === 'outside' && known(shot);
    const shot = await o.driver.call('capture', {}, 5000);
    if (!moving(o) || o.movedAt !== moved) return;
    if (!fell(shot)) {
      // Logo depois da mudança, a tela ainda pode ser a anterior: a resposta só vale um pouco mais tarde.
      if ((verdict(shot) === 'inside' && looked - moved >= 1500) || looked - moved > FOLLOW) o.movedAt = 0;
      return;
    }
    // Um site que retoma a sessão também mostra a tela de login, por um instante. São duas leituras seguidas.
    const later = await o.driver.call('steady', {}, 25000);
    if (!moving(o) || !fell(later)) return;
    o.movedAt = 0;
    await lost(o, system, later);
  }

  // O login caiu com o sistema aberto. Para uma IA, a One Door entra de novo com a senha guardada. Uma pessoa só é avisada,
  // e a senha guardada fica oferecida: ela pode ter saído de propósito.
  async function lost(o, system, shot) {
    log(`opening ${o.id} (${o.name}): the login fell during the use`);
    if (system.state === 'connected') store.setState(system.id, 'login');
    o.verdict = 'outside';
    o.began = false;
    o.back = null;
    o.before = shot;
    o.atLogin = true;
    o.fresh = true;
    o.learned = false;
    o.taught = null;
    say(o, 'login_lost');
    o.falls = o.falls.filter((at) => now() - at < FALLS.within);
    const tries = o.actor === 'ai' && o.falls.length < FALLS.times;
    if (tries || o.actor !== 'ai') {
      o.signin = null;
      o.typed = false;
    }
    changed();
    if (tries) {
      o.falls.push(now());
      await enter(o, { home: true });
      // O site costuma voltar para onde estava e só completa a página quando o servidor dele responde. Sem esta espera, a IA
      // leria metade dela.
      if (o.verdict === 'inside' && !o.ending) await o.driver.call('steady', {}, 15000).catch(() => {});
      if (o.ending) return;
    }
    report(o, o.verdict === 'inside' ? { login: 'entered' } : { login: 'lost', ...how(o) });
  }

  // Um pedido de IA espera a conferência terminar, para não ler a tela de login nem agir sobre ela.
  async function calm(id) {
    const o = current && current.id === Number(id) ? current : null;
    if (!o) return;
    if (moving(o)) follow(o);
    if (o.following) await Promise.race([o.following, sleep(PATIENCE)]);
  }

  // A resposta a uma IA leva o que aconteceu desde a anterior.
  async function inform(o, result, since) {
    // O comando mudou a página: se ela virou a tela de login, isso se resolve antes de responder.
    if (o.movedAt >= since) await Promise.race([follow(o), sleep(PATIENCE)]);
    const news = o.news.splice(0);
    if (!news.length) return result;
    const front = o.page.tabs.find((tab) => tab.active);
    // Depois de entrar de novo, a página é outra.
    const place = news.some((entry) => entry.login) && result.url !== undefined ? { url: o.page.url, title: front ? front.title : '' } : {};
    return { ...result, ...place, happened: [...(result.happened || []), ...news] };
  }

  // A IA olhou a tela e viu que é a de login. O sistema fica marcado, a tela vira exemplo de "fora" e o aviso sai.
  async function down(id, { reason, keep } = {}) {
    await calm(id);
    const o = need(id);
    // A One Door percebeu a mesma queda e já entrou de novo. A tela de agora é a de dentro, e não um exemplo de "fora".
    if (o.verdict === 'inside' && o.news.some((entry) => entry.login === 'entered')) {
      o.news = o.news.filter((entry) => !entry.login);
      touch(o);
      return { mail: null, closed: false, verdict: 'inside', ...how(o) };
    }
    o.news = o.news.filter((entry) => !entry.login);
    const system = store.system(o.system);
    touch(o);
    // Quem olhou a tela diz que ela pede login: o que a One Door concluiu sozinha nesta abertura não vale mais.
    o.began = false;
    o.back = null;
    try {
      const shot = await o.driver.call('capture', {}, 8000);
      if (!shot.failed) store.saveScreens(system.id, { outside: session.remember(system.outside, shot) });
    } catch {}
    // Outro pedido pode ter começado a entrar enquanto a tela era lida.
    need(id);
    if (system.state !== 'login') store.setState(system.id, 'login');
    o.fresh = true;
    o.verdict = 'outside';
    say(o, 'login_lost');
    // Com a senha guardada, a One Door entra na hora, se ainda não tentou nesta abertura ou se a sessão venceu depois.
    if (!o.signin || (o.signin === 'entered' && now() - o.signedAt > AGAIN)) {
      o.signin = null;
      o.typed = false;
      await enter(o, { home: true });
      if (o.ending) throw new Refusal('opening_closed');
      if (o.verdict === 'inside') return { mail: null, closed: false, verdict: 'inside', ...how(o) };
    }
    o.verdict = 'outside';
    say(o, 'login_lost');
    // A tela aberta por uma pessoa é dela: ela vê o login caído, e a abertura não é fechada nem vira e-mail.
    if (o.actor !== 'ai') {
      changed();
      return { mail: null, closed: false, ...how(o) };
    }
    o.keep = !!keep;
    await fallen(o, reason);
    return { mail: o.mail, closed: !o.keep, ...how(o) };
  }

  // "Já entrei": fecha, abre de novo e pergunta se o login ficou guardado.
  async function signedIn(id) {
    const o = need(id);
    const system = store.system(o.system);
    touch(o);
    const shot = await o.driver.call('capture', {}, 10000);
    // Antes de fechar o navegador, que é quem viu como a pessoa entrou.
    await recall(o);
    if (session.judge(shot, system.outside, system.inside).verdict === 'inside') {
      store.setState(system.id, 'connected');
      within(o, shot);
      say(o, system.asks ? 'saved_asks' : 'already_in');
      await proven(o);
      return view(o);
    }
    if (system.asks) {
      // Site que pede login a cada abertura: reabrir só faria pedir de novo.
      if (session.judge(shot, system.outside, []).verdict === 'outside') {
        say(o, 'still_outside');
        changed();
        return view(o);
      }
      store.saveScreens(system.id, { inside: session.remember(system.inside, shot), outside: addAll(system.outside, entrances(o, shot)) });
      store.setState(system.id, 'connected');
      within(o, shot);
      say(o, 'saved_asks');
      await proven(o);
      return view(o);
    }
    o.signed = shot;
    o.state = 'testing';
    say(o, 'testing');
    changed();
    try {
      // Um site que ainda está carregando, como o WhatsApp logo depois do QR, perderia o login se fechasse agora.
      const still = await o.driver.call('settle', { max: limits.settleMs * 3 }, limits.settleMs * 3 + 15000).catch(() => null);
      if (o.ending) return view(o);
      if (still && !still.blocked && !still.failed) o.signed = still;
      o.restarting = true;
      await o.driver.stop();
      // Daqui em diante, se o navegador novo morrer, a abertura termina como em qualquer outra hora.
      o.restarting = false;
      if (o.ending) return view(o);
      await start(o, system, 'testing');
      o.retest = await o.driver.call('settle', { max: limits.settleMs }, limits.settleMs + 15000);
    } catch (error) {
      o.restarting = false;
      const result = !o.ending && error.code !== 'driver_gone' ? fail(o, error, 'failed while testing') : 'start_failed';
      throw new Refusal(result, o.lost);
    }
    if (o.ending) return view(o);
    const outside = [...entrances(o, o.signed), ...system.outside];
    const asked = () => session.judge(o.retest, outside, [o.signed, ...system.inside]).verdict === 'outside';
    // Um site que retoma a sessão mostra a tela de login por um instante, e não é isso que o teste quer saber.
    if (asked()) o.retest = await o.driver.call('steady', {}, 25000).catch(() => o.retest);
    if (o.ending) return view(o);
    const again = asked();
    o.state = 'open';
    o.activeAt = now();
    say(o, again ? 'asked_again' : 'confirm');
    changed();
    return view(o);
  }

  // Resposta da pessoa depois do teste: está dentro, ou o site pediu login de novo.
  async function confirm(id, { inside, always }) {
    const o = need(id);
    const system = store.system(o.system);
    touch(o);
    if (inside) {
      const shot = await o.driver.call('capture', {}, 10000);
      await recall(o);
      // Uma tela guardada como "de fora" que é igual a esta estava errada.
      const outside = system.outside.filter((old) => session.alike(old, shot) < 0.85);
      store.saveScreens(system.id, {
        inside: session.remember(system.inside, shot),
        outside: addAll(outside, entrances(o, shot)),
        // Só o teste de fechar e abrir diz que o site não pede login a cada abertura.
        ...(o.retest ? { asks: false } : {}),
      });
      store.setState(system.id, 'connected');
      within(o, shot);
      say(o, 'saved');
      await proven(o);
    } else {
      const shot = o.retest && !o.retest.blocked ? o.retest : await o.driver.call('capture', {}, 10000);
      // Quem diz que o site pede login toda vez já tinha entrado: a tela do "Já entrei" era a de dentro, e a primeira desta
      // abertura, a de fora. Ela pode ser outra, porque há sites que lembram o usuário e reabrem pedindo só a senha.
      const signed = always && o.signed && session.alike(o.signed, shot) < 0.5 ? o.signed : null;
      const known = signed ? addAll(system.outside, entrances(o, signed)) : system.outside;
      store.saveScreens(system.id, {
        outside: session.remember(known, shot),
        ...(signed ? { inside: session.remember(system.inside, signed) } : {}),
        ...(always ? { asks: true } : {}),
      });
      if (system.state === 'connected') store.setState(system.id, 'login');
      o.verdict = 'outside';
      say(o, always ? 'asks_always' : 'try_again');
      // E o que se viu desse login já serve: dá para guardar a senha agora, em vez de entrar de novo à mão.
      if (always && o.seen) {
        await logins.learn(o.system, o.seen, { stale: unfit(o) });
        o.learned = !!o.seen.steps;
        o.seen = null;
      }
    }
    o.retest = null;
    o.signed = null;
    changed();
    return view(o);
  }

  // Apaga uma pasta de temporários. Devolve se ela saiu mesmo do disco.
  async function erase(dir) {
    try {
      await fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
      return true;
    } catch (error) {
      log(`could not erase ${path.basename(dir)}: ${why(error)}`);
      return false;
    }
  }

  // Quantos arquivos a abertura guarda: os que o site baixou e os que foram entregues a ele.
  function keeping(o) {
    let sent = [];
    try {
      sent = fs.readdirSync(path.join(tempOf(o.id), 'uploads'), { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile());
    } catch {}
    return o.downloads.filter((entry) => entry.state === 'done').length + sent.length;
  }

  // Alguém começou a entrar e o login ainda não foi confirmado? Fechar agora pode perder o que falta gravar. Se a tela ainda
  // for a do começo, a de login ou uma que pede senha, não há nada a perder.
  async function halfway(o) {
    const system = store.system(o.system);
    if (o.actor !== 'person' || o.state !== 'open' || o.ending || !o.before || !system || system.state === 'connected') return false;
    const shot = await o.driver.call('capture', {}, 4000).catch(() => null);
    if (!shot || shot.failed || shot.password) return false;
    return session.judge(shot, system.outside, system.inside).verdict === 'unsure' && session.alike(o.before, shot) < 0.7;
  }

  function finish(o, result, end) {
    if (o.ending) return o.ending;
    const wasOpen = o.state === 'open';
    o.ending = (async () => {
      o.state = 'closing';
      changed();
      let used = end || {};
      if (o.driver) {
        if (wasOpen && !end && ['closed', 'idle', 'replaced'].includes(result)) {
          // Última olhada: quem entrou e esqueceu do "Já entrei" não fica marcado como sem login.
          try {
            const shot = await o.driver.call('capture', {}, 4000);
            const system = store.system(o.system);
            const found = system && !shot.failed ? look(o, system, shot) : null;
            if (found === 'inside' && system.state !== 'connected') store.setState(system.id, 'connected');
            if (found === 'inside') await proven(o);
            if (found === 'outside' && system.state === 'connected') store.setState(system.id, 'login');
            // A abertura começou dentro, alguém a usou, o login não caiu e a tela do fim não é a de login: o site tinha mesmo
            // aceitado a senha guardada que ficou em dúvida.
            if (found && found !== 'outside' && o.began && (o.handled || o.acted)) logins.settled(o.system);
          } catch {}
        }
        used = await o.driver.stop();
      }
      store.ended(o.id, result, used.peakMb);
      recent.set(o.id, { mail: o.mail, signin: o.signin, ...how(o), ...o.lost });
      if (recent.size > 50) recent.delete(recent.keys().next().value);
      const files = keeping(o);
      const erased = await erase(tempOf(o.id));
      // O navegador já parou: sai também o que ele anotou no perfil e o login não usa.
      if (o.driver) await sweep(profileOf(o.system), log);
      if (current === o) current = null;
      o.state = 'closed';
      o.result = result;
      log(`opening ${o.id} (${o.name}) ended: ${result}${used.peakMb ? `, peak ${used.peakMb} MB` : ''}`);
      // Quem usava fica sabendo que os arquivos saíram do disco, e só quando saíram mesmo.
      events.emit('ended', { id: o.id, system: o.system, name: o.name, actor: o.actor, result, files: erased ? files : 0, ...o.lost });
      changed();
      next();
    })();
    return o.ending;
  }

  function next() {
    if (current || !waiting.length) return;
    begin(waiting.shift());
  }

  // "ask" é a página perguntando antes: com um login pela metade, a resposta é uma recusa, e a pessoa decide.
  async function close(id, { result = 'closed', ask = false } = {}) {
    const o = find(id);
    if (!o) throw new Refusal('not_found');
    if (ask && o === current && (await halfway(o)) && !o.ending) throw new Refusal('login_pending', { note: o.note && o.note.code });
    if (o === current) return finish(o, result);
    if (!waiting.includes(o)) return;
    waiting.splice(waiting.indexOf(o), 1);
    store.ended(o.id, 'cancelled');
    o.state = 'closed';
    o.result = 'cancelled';
    events.emit('ended', { id: o.id, system: o.system, name: o.name, actor: o.actor, result: 'cancelled' });
    changed();
  }

  function touch(o) {
    o.activeAt = now();
    if (o.warned) {
      o.warned = false;
      changed();
    }
  }

  // Depois de um aviso de login, confere de tempos em tempos se a pessoa já entrou.
  async function recheck(o) {
    if (o.checking || now() - o.checkedAt < limits.recheckMs) return;
    if (!o.note || !['login_lost', 'login_maybe'].includes(o.note.code)) return;
    o.checking = true;
    o.checkedAt = now();
    try {
      const system = store.system(o.system);
      if (system && system.inside.length) {
        const shot = await o.driver.call('capture', {}, 5000);
        const still = o.note && ['login_lost', 'login_maybe'].includes(o.note.code);
        if (!o.ending && still && session.judge(shot, system.outside, system.inside).verdict === 'inside') {
          store.setState(system.id, 'connected');
          within(o, shot);
          o.news = o.news.filter((entry) => !entry.login);
          say(o, 'back_in');
          await proven(o);
        }
      }
    } catch {}
    o.checking = false;
  }

  const timer = setInterval(() => {
    const o = current;
    if (o && o.state === 'open' && !o.ending) {
      const left = limits.idleMs - (now() - o.activeAt);
      if (left <= 0) finish(o, 'idle');
      else {
        if (left <= limits.warnMs && !o.warned) {
          o.warned = true;
          changed();
        }
        if (o.note && PASSING.has(o.note.code) && now() - o.note.at > 8000) {
          say(o, null);
          changed();
        }
        recheck(o);
        if (moving(o)) follow(o);
      }
    }
    // Quem pediu a vez e sumiu sai da fila.
    for (const w of [...waiting]) if (now() - w.seenAt > limits.seenMs) close(w.id);
  }, limits.tickMs);
  timer.unref();

  // Arquivo enviado para esta abertura, pelo nome que o servidor devolveu ao recebê-lo.
  function uploaded(o, token) {
    const dir = path.join(tempOf(o.id), 'uploads');
    const file = path.resolve(dir, String(token));
    if (!/^\d+\/[^/]+$/.test(String(token)) || !file.startsWith(dir + path.sep) || !fs.existsSync(file)) throw new Refusal('file_not_found');
    return file;
  }

  return {
    events,
    ask,
    close,
    signedIn,
    signIn,
    confirm,
    down,
    current: () => view(current),
    waiting: () => waiting.map(view),
    busyWith: (systemId) => (current && current.system === systemId) || waiting.some((w) => w.system === systemId),
    status(id) {
      const o = find(id);
      if (o) return view(o);
      const old = store.opening(id);
      if (!old) throw new Refusal('not_found');
      return { id: old.id, system: old.system, name: old.name, actor: old.actor, state: 'closed', result: old.result, ...(recent.get(old.id) || {}) };
    },
    // Espera a abertura mudar de situação, para quem consulta sem ficar perguntando.
    // "since" é a contagem que quem pergunta já viu: a mudança que aconteceu entre uma consulta e outra não se perde.
    waitChange(id, ms, since) {
      const o = find(id);
      if (!o) return Promise.resolve();
      o.seenAt = now();
      const was = rev(o);
      if (Number.isFinite(since) && since !== was) return Promise.resolve();
      return new Promise((resolve) => {
        const done = () => {
          clearTimeout(limit);
          events.off('change', check);
          o.seenAt = now();
          resolve();
        };
        const check = () => rev(o) !== was && done();
        const limit = setTimeout(done, ms);
        events.on('change', check);
      });
    },
    seen(id) {
      const o = find(id);
      if (o) o.seenAt = now();
    },
    moreTime(id) {
      touch(need(id));
      return view(current);
    },
    input(event) {
      const o = current;
      if (!o || o.state !== 'open' || o.ending || !o.driver) return;
      if (['d', 'k', 'x', 'p'].includes(event.t)) o.handled = true;
      o.driver.send('input', event);
      // Quem só foi embora não está usando.
      if (event.t !== 'release' && (now() - o.activeAt > 1000 || o.warned)) touch(o);
    },
    async act(id, cmd, args, ms, { ai = false } = {}) {
      if (ai) await calm(id);
      const o = need(id);
      touch(o);
      if (USES.has(cmd)) o.acted = true;
      const since = now();
      const files = cmd === 'upload' ? { files: (Array.isArray(args.files) ? args.files : []).map((token) => uploaded(o, token)) } : {};
      const result = await o.driver.call(cmd, { ...args, ...files }, ms);
      return ai && !o.ending ? inform(o, result, since) : result;
    },
    // Onde gravar um arquivo que vai ser entregue ao site. Fica na pasta da abertura e some com ela.
    receive(id, name) {
      const o = need(id);
      touch(o);
      const token = `${++o.uploads}/${fileName(name)}`;
      const file = path.join(tempOf(o.id), 'uploads', token);
      fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
      return { token, file, dir: path.join(tempOf(o.id), 'uploads') };
    },
    // Arquivo que o site baixou nesta abertura. Sem número, o mais recente.
    download(id, number) {
      const o = need(id);
      touch(o);
      const entry = number === undefined ? o.downloads.at(-1) : o.downloads.find((d) => d.id === Number(number));
      if (!entry) throw new Refusal('no_download');
      if (entry.state === 'running') throw new Refusal('not_ready', { state: 'running' });
      const file = entry.path ? path.resolve(entry.path) : '';
      if (entry.state !== 'done' || !file.startsWith(tempOf(o.id) + path.sep) || !fs.existsSync(file)) {
        throw new Refusal('download_failed', { state: entry.state });
      }
      return { id: entry.id, name: entry.name, size: entry.size, file };
    },
    // Apaga desta máquina um arquivo que o site baixou, ou todos ("all"), sem esperar a abertura fechar.
    async discard(id, number) {
      const o = need(id);
      touch(o);
      const ids = o.downloads.filter((entry) => number === 'all' || entry.id === Number(number)).map((entry) => entry.id);
      if (!ids.length && number !== 'all') throw new Refusal('no_download');
      if (ids.length) await o.driver.call('discard', { ids }, 20000);
      o.downloads = o.downloads.filter((entry) => !ids.includes(entry.id));
      changed();
      return { deleted: ids.length, opening: view(o) };
    },
    watch(count) {
      const on = count > 0;
      if (on !== watchers > 0 && current && current.driver && !current.ending) current.driver.send('screen', { on });
      watchers = count;
    },
    // Pede um quadro agora, para quem está vendo e ficou sem imagem.
    refresh() {
      if (watchers && current && current.state === 'open' && current.driver && !current.ending) {
        current.driver.send('screen', { on: true, fresh: true });
      }
    },
    files: { profileOf, cookiesOf },
    async shutdown() {
      clearInterval(timer);
      for (const w of [...waiting]) close(w.id);
      if (current) await finish(current, 'restart');
    },
  };
}

module.exports = { createQueue };
