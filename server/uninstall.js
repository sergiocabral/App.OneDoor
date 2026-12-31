'use strict';
// Tira desta máquina o que a One Door pôs fora da pasta do programa: o navegador, o nome curto do comando e, no Linux, a
// autorização do navegador. Os dados só saem a pedido.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const place = require('./place');
const browser = require('./browser');
const { running, stop } = require('./start');
const { agree, administrator } = require('./terminal');

const PROGRAM = path.join(__dirname, '..');
const COMMAND = path.join(PROGRAM, 'onedoor.js');
const WINDOWS = process.platform === 'win32';
// Só o que a One Door escreve na pasta de dados: ONEDOOR_DATA pode apontar para uma que já tinha outras coisas.
const WRITTEN = ['key', 'onedoor.db', 'onedoor.db-wal', 'onedoor.db-shm', 'profiles', 'tmp', 'channel', 'onedoor.sock', 'onedoor.log'];

// Dentro de "npm run", o próprio npm diz onde está. Fora dele, é o do terminal, que no Windows só abre por meio de um shell.
function npm(...args) {
  const cli = process.env.npm_execpath;
  if (cli && path.basename(cli) === 'npm-cli.js') return spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' });
  if (WINDOWS) return spawnSync(['npm', ...args].join(' '), { encoding: 'utf8', shell: true });
  return spawnSync('npm', args, { encoding: 'utf8' });
}

// O nome curto é um link: o que "npm link" cria na pasta global do npm, ou um feito à mão em uma pasta de programas. Só
// interessa o que leva a esta cópia do programa.
function leads(link, target) {
  try {
    return fs.lstatSync(link).isSymbolicLink() && fs.realpathSync.native(link) === fs.realpathSync.native(target);
  } catch {
    return false;
  }
}
function linkOfNpm() {
  const folder = String(npm('root', '--global').stdout || '').trim();
  const link = path.join(folder, 'onedoor');
  return path.isAbsolute(folder) && leads(link, PROGRAM) ? link : null;
}
function linksByHand() {
  const files = String(process.env.PATH || '').split(path.delimiter).filter(Boolean).map((folder) => path.join(folder, 'onedoor'));
  return [...new Set(files)].filter((file) => leads(file, COMMAND));
}
function writable(folder) {
  try {
    fs.accessSync(folder, fs.constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

// Apaga os dados. A pasta só sai se não sobrar nada nela. Devolve se deu certo.
async function erase(folder) {
  const how = { recursive: true, force: true, maxRetries: 10, retryDelay: 100 };
  const tried = await Promise.allSettled(WRITTEN.map((name) => fs.promises.rm(path.join(folder, name), how)));
  try {
    for (const { reason } of tried) if (reason) throw reason;
    const others = fs.readdirSync(folder).length > 0;
    if (!others) await fs.promises.rm(folder, how);
    console.log(others ? `Erased your data. The folder stays, because it has other files: ${folder}` : `Erased your data: ${folder}`);
    console.log('The sites are not told: some may still list this browser as connected. On WhatsApp, for example, remove it on your phone.');
    return true;
  } catch (error) {
    console.error(`Part of your data could not be erased (${error.code || error.message}): ${folder}`);
    return false;
  }
}

async function uninstall(ask, { data = false } = {}) {
  if (process.getuid && process.getuid() === 0) {
    console.error('Run this with the account that uses One Door, without sudo. It shows what needs the administrator.');
    return 1;
  }
  console.log('This removes the browser and whatever else One Door put outside its own folder.');
  const has = fs.existsSync(place.data);
  let all = data;
  // A pergunta vem antes de tudo: quem desiste aqui, com Ctrl+C, não perde nada.
  if (has && !data && process.stdin.isTTY) {
    console.log(place.about());
    all = await agree('Erase it too? This cannot be undone.', false);
  }
  if ((await running(ask)) && (await stop(ask)) !== 0) return 1;

  let fine = true;
  const { folder, state } = await browser.remove();
  if (state === 'removed') console.log(`Removed the browser: ${folder}`);
  if (state === 'shared') console.log(`The browser stays, because another program of this account uses it: ${folder}`);
  if (state === 'stuck') {
    fine = false;
    console.error(`The browser could not be removed. Something may be using it: ${folder}`);
  }

  const commands = [];
  const what = [];
  const link = linkOfNpm();
  if (link && writable(path.dirname(link))) npm('rm', '--global', 'onedoor');
  const gone = !link || !leads(link, PROGRAM);
  if (link && gone) console.log('Removed the short name of the command: onedoor');
  if (!gone && WINDOWS) {
    fine = false;
    console.error('The short name of the command could not be removed. As administrator, run: npm rm --global onedoor');
  } else if (!gone) {
    commands.push(['npm', 'rm', '--global', 'onedoor']);
    what.push('the short name of the command');
  }
  for (const file of gone ? linksByHand() : []) {
    if (writable(path.dirname(file))) {
      fs.rmSync(file);
      console.log(`Removed the short name of the command: ${file}`);
    } else {
      commands.push(['rm', file]);
      what.push('the short name of the command');
    }
  }

  if (has && all) fine = (await erase(place.data)) && fine;

  // Se o navegador ficou, a autorização dele fica junto.
  const rule = fs.existsSync(folder) ? null : browser.rule();
  if (rule) {
    commands.push(['apparmor_parser', '-R', rule], ['rm', rule]);
    what.push('the permission the browser had to isolate sites');
  }
  if (commands.length) await administrator('Only the administrator can do the rest:', commands, `This removes ${what.join(' and ')}.`);

  if (has && !all) console.log(`Your data stays in ${place.data}. If you do not want it any more, delete that folder.`);
  if (fine) console.log(`To finish, delete the folder of the program: ${PROGRAM}`);
  else console.error('Something was left. Solve what is above and run again: node onedoor.js uninstall');
  return fine ? 0 : 1;
}

module.exports = { uninstall };
