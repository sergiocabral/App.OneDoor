'use strict';
// A conversa com quem está no terminal: perguntar, e mostrar o que só o administrador pode fazer.
const { createInterface } = require('node:readline/promises');
const { spawnSync } = require('node:child_process');

const quoted = (text) => (/^[\w@%+=:,./-]+$/.test(text) ? text : `'${text.replace(/'/g, `'\\''`)}'`);

// Uma pergunta de sim ou não. "usual" é a resposta de quem só aperta Enter.
async function agree(question, usual) {
  const ask = createInterface({ input: process.stdin, output: process.stdout });
  const answer = (await ask.question(`${question} [${usual ? 'Y/n' : 'y/N'}] `).finally(() => ask.close())).trim();
  return answer ? /^(y|yes|s|sim)$/i.test(answer) : usual;
}

// Mostra e explica os comandos do administrador e, com alguém no terminal, oferece rodá-los. Devolve se todos deram certo.
async function administrator(before, commands, after) {
  const lines = commands.map((args) => `  sudo ${args.map(quoted).join(' ')}`);
  console.log(`${before}\n\n${lines.join('\n')}\n\n${after}`);
  if (!process.stdin.isTTY || !(await agree(lines.length > 1 ? 'Run them now?' : 'Run it now?', true))) return false;
  return commands.map((args) => spawnSync('sudo', args, { stdio: 'inherit' }).status === 0).every(Boolean);
}

module.exports = { agree, administrator };
