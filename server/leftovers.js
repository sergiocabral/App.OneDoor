'use strict';
// O que o Chromium guarda no perfil e o login não usa: os arquivos para reabrir as abas, que levam até o texto digitado nos
// formulários, os endereços visitados, o preenchimento automático e as métricas dele. A One Door sempre abre o sistema no
// endereço do cadastro, então nada disso serve a ninguém.
const fs = require('node:fs');
const path = require('node:path');

const FOLDERS = [
  'BrowserMetrics',
  'Crash Reports',
  // O banco das métricas também anota endereços.
  'segmentation_platform',
  'Default/Segmentation Platform',
  // As abas, para reabrir como estavam.
  'Default/Sessions',
  'Default/Sessions_Encrypted',
  'Default/Session Storage',
];
const BASES = [
  // Endereços visitados, e as sugestões tiradas deles.
  'History',
  'Favicons',
  'Top Sites',
  'Shortcuts',
  'Network Action Predictor',
  // Senhas e preenchimento automático do Chromium. As duas funções ficam desligadas, e os arquivos nascem assim mesmo.
  'Login Data',
  'Login Data For Account',
  'Affiliation Database',
  'Web Data',
  'Account Web Data',
];
const NAMES = [...FOLDERS, ...BASES.flatMap((name) => [`Default/${name}`, `Default/${name}-journal`])];

// Limpa um perfil. Só com o navegador parado. "log" recebe o que não pôde ser apagado.
function sweep(profile, log) {
  for (const name of NAMES) {
    try {
      fs.rmSync(path.join(profile, name), { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    } catch (error) {
      log(`could not erase ${name} of profile ${path.basename(profile)}: ${error.code || error.message}`);
    }
  }
}

module.exports = { sweep };
