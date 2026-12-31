'use strict';
// Segredos guardados cifrados com uma chave que fica em um arquivo da pasta de dados. O texto cifrado só abre com a chave e
// com o mesmo nome. Quem copia só o banco não leva a senha. Quem copia a pasta inteira leva.
const crypto = require('node:crypto');
const fs = require('node:fs');

const CIPHER = 'aes-256-gcm';
const KEY = 32;
const NONCE = 12;
const TAG = 16;
const refuse = (code) => Object.assign(new Error(code), { code });

function named(name) {
  if (!/^[a-z0-9][a-z0-9-]{0,60}$/.test(String(name))) throw new Error('invalid secret name');
  return Buffer.from(name);
}

// file: o arquivo da chave. Ele nasce na primeira senha guardada.
function createSecrets(file) {
  function key(create) {
    // Um arquivo que já existe nunca é trocado: ele abre o que está guardado. O novo é escrito à parte e só então ganha o
    // nome, para uma queda no meio não deixar uma chave pela metade.
    if (create && !fs.existsSync(file)) {
      fs.writeFileSync(`${file}.new`, crypto.randomBytes(KEY), { mode: 0o600 });
      fs.renameSync(`${file}.new`, file);
    }
    const found = fs.readFileSync(file);
    if (found.length !== KEY) throw new Error('the key file is damaged');
    return found;
  }

  return {
    async seal(name, text) {
      const label = named(name);
      try {
        const nonce = crypto.randomBytes(NONCE);
        const cipher = crypto.createCipheriv(CIPHER, key(true), nonce, { authTagLength: TAG }).setAAD(label);
        const body = Buffer.concat([cipher.update(String(text), 'utf8'), cipher.final()]);
        return Buffer.concat([nonce, cipher.getAuthTag(), body]).toString('base64');
      } catch {
        throw refuse('secret_unavailable');
      }
    },
    async open(name, sealed) {
      const label = named(name);
      try {
        const bytes = Buffer.from(String(sealed), 'base64');
        const cipher = crypto.createDecipheriv(CIPHER, key(false), bytes.subarray(0, NONCE), { authTagLength: TAG }).setAAD(label);
        cipher.setAuthTag(bytes.subarray(NONCE, NONCE + TAG));
        return Buffer.concat([cipher.update(bytes.subarray(NONCE + TAG)), cipher.final()]).toString('utf8');
      } catch {
        throw refuse('secret_unavailable');
      }
    },
  };
}

module.exports = { createSecrets };
