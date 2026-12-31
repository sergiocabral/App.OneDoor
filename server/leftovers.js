'use strict';
// O que o Chromium guarda no perfil e o login não usa: os arquivos para reabrir as abas, que levam até o texto digitado nos
// formulários, os endereços visitados, o preenchimento automático e as métricas dele. A One Door sempre abre o sistema no
// endereço do cadastro, então nada disso serve a ninguém.
const fs = require('node:fs');
const path = require('node:path');

const FOLDERS = [
  'BrowserMetrics',
  // Os registros de queda do navegador, com um pedaço da memória. O nome muda com o sistema.
  'Crash Reports',
  'Crashpad',
  // O banco das métricas também anota endereços.
  'segmentation_platform',
  'Default/Segmentation Platform',
  // As abas, para reabrir como estavam.
  'Default/Sessions',
  'Default/Sessions_Encrypted',
  'Default/Session Storage',
  // Os desenhos da lista que o Windows mostra no ícone do navegador.
  'Default/JumpListIconsMostVisited',
  'Default/JumpListIconsRecentClosed',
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

// Limpa um perfil. Só com o navegador parado. "log" recebe o que não pôde ser apagado. No Windows um arquivo pode ficar preso
// por uns segundos: as tentativas não param o servidor.
async function sweep(profile, log) {
  const erase = (file, name) =>
    fs.promises.rm(file, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }).catch((error) => {
      log(`could not erase ${name} of profile ${path.basename(profile)}: ${error.code || error.message}`);
    });
  await Promise.all([
    ...NAMES.map((name) => erase(path.join(profile, name), name)),
    ...jumpLists(profile).map((file) => erase(file, 'the taskbar list')),
  ]);
}

// O Windows guarda, em uma pasta da conta, a lista que mostra no ícone de cada programa da barra de tarefas. O navegador põe
// nela os endereços mais visitados e as abas fechadas. A que cita este perfil foi escrita por ele.
function jumpLists(profile) {
  if (process.platform !== 'win32' || !process.env.APPDATA) return [];
  const dir = path.join(process.env.APPDATA, 'Microsoft', 'Windows', 'Recent', 'CustomDestinations');
  const mine = Buffer.from(profile, 'utf16le');
  try {
    return fs.readdirSync(dir).map((name) => path.join(dir, name)).filter((file) => fs.readFileSync(file).includes(mine));
  } catch {
    return []; // a pasta só existe depois que algum programa escreve a primeira lista
  }
}

module.exports = { sweep };
