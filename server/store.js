'use strict';
// Banco da One Door: sistemas, tipos, saídas para a internet, aberturas e configurações.
const { DatabaseSync } = require('node:sqlite');

const STATES = ['new', 'connected', 'login'];
const SCHEMA = 2;
const NOTE_LENGTH = 1000;
const NOTE_COUNT = 40;
const EXIT_LENGTH = 30;

class Refusal extends Error {
  constructor(code, extra) {
    super(code);
    this.code = code;
    this.extra = extra || null;
  }
}

// Mesma chave para "Escola São João" e "escola  sao joao": o nome é único sem contar acento, caixa e espaços.
function plain(text) {
  return String(text ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function tidyTypes(types) {
  const list = Array.isArray(types) ? types : String(types ?? '').split(',');
  const seen = [];
  for (const raw of list) {
    const type = plain(raw)
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
    if (!type) continue;
    if (type.length > 30) throw new Refusal('type_too_long');
    if (!seen.includes(type)) seen.push(type);
  }
  if (seen.length > 8) throw new Refusal('too_many_types');
  return seen.sort();
}

function tidyUrl(raw) {
  let text = String(raw ?? '').trim();
  if (!text) throw new Refusal('url_required');
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) text = 'https://' + text;
  let url;
  try {
    url = new URL(text);
  } catch {
    throw new Refusal('url_invalid');
  }
  if (!['http:', 'https:'].includes(url.protocol) || !url.hostname || url.username || url.password) {
    throw new Refusal('url_invalid');
  }
  if (url.href.length > 2000) throw new Refusal('url_invalid');
  return url.href;
}

function tidy(input) {
  const name = String(input.name ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!name) throw new Refusal('name_required');
  if (name.length > 60) throw new Refusal('name_too_long');
  return { name, key: plain(name), url: tidyUrl(input.url), types: tidyTypes(input.types) };
}

// O endereço de um proxy: o protocolo, a máquina e a porta. Sem protocolo, vale http. Usuário e senha não entram: o navegador
// não os aceita aqui, e eles apareceriam para quem abre a página.
function tidyExit(raw) {
  const text = String(raw ?? '').trim();
  if (text.includes('@')) throw new Refusal('exit_url_login');
  const [, scheme = 'http', host, port] =
    text.match(/^(?:(http|socks5):\/\/)?(\[[0-9a-f:.]+\]|[a-z0-9](?:[a-z0-9._-]*[a-z0-9])?):(\d{1,5})\/?$/i) || [];
  if (!host || host.length > 253 || Number(port) < 1 || Number(port) > 65535) throw new Refusal('exit_url_invalid');
  const address = `${scheme}://${host}:${Number(port)}`.toLowerCase();
  if (!URL.canParse(address)) throw new Refusal('exit_url_invalid');
  return address;
}

function openStore(file) {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 4000;');
  const version = db.prepare('PRAGMA user_version').get().user_version;
  // Banco de uma versão mais nova (alguém voltou a uma antiga): melhor não iniciar do que estragar os dados.
  if (version > SCHEMA) {
    db.close();
    throw new Error(`the database is from a newer version (schema ${version}, this program knows ${SCHEMA})`);
  }
  if (version < 1) {
    db.exec(`
      BEGIN;
      CREATE TABLE systems (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        key TEXT NOT NULL UNIQUE,
        url TEXT NOT NULL,
        state TEXT NOT NULL DEFAULT 'new',
        asks INTEGER NOT NULL DEFAULT 0,
        outside TEXT NOT NULL DEFAULT '[]',
        inside TEXT NOT NULL DEFAULT '[]',
        created_at INTEGER NOT NULL,
        opened_at INTEGER,
        checked_at INTEGER
      );
      CREATE TABLE types (
        system_id INTEGER NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
        type TEXT NOT NULL,
        PRIMARY KEY (system_id, type)
      ) WITHOUT ROWID;
      CREATE TABLE openings (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        system_id INTEGER,
        system_name TEXT NOT NULL,
        actor TEXT NOT NULL,
        asked_at INTEGER NOT NULL,
        started_at INTEGER,
        ended_at INTEGER,
        result TEXT,
        peak_mb INTEGER
      );
      CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;
      PRAGMA user_version = ${SCHEMA};
      COMMIT;
    `);
  }
  // Até a 0.3 cada sistema dizia se saía por uma VPN. O caminho até a internet passou a ser assunto da máquina.
  if (version === 1) {
    db.exec(`
      BEGIN;
      ALTER TABLE systems DROP COLUMN vpn;
      UPDATE openings SET result = 'start_failed' WHERE result = 'vpn_down';
      PRAGMA user_version = ${SCHEMA};
      COMMIT;
    `);
  }

  // Acréscimos posteriores à primeira versão. Uma versão anterior ignora a tabela que não conhece e continua funcionando, e
  // por isso a versão do esquema não sobe. Ela só sobe quando a mudança impede a volta.
  db.exec(`
    CREATE TABLE IF NOT EXISTS notes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      system_id INTEGER NOT NULL REFERENCES systems(id) ON DELETE CASCADE,
      text TEXT NOT NULL,
      actor TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS notes_system ON notes (system_id, id);
    CREATE TABLE IF NOT EXISTS alerts (
      system_id INTEGER PRIMARY KEY REFERENCES systems(id) ON DELETE CASCADE,
      sent_at INTEGER NOT NULL
    ) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS logins (
      system_id INTEGER PRIMARY KEY REFERENCES systems(id) ON DELETE CASCADE,
      steps TEXT,
      refused TEXT,
      sealed TEXT,
      saved_at INTEGER,
      used_at INTEGER,
      paused TEXT,
      paused_at INTEGER
    ) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS exits (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      key TEXT NOT NULL UNIQUE,
      url TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS system_exits (
      system_id INTEGER PRIMARY KEY REFERENCES systems(id) ON DELETE CASCADE,
      exit_id INTEGER NOT NULL REFERENCES exits(id)
    ) WITHOUT ROWID;
  `);

  const typesOf = db.prepare('SELECT type FROM types WHERE system_id = ? ORDER BY type');
  const notesOf = db.prepare('SELECT COUNT(*) AS n FROM notes WHERE system_id = ?');
  const exitOf = db.prepare('SELECT e.* FROM system_exits s JOIN exits e ON e.id = s.exit_id WHERE s.system_id = ?');
  const row = (r) =>
    r && {
      id: r.id,
      name: r.name,
      url: r.url,
      state: r.state,
      asks: !!r.asks,
      outside: JSON.parse(r.outside),
      inside: JSON.parse(r.inside),
      createdAt: r.created_at,
      openedAt: r.opened_at,
      checkedAt: r.checked_at,
      types: typesOf.all(r.id).map((t) => t.type),
      exit: exitOf.get(r.id)?.name ?? null,
      notes: notesOf.get(r.id).n,
    };
  const setTypes = (id, types) => {
    db.prepare('DELETE FROM types WHERE system_id = ?').run(id);
    const add = db.prepare('INSERT INTO types (system_id, type) VALUES (?, ?)');
    for (const type of types) add.run(id, type);
  };
  // A saída vem pelo nome. Sem nome, o sistema sai pelo caminho desta máquina.
  const exitId = (name) => {
    if (!plain(name)) return null;
    const found = db.prepare('SELECT id FROM exits WHERE key = ?').get(plain(name));
    if (!found) throw new Refusal('exit_unknown');
    return found.id;
  };
  const setExit = (id, exit) => {
    db.prepare('DELETE FROM system_exits WHERE system_id = ?').run(id);
    if (exit) db.prepare('INSERT INTO system_exits (system_id, exit_id) VALUES (?, ?)').run(id, exit);
  };
  const systemsOf = db.prepare('SELECT s.name FROM system_exits x JOIN systems s ON s.id = x.system_id WHERE x.exit_id = ? ORDER BY s.key');
  const exitRow = (r) => r && { id: r.id, name: r.name, url: r.url, systems: systemsOf.all(r.id).map((s) => s.name) };
  const exitInput = (input, except) => {
    const name = String(input.name ?? '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!name) throw new Refusal('exit_name_required');
    if (name.length > EXIT_LENGTH) throw new Refusal('exit_name_too_long');
    const url = tidyExit(input.url);
    const other = db.prepare('SELECT id FROM exits WHERE key = ?').get(plain(name));
    if (other && other.id !== except) throw new Refusal('exit_name_taken');
    return { name, key: plain(name), url };
  };
  const inTransaction = (work) => {
    db.exec('BEGIN IMMEDIATE');
    try {
      const out = work();
      db.exec('COMMIT');
      return out;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  };
  const taken = (key, except) => {
    const other = db.prepare('SELECT id FROM systems WHERE key = ?').get(key);
    if (other && other.id !== except) throw new Refusal('name_taken');
  };

  const store = {
    systems() {
      return db.prepare('SELECT * FROM systems ORDER BY key').all().map(row);
    },
    system(id) {
      return row(db.prepare('SELECT * FROM systems WHERE id = ?').get(Number(id) || 0)) || null;
    },
    types() {
      return db
        .prepare('SELECT DISTINCT type FROM types ORDER BY type')
        .all()
        .map((t) => t.type);
    },
    // Busca por tipo e por trecho do nome, como em "o WhatsApp da secretaria".
    find({ type, name } = {}) {
      const wanted = type ? tidyTypes([type])[0] : null;
      const piece = plain(name);
      return store
        .systems()
        .filter((s) => (!wanted || s.types.includes(wanted)) && (!piece || plain(s.name).includes(piece)));
    },
    add(input) {
      const clean = tidy(input);
      return inTransaction(() => {
        taken(clean.key);
        const exit = exitId(input.exit);
        const { lastInsertRowid } = db
          .prepare('INSERT INTO systems (name, key, url, created_at) VALUES (?, ?, ?, ?)')
          .run(clean.name, clean.key, clean.url, Date.now());
        setTypes(Number(lastInsertRowid), clean.types);
        setExit(Number(lastInsertRowid), exit);
        return store.system(Number(lastInsertRowid));
      });
    },
    update(id, input) {
      const current = store.system(id);
      if (!current) throw new Refusal('not_found');
      const clean = tidy({ ...current, ...input });
      return inTransaction(() => {
        taken(clean.key, current.id);
        const exit = input.exit === undefined ? undefined : exitId(input.exit);
        db.prepare('UPDATE systems SET name = ?, key = ?, url = ? WHERE id = ?').run(clean.name, clean.key, clean.url, current.id);
        setTypes(current.id, clean.types);
        if (exit !== undefined) setExit(current.id, exit);
        return store.system(current.id);
      });
    },
    remove(id) {
      return db.prepare('DELETE FROM systems WHERE id = ?').run(Number(id) || 0).changes > 0;
    },
    // Saídas para a internet que um sistema pode usar no lugar da desta máquina, com os sistemas que usam cada uma. Todas,
    // ou as que têm um trecho no nome.
    exits(name) {
      const piece = plain(name);
      return db
        .prepare('SELECT * FROM exits ORDER BY key')
        .all()
        .filter((r) => r.key.includes(piece))
        .map(exitRow);
    },
    exit(id) {
      return exitRow(db.prepare('SELECT * FROM exits WHERE id = ?').get(Number(id) || 0)) || null;
    },
    // Por onde um sistema sai, ou null se for pelo caminho desta máquina.
    exitOf(system) {
      return exitRow(exitOf.get(Number(system) || 0)) || null;
    },
    addExit(input) {
      return inTransaction(() => {
        const { name, key, url } = exitInput(input);
        const { lastInsertRowid } = db.prepare('INSERT INTO exits (name, key, url) VALUES (?, ?, ?)').run(name, key, url);
        return store.exit(Number(lastInsertRowid));
      });
    },
    updateExit(id, input) {
      const current = store.exit(id);
      if (!current) throw new Refusal('not_found');
      return inTransaction(() => {
        const { name, key, url } = exitInput({ ...current, ...input }, current.id);
        db.prepare('UPDATE exits SET name = ?, key = ?, url = ? WHERE id = ?').run(name, key, url, current.id);
        return store.exit(current.id);
      });
    },
    // Excluir uma saída em uso mandaria os sistemas dela por outro caminho sem ninguém pedir.
    removeExit(id) {
      const current = store.exit(id);
      if (!current) throw new Refusal('not_found');
      if (current.systems.length) throw new Refusal('exit_in_use', { systems: current.systems });
      db.prepare('DELETE FROM exits WHERE id = ?').run(current.id);
    },
    setState(id, state) {
      if (!STATES.includes(state)) throw new Error('unknown state');
      db.prepare('UPDATE systems SET state = ?, checked_at = ? WHERE id = ?').run(state, Date.now(), id);
      // Voltou a entrar: a queda acabou, e a próxima ganha um aviso novo.
      if (state === 'connected') db.prepare('DELETE FROM alerts WHERE system_id = ?').run(id);
    },
    // Telas guardadas para reconhecer o login. Sem argumento, o campo não muda.
    saveScreens(id, { outside, inside, asks } = {}) {
      if (outside) db.prepare('UPDATE systems SET outside = ? WHERE id = ?').run(JSON.stringify(outside), id);
      if (inside) db.prepare('UPDATE systems SET inside = ? WHERE id = ?').run(JSON.stringify(inside), id);
      if (asks !== undefined) db.prepare('UPDATE systems SET asks = ? WHERE id = ?').run(asks ? 1 : 0, id);
    },
    forget(id) {
      db.prepare(
        "UPDATE systems SET state = 'new', asks = 0, outside = '[]', inside = '[]', checked_at = NULL WHERE id = ?",
      ).run(id);
      db.prepare('DELETE FROM alerts WHERE system_id = ?').run(id);
      db.prepare('DELETE FROM logins WHERE system_id = ?').run(id);
    },
    // Entrada automática de um sistema: os passos gravados e, cifrados, o usuário e a senha. "refused" diz por que o site
    // não deixa entrar sozinho, e "paused" por que a entrada automática parou.
    login(id) {
      const r = db.prepare('SELECT * FROM logins WHERE system_id = ?').get(Number(id) || 0);
      return r
        ? {
            steps: r.steps ? JSON.parse(r.steps) : null,
            refused: r.refused,
            sealed: r.sealed,
            savedAt: r.saved_at,
            usedAt: r.used_at,
            paused: r.paused,
            pausedAt: r.paused_at,
          }
        : null;
    },
    saveSteps(id, steps, refused) {
      db.prepare(
        `INSERT INTO logins (system_id, steps, refused) VALUES (?, ?, ?)
         ON CONFLICT(system_id) DO UPDATE SET steps = excluded.steps, refused = excluded.refused`,
      ).run(id, steps ? JSON.stringify(steps) : null, refused);
    },
    saveLogin(id, sealed) {
      db.prepare('UPDATE logins SET sealed = ?, saved_at = ?, paused = NULL, paused_at = NULL WHERE system_id = ?').run(sealed, Date.now(), id);
    },
    // Os passos ficam: quem quiser guardar de novo não precisa entrar outra vez.
    forgetLogin(id) {
      db.prepare('UPDATE logins SET sealed = NULL, saved_at = NULL, used_at = NULL, paused = NULL, paused_at = NULL WHERE system_id = ?').run(Number(id) || 0);
    },
    pauseLogin(id, code) {
      db.prepare('UPDATE logins SET paused = ?, paused_at = ? WHERE system_id = ?').run(code || null, code ? Date.now() : null, id);
    },
    usedLogin(id) {
      db.prepare('UPDATE logins SET used_at = ?, paused = NULL, paused_at = NULL WHERE system_id = ?').run(Date.now(), id);
    },
    // Aviso de login caído: um por queda. Devolve quando o desta queda saiu, ou null.
    alerted(id) {
      const r = db.prepare('SELECT sent_at FROM alerts WHERE system_id = ?').get(id);
      return r ? r.sent_at : null;
    },
    setAlerted(id) {
      db.prepare('INSERT INTO alerts (system_id, sent_at) VALUES (?, ?) ON CONFLICT(system_id) DO NOTHING').run(id, Date.now());
    },
    // Anotações de um sistema: o caminho que uma IA descobriu e não precisa descobrir de novo.
    notes(id) {
      return db
        .prepare('SELECT id, text, actor, created_at FROM notes WHERE system_id = ? ORDER BY id')
        .all(Number(id) || 0)
        .map((n) => ({ id: n.id, text: n.text, actor: n.actor, at: n.created_at }));
    },
    addNote(id, text, actor) {
      const system = store.system(id);
      if (!system) throw new Refusal('not_found');
      const clean = String(text ?? '')
        .replace(/\r\n?/g, '\n')
        .trim();
      if (!clean) throw new Refusal('note_required');
      if (clean.length > NOTE_LENGTH) throw new Refusal('note_too_long');
      if (system.notes >= NOTE_COUNT) throw new Refusal('too_many_notes');
      const { lastInsertRowid } = db
        .prepare('INSERT INTO notes (system_id, text, actor, created_at) VALUES (?, ?, ?, ?)')
        .run(system.id, clean, actor === 'ai' ? 'ai' : 'person', Date.now());
      return store.notes(system.id).find((n) => n.id === Number(lastInsertRowid));
    },
    removeNote(id, note) {
      return db.prepare('DELETE FROM notes WHERE system_id = ? AND id = ?').run(Number(id) || 0, Number(note) || 0).changes > 0;
    },
    ask(system, actor) {
      const { lastInsertRowid } = db
        .prepare('INSERT INTO openings (system_id, system_name, actor, asked_at) VALUES (?, ?, ?, ?)')
        .run(system.id, system.name, actor, Date.now());
      return Number(lastInsertRowid);
    },
    started(id, systemId) {
      const now = Date.now();
      db.prepare('UPDATE openings SET started_at = ? WHERE id = ? AND started_at IS NULL').run(now, id);
      db.prepare('UPDATE systems SET opened_at = ? WHERE id = ?').run(now, systemId);
    },
    ended(id, result, peakMb) {
      db.prepare('UPDATE openings SET ended_at = ?, result = ?, peak_mb = ? WHERE id = ? AND ended_at IS NULL').run(
        Date.now(),
        result,
        peakMb ?? null,
        id,
      );
    },
    opening(id) {
      const r = db.prepare('SELECT * FROM openings WHERE id = ?').get(Number(id) || 0);
      return r ? history(r) : null;
    },
    // Aberturas que ficaram sem fim quando o serviço parou.
    closeLeftovers() {
      return db
        .prepare("UPDATE openings SET ended_at = ?, result = 'restart' WHERE ended_at IS NULL")
        .run(Date.now()).changes;
    },
    history(limit = 50) {
      const rows = db
        .prepare('SELECT * FROM openings WHERE ended_at IS NOT NULL ORDER BY id DESC LIMIT ?')
        .all(Math.min(Math.max(Number(limit) || 50, 1), 500));
      return rows.map(history);
    },
    setting(key, fallback = null) {
      const r = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
      return r ? JSON.parse(r.value) : fallback;
    },
    setSetting(key, value) {
      db.prepare(
        'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      ).run(key, JSON.stringify(value));
    },
    close() {
      db.close();
    },
  };
  return store;
}

function history(r) {
  return {
    id: r.id,
    system: r.system_id,
    name: r.system_name,
    actor: r.actor,
    askedAt: r.asked_at,
    startedAt: r.started_at,
    endedAt: r.ended_at,
    result: r.result,
    peakMb: r.peak_mb,
  };
}

module.exports = { openStore, Refusal, plain, tidyTypes, tidyUrl, tidyExit };
