'use strict';
// A área de transferência de uma abertura. O navegador sem janela tem uma só dele, separada da que a máquina usa.
// Quem escreve e lê é uma aba escondida, em um endereço que só existe aqui dentro: os sites não ganham essa permissão.

// Um nome terminado em "localhost" é sempre esta máquina: o navegador nem pergunta por ele à rede ou ao proxy dela. Com uma
// saída escolhida para o sistema ele perguntaria, e quem o liga diz que este nome não passa por ela.
const HOST = 'onedoor.localhost';
const HOME = `http://${HOST}/`;
const LIMIT = 262144; // letras de um texto copiado: mais que isso não interessa a quem está vendo
const PATIENCE = 20000; // quanto uma abertura espera pela aba escondida: uma máquina lenta leva segundos para prepará-la

// context: o navegador. page: uma aba que não aparece. copied(texto): o navegador pôs um texto na área de transferência.
async function openClipboard({ context, page, copied }) {
  let written = null; // o texto que saiu daqui, e que por isso não é uma cópia feita no site
  await page.route('**/*', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>One Door</title>' }));
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: HOME });
  await page.exposeFunction('changed', async () => {
    // O Windows separa as linhas com dois caracteres, também no texto que saiu daqui com um só.
    const text = (await page.evaluate(() => navigator.clipboard.readText()).catch(() => '')).replace(/\r\n?/g, '\n');
    const mine = written;
    written = null;
    if (text && text !== mine && text.length <= LIMIT) copied(text);
  });
  await page.goto(HOME);
  await page.evaluate(() => navigator.clipboard.addEventListener('clipboardchange', () => globalThis.changed()));

  return {
    // Põe um texto na área de transferência. Devolve se ela ficou com ele.
    write(text) {
      written = text;
      return page.evaluate((value) => navigator.clipboard.writeText(value).then(() => true), text);
    },
  };
}

module.exports = { openClipboard, HOST, PATIENCE };
