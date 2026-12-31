'use strict';
// Onde ficam os dados desta One Door e por onde o comando fala com ela. O servidor e o comando leem daqui.
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PORT = 3667; // DOOR no teclado de um telefone
// O sistema limita o caminho de um socket. O menor limite entre os que interessam é o do macOS.
const LONGEST = 103;

const data = path.resolve(process.env.ONEDOOR_DATA || path.join(os.homedir(), '.onedoor'));

// O canal é da conta que ligou a One Door. No Linux e no macOS é um arquivo na pasta de dados, que só ela abre. No Windows
// é um pipe, que mora fora das pastas: o nome dele é sorteado e fica anotado na pasta de dados, para nenhuma outra conta
// adivinhar.
const NAME = path.join(data, 'channel');

// O endereço do canal. Vazio quando esta pasta de dados nunca foi usada.
function channel() {
  if (process.platform !== 'win32') return path.join(data, 'onedoor.sock');
  try {
    return `\\\\.\\pipe\\onedoor-${fs.readFileSync(NAME, 'utf8').trim()}`;
  } catch {
    return '';
  }
}

// O mesmo, para quem vai abrir o canal: a pasta passa a existir.
function prepare() {
  fs.mkdirSync(data, { recursive: true, mode: 0o700 });
  if (process.platform === 'win32') {
    if (!fs.existsSync(NAME)) fs.writeFileSync(NAME, crypto.randomBytes(16).toString('hex'), { mode: 0o600 });
  } else if (Buffer.byteLength(channel()) > LONGEST) {
    throw new Error(`The path of the data folder is too long for the local channel: ${data}. Choose a shorter one in ONEDOOR_DATA.`);
  }
  return channel();
}

// A frase que diz a quem está no terminal onde ficam os dados.
const about = () => `Your data is in ${data}: the logins, the saved passwords and the notes.`;

module.exports = { PORT, data, channel, prepare, about };
