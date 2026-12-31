'use strict';
// O processo de uma abertura em uma máquina tão lenta que a aba escondida nunca fica pronta.
Object.assign(require('../server/clipboard'), { PATIENCE: 500, openClipboard: () => new Promise(() => {}) });
require('../server/driver');
