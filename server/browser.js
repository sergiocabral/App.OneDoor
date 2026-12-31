'use strict';
// O navegador da One Door: onde ele fica, como chega a esta máquina, o que falta para ele abrir e como ele sai.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { administrator } = require('./terminal');

// Sem janela, mas o navegador inteiro: é o mesmo que abre com janela, com o leitor de PDF e as listas dele. O isolamento de
// cada site fica sempre ligado.
const HOW = { headless: true, channel: 'chromium', chromiumSandbox: true };
const COMMAND = path.join(__dirname, '..', 'onedoor.js');
const RESTRICTED = '/proc/sys/kernel/apparmor_restrict_unprivileged_userns';

function library() {
  try {
    return path.dirname(require.resolve('playwright-core/package.json'));
  } catch {
    throw new Error('The dependencies are missing. Run: npm install');
  }
}
const executable = () => (library(), require('playwright-core').chromium.executablePath());
// O programa da biblioteca que baixa o navegador, instala o que ele usa e o apaga.
const manage = (args, stdio = 'inherit') => spawnSync(process.execPath, [path.join(library(), 'cli.js'), ...args], { stdio }).status === 0;

// Abre e fecha o navegador. Devolve o que o impediu, ou nada. O registro da queda de um navegador que não abre ficaria na pasta
// da conta: ele vai para uma pasta que some no fim.
function trial() {
  const crashes = fs.mkdtempSync(path.join(os.tmpdir(), 'onedoor-'));
  const env = { ...process.env, BREAKPAD_DUMP_LOCATION: crashes };
  const { status, stderr, error } = spawnSync(process.execPath, [__filename], { encoding: 'utf8', timeout: 60000, env });
  try {
    fs.rmSync(crashes, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  } catch {} // presa por outro programa, ela fica na pasta temporária do sistema
  if (status === 0) return null;
  const text = String(stderr || error || '').trim();
  if (/error while loading shared libraries|cannot open shared object|missing dependencies/i.test(text)) return { kind: 'libraries', text };
  if (/no usable sandbox|sandbox\/linux\/|user namespace/i.test(text)) return { kind: 'sandbox', text };
  return { kind: 'other', text };
}

const WHY = {
  libraries: 'The browser needs system libraries that are not installed on this machine.',
  sandbox: 'This Linux does not let the browser isolate the sites it opens until an administrator allows it, once.',
};

// Deixa o navegador pronto: baixa na primeira vez e confere que ele abre. O que só o administrador pode fazer é explicado e,
// com alguém no terminal, oferecido. Devolve se deu certo.
async function ensure() {
  const browser = executable();
  if (!fs.existsSync(browser)) {
    console.log('Downloading the browser. This happens once.');
    if (!manage(['install', '--no-shell', 'chromium']) || !fs.existsSync(browser)) {
      console.error('The browser could not be downloaded. Check the internet access of this machine and try again.');
      return false;
    }
  }
  let problem = trial();
  if (problem && WHY[problem.kind] && process.platform === 'linux') {
    const done = await administrator(
      `${WHY[problem.kind]}\nOne Door needs this command, once:`,
      [[process.execPath, COMMAND, 'setup', '--browser', browser]],
      'It installs the libraries and the fonts the browser uses, and allows this browser alone to isolate sites.',
    );
    if (!done) return false;
    problem = trial();
  }
  if (!problem) return true;
  console.error(`The browser did not open on this machine:\n${problem.text.split('\n').filter((line) => !line.startsWith('<launching>')).slice(-12).join('\n').slice(-2000)}`);
  return false;
}

// Prepara sem ligar. A conta comum baixa o navegador e fica sabendo o que falta. O administrador, que só existe para isto no
// Linux, resolve o que faltou: "browser" é o programa que a conta comum vai abrir.
async function setup({ browser } = {}) {
  if (process.platform !== 'linux' || process.getuid() !== 0) {
    const fine = await ensure();
    if (fine) console.log('The browser is ready. Turn One Door on with: npm start');
    return fine;
  }
  if (!browser || !fs.existsSync(browser)) {
    console.error('Run "setup" first with the account that will use One Door, without sudo. It shows the whole command for this part.');
    return false;
  }
  const program = fs.realpathSync(path.resolve(browser));
  if (!manage(['install-deps', 'chromium'])) {
    const { stdout } = spawnSync('ldd', [program], { encoding: 'utf8' });
    const missing = String(stdout || '').split('\n').filter((line) => line.includes('not found')).map((line) => line.trim().split(' ')[0]);
    console.error(`Install what the browser uses with the package manager of this system${missing.length ? `. What is missing: ${missing.join(', ')}` : '.'}`);
    if (missing.length) return false;
  }
  if (fs.existsSync(RESTRICTED) && fs.readFileSync(RESTRICTED, 'utf8').trim() !== '0') return allow(program);
  return true;
}

// Onde fica a regra do AppArmor que autoriza o navegador de uma conta.
const ruleOf = (account) => `/etc/apparmor.d/onedoor-${account.replace(/[^\w-]/g, '_')}`;

// O Ubuntu só deixa isolar processos quem tem uma regra no AppArmor. Esta vale para o navegador da One Door na conta que é
// dona dele, e continua valendo quando a versão dele muda.
function allow(program) {
  const place = program.replace(/[\\"*?[\]{}^]/g, '\\$&').replace(/\/chromium-\d+(?=\/)/, '/chromium-*');
  const { stdout } = spawnSync('stat', ['-c', '%U', program], { encoding: 'utf8' });
  const file = ruleOf(stdout.trim());
  const rule = `# Lets the browser of One Door isolate the sites it opens. Written by: onedoor setup
abi <abi/4.0>,
include <tunables/global>

profile ${path.basename(file)} "${place}" flags=(unconfined) {
  userns,
}
`;
  if (spawnSync('apparmor_parser', ['--version']).error) spawnSync('apt-get', ['install', '-y', '--no-install-recommends', 'apparmor'], { stdio: 'inherit' });
  fs.writeFileSync(file, rule, { mode: 0o644 });
  const loaded = spawnSync('apparmor_parser', ['-r', file], { stdio: 'inherit' });
  if (loaded.status !== 0) {
    console.error(`The rule in ${file} could not be loaded.`);
    return false;
  }
  console.log(`The browser of One Door may isolate sites now (${file}).`);
  return true;
}

// A regra desta conta, se ela existe.
function rule() {
  const file = process.platform === 'linux' ? ruleOf(os.userInfo().username) : '';
  return file && fs.existsSync(file) ? file : null;
}

// No Windows, um programa em uso não pode ser apagado, e um auxiliar do navegador leva alguns segundos para sair. Devolve se
// ninguém mais o usa.
async function free(file) {
  if (process.platform !== 'win32') return true;
  for (let i = 0; i < 80; i++) {
    try {
      fs.closeSync(fs.openSync(file, 'r+'));
      return true;
    } catch (error) {
      if (error.code === 'ENOENT') return true;
      if (i === 0) console.log('Waiting for the browser to finish closing.');
      await new Promise((done) => setTimeout(done, 500));
    }
  }
  return false;
}

// Tira o navegador que "ensure" baixou. A biblioteca só apaga o que nenhum outro programa da conta usa. Devolve a pasta e o
// que houve: "removed", "shared", quando outro programa o usa, "stuck", quando algo não saiu, ou "missing".
async function remove() {
  const file = executable();
  const [folder = ''] = /^.*[\\/]chromium-\d+(?=[\\/])/.exec(file) || [];
  if (!fs.existsSync(folder)) return { folder, state: 'missing' };
  const done = (await free(file)) && manage(['uninstall'], 'ignore');
  // O navegador que outro programa usa continua inteiro, com a marca de que a instalação dele terminou.
  if (fs.existsSync(folder)) return { folder, state: done && fs.existsSync(path.join(folder, 'INSTALLATION_COMPLETE')) ? 'shared' : 'stuck' };
  // Sobram as pastas da biblioteca. "rmdir" só apaga a que está vazia.
  for (const empty of [path.join(path.dirname(folder), '.links'), path.dirname(folder)]) {
    try {
      fs.rmdirSync(empty);
    } catch {}
  }
  return { folder, state: 'removed' };
}

module.exports = { HOW, ensure, setup, rule, remove };

// Como programa, este arquivo só abre e fecha o navegador: é a prova de que esta máquina deixa.
if (require.main === module) {
  const { chromium } = require('playwright-core');
  (async () => {
    const browser = await chromium.launch({ ...HOW, timeout: 40000 });
    await (await browser.newPage()).evaluate(() => document.readyState);
    await browser.close();
  })().catch((error) => {
    console.error(String((error && error.message) || error));
    process.exitCode = 1;
  });
}
