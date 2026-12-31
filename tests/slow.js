'use strict';
// O processo de uma abertura em uma máquina lenta demais. Do jeito comum, a aba escondida nunca fica pronta. Com
// FAKE_SLOW=close, o navegador leva 8 s para começar a fechar.
const clipboard = require('../server/clipboard');
const { openClipboard } = clipboard;

if (process.env.FAKE_SLOW === 'close') {
  clipboard.openClipboard = (what) => {
    const close = what.context.close.bind(what.context);
    what.context.close = () => new Promise((done) => setTimeout(done, 8000)).then(close);
    return openClipboard(what);
  };
} else Object.assign(clipboard, { PATIENCE: 500, openClipboard: () => new Promise(() => {}) });
require('../server/driver');
