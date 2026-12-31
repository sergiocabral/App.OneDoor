'use strict';
// A área de transferência de uma abertura. O navegador sem janela tem uma só dele, separada da que a máquina usa.
// Quem escreve e lê é uma aba escondida, em um endereço que só existe aqui dentro: os sites não ganham essa permissão.

// Um nome terminado em "localhost" é sempre esta máquina: o navegador nem pergunta por ele à rede ou ao proxy.
const HOME = 'http://onedoor.localhost/';
const LIMIT = 262144; // letras de um texto copiado: mais que isso não interessa a quem está vendo

// context: o navegador. page: uma aba que não aparece. copied(texto): o navegador pôs um texto na área de transferência.
async function openClipboard({ context, page, copied }) {
  let written = null; // o texto que saiu daqui, e que por isso não é uma cópia feita no site
  await page.route('**/*', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>One Door</title>' }));
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: HOME });
  await page.exposeFunction('changed', async () => {
    const text = await page.evaluate(() => navigator.clipboard.readText()).catch(() => '');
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

module.exports = { openClipboard };
