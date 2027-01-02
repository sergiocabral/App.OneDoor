'use strict';
// Usuário e senha guardados de cada sistema: os passos para entrar, os valores cifrados e a pausa depois de uma recusa.
const { Refusal } = require('./store');
const { fieldsOf, clickOnly, covers, carry, assemble } = require('./signin');

const nameOf = (id) => `onedoor-login-${id}`;
// Uma tentativa interrompida (a máquina reiniciou, alguém fechou o sistema) não diz se o site recusou. A próxima abertura
// tenta mais uma vez. Se ela também for interrompida, a entrada automática para.
const INTERRUPTED = 'interrupted';
// A senha guardada estava em dúvida e alguém digitou uma pela tela.
const RETYPED = 'retyped';

function createLogins({ store, secrets, log = () => {} }) {
  const nameFor = (id) => (store.system(id) || { name: `system ${id}` }).name;

  // Os passos vão cifrados junto com os valores: a senha só pode ser digitada nos campos e no endereço em que foi gravada.
  const write = async (id, steps, values) => store.saveLogin(id, await secrets.seal(nameOf(id), JSON.stringify({ steps, values })));
  async function read(id) {
    const login = store.login(id);
    return login && login.sealed ? JSON.parse(await secrets.open(nameOf(id), login.sealed)) : null;
  }

  // O que a página e o comando podem ver. O usuário e a senha nunca saem: só se sabe que estão guardados.
  function view(id) {
    const login = store.login(id);
    const paused = login && login.sealed && login.paused !== INTERRUPTED ? login.paused : null;
    return {
      can: !!(login && login.steps),
      why: login ? login.refused : null,
      fields: login && login.steps ? fieldsOf(login.steps) : [],
      // Entrar é só clicar no botão do site, que já lembra o usuário e a senha: não há valor nenhum para guardar.
      ...(login && clickOnly(login.steps) ? { click: true } : {}),
      saved: !!(login && login.sealed),
      savedAt: login ? login.savedAt : null,
      usedAt: login ? login.usedAt : null,
      paused,
      pausedAt: paused ? login.pausedAt : null,
    };
  }

  return {
    view,
    // Vale oferecer para guardar? Não há nada guardado, ou o que há parou de servir.
    offers(id) {
      const { can, saved, paused } = view(id);
      return can && (!saved || !!paused);
    },
    // A pessoa informou os valores. Campo em branco mantém o que já estava guardado.
    async save(id, input) {
      const login = store.login(id);
      if (!login || !login.steps) throw new Refusal('login_unknown');
      // Se o que estava guardado não abre mais, os valores são informados de novo.
      const old = await read(id).catch(() => null);
      await write(id, login.steps, assemble(login.steps, input, old));
      return view(id);
    },
    forget(id) {
      store.forgetLogin(id);
      return view(id);
    },
    resume(id) {
      if (!view(id).saved) throw new Refusal('login_not_saved');
      store.pauseLogin(id, null);
      return view(id);
    },
    // Alguém entrou e a One Door viu quais campos e botões usou. Os valores guardados passam para os passos novos quando os
    // campos são os mesmos, no mesmo endereço. "stale": o que estava guardado acabou de não servir nesta queda, sem nem chegar
    // a ser apresentado, e por isso não vale mais do que aquilo que a pessoa fez para entrar. Devolve "alone" quando a One
    // Door volta a entrar sozinha pelo jeito novo, sem mais nada a pedir.
    async learn(id, { steps, refused }, { stale = false } = {}) {
      const known = store.login(id);
      if (steps && known && known.steps && !stale && covers(known.steps, steps)) return null;
      store.saveSteps(id, steps || null, refused || null);
      if (!steps || !known || !known.sealed) return null;
      const old = await read(id).catch(() => null);
      const same = !!old && JSON.stringify(old.steps) === JSON.stringify(steps);
      if (clickOnly(steps)) {
        if (same && !known.paused) return null;
        // Sem uma falha agora há pouco, os passos guardados com o usuário e a senha continuam valendo.
        if (!stale && old && !clickOnly(old.steps)) {
          store.saveSteps(id, old.steps, null);
          return null;
        }
        // Bastou o botão do site, que lembra o usuário e a senha. Os que estavam guardados aqui não têm mais onde entrar, e
        // saem. O clique acabou de dar certo: uma pausa anterior também sai.
        await write(id, steps, {});
        log(`saved login of ${nameFor(id)}: the button of the site is enough from now on`);
        return 'alone';
      }
      if (same) return null;
      const values = old && carry(old, steps);
      if (!values) {
        // Só o clique estava guardado, e agora foi preciso digitar: falta a pessoa informar o usuário e a senha.
        if (old && clickOnly(old.steps)) store.forgetLogin(id);
        // Os campos são outros: o que estava guardado não serve mais, e a pessoa precisa informar de novo.
        else store.pauseLogin(id, 'changed');
        return null;
      }
      await write(id, steps, values);
      // Mudar os passos não prova que a senha está certa: só sai a pausa que dizia que a tela era outra.
      const paused = known.paused === 'changed' ? null : known.paused;
      store.pauseLogin(id, paused);
      // Os passos antigos não serviam para a tela, e os novos têm os mesmos valores: a próxima entrada já é sozinha.
      return (stale || known.paused === 'changed') && !paused ? 'alone' : null;
    },
    // Dá para entrar agora? "asked" é alguém pedindo mais uma tentativa, e passa por cima da pausa.
    ready(id, asked) {
      const { saved, paused } = view(id);
      return saved && (asked || !paused);
    },
    // Abre o que está guardado para uma tentativa. A pausa é escrita antes: se tudo cair no meio, a senha não é
    // apresentada de novo sem fim.
    async begin(id) {
      const before = store.login(id).paused;
      let data;
      try {
        data = await read(id);
      } catch {
        store.pauseLogin(id, 'secret');
        log(`the saved login of ${nameFor(id)} cannot be opened on this machine`);
        return null;
      }
      if (!before) store.pauseLogin(id, INTERRUPTED);
      else if (before === INTERRUPTED) store.pauseLogin(id, 'stopped');
      return { ...data, before };
    },
    // Como a tentativa terminou. Se a senha nem chegou a ser apresentada, nada foi gasto nem provado: fica como estava antes.
    // Em dúvida, o log diz que tipo de tela veio depois, sem nada do site: é o que explica a dúvida a quem for olhar. Ali,
    // "another address" é um que o uso não tinha pedido. Diz também quando a entrada foi reconhecida pela volta a uma página
    // que o uso tinha pedido ("back").
    finish(id, { result, typed, after, back }, before) {
      if (!typed) store.pauseLogin(id, before);
      else if (result === 'entered') store.usedLogin(id);
      else store.pauseLogin(id, result);
      const other = (seen) => (seen.asked ? 'an address the use had asked for' : 'another address') + (seen.like ? ', like a sign-in screen' : '');
      const next = after
        ? ` (then came ${after.same ? 'the same address' : other(after)}, ${Number(after.fields) || 0} kind(s) of field, ` +
          `${after.hides ? 'one that hides the text' : 'none that hides the text'}${after.busy ? ', the site still answering' : ''}${after.late ? ', after the whole wait' : ''})`
        : back && result === 'entered'
          ? ' (the site went back to a page the use had asked for)'
          : '';
      log(`saved login of ${nameFor(id)}: ${result}${typed ? '' : ', nothing typed'}${next}`);
    },
    // O login foi confirmado, e o que entrou foi a senha guardada: ela está certa. Se alguém digitou outra no meio, não dá
    // para dizer isso.
    proved(id) {
      const login = store.login(id);
      if (login && login.paused !== RETYPED) store.usedLogin(id);
    },
    // O sistema abriu já dentro, foi usado e chegou ao fim da abertura sem pedir login. Se a última entrada tinha ficado em
    // dúvida e ninguém digitou uma senha desde então, foi a guardada que o site aceitou: a entrada automática volta sozinha.
    // Abrir dentro não basta: há sites que mostram a tela de dentro com a sessão vencida e só pedem o login no primeiro clique.
    settled(id) {
      const login = store.login(id);
      if (!login || !login.sealed || login.paused !== 'unsure') return false;
      store.usedLogin(id);
      log(`saved login of ${nameFor(id)}: the system opened signed in, was used and stayed in, so the site had taken it`);
      return true;
    },
    // Alguém digitou uma senha pela tela enquanto a guardada estava em dúvida. Já não dá para saber qual das duas o site
    // aceitou, e a guardada espera uma pessoa.
    retyped(id) {
      const login = store.login(id);
      if (!login || !login.sealed || login.paused !== 'unsure') return false;
      store.pauseLogin(id, RETYPED);
      log(`saved login of ${nameFor(id)}: somebody typed a password while it was in doubt, and it waits for a person`);
      return true;
    },
  };
}

module.exports = { createLogins };
