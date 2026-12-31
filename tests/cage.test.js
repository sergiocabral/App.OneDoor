'use strict';
// O teto de memória de cada abertura, com o controle de grupos que o systemd entrega ao serviço. Fora de uma unidade com as
// opções de docs/server.md não há o que conferir, e estes testes são pulados. O README desta pasta traz o comando que os roda.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { startServer, until, browsersAlive } = require('./helpers');
const { startSites } = require('./sites');

const own = process.platform === 'linux' ? fs.readFileSync('/proc/self/cgroup', 'utf8').trim().split('::')[1] : '';
const skip = path.basename(own) === 'main' ? false : 'only inside a systemd unit that delegates the memory control';
const parent = path.dirname(path.join('/sys/fs/cgroup', own));
const groups = () => fs.readdirSync(parent).filter((name) => name.startsWith('open-'));
const read = (group, file) => fs.readFileSync(path.join(parent, group, file), 'utf8').trim();
const ok = (reply) => {
  assert.equal(reply.status, 200, JSON.stringify(reply.body));
  return reply.body;
};

let sites;
test.before(async () => {
  sites = await startSites();
});
test.after(() => sites.close());

test('each opening runs inside its own group, with the limits of the service', { skip }, async () => {
  const server = await startServer({ env: { ONEDOOR_CAGE: 'required', ONEDOOR_MEMORY_MB: '900' } });
  try {
    assert.equal(ok(await server.api('GET', '/api/version')).caged, true);
    const system = await server.add({ name: 'Leve', url: sites.url('/igual/') });
    const id = ok(await server.web('POST', '/api/open', { system: system.id })).opening.id;
    await server.opening((o) => o && o.id === id && o.state === 'open' && o.verdict, 90000, 'the opening');
    const [group] = groups();
    assert.match(group, new RegExp(`^open-${id}-`));
    assert.equal(read(group, 'memory.max'), String(900 * 1048576));
    assert.equal(read(group, 'memory.oom.group'), '1');
    assert.equal(read(group, 'pids.max'), '1500');
    // O navegador está dentro do grupo. O servidor e este teste ficam fora dele.
    const inside = read(group, 'cgroup.procs').split('\n');
    const names = inside.map((pid) => fs.readFileSync(`/proc/${pid}/comm`, 'utf8').trim());
    assert.ok(names.includes('chrome'), names.join(' '));
    assert.equal(browsersAlive(server).every((line) => inside.includes(line.split(' ')[0])), true);
    assert.equal(inside.includes(String(server.pid())) || inside.includes(String(process.pid)), false);
    ok(await server.web('POST', `/api/openings/${id}/close`, {}));
    await server.opening((o) => !o, 30000, 'the opening to close');
    assert.deepEqual(groups(), []);
    assert.deepEqual(browsersAlive(server), []);
    const [last] = ok(await server.web('GET', '/api/history')).openings;
    assert.equal(last.result, 'closed');
    assert.ok(last.peakMb > 80 && last.peakMb < 900, `peak ${last.peakMb} MB`);
  } finally {
    await server.stop();
  }
});

test('a page that eats memory is closed alone, and the service keeps working', { skip }, async () => {
  const server = await startServer({ env: { ONEDOOR_CAGE: 'required', ONEDOOR_MEMORY_MB: '900' } });
  const view = server.viewer();
  try {
    await view.ready();
    view.watch();
    const heavy = await server.add({ name: 'Pesada', url: sites.url('/pesada/') });
    const id = ok(await server.web('POST', '/api/open', { system: heavy.id })).opening.id;
    await until(() => view.seen.messages.some((m) => m.t === 'ended' && m.id === id), 90000, 'the heavy opening to be closed');
    assert.equal(view.seen.messages.find((m) => m.t === 'ended' && m.id === id).result, 'memory');
    const [last] = ok(await server.web('GET', '/api/history')).openings;
    assert.equal(last.result, 'memory');
    assert.ok(last.peakMb >= 850 && last.peakMb <= 901, `peak ${last.peakMb} MB`);
    await until(() => groups().length === 0, 10000, 'the group to be removed');
    // O grupo some na hora. Os processos, já mortos, levam um instante para devolver a memória.
    await until(() => browsersAlive(server).length === 0, 8000, 'the killed processes to be gone');
    assert.equal((await server.state()).opening, null);
    // Depois disso, outro sistema abre normalmente.
    const light = await server.add({ name: 'Leve', url: sites.url('/igual/') });
    const next = ok(await server.web('POST', '/api/open', { system: light.id })).opening.id;
    await server.opening((o) => o && o.id === next && o.state === 'open' && o.verdict, 90000, 'the next opening');
    ok(await server.web('POST', `/api/openings/${next}/close`, {}));
    await server.opening((o) => !o, 30000, 'the next opening to close');
    assert.deepEqual(browsersAlive(server), []);
  } finally {
    view.close();
    await server.stop();
  }
});

test('a service that stops takes the browser with it, and the next start cleans what was left', { skip }, async () => {
  const server = await startServer({ env: { ONEDOOR_CAGE: 'required' } });
  try {
    const system = await server.add({ name: 'Leve', url: sites.url('/igual/') });
    const id = ok(await server.web('POST', '/api/open', { system: system.id })).opening.id;
    await server.opening((o) => o && o.id === id && o.state === 'open' && o.verdict, 90000, 'the opening');
    assert.equal(groups().length, 1);
    await server.restart();
    assert.deepEqual(groups(), []);
    assert.deepEqual(browsersAlive(server), []);
    const [last] = ok(await server.web('GET', '/api/history')).openings;
    assert.equal(last.result, 'restart');
  } finally {
    await server.stop();
  }
});

test('an opening that cannot enter its group does not start', { skip }, async (t) => {
  // Aqui o próprio teste faz o papel do servidor: ele também roda no subgrupo que o systemd entrega.
  const machine = require('../server/machine');
  assert.equal(machine.prepare(), true);
  const write = fs.writeFileSync;
  t.mock.method(fs, 'writeFileSync', (file, ...rest) => {
    if (String(file).endsWith('cgroup.procs')) throw Object.assign(new Error('busy'), { code: 'EBUSY' });
    return write(file, ...rest);
  });
  const fake = path.join(__dirname, 'fake-driver.js');
  const running = () =>
    fs.readdirSync('/proc').filter((pid) => {
      try {
        return fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8').includes('fake-driver.js');
      } catch {
        return false;
      }
    });
  assert.throws(
    () => machine.launch({ id: 7 }, () => {}, { script: fake, memoryBytes: 64 * 1048576, env: process.env }),
    (error) => error.code === 'cage_failed' && /EBUSY/.test(error.message),
  );
  t.mock.restoreAll();
  // Nem o grupo nem o processo ficam: sem teto de memória não há abertura.
  await until(() => groups().length === 0, 5000, 'the group to be removed');
  await until(() => running().length === 0, 5000, 'the process to be gone');
});
