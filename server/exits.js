'use strict';
// Saídas para a internet: o proxy por onde um sistema sai quando não é pelo caminho desta máquina, como o de uma VPN.
// Aqui se pergunta a uma saída se ela serve, antes de ligar o navegador.
const net = require('node:net');
const { Refusal } = require('./store');

const PATIENCE = 10000;
const ENOUGH = 4096; // uma resposta maior que isto não é a de um proxy

// exit: a saída, com "name" e "url". site: o endereço a alcançar por ela, ou nada, para só saber se ela responde.
// Uma porta aberta não prova nada: há programas que aceitam a conexão antes de ter a quem entregá-la. Vale a resposta.
async function reach(exit, site, ms = PATIENCE) {
  const way = new URL(exit.url);
  const socket = net.connect({ host: bare(way.hostname), port: Number(way.port) || 80 });
  const limit = setTimeout(() => socket.destroy(), ms);
  let heard = Buffer.alloc(0);
  let over = false;
  let wake = () => {};
  socket.on('data', (chunk) => {
    heard = Buffer.concat([heard, chunk]);
    wake();
  });
  socket.on('error', () => {});
  socket.on('close', () => {
    over = true;
    wake();
  });
  // Espera ter ouvido o que se procura. Devolve null se a conversa acabar antes.
  const hear = async (find) => {
    for (;;) {
      const found = find(heard);
      if (found) return found;
      if (over || heard.length > ENOUGH) return null;
      await new Promise((resolve) => (wake = resolve));
    }
  };
  try {
    const problem = await (way.protocol === 'socks5:' ? socks : http)(socket, hear, site ? new URL(site) : null);
    if (problem) throw new Refusal('exit_down', { exit: exit.name, ...problem });
  } finally {
    clearTimeout(limit);
    socket.destroy();
  }
}

// Um endereço IPv6 vem entre colchetes, e quem conecta o quer sem eles.
const bare = (host) => host.replace(/^\[|\]$/g, '');

// Até um site cifrado o navegador pede um túnel, e a pergunta é a mesma. Em um site http ele não pede, e há proxy que recusa
// o túnel para a porta 80: aí basta a saída falar HTTP.
async function http(socket, hear, site) {
  const place = site && site.protocol === 'https:' ? `${site.hostname}:${site.port || 443}` : null;
  socket.write(place ? `CONNECT ${place} HTTP/1.1\r\nHost: ${place}\r\n\r\n` : 'OPTIONS * HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n');
  const answer = await hear((bytes) => bytes.length >= 12 && bytes.toString('latin1', 0, 12));
  if (!answer) return { reason: 'silent' };
  const [, code] = answer.match(/^HTTP\/1\.[01] (\d{3})$/) || [];
  if (!code) return { reason: 'protocol' };
  if (code === '407') return { reason: 'login' };
  return place && code[0] !== '2' ? { reason: 'site', status: Number(code) } : null;
}

// RFC 1928: a saudação, com "sem usuário e senha", e o pedido de conexão pelo nome do site, que é como o navegador faz.
async function socks(socket, hear, site) {
  socket.write(Buffer.from([5, 1, 0]));
  const hello = await hear((bytes) => bytes.length >= 2 && bytes);
  if (!hello) return { reason: 'silent' };
  if (hello[0] !== 5 || ![0, 255].includes(hello[1])) return { reason: 'protocol' };
  if (hello[1] === 255) return { reason: 'login' };
  if (!site) return null;
  const name = Buffer.from(bare(site.hostname));
  const port = Number(site.port) || (site.protocol === 'https:' ? 443 : 80);
  socket.write(Buffer.concat([Buffer.from([5, 1, 0, 3, name.length]), name, Buffer.from([port >> 8, port & 255])]));
  const answer = await hear((bytes) => bytes.length >= 4 && bytes.subarray(2));
  // Quem saudou está no ar. O do "ssh -D", por exemplo, só desliga quando não chega ao site, sem dizer o motivo.
  if (!answer) return { reason: 'site' };
  return answer[1] === 0 ? null : { reason: 'site', status: answer[1] };
}

module.exports = { reach };
