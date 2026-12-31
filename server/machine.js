'use strict';
// O que depende da máquina: o processo de cada abertura, o fim dele com tudo o que ele abriu e, onde o systemd entrega o
// controle do grupo, o teto de memória.
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const GROUPS = '/sys/fs/cgroup';
const WINDOWS = process.platform === 'win32';
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const refuse = (code, message) => Object.assign(new Error(message || code), { code });

// Pasta onde o serviço cria um grupo por abertura. Fica vazia quando o systemd não delegou o controle: em um computador
// comum, no Windows e no macOS, não há teto de memória.
let root = null;

function prepare(log = () => {}) {
  root = null;
  if (process.platform !== 'linux') return false;
  try {
    const own = fs.readFileSync('/proc/self/cgroup', 'utf8').trim().split('::')[1];
    if (path.basename(own) !== 'main') throw Object.assign(new Error('not delegated'), { code: 'NO_SUBGROUP' });
    const parent = path.dirname(path.join(GROUPS, own));
    fs.writeFileSync(path.join(parent, 'cgroup.subtree_control'), '+memory +pids');
    root = parent;
    // Sobras de uma execução anterior do serviço.
    for (const name of fs.readdirSync(parent)) {
      if (name.startsWith('open-')) destroy(path.join(parent, name));
    }
  } catch (error) {
    // Só interessa a quem pediu o teto na configuração do serviço.
    if (process.env.INVOCATION_ID) log(`memory cap unavailable (${error.code || error.message})`);
  }
  return !!root;
}

async function destroy(group) {
  try {
    fs.writeFileSync(path.join(group, 'cgroup.kill'), '1');
  } catch {}
  for (let i = 0; i < 80; i++) {
    try {
      fs.rmdirSync(group);
      return true;
    } catch (error) {
      if (error.code === 'ENOENT') return true;
    }
    await sleep(50);
  }
  return false;
}

function usage(group) {
  const read = (file) => fs.readFileSync(path.join(group, file), 'utf8');
  let peakMb = null;
  let oom = false;
  try {
    peakMb = Math.round(Number(read('memory.peak')) / 1048576);
  } catch {}
  try {
    oom = /^oom_kill [1-9]/m.test(read('memory.events'));
  } catch {}
  return { peakMb, oom };
}

// Encerra à força um processo e tudo o que ele abriu.
function kill(child) {
  if (!child.pid) return;
  if (WINDOWS) {
    // O Windows não tem grupo de processos: a árvore é desfeita a partir do primeiro, enquanto ele está vivo. O navegador que
    // escapar fecha sozinho quando o canal com o processo da abertura cai.
    if (child.exitCode === null) spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }).on('error', () => child.kill());
    return;
  }
  try {
    process.kill(-child.pid, 'SIGKILL');
  } catch {}
}

// No Windows, o navegador segura o perfil até o processo principal sair, e a trava some com ele. Se o processo da abertura caiu
// antes, com a máquina ocupada, isso já levou 28 s: limpar o perfil ou abri-lo de novo antes falharia.
async function released(profile) {
  if (!WINDOWS || !profile) return;
  for (let i = 0; i < 600 && fs.existsSync(path.join(profile, 'lockfile')); i++) await sleep(100);
}

// Inicia o processo de uma abertura e devolve como falar com ele.
function launch(job, onEvent, { script, memoryBytes, env, log = () => {} }) {
  let group = null;
  if (root) {
    group = path.join(root, `open-${job.id}-${Date.now().toString(36)}`);
    fs.mkdirSync(group);
    fs.writeFileSync(path.join(group, 'memory.max'), String(memoryBytes));
    fs.writeFileSync(path.join(group, 'memory.oom.group'), '1');
    fs.writeFileSync(path.join(group, 'pids.max'), '1500');
    try {
      fs.writeFileSync(path.join(group, 'memory.swap.max'), '0');
    } catch {}
  }
  const child = spawn(process.execPath, [script], {
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    serialization: 'advanced',
    // Um grupo próprio, para o fim dele levar o navegador junto. No Windows, separar abriria uma janela.
    detached: !group && !WINDOWS,
    windowsHide: true,
    env,
  });
  // O processo só abre o navegador depois de receber "start", já dentro do grupo.
  if (group && child.pid) {
    try {
      fs.writeFileSync(path.join(group, 'cgroup.procs'), String(child.pid));
    } catch (error) {
      // Sem o grupo não há teto de memória: a abertura não começa.
      child.on('error', () => {});
      child.kill('SIGKILL');
      destroy(group);
      throw refuse('cage_failed', `could not put opening ${job.id} under the memory cap: ${error.code || error.message}`);
    }
  }
  const waiting = new Map();
  let seq = 0;
  let gone = false;
  const sweep = () => (group ? destroy(group) : kill(child));
  const done = new Promise((resolve) => {
    const finish = async (code, signal) => {
      if (gone) return;
      gone = true;
      for (const call of waiting.values()) call.reject(refuse('driver_gone'));
      waiting.clear();
      const used = group ? usage(group) : { peakMb: null, oom: false };
      await sweep();
      await released(job.profile);
      resolve({ code, signal, ...used });
    };
    child.once('exit', finish);
    child.once('error', () => finish(null, 'spawn'));
  });
  for (const stream of [child.stdout, child.stderr]) {
    let rest = '';
    stream.setEncoding('utf8');
    stream.on('data', (text) => {
      const lines = (rest + text).split('\n');
      rest = lines.pop();
      for (const line of lines) if (line.trim()) log(`opening ${job.id}: ${line.slice(0, 500)}`);
    });
  }
  child.on('message', (message) => {
    // Um evento também pode trazer "id" (o do aviso do site). Por isso ele é reconhecido primeiro.
    if (message.event) return onEvent(message);
    const call = waiting.get(message.id);
    if (!call) return;
    waiting.delete(message.id);
    if (message.ok) call.resolve(message.result);
    else call.reject(Object.assign(refuse(message.code || 'driver_error', message.message), message.extra ? { extra: message.extra } : {}));
  });
  const deliver = (message) => {
    if (gone || !child.connected) return false;
    try {
      child.send(message, () => {});
      return true;
    } catch {
      return false;
    }
  };
  return {
    pid: child.pid,
    caged: !!group,
    done,
    call(cmd, args = {}, ms = 15000) {
      return new Promise((resolve, reject) => {
        const id = ++seq;
        const timer = setTimeout(() => {
          waiting.delete(id);
          reject(refuse('driver_timeout'));
        }, ms);
        waiting.set(id, {
          resolve: (value) => (clearTimeout(timer), resolve(value)),
          reject: (error) => (clearTimeout(timer), reject(error)),
        });
        if (!deliver({ id, cmd, args })) {
          waiting.delete(id);
          clearTimeout(timer);
          reject(refuse('driver_gone'));
        }
      });
    },
    send(cmd, args = {}) {
      deliver({ cmd, args });
    },
    // Pede para fechar com calma. Se demorar, encerra o grupo inteiro.
    async stop(ms = 20000) {
      if (!gone) {
        deliver({ cmd: 'stop' });
        await Promise.race([done, sleep(ms)]);
      }
      if (!gone) {
        if (group) {
          try {
            fs.writeFileSync(path.join(group, 'cgroup.kill'), '1');
          } catch {}
        } else kill(child);
      }
      return done;
    },
  };
}

module.exports = { prepare, launch, caged: () => !!root };
