'use strict';
// Usuário e senha guardados de cada sistema: os passos para entrar, os valores cifrados e a pausa depois de uma recusa.
const { Refusal } = require('./store');
const { fieldsOf, covers, carry, assemble } = require('./signin');

const nameOf = (id) => `onedoor-login-${id}`;
// Uma tentativa interrompida (a máquina reiniciou, alguém fechou o sistema) não diz se o site recusou. A próxima abertura
// tenta mais uma vez. Se ela também for interrompida, a entrada automática para.
const INTERRUPTED = 'interrupted';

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
    // campos são os mesmos, no mesmo endereço.
    async learn(id, { steps, refused }) {
      const known = store.login(id);
      if (steps && known && known.steps && covers(known.steps, steps)) return;
      store.saveSteps(id, steps || null, refused || null);
      if (!steps || !known || !known.sealed) return;
      const old = await read(id).catch(() => null);
      if (old && JSON.stringify(old.steps) === JSON.stringify(steps)) return;
      const values = old && carry(old, steps);
      // Os campos são outros: o que estava guardado não serve mais, e a pessoa precisa informar de novo.
      if (!values) return store.pauseLogin(id, 'changed');
      await write(id, steps, values);
      // Mudar os passos não prova que a senha está certa.
      store.pauseLogin(id, known.paused);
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
    // Como a tentativa terminou. Se a senha nem chegou a ser digitada, nada foi gasto nem provado: fica como estava antes.
    finish(id, { result, typed }, before) {
      if (!typed) store.pauseLogin(id, before);
      else if (result === 'entered') store.usedLogin(id);
      else store.pauseLogin(id, result);
      log(`saved login of ${nameFor(id)}: ${result}${typed ? '' : ', nothing typed'}`);
    },
    // O login foi confirmado, e o que entrou foi a senha guardada: ela está certa.
    proved(id) {
      store.usedLogin(id);
    },
  };
}

module.exports = { createLogins };
