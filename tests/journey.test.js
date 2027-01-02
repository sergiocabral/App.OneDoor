'use strict';
// O percurso de uma pessoa pela página, no computador e no celular.
// Um Chromium abre a página da One Door, e a One Door abre os sites de mentira de tests/sites.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { chromium } = require('playwright-core');
const { startServer, startMail, until, sleep } = require('./helpers');
const { startSites, startProxy, ACCOUNT } = require('./sites');

let sites;
let browser;
test.before(async () => {
  sites = await startSites();
  browser = await chromium.launch({ channel: 'chromium', headless: true });
});
test.after(async () => {
  await browser.close();
  await sites.close();
});

const boot = () => startServer({ env: { ONEDOOR_RECHECK_SECONDS: '1', ONEDOOR_SETTLE_SECONDS: '12' } });
const row = (page, name) => page.locator('.row', { hasText: name });
// Cada campo do cadastro, pelo começo do rótulo (o rótulo traz também a explicação).
const field = (page, label) => page.getByRole('textbox', { name: new RegExp('^' + label) });
const veilGone = (page) => page.locator('#veil').waitFor({ state: 'hidden', timeout: 60000 });
// A tela do sistema apareceu e já mostra o site.
async function shown(page) {
  await page.locator('#screen').waitFor();
  await veilGone(page);
}
// Ponto da tela do sistema (1366x768) no lugar em que a página o mostra.
async function spot(page, x, y) {
  // Logo depois de uma faixa surgir ou sumir, um clique ainda vale para a posição de antes: espera a imagem parar.
  await page.evaluate(
    () =>
      new Promise((done) => {
        let last = '';
        let since = 0;
        const look = () => {
          const box = JSON.stringify(document.getElementById('view').getBoundingClientRect());
          if (box !== last) (last = box), (since = performance.now());
          if (performance.now() - since > 350) done();
          else requestAnimationFrame(look);
        };
        look();
      }),
  );
  const box = await page.locator('#view').boundingBox();
  return { x: box.x + (x * box.width) / 1366, y: box.y + (y * box.height) / 768 };
}
const pixel = (page, x, y) =>
  page.evaluate(([px, py]) => [...document.getElementById('view').getContext('2d').getImageData(px, py, 1, 1).data], [x, y]);
async function add(page, name, address, types = '') {
  await page.getByRole('button', { name: 'Adicionar sistema' }).click();
  await field(page, 'Nome').fill(name);
  await field(page, 'Endereço').fill(address);
  if (types) await field(page, 'Tipos').fill(types);
  await page.getByRole('button', { name: 'Adicionar', exact: true }).click();
  await page.getByText(`${name} foi adicionado.`).waitFor();
}
function watchErrors(page) {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  return errors;
}
// Quando um passo falha, o erro diz também o que cada página mostrava.
async function showing(error, ...pages) {
  const texts = await Promise.all(pages.map((page) => page.evaluate(() => document.body.innerText).catch(() => 'closed')));
  return new Error(`${error.message}\nThe page was showing: ${texts.map((text) => JSON.stringify(text.slice(0, 1500))).join(' and ')}`, { cause: error });
}
// Clica no meio de um elemento do site, no lugar em que a página o mostra. Como uma pessoa, espera ele aparecer.
async function press(server, page, selector) {
  const code = `(() => { const box = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return [box.x + box.width / 2, box.y + box.height / 2]; })()`;
  const { id } = (await server.state()).opening;
  const place = async () => {
    const { body } = await server.api('POST', `/api/openings/${id}/act`, { cmd: 'eval', args: { code } });
    assert.ok(body.result, JSON.stringify(body));
    return body.result.result;
  };
  const at = await spot(page, ...(await until(place, 15000, `${selector} on the site`)));
  await page.mouse.click(at.x, at.y);
  await sleep(200);
}
// Nada de "null", "undefined" ou "NaN" escrito na página por descuido do código.
async function tidy(page) {
  const text = await page.evaluate(() => document.body.innerText);
  assert.doesNotMatch(text, /\bnull\b|\bundefined\b|\bNaN\b|\[object /);
}

test('at a computer: register, sign in, keep the login, use the screen, switch and delete', async () => {
  sites.reset();
  const server = await boot();
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'pt-BR' });
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const page = await context.newPage();
  const errors = watchErrors(page);
  try {
    await page.goto(server.url);
    await page.getByText('Nenhum sistema cadastrado').waitFor();
    assert.deepEqual([await page.title(), (await page.locator('.brand').innerText()).trim()], ['One Door', 'One Door']);
    assert.ok(await page.locator('.brand img').evaluate((icon) => icon.complete && icon.naturalWidth > 0), 'the icon is drawn');
    await page.getByRole('button', { name: 'Como usar' }).click();
    await page.getByText('Todos que estão nesta página veem e usam a mesma tela.').waitFor();
    await page.getByRole('button', { name: 'Entendi' }).click();

    // Cadastro: primeiro com erro, depois certo.
    await page.getByRole('button', { name: 'Adicionar sistema' }).click();
    await page.getByRole('button', { name: 'Adicionar', exact: true }).click();
    await page.getByText('Dê um nome ao sistema.').waitFor();
    await field(page, 'Nome').fill('Escola Modelo');
    await field(page, 'Endereço').fill('ftp://errado');
    await page.getByRole('button', { name: 'Adicionar', exact: true }).click();
    await page.getByText('Esse endereço não parece válido.').waitFor();
    await field(page, 'Endereço').fill(sites.url('/senha/'));
    await field(page, 'Tipos').fill('Escola, Gestão');
    await page.getByRole('button', { name: 'Adicionar', exact: true }).click();
    await page.getByText('Escola Modelo foi adicionado.').waitFor();
    await row(page, 'Escola Modelo').getByText('Novo, sem login').waitFor();
    assert.deepEqual(await row(page, 'Escola Modelo').locator('.chip').allTextContents(), ['escola', 'gestao']);
    assert.equal(await row(page, 'Escola Modelo').getByText('Nunca aberto').count(), 1);

    // Abrir: a tela do site aparece na página.
    await row(page, 'Escola Modelo').getByRole('button', { name: 'Abrir' }).click();
    await shown(page);
    await page.locator('#strip').getByText('Entre no sistema do jeito que ele pedir.').waitFor();
    await tidy(page);
    assert.equal(await page.locator('#screen-name').textContent(), 'Escola Modelo');
    await until(async () => {
      const [r, g, b] = await pixel(page, 700, 8);
      return b > r + 60 && b > g + 30; // a faixa azul do topo do site
    }, 10000, 'the picture of the site');
    assert.equal(new URL(page.url()).hash, '#tela');

    // Entrar digitando pela página, com acento.
    await page.keyboard.type('ação@escola.test');
    await page.keyboard.press('Tab');
    await page.keyboard.type('segredo');
    await page.keyboard.press('Enter');
    await until(() => sites.reports.find((r) => r.site === 'senha'), 15000, 'the login to reach the site');
    assert.deepEqual(sites.reports.find((r) => r.site === 'senha'), { site: 'senha', user: 'ação@escola.test', password: 'segredo' });
    await page.locator('#screen-address').getByText(/\/senha\/$/).waitFor();

    // Já entrei: fecha, abre de novo e pergunta.
    await page.getByRole('button', { name: 'Já entrei' }).click();
    await page.locator('#veil').getByText('Testando o login').waitFor();
    await page.locator('#strip').getByText('Fechei e abri de novo. Você continua dentro do sistema?').waitFor({ timeout: 60000 });
    await veilGone(page);
    assert.equal(await page.getByRole('button', { name: 'Já entrei' }).isVisible(), false);
    await page.getByRole('button', { name: 'Estou dentro' }).click();
    await page.locator('#strip').getByText('Pronto. O login ficou guardado.').waitFor();
    assert.equal(await page.getByRole('button', { name: 'Já entrei' }).isVisible(), false);
    await page.getByRole('button', { name: 'Fechar', exact: true }).click();
    await page.locator('#screen').waitFor({ state: 'hidden' });
    await row(page, 'Escola Modelo').getByText('Conectado').waitFor();
    await row(page, 'Escola Modelo').getByText('Aberto pela última vez agora').waitFor();
    assert.equal(new URL(page.url()).hash, '');

    // Segundo sistema: mouse, rolagem, aviso do site, copiar e colar.
    await add(page, 'Eco', sites.url('/eco/'));
    await row(page, 'Eco').getByRole('button', { name: 'Abrir' }).click();
    await shown(page);
    const last = (key) => sites.eco(key).at(-1);
    let at = await spot(page, 350, 200);
    await page.mouse.click(at.x, at.y);
    await page.locator('#veil').getByText('O site pergunta').waitFor();
    await page.locator('#veil').getByText('Continuar?').waitFor();
    await page.locator('#veil').getByRole('button', { name: 'OK' }).click();
    await until(() => last('confirm') === true, 10000, 'the answer to the site question');
    await veilGone(page);
    at = await spot(page, 700, 500);
    await page.mouse.move(at.x, at.y);
    await page.mouse.wheel(0, 500);
    await until(() => last('scrollY') >= 300, 10000, 'the wheel to scroll the site');
    await page.mouse.wheel(0, -3000);
    await until(() => last('scrollY') === 0, 10000, 'the wheel to scroll back');
    at = await spot(page, 520, 198);
    await page.mouse.move(at.x, at.y);
    await until(() => page.evaluate(() => document.getElementById('view').style.cursor === 'pointer'), 5000, 'the hand over a link');
    at = await spot(page, 150, 250);
    await page.mouse.dblclick(at.x, at.y);
    await until(() => sites.eco('double').includes('copiar'), 5000, 'the double click');
    await page.keyboard.press('ControlOrMeta+c');
    await until(async () => /copiar/.test(await page.evaluate(() => navigator.clipboard.readText())), 5000, 'the copied word');
    await page.evaluate(() => navigator.clipboard.writeText('colado daqui'));
    at = await spot(page, 100, 136);
    await page.mouse.click(at.x, at.y);
    await page.keyboard.press('ControlOrMeta+v');
    await until(() => last('value') === 'colado daqui', 10000, 'the pasted text');
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('Água');
    await until(() => last('value') === 'Água', 10000, 'select all and type over');
    await page.keyboard.press('Backspace');
    await until(() => last('value') === 'Águ', 10000, 'backspace');
    // Recortar: o texto vem para a área de transferência daqui e sai do campo, sem um "x" no lugar.
    // O Ctrl é solto logo depois do X, antes de a resposta voltar, como faz quem digita.
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.press('ControlOrMeta+x');
    await until(async () => (await page.evaluate(() => navigator.clipboard.readText())) === 'Águ', 5000, 'the cut text');
    await until(() => last('value') === '', 10000, 'the field emptied by the cut');

    // Um sistema por vez: esperar a vez, sair da fila e trocar.
    await page.getByRole('button', { name: 'Voltar aos sistemas' }).click();
    await page.locator('#now').getByText('Aberto agora: Eco').waitFor();
    await row(page, 'Eco').getByText('Aberto agora').waitFor();
    await row(page, 'Escola Modelo').getByRole('button', { name: 'Abrir' }).click();
    await page.getByText('Eco está aberto agora').waitFor();
    await page.getByRole('button', { name: 'Esperar a vez' }).click();
    await page.locator('#now').getByText('Você está na fila para abrir Escola Modelo').waitFor();
    await page.getByRole('button', { name: 'Sair da fila' }).click();
    await page.locator('#now').getByText('Você está na fila').waitFor({ state: 'hidden' });
    await row(page, 'Escola Modelo').getByRole('button', { name: 'Abrir' }).click();
    await page.getByRole('button', { name: 'Trocar agora' }).click();
    await page.locator('#screen').waitFor();
    await until(async () => (await page.locator('#screen-name').textContent()) === 'Escola Modelo', 30000, 'the other system on the screen');
    await veilGone(page);
    // O login guardado valeu: nada de aviso nem de "Já entrei".
    await page.locator('#screen-address').getByText(/\/senha\/$/).waitFor();
    assert.equal(await page.locator('#strip').isVisible(), false);
    assert.equal(await page.getByRole('button', { name: 'Já entrei' }).isVisible(), false);
    // O botão de voltar do navegador sai da tela sem fechar o sistema.
    await page.goBack();
    await page.locator('#screen').waitFor({ state: 'hidden' });
    await page.locator('#now').getByRole('button', { name: 'Fechar' }).click();
    await page.locator('#now').waitFor({ state: 'hidden' });

    await page.getByRole('button', { name: 'Histórico' }).click();
    await page.locator('table.log').waitFor();
    const lines = await page.locator('table.log tbody tr').allTextContents();
    assert.equal(lines.length, 4);
    assert.match(lines[0], /Escola Modelo.*Pessoa.*Fechado/);
    assert.match(lines[1], /Escola Modelo.*Pessoa.*Saiu da fila/);
    assert.match(lines[2], /Eco.*Pessoa.*Trocado por outro sistema/);
    await page.locator('#dialog').getByRole('button', { name: 'Fechar' }).click();

    // Configurar, esquecer o login e excluir.
    await row(page, 'Eco').getByRole('button', { name: 'Configurar' }).click();
    await field(page, 'Nome').fill('Eco de teste');
    await field(page, 'Tipos').fill('painel');
    await page.getByRole('button', { name: 'Salvar' }).click();
    await page.getByText('Cadastro salvo.').waitFor();
    await row(page, 'Eco de teste').locator('.chip', { hasText: 'painel' }).waitFor();
    assert.equal(await row(page, 'Eco de teste').locator('.chip').count(), 1);
    await row(page, 'Escola Modelo').getByRole('button', { name: 'Configurar' }).click();
    await page.getByRole('button', { name: 'Esquecer login' }).click();
    await page.getByRole('button', { name: 'Confirmar: apagar o login' }).click();
    await page.getByText('O login de Escola Modelo foi apagado.').waitFor();
    await row(page, 'Escola Modelo').getByText('Novo, sem login').waitFor();
    await row(page, 'Eco de teste').getByRole('button', { name: 'Configurar' }).click();
    await page.getByRole('button', { name: 'Excluir sistema' }).click();
    await page.getByRole('button', { name: 'Confirmar: excluir' }).click();
    await page.getByText('Eco de teste foi excluído.').waitFor();
    // A lista muda quando a situação nova chega, um instante depois da resposta do pedido.
    await row(page, 'Eco de teste').waitFor({ state: 'detached' });
    assert.equal(await page.locator('.row').count(), 1);
    await tidy(page);
    assert.deepEqual(errors, []);
  } catch (error) {
    throw await showing(error, page);
  } finally {
    await context.close();
    await server.stop();
  }
});

test('on a phone: tap, scroll with one finger, zoom with two, keyboard and rotation', async () => {
  sites.reset();
  const server = await boot();
  const context = await browser.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, locale: 'pt-BR' });
  const page = await context.newPage();
  const errors = watchErrors(page);
  const cdp = await context.newCDPSession(page);
  const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map((p, id) => ({ x: p.x, y: p.y, id })) });
  async function drag(from, to, { hold = 0, steps = 10 } = {}) {
    await touch('touchStart', [from]);
    if (hold) await sleep(hold);
    for (let i = 1; i <= steps; i++) {
      await touch('touchMove', [{ x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps }]);
      await sleep(16);
    }
    await touch('touchEnd', []);
  }
  try {
    await page.goto(server.url);
    await page.getByText('Nenhum sistema cadastrado').waitFor();
    const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
    assert.equal(await fits(), true, 'the home page fits the phone');
    // No celular os três botões do topo viram ícones, cada um com o nome para quem usa leitor de tela.
    for (const name of ['Histórico', 'Configurações', 'Como usar']) {
      const button = page.getByRole('button', { name, exact: true });
      const box = await button.boundingBox();
      assert.ok(box && box.x >= 0 && box.x + box.width <= 390 && box.width >= 36 && box.height >= 36, `${name}: ${JSON.stringify(box)}`);
      assert.deepEqual([await button.locator('span').isVisible(), await button.locator('svg').isVisible()], [false, true], name);
    }
    await page.getByRole('button', { name: 'Configurações' }).tap();
    await page.getByRole('heading', { name: 'Configurações' }).waitFor();
    assert.equal(await fits(), true, 'the settings fit the phone');
    for (const id of ['s-to', 's-address', 's-host', 's-port', 's-user', 's-password', 's-from']) {
      const box = await page.locator('#' + id).boundingBox();
      assert.ok(box && box.x >= 0 && box.x + box.width <= 390 && box.width >= 80, `field ${id} fits the phone: ${JSON.stringify(box)}`);
    }
    await page.getByRole('button', { name: 'Cancelar' }).tap();
    await page.getByRole('button', { name: 'Adicionar sistema' }).tap();
    await field(page, 'Nome').fill('Eco');
    await field(page, 'Endereço').fill(sites.url('/eco/'));
    await page.getByRole('button', { name: 'Adicionar', exact: true }).tap();
    await page.getByText('Eco foi adicionado.').waitFor();
    assert.equal(await fits(), true, 'the list fits the phone');
    await row(page, 'Eco').getByRole('button', { name: 'Abrir' }).tap();
    await shown(page);
    const last = (key) => sites.eco(key).at(-1);
    const screenBox = await page.locator('#view').boundingBox();
    assert.ok(screenBox.x >= 0 && screenBox.width <= 390 && screenBox.width > 380, JSON.stringify(screenBox));
    await page.getByRole('button', { name: 'Já entrei' }).waitFor();
    for (const id of ['leave', 'close', 'keys', 'signed']) {
      const box = await page.locator('#' + id).boundingBox();
      assert.ok(box && box.x >= 0 && box.x + box.width <= 390, `button ${id} fits the phone: ${JSON.stringify(box)}`);
    }

    // Um toque clica.
    let at = await spot(page, 140, 200);
    await page.touchscreen.tap(at.x, at.y);
    await page.locator('#veil').getByText('Aviso do site').waitFor();
    await page.locator('#veil').getByRole('button', { name: 'OK' }).tap();
    await until(() => sites.eco('alert').length === 1, 10000, 'the tap to press the button of the site');
    await veilGone(page);

    // Um dedo rola a página do site, e a página da One Door fica parada.
    const from = await spot(page, 700, 600);
    await drag(from, { x: from.x, y: from.y - 120 });
    await until(() => last('scrollY') >= 250, 10000, 'the finger to scroll the site');
    assert.equal(await page.evaluate(() => scrollY), 0);
    assert.equal(sites.eco('click').length, 1, 'scrolling is not a click');
    await drag({ x: from.x, y: from.y - 120 }, { x: from.x, y: from.y + 400 }, { steps: 20 });
    await until(() => last('scrollY') === 0, 10000, 'the finger to scroll back');

    // Segurar e arrastar é o arrasto do mouse.
    const downs = sites.eco('down').length;
    const a = await spot(page, 60, 250);
    const b = await spot(page, 400, 250);
    await drag(a, b, { hold: 650 });
    await until(() => sites.eco('up').length > downs, 10000, 'the long press to drag');
    const [downX] = sites.eco('down').at(-1);
    const [upX] = sites.eco('up').at(-1);
    assert.ok(downX < 100 && upX > 350, `dragged from ${downX} to ${upX}`);

    // Dois dedos aproximam só a imagem daqui, e o toque continua caindo no lugar certo.
    const mid = await spot(page, 360, 200);
    await touch('touchStart', [{ x: mid.x - 20, y: mid.y }, { x: mid.x + 20, y: mid.y }]);
    for (let i = 1; i <= 8; i++) {
      await touch('touchMove', [{ x: mid.x - 20 - i * 8, y: mid.y }, { x: mid.x + 20 + i * 8, y: mid.y }]);
      await sleep(16);
    }
    await touch('touchEnd', []);
    const scale = await page.evaluate(() => new DOMMatrix(getComputedStyle(document.getElementById('pane')).transform).a);
    assert.ok(scale > 2, `zoom ${scale}`);
    at = await spot(page, 360, 200);
    await page.touchscreen.tap(at.x, at.y);
    await page.locator('#veil').getByText('O site pergunta').waitFor();
    await page.locator('#veil').getByRole('button', { name: 'Cancelar' }).tap();
    await until(() => last('confirm') === false, 10000, 'the tap under zoom');
    await veilGone(page);

    // Dois dedos se juntando voltam ao tamanho normal.
    const stageBox = await page.locator('#stage').boundingBox();
    const center = { x: 195, y: stageBox.y + 150 };
    await touch('touchStart', [{ x: center.x - 150, y: center.y }, { x: center.x + 150, y: center.y }]);
    for (let i = 1; i <= 10; i++) {
      await touch('touchMove', [{ x: center.x - 150 + i * 14, y: center.y }, { x: center.x + 150 - i * 14, y: center.y }]);
      await sleep(16);
    }
    await touch('touchEnd', []);
    assert.equal(await page.evaluate(() => new DOMMatrix(getComputedStyle(document.getElementById('pane')).transform).a), 1);

    // Teclado do celular: texto com acento, apagar e Enter.
    at = await spot(page, 100, 136);
    await page.touchscreen.tap(at.x, at.y);
    assert.equal(await page.evaluate(() => document.activeElement.id), '', 'a tap does not open the keyboard by itself');
    await page.getByRole('button', { name: 'Teclado' }).tap();
    assert.equal(await page.evaluate(() => document.activeElement.id), 'typing');
    await page.getByRole('button', { name: 'Esconder teclado' }).waitFor();
    await page.keyboard.insertText('ação');
    await until(() => last('value') === 'ação', 10000, 'text from the phone keyboard');
    await page.evaluate(() => {
      const field = document.getElementById('typing');
      field.value = '';
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await until(() => last('value') === 'açã', 10000, 'backspace from the phone keyboard');
    await page.keyboard.insertText('\n');
    await until(() => sites.eco('key').includes('Enter'), 10000, 'enter from the phone keyboard');

    // Virar o celular: a tela se ajusta e o toque continua certo.
    await page.setViewportSize({ width: 780, height: 390 });
    await until(async () => {
      const box = await page.locator('#view').boundingBox();
      return box.width <= 780 && box.y + box.height <= 391 && box.height > 200;
    }, 5000, 'the screen to fit after turning the phone');

    // Um botão não fecha o teclado por conta própria: o texto do botão Teclado mudaria e, em certas larguras, os outros
    // trocariam de linha debaixo do dedo. A largura em que isso acontece depende das letras de cada máquina.
    const width = await page.evaluate(() => {
      const [deck, keys, close] = ['.deck', '#keys', '#close'].map((name) => document.querySelector(name));
      const place = (label) => ((keys.textContent = label), close.getBoundingClientRect().top);
      for (let wide = 800; wide > 320; wide -= 5) {
        deck.style.width = `${wide}px`;
        const moves = place('Teclado') !== place('Esconder teclado');
        deck.style.width = '';
        if (moves) return wide;
      }
      return 0;
    });
    assert.ok(width, 'a width at which the buttons change lines');
    await page.setViewportSize({ width, height: 390 });
    await page.getByRole('button', { name: 'Recarregar a página' }).tap();
    assert.equal(await page.evaluate(() => document.activeElement.id), 'typing', 'the keyboard stays open');
    await page.getByRole('button', { name: 'Esconder teclado' }).tap();
    await page.getByRole('button', { name: 'Teclado', exact: true }).waitFor();
    assert.notEqual(await page.evaluate(() => document.activeElement.id), 'typing', 'and hides when the person asks');
    await page.getByRole('button', { name: 'Teclado', exact: true }).tap();
    await page.getByRole('button', { name: 'Esconder teclado' }).waitFor();
    await page.getByRole('button', { name: 'Fechar', exact: true }).tap();
    await page.locator('#screen').waitFor({ state: 'hidden' });
    await row(page, 'Eco').getByText('Novo, sem login').waitFor();
    await tidy(page);
    assert.deepEqual(errors, []);
  } catch (error) {
    throw await showing(error, page);
  } finally {
    await context.close();
    await server.stop();
  }
});

test('two people share the screen and learn when it ends', async () => {
  sites.reset();
  const server = await boot();
  const one = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'pt-BR' });
  const two = await browser.newContext({ viewport: { width: 1024, height: 700 }, locale: 'pt-BR' });
  const first = await one.newPage();
  const second = await two.newPage();
  try {
    await first.goto(server.url);
    await second.goto(server.url);
    await add(first, 'Eco', sites.url('/eco/'));
    await row(second, 'Eco').waitFor(); // o cadastro aparece para todos sem recarregar
    await row(first, 'Eco').getByRole('button', { name: 'Abrir' }).click();
    await shown(first);
    await second.locator('#now').getByText('Aberto agora: Eco').waitFor();
    await second.locator('#now').getByRole('button', { name: 'Ver tela' }).click();
    await shown(second);
    await first.getByRole('button', { name: 'Voltar aos sistemas' }).click();
    await first.locator('#now').getByText('1 tela vendo').waitFor();
    await first.locator('#now').getByRole('button', { name: 'Ver tela' }).click();
    await shown(first);
    // O que um digita o outro vê chegar ao site.
    await second.keyboard.type('da segunda tela');
    await until(() => sites.eco('value').at(-1) === 'da segunda tela', 10000, 'typing from the second person');
    // Fechar com outra tela vendo pede confirmação.
    await first.getByRole('button', { name: 'Fechar', exact: true }).click();
    await first.getByText('Outras telas estão vendo este sistema.').waitFor();
    await first.getByRole('button', { name: 'Fechar para todos' }).click();
    await first.locator('#screen').waitFor({ state: 'hidden' });
    await second.locator('#screen').waitFor({ state: 'hidden' });
    await second.locator('#flash').getByText('Eco foi fechado.').waitFor();
    assert.equal(await first.locator('#flash').isVisible(), false, 'who closed needs no message');

    // Recarregar a página com a tela aberta volta para a tela.
    await row(first, 'Eco').getByRole('button', { name: 'Abrir' }).click();
    await shown(first);
    await first.reload();
    await shown(first);
    // A One Door reinicia: a página avisa e volta sozinha.
    await server.restart();
    await first.locator('#screen').waitFor({ state: 'hidden', timeout: 20000 });
    await first.locator('#offline').waitFor({ state: 'hidden', timeout: 20000 });
    await row(first, 'Eco').getByRole('button', { name: 'Abrir' }).waitFor();
  } catch (error) {
    throw await showing(error, first, second);
  } finally {
    await one.close();
    await two.close();
    await server.stop();
  }
});

test('at a computer: settings with a test message, notes, files of the site and a login an AI found down', async () => {
  sites.reset();
  const mail = await startMail();
  const server = await boot();
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'pt-BR', acceptDownloads: true });
  const page = await context.newPage();
  const errors = watchErrors(page);
  const password = () => page.getByLabel(/^Senha/);
  try {
    await page.goto(server.url);
    await page.getByText('Nenhum sistema cadastrado').waitFor();

    // Configurações: sem servidor, sem ninguém para receber, com um endereço errado, com a senha errada e, por fim, certo.
    await page.getByRole('button', { name: 'Configurações' }).click();
    await page.getByText('Sem servidor informado, nenhum e-mail sai.', { exact: true }).waitFor();
    assert.equal(await field(page, 'Endereço desta página').inputValue(), server.url + '/');
    await page.getByText(`na pasta ${server.data}.`).waitFor();
    await page.getByRole('button', { name: 'Enviar teste' }).click();
    await page.getByText('Ainda não há por onde enviar. Informe o servidor de envio e salve.').waitFor();
    // Quem recebe é opcional: em branco, as configurações são salvas. Só o teste precisa de um endereço.
    await field(page, 'Servidor').fill('127.0.0.1');
    await field(page, 'Porta').fill(String(mail.port));
    await field(page, 'Usuário').fill(mail.user);
    await password().fill('senha-errada');
    await page.getByRole('button', { name: 'Enviar teste' }).click();
    await page.getByText('Para enviar o teste, informe um endereço em Quem recebe os avisos.').waitFor();
    await page.getByRole('button', { name: 'Salvar' }).click();
    await page.getByText('Configurações salvas.').waitFor();
    assert.deepEqual([mail.logins.length, (await server.web('GET', '/api/settings')).body.settings.to], [0, []]);
    await page.getByRole('button', { name: 'Configurações' }).click();
    await field(page, 'Quem recebe os avisos').fill('ana@escola.test, errado');
    await page.getByRole('button', { name: 'Enviar teste' }).click();
    await page.getByText('errado não parece um e-mail.').waitFor();
    await field(page, 'Quem recebe os avisos').fill('ana@escola.test, bia@escola.test');
    await page.getByRole('button', { name: 'Enviar teste' }).click();
    await page.getByText('O servidor recusou o usuário ou a senha.').waitFor();
    await page.getByText('O e-mail sai pelo servidor 127.0.0.1.').waitFor();
    // A senha foi guardada e não volta para o campo.
    assert.deepEqual([await password().inputValue(), await password().getAttribute('placeholder')], ['', 'Guardada. Deixe em branco para manter.']);
    await password().fill(mail.password);
    await page.getByRole('button', { name: 'Enviar teste' }).click();
    await page.getByText('Teste enviado para ana@escola.test, bia@escola.test. Confira a caixa de entrada e a de spam.').waitFor();
    assert.deepEqual([mail.messages.length, mail.messages[0].subject, mail.messages[0].to], [1, 'One Door: teste dos avisos', ['ana@escola.test', 'bia@escola.test']]);
    await tidy(page);
    await page.getByRole('button', { name: 'Salvar' }).click();
    await page.getByText('Configurações salvas.').waitFor();
    await page.getByRole('button', { name: 'Configurações' }).click();
    assert.deepEqual(
      [await field(page, 'Quem recebe os avisos').inputValue(), await field(page, 'Usuário').inputValue(), await password().inputValue()],
      ['ana@escola.test, bia@escola.test', mail.user, ''],
    );
    assert.ok(!(await page.content()).includes(mail.password), 'the saved password never comes back to the page');
    // Trocar o servidor sem informar a senha de novo é recusado, e nada muda: a senha guardada não segue para outro servidor.
    await field(page, 'Servidor').fill('outro.escola.test');
    await page.getByRole('button', { name: 'Enviar teste' }).click();
    await page.getByText('Para trocar o servidor ou o usuário, informe a senha de novo.').waitFor();
    assert.deepEqual([mail.messages.length, (await server.web('GET', '/api/settings')).body.settings.host], [1, '127.0.0.1']);
    await page.getByRole('button', { name: 'Cancelar' }).click();

    // Anotações de um sistema: a pessoa anota, uma IA anota, e qualquer uma sai pelo Remover.
    await add(page, 'Secretaria', sites.url('/arquivos/'));
    const system = await server.system('Secretaria');
    await row(page, 'Secretaria').getByRole('button', { name: 'Configurar' }).click();
    await page.getByRole('heading', { name: 'Anotações' }).waitFor();
    const note = page.getByRole('textbox', { name: 'Nova anotação' });
    await page.getByRole('button', { name: 'Anotar' }).click();
    await page.getByText('Escreva a anotação.').waitFor();
    await note.fill('O relatório fica em Financeiro > Mensal.');
    await page.getByRole('button', { name: 'Anotar' }).click();
    await page.locator('.note', { hasText: 'O relatório fica em Financeiro > Mensal.' }).getByText(/^Anotado por uma pessoa em \d\d\/\d\d\/\d\d$/).waitFor();
    assert.deepEqual([await note.inputValue(), await page.getByText('Escreva a anotação.').isVisible()], ['', false]);
    assert.equal((await server.api('POST', `/api/systems/${system.id}/notes`, { text: 'Exportar demora uns 20 s.' })).status, 200);
    await page.getByRole('button', { name: 'Cancelar' }).click();
    await row(page, 'Secretaria').getByRole('button', { name: 'Configurar' }).click();
    await page.locator('.note', { hasText: 'Exportar demora uns 20 s.' }).getByText(/^Anotado por uma IA em/).waitFor();
    await tidy(page);
    await page.locator('.note', { hasText: 'O relatório fica' }).getByRole('button', { name: 'Remover' }).click();
    await page.locator('.note', { hasText: 'O relatório fica' }).waitFor({ state: 'detached' });
    assert.equal(await page.locator('.note').count(), 1);
    await page.getByRole('button', { name: 'Cancelar' }).click();

    // Arquivos: o que o site baixou vem para o computador de quem está na página.
    await row(page, 'Secretaria').getByRole('button', { name: 'Abrir' }).click();
    await shown(page);
    const files = page.getByRole('button', { name: 'Arquivos' });
    assert.equal(await files.isVisible(), false, 'the button only shows when there is something to do');
    let at = await spot(page, 100, 155);
    await page.mouse.click(at.x, at.y);
    await page.locator('#toast').getByText('Download pronto: planilha.csv. Clique em Arquivos para baixar.').waitFor();
    await files.click();
    await page.locator('.file', { hasText: 'planilha.csv' }).getByText('29 B').waitFor();
    await page.getByText('Para enviar um arquivo, clique na tela no botão do site que pede o arquivo.').waitFor();
    const [download] = await Promise.all([page.waitForEvent('download'), page.locator('.file', { hasText: 'planilha.csv' }).getByRole('link', { name: 'Baixar' }).click()]);
    assert.deepEqual([download.suggestedFilename(), fs.readFileSync(await download.path(), 'utf8')], ['planilha.csv', 'nome;nota\nAluno inventado;10\n']);
    await tidy(page);
    await page.locator('#dialog').getByRole('button', { name: 'Fechar' }).click();

    // O site pede um arquivo: a pessoa escolhe aqui e ele chega ao site.
    at = await spot(page, 100, 220);
    await page.mouse.click(at.x, at.y);
    await page.locator('#toast').getByText('O site pediu um arquivo. Clique em Arquivos para enviar.').waitFor();
    await until(async () => (await page.locator('#files').getAttribute('class')) === '', 5000, 'the button to stand out');
    await files.click();
    await page.getByText('O site está pedindo um arquivo. Escolha e envie.').waitFor();
    await page.getByRole('button', { name: 'Enviar ao site' }).click();
    await page.getByText('Escolha o arquivo.').waitFor();
    await page.getByLabel('Arquivo para o site').setInputFiles({ name: 'comprovante março.txt', mimeType: 'text/plain', buffer: Buffer.from('pago em 05/03') });
    await page.getByRole('button', { name: 'Enviar ao site' }).click();
    await page.locator('#toast').getByText('Arquivo entregue ao site.').waitFor();
    await page.locator('#dialog').waitFor({ state: 'hidden' });
    const opening = (await server.state()).opening.id;
    const inSite = await server.api('POST', `/api/openings/${opening}/act`, {
      cmd: 'eval',
      args: { code: 'async () => { const file = document.querySelector("input[type=file]").files[0]; return [file.name, await file.text()]; }' },
    });
    assert.deepEqual(inSite.body.result.result, ['comprovante março.txt', 'pago em 05/03']);
    // Desistir do pedido. A faixa pode ter surgido desde o primeiro clique, e a posição é outra.
    at = await spot(page, 100, 220);
    await page.mouse.click(at.x, at.y);
    await until(async () => (await page.locator('#files').getAttribute('class')) === '', 5000, 'another request');
    await files.click();
    await page.getByRole('button', { name: 'Não enviar' }).click();
    await page.getByText('Para enviar um arquivo, clique na tela no botão do site que pede o arquivo.').waitFor();
    await page.locator('#dialog').getByRole('button', { name: 'Fechar' }).click();
    assert.equal(await page.locator('#files').getAttribute('class'), 'light');
    await page.getByRole('button', { name: 'Fechar', exact: true }).click();
    await page.locator('#screen').waitFor({ state: 'hidden' });

    // Uma IA encontra o login caído: quem está na página vê o estado, e o aviso sai por e-mail.
    await add(page, 'Escola', sites.url('/senha/'));
    await row(page, 'Escola').getByRole('button', { name: 'Abrir' }).click();
    await shown(page);
    // A primeira leitura guarda a tela de login como exemplo de "fora": é com ela que a queda é reconhecida depois.
    await page.locator('#strip').getByText('Entre no sistema do jeito que ele pedir.').waitFor();
    await page.keyboard.type('ana@escola.test');
    await page.keyboard.press('Tab');
    await page.keyboard.type('segredo');
    await page.keyboard.press('Enter');
    await page.locator('#screen-address').getByText(/\/senha\/$/).waitFor();
    await page.getByRole('button', { name: 'Já entrei' }).click();
    await page.locator('#strip').getByText('Fechei e abri de novo. Você continua dentro do sistema?').waitFor({ timeout: 60000 });
    await page.getByRole('button', { name: 'Estou dentro' }).click();
    await page.locator('#strip').getByText('Pronto. O login ficou guardado.').waitFor();
    await page.getByRole('button', { name: 'Fechar', exact: true }).click();
    await page.locator('#screen').waitFor({ state: 'hidden' });
    await row(page, 'Escola').getByText('Conectado').waitFor();
    sites.forget('senha');
    const school = await server.system('Escola');
    const asked = await server.api('POST', '/api/open', { system: school.id });
    assert.equal(asked.status, 200);
    await until(async () => (await server.api('GET', `/api/openings/${asked.body.opening.id}`)).body.opening.state === 'closed', 60000, 'the opening of the AI to end');
    await row(page, 'Escola').getByText('Precisa de login').waitFor();
    await until(() => mail.messages.length === 2, 10000, 'the notice');
    assert.deepEqual([mail.messages[1].subject, mail.messages[1].to], ['One Door: Escola precisa de login', ['ana@escola.test', 'bia@escola.test']]);
    assert.ok(mail.messages[1].text.includes(`1. Abra ${server.url}/\n2. Clique em Abrir no sistema "Escola".`), mail.messages[1].text);
    await page.getByRole('button', { name: 'Histórico' }).click();
    await page.locator('table.log').waitFor();
    assert.match((await page.locator('table.log tbody tr').allTextContents())[0], /Escola.*IA.*Pediu login/);
    await page.locator('#dialog').getByRole('button', { name: 'Fechar' }).click();
    await page.getByRole('button', { name: 'Como usar' }).click();
    await page.getByText('Arquivos: quando o site baixa ou pede um arquivo, o botão Arquivos aparece na tela do sistema.').waitFor();
    await page.getByText('Sai um aviso por queda.').first().waitFor();
    await page.getByRole('button', { name: 'Entendi' }).click();
    await tidy(page);
    assert.deepEqual(errors, []);
  } catch (error) {
    throw await showing(error, page);
  } finally {
    await context.close();
    await server.stop();
    await mail.close();
  }
});

test('exits to the internet: register one, choose it for a system, see it fail and take it away', async () => {
  sites.reset();
  const server = await boot();
  const proxy = await startProxy(sites.port);
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'pt-BR' });
  const page = await context.newPage();
  const errors = watchErrors(page);
  const press = (name) => page.getByRole('button', { name, exact: true }).click();
  const choice = page.getByRole('combobox', { name: /^Saída para a internet/ });
  const exit = (name) => page.locator('.note', { hasText: name });
  try {
    await page.goto(server.url);
    await page.getByText('Nenhum sistema cadastrado').waitFor();
    // Quem não tem saída cadastrada não vê nada a escolher.
    await press('Adicionar sistema');
    await field(page, 'Tipos').waitFor();
    assert.equal(await choice.count(), 0);
    await press('Cancelar');

    await press('Configurações');
    await page.getByRole('heading', { name: 'Saídas para a internet' }).waitFor();
    await press('Adicionar saída');
    await page.getByText('Dê um nome à saída.').waitFor();
    await field(page, 'Nome').fill('VPN da Escola');
    await field(page, 'Endereço do proxy').fill('127.0.0.1');
    await press('Adicionar saída');
    await page.getByText(/^Esse endereço não parece o de um proxy/).waitFor();
    // Enter adiciona a saída, sem fechar a janela, e a One Door já pergunta se ela responde.
    await field(page, 'Endereço do proxy').fill(proxy.url);
    await field(page, 'Endereço do proxy').press('Enter');
    await page.getByText('VPN da Escola respondeu. Agora, no Configurar de cada sistema, escolha quais saem por ela.').waitFor();
    await exit('VPN da Escola').getByText('Nenhum sistema sai por ela').waitFor();
    assert.deepEqual([await field(page, 'Nome').inputValue(), await field(page, 'Endereço do proxy').inputValue()], ['', '']);
    // O Salvar da janela não perde o que foi digitado e ainda não foi adicionado.
    await field(page, 'Nome').fill('Reserva');
    await field(page, 'Endereço do proxy').fill('socks5://127.0.0.1:9');
    await press('Salvar');
    await page.getByText('Configurações salvas.').waitFor();
    assert.deepEqual((await server.state()).exits.map((e) => [e.name, e.url]), [['Reserva', 'socks5://127.0.0.1:9'], ['VPN da Escola', proxy.url]]);

    await press('Adicionar sistema');
    await field(page, 'Nome').fill('Secretaria');
    await field(page, 'Endereço').fill('http://escola.test/igual/');
    assert.deepEqual(await choice.locator('option').allTextContents(), ['A da máquina da One Door', 'Reserva', 'VPN da Escola']);
    await choice.selectOption('VPN da Escola');
    await press('Adicionar');
    await row(page, 'Secretaria').getByText('Sai por VPN da Escola').waitFor();
    await row(page, 'Secretaria').getByRole('button', { name: 'Abrir' }).click();
    await shown(page);
    assert.ok(proxy.seen.includes('http://escola.test/igual/'), JSON.stringify(proxy.seen));
    await press('Fechar');
    await page.locator('#screen').waitFor({ state: 'hidden' });

    // O nome novo aparece em todo lugar. A saída em uso não sai, e a página diz quem a usa.
    await press('Configurações');
    await exit('VPN da Escola').getByRole('button', { name: 'Alterar' }).click();
    await field(page, 'Nome').fill('VPN nova');
    await press('Salvar saída');
    await page.getByText('VPN nova respondeu e chegou ao endereço de Secretaria.').waitFor();
    await exit('VPN nova').getByText('Usada por Secretaria').waitFor();
    const drop = async (name) => {
      await exit(name).getByRole('button', { name: 'Excluir' }).click();
      await exit(name).getByRole('button', { name: 'Confirmar' }).click();
    };
    await drop('VPN nova');
    await page.getByText('Ainda sai por ela: Secretaria. Troque a saída em Configurar antes de excluir.').waitFor();
    await proxy.close();
    await exit('VPN nova').getByRole('button', { name: 'Testar' }).click();
    await page.getByText(/^VPN nova não respondeu\. Confira se a VPN ou o proxy está ligado/).waitFor();
    await drop('Reserva');
    await page.getByText('Reserva foi excluída.').waitFor();
    await tidy(page);
    await press('Cancelar');

    // Com a saída fora, o sistema não abre, e a página diz o motivo.
    await row(page, 'Secretaria').getByText('Sai por VPN nova').waitFor();
    await row(page, 'Secretaria').getByRole('button', { name: 'Abrir' }).click();
    await page.getByText('Secretaria não abriu: a saída VPN nova não respondeu. Tente de novo em instantes ou escolha outra em Configurar.').waitFor();
    await press('Histórico');
    await page.getByRole('cell', { name: 'A saída para a internet não serviu' }).waitFor();
    await press('Fechar');
    await row(page, 'Secretaria').getByRole('button', { name: 'Configurar' }).click();
    assert.equal(await choice.inputValue(), 'VPN nova');
    await choice.selectOption({ label: 'A da máquina da One Door' });
    await press('Salvar');
    await page.getByText('Cadastro salvo.').waitFor();
    await until(async () => !(await row(page, 'Secretaria').getByText(/^Sai por/).count()), 5000, 'the mark to leave');
    await press('Configurações');
    await drop('VPN nova');
    await page.getByText('VPN nova foi excluída.').waitFor();
    assert.deepEqual([(await server.state()).exits, errors], [[], []]);
  } catch (error) {
    throw await showing(error, page);
  } finally {
    await context.close();
    await server.stop();
    await proxy.close();
  }
});

test('lists, dates, pasted text, prints and links of applications, at a computer and on a phone', async () => {
  sites.reset();
  const server = await boot();
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'pt-BR', acceptDownloads: true });
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const pocket = await browser.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, locale: 'pt-BR' });
  const page = await context.newPage();
  const phone = await pocket.newPage();
  const errors = [watchErrors(page), watchErrors(phone)];
  const last = (key) => sites.janelas(key).at(-1);
  const click = async (x, y) => {
    const at = await spot(page, x, y);
    await page.mouse.click(at.x, at.y);
  };
  const tap = async (x, y) => {
    const at = await spot(phone, x, y);
    await phone.touchscreen.tap(at.x, at.y);
  };
  const says = (text) => page.locator('#toast').getByText(text).waitFor({ timeout: 15000 });
  try {
    await page.goto(server.url);
    await add(page, 'Secretaria', sites.url('/janelas/'));
    await row(page, 'Secretaria').getByRole('button', { name: 'Abrir' }).click();
    await shown(page);

    // Duas linhas coladas em um site de mensagens são uma mensagem só.
    const paste = async (text) => {
      await page.evaluate((value) => navigator.clipboard.writeText(value), text);
      await page.keyboard.press('ControlOrMeta+v');
    };
    await click(900, 100);
    await paste('bom dia\nsegue o recado');
    await until(() => last('colada') === 'bom dia\nsegue o recado', 10000, 'the pasted text');
    await page.keyboard.press('Enter');
    await until(() => sites.janelas('enviada').length, 10000, 'the message');
    assert.deepEqual(sites.janelas('enviada'), ['bom dia\nsegue o recado']);
    // Um texto maior que o limite entra até onde cabe, e a página avisa.
    await click(900, 180);
    // As linhas vêm como o Windows as separa, com dois caracteres, e só um conta.
    await paste('linha\r\n'.repeat(10001));
    await says('O texto é muito grande. Só o começo foi colado.');
    await until(() => (last('texto') || '').length === 60000, 15000, 'the beginning of the long text');
    // O próprio navegador leva dez segundos para imprimir um campo com dez mil linhas, e a impressão vem a seguir.
    const { opening } = await server.state();
    await server.api('POST', `/api/openings/${opening.id}/act`, { cmd: 'eval', args: { code: "document.getElementById('texto').value = ''" } });
    // O botão de copiar do site copia para o computador de quem clicou.
    await click(400, 95);
    await until(async () => (await page.evaluate(() => navigator.clipboard.readText())).replace(/\r/g, '') === 'código 1\nsegunda linha', 10000, 'the text copied by the site');

    // O que o site manda imprimir chega em Arquivos, e o arquivo vem para este computador.
    await click(100, 255);
    await says('Download pronto: Recibo 12-2026.pdf. Clique em Arquivos para baixar.');
    await page.getByRole('button', { name: 'Arquivos' }).click();
    const [download] = await Promise.all([page.waitForEvent('download'), page.locator('.file', { hasText: 'Recibo 12-2026.pdf' }).getByRole('link', { name: 'Baixar' }).click()]);
    assert.deepEqual([download.suggestedFilename(), fs.readFileSync(await download.path()).subarray(0, 5).toString()], ['Recibo 12-2026.pdf', '%PDF-']);
    await tidy(page);
    await page.locator('#dialog').getByRole('button', { name: 'Fechar' }).click();
    // O Ctrl+P daqui imprime o site, e não esta página.
    await page.keyboard.press('ControlOrMeta+p');
    await says('Download pronto: Secretaria.pdf. Clique em Arquivos para baixar.');

    // O motivo de nada acontecer aparece escrito.
    await click(100, 495);
    await says('O site tentou abrir o WhatsApp do aparelho. Aqui só funciona o que abre no navegador.');
    await click(100, 535);
    await says('O site tentou abrir um aplicativo do aparelho. Aqui só funciona o que abre no navegador.');
    await click(100, 615);
    await says('Nome do aluno: Preencha este campo.');

    // No celular: um toque abre a lista e outro escolhe. A data entra pelo teclado do aparelho.
    await phone.goto(server.url);
    await phone.locator('#now').getByRole('button', { name: 'Ver tela' }).tap();
    await shown(phone);
    await tap(100, 95);
    await sleep(700);
    await tap(100, 170);
    await until(() => last('cidade') === 'Cidade 3', 10000, 'the option tapped on the phone');
    await tap(60, 175);
    await phone.getByRole('button', { name: 'Teclado' }).tap();
    for (const digit of '05122026') await phone.keyboard.insertText(digit);
    await until(() => last('data') === '2026-12-05', 10000, 'the date typed on the phone');
    // O teclado do celular cola escrevendo no campo, sem o aviso de colagem.
    await tap(900, 100);
    await phone.keyboard.insertText('boa tarde\naté amanhã');
    await until(() => last('colada') === 'boa tarde\naté amanhã', 10000, 'the text pasted by the keyboard of the phone');
    assert.equal(sites.janelas('enviada').length, 1, 'nothing was sent');
    await tidy(phone);
    // Enquanto a One Door testa o login não há onde digitar: o teclado sai da frente.
    await phone.getByRole('button', { name: 'Já entrei', exact: true }).tap();
    await phone.getByText('Testando o login', { exact: true }).waitFor();
    assert.notEqual(await phone.evaluate(() => document.activeElement.id), 'typing', 'the keyboard leaves during a wait');
    assert.deepEqual(errors, [[], []]);
  } catch (error) {
    throw await showing(error, page, phone);
  } finally {
    await context.close();
    await pocket.close();
    await server.stop();
  }
});

test('a click on its way when a notice pushes the screen lands where the person aimed', async () => {
  sites.reset();
  const server = await boot();
  const desk = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'pt-BR' });
  const pocket = await browser.newContext({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, locale: 'pt-BR' });
  const people = [
    { page: await desk.newPage(), type: 'mouse', slack: 1 },
    { page: await pocket.newPage(), type: 'touch', slack: 4 },
  ];
  const errors = people.map(({ page }) => watchErrors(page));
  // Aperta no instante em que a faixa muda, sem depender da velocidade da máquina.
  const onTheWay = (page, at, type) =>
    page.evaluate(
      ([x, y, pointerType]) =>
        new Promise((done) => {
          const view = document.getElementById('view');
          const send = (kind) =>
            view.dispatchEvent(new PointerEvent(kind, { pointerId: 1, pointerType, clientX: x, clientY: y, button: 0, bubbles: true, cancelable: true }));
          const watch = new MutationObserver(() => {
            watch.disconnect();
            // A mão ainda se mexia ao apertar, e o botão fica apertado por um instante.
            if (pointerType === 'mouse') send('pointermove');
            send('pointerdown');
            setTimeout(() => done(send('pointerup')), 100);
          });
          watch.observe(document.getElementById('strip'), { attributes: true, attributeFilter: ['hidden'] });
        }),
      [at.x, at.y, type],
    );
  // Os dois miram, a faixa muda e os dois apertam. Depois, com a imagem parada, apertam de novo no mesmo ponto do site.
  async function aim(points, change) {
    const before = await Promise.all(people.map(({ page }, i) => spot(page, ...points[i])));
    const from = sites.eco('down').length;
    const links = () => sites.eco('click').filter((what) => what === 'link').length;
    const clicked = links();
    const presses = people.map(({ page, type }, i) => onTheWay(page, before[i], type));
    await change();
    await Promise.all(presses);
    await until(() => sites.eco('down').length === from + 2, 10000, 'the clicks on their way');
    const after = await Promise.all(people.map(({ page }, i) => spot(page, ...points[i])));
    after.forEach((at, i) => assert.ok(Math.abs(at.y - before[i].y) > 15, `the image moved: ${before[i].y} to ${at.y}`));
    await people[0].page.mouse.click(after[0].x, after[0].y);
    await until(() => sites.eco('down').length === from + 3, 10000, 'the click of the mouse');
    await people[1].page.touchscreen.tap(after[1].x, after[1].y);
    await until(() => sites.eco('down').length === from + 4, 10000, 'the tap');
    const fell = sites.eco('down').slice(from);
    points.forEach(([x, y], i) => {
      const near = fell.filter((at) => Math.abs(at[0] - x) <= people[i].slack && Math.abs(at[1] - y) <= people[i].slack);
      assert.equal(near.length, 2, `${people[i].type} at ${x},${y}: ${JSON.stringify(fell)}`);
    });
    // O mouse mira um link: um arrasto no meio faria o site perder o clique.
    await until(() => links() === clicked + 2, 10000, 'the link to get both clicks of the mouse');
  }
  try {
    for (const { page } of people) await page.goto(server.url);
    const [{ page }, { page: phone }] = people;
    await add(page, 'Eco', sites.url('/eco/'));
    await row(page, 'Eco').getByRole('button', { name: 'Abrir' }).click();
    await shown(page);
    await row(phone, 'Eco').getByRole('button', { name: 'Ver tela' }).tap();
    await shown(phone);
    await page.locator('#strip').getByText('Entre no sistema do jeito que ele pedir.').waitFor();
    const { id } = (await server.state()).opening;
    // A confirmação do login some sozinha depois de alguns segundos, com a pessoa já trabalhando.
    assert.equal((await server.web('POST', `/api/openings/${id}/confirm`, { inside: true })).status, 200);
    await page.locator('#strip').getByText('Pronto.').waitFor();
    await aim([[580, 200], [700, 300]], () => page.locator('#strip').waitFor({ state: 'hidden', timeout: 20000 }));
    // E um aviso surge no meio do uso.
    await aim([[580, 200], [700, 600]], () => server.api('POST', `/api/openings/${id}/down`, {}));
    assert.deepEqual(errors, [[], []]);
  } catch (error) {
    throw await showing(error, ...people.map((person) => person.page));
  } finally {
    await desk.close();
    await pocket.close();
    await server.stop();
  }
});

test('the page offers to save the user and the password, signs in alone and helps to change a refused one', async () => {
  sites.reset();
  const server = await boot();
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'pt-BR' });
  const page = await context.newPage();
  const errors = watchErrors(page);
  const strip = page.locator('#strip');
  const window = page.locator('#dialog');
  const input = (label) => window.getByRole('textbox', { name: label });
  const button = (where, name) => where.getByRole('button', { name, exact: true });
  const click = (selector) => press(server, page, selector);
  const enter = async (user, password) => {
    await click('input[type=text], input[type=email]');
    await page.keyboard.type(user);
    await click('input[type=password]');
    await page.keyboard.type(password);
    await click('button');
  };
  const leave = async () => {
    await button(page, 'Fechar').click();
    await page.locator('#screen').waitFor({ state: 'hidden' });
  };
  try {
    await page.goto(server.url);
    await add(page, 'Clínica', sites.url('/clinica/'));
    // Antes do primeiro login, Configurar explica como a One Door aprende.
    await button(row(page, 'Clínica'), 'Configurar').click();
    await window.getByText('Para aprender, ela precisa ver um login').waitFor();
    await button(window, 'Cancelar').click();

    await button(row(page, 'Clínica'), 'Abrir').click();
    await shown(page);
    await enter(ACCOUNT.user, ACCOUNT.password);
    await sleep(1500);
    await button(page, 'Já entrei').click();
    await strip.getByText('Você continua dentro do sistema?').waitFor({ timeout: 60000 });
    await veilGone(page);
    assert.deepEqual(await strip.getByRole('button').allTextContents(), ['Estou dentro', 'Pediu login', 'Este site pede login toda vez']);
    await button(strip, 'Estou dentro').click();
    await strip.getByText('Pronto. O login ficou guardado. Se ele vencer, a One Door pode entrar sozinha.').waitFor();
    await sleep(9000);
    assert.equal(await strip.isVisible(), true, 'the offer stays until somebody answers');
    await button(strip, 'Agora não').click();
    await strip.waitFor({ state: 'hidden' });
    await leave();
    assert.equal(await row(page, 'Clínica').locator('.chip').count(), 0);

    // Quem recusou pode guardar depois, em Configurar, com os nomes que o site dá aos campos.
    await button(row(page, 'Clínica'), 'Configurar').click();
    await button(window, 'Guardar usuário e senha').click();
    await window.getByRole('heading', { name: 'Guardar usuário e senha' }).waitFor();
    await input('Usuário').fill(ACCOUNT.user);
    await button(window, 'Guardar').click();
    await window.getByText('Informe a senha.').waitFor();
    await window.getByLabel('Senha', { exact: true }).fill(ACCOUNT.password);
    assert.equal(await window.getByLabel('Senha', { exact: true }).getAttribute('type'), 'password');
    await window.getByRole('checkbox', { name: 'Mostrar a senha enquanto digito' }).check();
    assert.equal(await input('Senha').getAttribute('type'), 'text');
    await tidy(page);
    await button(window, 'Guardar').click();
    await page.getByText('Pronto. Quando Clínica pedir login, a One Door entra sozinha.').waitFor();
    await row(page, 'Clínica').locator('.chip', { hasText: 'Entra sozinha' }).waitFor();
    assert.equal(await row(page, 'Clínica').locator('.chip').count(), 1);

    // O site esqueceu a sessão: ninguém digita nada.
    sites.forget('clinica');
    sites.reports.length = 0;
    await button(row(page, 'Clínica'), 'Abrir').click();
    await page.locator('#veil').getByText('A One Door está entrando com o usuário e a senha guardados.').waitFor({ timeout: 30000 });
    await strip.getByText('Entrei com o usuário e a senha guardados.').waitFor({ timeout: 30000 });
    await veilGone(page);
    assert.equal(await button(page, 'Já entrei').isVisible(), false);
    assert.deepEqual(sites.reports, [{ site: 'clinica', user: ACCOUNT.user, password: ACCOUNT.password }]);
    await leave();

    // A senha mudou no site. A página conta o que ele disse e deixa trocar ali mesmo, sem entrar à mão.
    sites.account.password = 'outra';
    sites.forget('clinica');
    await button(row(page, 'Clínica'), 'Abrir').click();
    await page.locator('#toast').getByText('O site disse: Usuário ou senha inválidos').waitFor({ timeout: 30000 });
    await strip.getByText('O site não aceitou o usuário e a senha guardados.').waitFor({ timeout: 30000 });
    assert.equal(await button(strip, 'Usar a senha guardada').count(), 0, 'the same password would be refused again');
    await button(strip, 'Trocar a senha guardada').click();
    await window.getByRole('heading', { name: 'Trocar o usuário e a senha' }).waitFor();
    assert.equal(await input('Usuário').getAttribute('placeholder'), 'Guardado. Deixe em branco para manter.');
    assert.equal(await input('Usuário').inputValue(), '');
    await window.getByLabel('Senha', { exact: true }).fill('outra');
    await button(window, 'Guardar').click();
    await strip.getByText('Entrei com o usuário e a senha guardados.').waitFor({ timeout: 30000 });
    assert.deepEqual(sites.reports.at(-1), { site: 'clinica', user: ACCOUNT.user, password: 'outra' });
    await leave();

    // Recusada de novo e deixada para depois: a lista mostra, e a abertura seguinte não tenta.
    sites.account.password = 'terceira';
    sites.forget('clinica');
    await button(row(page, 'Clínica'), 'Abrir').click();
    await strip.getByText('O site não aceitou o usuário e a senha guardados.').waitFor({ timeout: 60000 });
    await leave();
    await row(page, 'Clínica').locator('.chip', { hasText: 'Senha recusada' }).waitFor();
    const sent = sites.reports.length;
    await button(row(page, 'Clínica'), 'Abrir').click();
    await strip.getByText('não estou entrando sozinha aqui desde a última vez que a entrada falhou').waitFor({ timeout: 60000 });
    assert.equal(sites.reports.length, sent);
    await tidy(page);
    // Pedir mais uma tentativa com ela é possível.
    await button(strip, 'Usar a senha guardada').click();
    await strip.getByText('O site não aceitou o usuário e a senha guardados.').waitFor({ timeout: 60000 });
    assert.equal(sites.reports.length, sent + 1);
    await leave();
    await button(row(page, 'Clínica'), 'Configurar').click();
    await window.getByText('parei de tentar. Se a senha mudou, troque aqui.').waitFor();
    await button(window, 'Tentar na próxima abertura').click();
    await page.getByText('Na próxima vez que o site pedir login, a One Door tenta de novo.').waitFor();
    await row(page, 'Clínica').locator('.chip', { hasText: 'Entra sozinha' }).waitFor();
    await button(row(page, 'Clínica'), 'Configurar').click();
    await button(window, 'Apagar a senha').click();
    await button(window, 'Confirmar: apagar').click();
    await page.getByText('O usuário e a senha de Clínica foram apagados.').waitFor();
    await row(page, 'Clínica').locator('.chip').waitFor({ state: 'detached' });

    // Um site que pede login a cada abertura: guardar logo depois do teste já entra.
    await add(page, 'Toda vez', sites.url('/toda-vez/'));
    await button(row(page, 'Toda vez'), 'Abrir').click();
    await shown(page);
    await page.keyboard.type('ana');
    await page.keyboard.press('Tab');
    await page.keyboard.type('segredo');
    await page.keyboard.press('Enter');
    await sleep(1500);
    await button(page, 'Já entrei').click();
    await strip.getByText('O site pediu login de novo depois de reabrir.').waitFor({ timeout: 60000 });
    await veilGone(page);
    await button(strip, 'Este site pede login toda vez').click();
    await strip.getByText('Guarde o usuário e a senha, e a One Door entra sozinha.').waitFor();
    await button(strip, 'Guardar usuário e senha').click();
    await window.locator('input[type=text]').first().fill('ana');
    await window.locator('input[type=password]').fill('segredo');
    await button(window, 'Guardar').click();
    await strip.getByText('Entrei com o usuário e a senha guardados.').waitFor({ timeout: 60000 });
    await leave();
    await row(page, 'Toda vez').locator('.pill', { hasText: 'Entra sozinha' }).waitFor();
    assert.deepEqual(errors, []);
  } catch (error) {
    throw await showing(error, page);
  } finally {
    await context.close();
    await server.stop();
  }
});

test('the page tells why the One Door stopped signing in alone on a system, and what somebody can do about it', async () => {
  sites.reset();
  const server = await boot();
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'pt-BR' });
  const page = await context.newPage();
  const errors = watchErrors(page);
  const strip = page.locator('#strip');
  const veil = page.locator('#veil');
  const window = page.locator('#dialog');
  const button = (where, name) => where.getByRole('button', { name, exact: true });
  const chip = (text) => row(page, 'Clínica').locator('.chip', { hasText: new RegExp(`^${text}$`) });
  const click = (selector) => press(server, page, selector);
  const enter = async () => {
    await click('input[type=text], input[type=email]');
    await page.keyboard.type(ACCOUNT.user);
    await click('input[type=password]');
    await page.keyboard.type(ACCOUNT.password);
    await click('button');
  };
  const leave = async () => {
    await button(page, 'Fechar').click();
    await page.locator('#screen').waitFor({ state: 'hidden' });
  };
  try {
    await page.goto(server.url);
    await add(page, 'Clínica', sites.url('/clinica/'));
    await button(row(page, 'Clínica'), 'Abrir').click();
    await shown(page);
    await enter();
    await sleep(1500);
    await button(page, 'Já entrei').click();
    await strip.getByText('Você continua dentro do sistema?').waitFor({ timeout: 60000 });
    await veilGone(page);
    await button(strip, 'Estou dentro').click();
    await strip.getByText('Se ele vencer, a One Door pode entrar sozinha.').waitFor();
    const { id } = await server.system('Clínica');
    assert.equal((await server.web('POST', `/api/systems/${id}/login`, { values: { f1: ACCOUNT.user, f2: ACCOUNT.password } })).status, 200);
    await leave();
    await chip('Entra sozinha').waitFor();

    // O site faz uma pergunta no meio da entrada, e a pessoa fecha sem terminar: não dá para saber se ele aceitou a senha.
    sites.account.busy = true;
    sites.forget('clinica');
    await button(row(page, 'Clínica'), 'Abrir').click();
    await veil.getByText('Já existe uma sessão aberta. Deseja continuar?').waitFor({ timeout: 60000 });
    await button(veil, 'Cancelar').click();
    await strip.getByText('Usei o usuário e a senha guardados, e o site mostrou outra tela.').waitFor({ timeout: 30000 });
    await leave();
    // A lista diz o contrário de "Entra sozinha", e Configurar conta o que houve e como isso se resolve.
    await chip('Não entra sozinha').waitFor();
    assert.equal(await row(page, 'Clínica').locator('.chip').count(), 1);
    await button(row(page, 'Clínica'), 'Configurar').click();
    await window.getByText('Sem saber se ele aceitou, parei de entrar sozinha. Volto sozinha quando o sistema abrir já dentro, for usado e continuar dentro até fechar.').waitFor();
    assert.deepEqual(await window.locator('.zone', { hasText: 'Entrar sozinha' }).getByRole('button').allTextContents(), ['Apagar a senha', 'Tentar na próxima abertura', 'Trocar a senha']);
    await tidy(page);
    await button(window, 'Cancelar').click();

    // Na abertura seguinte ela não tenta, e diz por quê. A pessoa entra digitando: agora há duas senhas possíveis, e a guardada
    // espera alguém dizer se ainda vale.
    sites.account.busy = false;
    const sent = sites.reports.length;
    await button(row(page, 'Clínica'), 'Abrir').click();
    await strip.getByText('não estou entrando sozinha aqui desde a última vez que a entrada falhou').waitFor({ timeout: 60000 });
    assert.equal(sites.reports.length, sent);
    await enter();
    await strip.getByText('Como alguém digitou a senha pela tela, não sei se a guardada ainda vale. Quer guardar a de agora?').waitFor({ timeout: 30000 });
    assert.deepEqual(await strip.getByRole('button').allTextContents(), ['Trocar a senha guardada', 'Agora não']);
    await leave();
    await chip('Não entra sozinha').waitFor();
    await button(row(page, 'Clínica'), 'Configurar').click();
    await window.getByText('Uma entrada minha ficou em dúvida e, depois disso, alguém digitou a senha pela tela.').waitFor();
    await tidy(page);
    await button(window, 'Tentar na próxima abertura').click();
    await page.getByText('Na próxima vez que o site pedir login, a One Door tenta de novo.').waitFor();
    await chip('Entra sozinha').waitFor();
    assert.deepEqual(errors, []);
  } catch (error) {
    throw await showing(error, page);
  } finally {
    await context.close();
    await server.stop();
  }
});

test('a site that remembers the login: the page offers its button, tells when it fails and when a sign-in taught nothing', async () => {
  sites.reset();
  const remembered = { user: ACCOUNT.user, password: ACCOUNT.password, unit: 'Matriz' };
  sites.account.kept = remembered;
  const server = await boot();
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'pt-BR' });
  const page = await context.newPage();
  const errors = watchErrors(page);
  const strip = page.locator('#strip');
  const window = page.locator('#dialog');
  const button = (where, name) => where.getByRole('button', { name, exact: true });
  const zone = () => window.locator('.zone', { hasText: 'Entrar sozinha' });
  // O que a página do site mostra, lido por ela mesma.
  const site = async (code) => {
    const { body } = await server.api('POST', `/api/openings/${(await server.state()).opening.id}/act`, { cmd: 'eval', args: { code } });
    return body.result ? body.result.result : null;
  };
  // Os campos desta tela não têm nome: o lugar de cada campo e de cada botão vem do próprio site de mentira.
  const tap = async (name) => {
    const at = await spot(page, ...(await until(() => site(`described ? spot(${JSON.stringify(name)}) : null`), 15000, `${name} on the site`)));
    await page.mouse.click(at.x, at.y);
    await sleep(200);
  };
  // "whole" é como o campo fica, quando o site já tinha alguma coisa nele.
  const type = async (name, text, whole = text) => {
    await tap(name);
    await until(() => site(`listening === ${JSON.stringify(name)}`), 10000, 'the site to listen to the field');
    await page.keyboard.type(text);
    await until(() => site(`heard(${JSON.stringify(name)}) === ${JSON.stringify(whole)}`), 10000, 'the whole text in the site');
  };
  const inside = () => until(() => site('screen === INSIDE'), 15000, 'the page after the login');
  const start = async () => {
    await button(row(page, 'Ponto'), 'Abrir').click();
    await shown(page);
  };
  const leave = async () => {
    await button(page, 'Fechar').click();
    await page.locator('#screen').waitFor({ state: 'hidden' });
  };
  try {
    await page.goto(server.url);
    await add(page, 'Ponto', sites.url('/desenho/'));
    await start();
    // Como quem lê o aviso antes de agir: a One Door já olhou a tela que a abertura encontrou.
    await strip.getByText('Entre no sistema do jeito que ele pedir.').waitFor();
    await tap('Entrar');
    await inside();
    await button(page, 'Já entrei').click();
    await strip.getByText('O site pediu login de novo depois de reabrir.').waitFor({ timeout: 60000 });
    await veilGone(page);
    await button(strip, 'Este site pede login toda vez').click();
    // Ninguém digitou nada: o que a One Door viu foi o clique, e é isso que ela oferece repetir.
    await strip.getByText('Neste site bastou o botão de entrar, porque ele lembra o usuário e a senha.').waitFor();
    assert.deepEqual(await strip.getByRole('button').allTextContents(), ['Entrar sozinha', 'Agora não']);
    sites.reports.length = 0;
    await button(strip, 'Entrar sozinha').click();
    await strip.getByText('Entrei pelo botão do site, que lembra o usuário e a senha.').waitFor({ timeout: 60000 });
    assert.deepEqual(sites.reports, [{ site: 'desenho', user: ACCOUNT.user, password: ACCOUNT.password }]);
    await leave();
    await row(page, 'Ponto').locator('.pill', { hasText: 'Entra sozinha' }).waitFor();
    // Em Configurar não há usuário nem senha para trocar: só o clique, que dá para desligar.
    await button(row(page, 'Ponto'), 'Configurar').click();
    await window.getByText('a One Door clica no botão de entrar dele. O usuário e a senha ficam com o site, que lembra os dois.').waitFor();
    assert.deepEqual(await zone().getByRole('button').allTextContents(), ['Parar de entrar sozinha']);
    await tidy(page);
    await button(window, 'Cancelar').click();

    // O site deixou de aceitar o que lembrava. A página diz o que a One Door fez, e a lista mostra que ela parou.
    sites.account.password = 'outra';
    await button(row(page, 'Ponto'), 'Abrir').click();
    await strip.getByText('Cliquei no botão de entrar do site, e ele não aceitou o usuário e a senha que lembrava.').waitFor({ timeout: 60000 });
    assert.deepEqual(await strip.getByRole('button').allTextContents(), []);
    await leave();
    await row(page, 'Ponto').locator('.chip', { hasText: /^Não entra sozinha$/ }).waitFor();
    await button(row(page, 'Ponto'), 'Configurar').click();
    await window.getByText('Cliquei no botão de entrar do site e não entrei, e parei de tentar.').waitFor();
    assert.deepEqual(await zone().getByRole('button').allTextContents(), ['Parar de entrar sozinha', 'Tentar na próxima abertura']);
    await button(window, 'Parar de entrar sozinha').click();
    await button(window, 'Confirmar: parar').click();
    await page.getByText('A One Door não entra mais sozinha em Ponto.').waitFor();
    await row(page, 'Ponto').locator('.chip').waitFor({ state: 'detached' });
    // O clique continua conhecido, e dá para ligar de novo sem abrir o sistema.
    await button(row(page, 'Ponto'), 'Configurar').click();
    await window.getByText('basta o botão de entrar dele, porque o site lembra o usuário e a senha.').waitFor();
    assert.deepEqual(await zone().getByRole('button').allTextContents(), ['Entrar sozinha']);
    await button(window, 'Cancelar').click();

    // O site esqueceu tudo, e a pessoa entra digitando: agora o que há para guardar são o usuário e a senha.
    sites.reset();
    sites.account.kept = {};
    await start();
    await strip.getByText('Este sistema pediu login de novo.').waitFor({ timeout: 30000 });
    await type('Usuário', ACCOUNT.user);
    await type('Senha', ACCOUNT.password);
    await tap('Entrar');
    await inside();
    await strip.getByText('Este site pede login a cada abertura, e a One Door pode entrar sozinha.').waitFor({ timeout: 30000 });
    assert.deepEqual(await strip.getByRole('button').allTextContents(), ['Guardar usuário e senha', 'Agora não']);
    const { id } = await server.system('Ponto');
    assert.equal((await server.web('POST', `/api/systems/${id}/login`, { values: { f1: ACCOUNT.user, f2: ACCOUNT.password } })).status, 200);
    await leave();

    // A tela mudou: o campo da senha agora mostra o que se digita, e a senha guardada não entra nele. A pessoa corrige outro
    // campo e entra pelo botão. Do que foi digitado nada fica, e por isso não há como repetir: a página diz isso, em vez de
    // deixar a próxima abertura pedir login sem explicação.
    sites.account.kept = remembered;
    sites.account.bare = true;
    sites.reports.length = 0;
    await start();
    await strip.getByText('A tela de entrada deste site mudou, e não consegui entrar sozinha.').waitFor({ timeout: 60000 });
    assert.deepEqual(sites.reports, []);
    await type('Unidade', ' Filial', 'Matriz Filial');
    await tap('Entrar');
    await inside();
    await strip.getByText('Você está dentro, mas não vi como entrou, e o usuário e a senha guardados continuam sem servir para a tela deste site.').waitFor({ timeout: 30000 });
    await tidy(page);
    await leave();
    assert.deepEqual(errors, []);
    assert.ok(!server.logs().includes('Sénha 1'));
  } catch (error) {
    throw await showing(error, page);
  } finally {
    await context.close();
    await server.stop();
  }
});

test('closing before the login is confirmed asks first, files are deleted on request and at the end, and a fall offers the saved password', async () => {
  sites.reset();
  const server = await boot();
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'pt-BR', acceptDownloads: true });
  const page = await context.newPage();
  const errors = watchErrors(page);
  const window = page.locator('#dialog');
  const strip = page.locator('#strip');
  const button = (where, name) => where.getByRole('button', { name, exact: true });
  const shut = () => button(page, 'Fechar').click();
  const gone = () => page.locator('#screen').waitFor({ state: 'hidden' });
  const click = (selector) => press(server, page, selector);
  const start = async (name) => {
    await button(row(page, name), 'Abrir').click();
    await shown(page);
  };
  try {
    await page.goto(server.url);
    await add(page, 'Conversas', sites.url('/carrega/'));
    // Na tela de login não há nada a perder: fecha sem perguntar e sem falar de arquivos.
    await start('Conversas');
    await strip.getByText('Entre no sistema do jeito que ele pedir.').waitFor();
    await shut();
    await gone();
    assert.equal(await page.locator('#flash').isVisible(), false);

    // Com o login pela metade, a página pergunta. Continuar deixa tudo como estava.
    await start('Conversas');
    await strip.getByText('Entre no sistema do jeito que ele pedir.').waitFor();
    await click('#ler');
    await shut();
    await window.getByRole('heading', { name: 'O login de Conversas ainda não foi confirmado' }).waitFor();
    await window.getByText('espere o site terminar de carregar e clique em Já entrei').waitFor();
    await tidy(page);
    await button(window, 'Continuar aqui').click();
    await window.waitFor({ state: 'hidden' });
    assert.equal((await server.state()).opening.state, 'open');
    // Já entrei, ali mesmo, espera o site acabar e faz o teste de sempre.
    await shut();
    await button(window, 'Já entrei').click();
    await page.locator('#veil').getByText('Espero o site terminar de carregar, fecho e abro de novo').waitFor();
    await strip.getByText('Você continua dentro do sistema?').waitFor({ timeout: 60000 });
    await veilGone(page);
    await shut();
    await button(window, 'Já entrei').click();
    await strip.getByText('Pronto. O login ficou guardado.').waitFor();
    await shut();
    await gone();
    await row(page, 'Conversas').getByText('Conectado').waitFor();
    // Fechar assim mesmo é uma escolha da pessoa.
    await add(page, 'Outra conversa', sites.url('/carrega/'));
    await start('Outra conversa');
    await strip.getByText('Entre no sistema do jeito que ele pedir.').waitFor();
    await click('#ler');
    await shut();
    await button(window, 'Fechar assim mesmo').click();
    await gone();

    // Arquivos: excluir pede um segundo clique, e a lista só muda quando o arquivo sai do disco.
    await add(page, 'Secretaria', sites.url('/arquivos/'));
    await start('Secretaria');
    const sheet = (at) => window.locator('.file').nth(at);
    const download = async (count) => {
      await click('a');
      await until(async () => (await server.state()).opening.downloads.filter((d) => d.state === 'done').length === count, 10000, `${count} files`);
    };
    await download(1);
    await download(2);
    await button(page, 'Arquivos').click();
    await window.getByText('Os arquivos são apagados quando o sistema fecha.').waitFor();
    assert.equal(await window.locator('.file').count(), 2);
    await sheet(0).getByRole('button', { name: 'Excluir' }).click();
    // Uma situação nova chega no meio, e o segundo clique continua valendo.
    await server.api('POST', `/api/openings/${(await server.state()).opening.id}/more-time`, {});
    await sleep(400);
    await sheet(0).getByRole('button', { name: 'Confirmar' }).click();
    await until(async () => (await window.locator('.file').count()) === 1, 5000, 'one file less');
    assert.deepEqual((await server.state()).opening.downloads.map((d) => d.id), [1]);
    assert.equal(await button(window, 'Excluir todos').count(), 0, 'one file has its own button');
    await button(window, 'Fechar').click();
    await download(2);
    await button(page, 'Arquivos').click();
    await button(window, 'Excluir todos').click();
    await tidy(page);
    await button(window, 'Confirmar: excluir todos').click();
    await window.getByText('Nenhum arquivo baixado.').waitFor();
    await button(window, 'Fechar').click();
    assert.equal(await button(page, 'Arquivos').isVisible(), false);
    // O que restar é apagado no fim, e a página confirma.
    await download(1);
    await shut();
    await gone();
    await page.locator('#flash').getByText('Secretaria foi fechado. O arquivo desta abertura foi apagado.').waitFor();
    assert.deepEqual(fs.readdirSync(`${server.data}/tmp`), []);

    // O login cai no meio do uso: a página avisa e oferece a senha guardada, sem digitar nada por conta própria.
    await add(page, 'Consultório', sites.url('/recarrega/'));
    await start('Consultório');
    await strip.getByText('Entre no sistema do jeito que ele pedir.').waitFor();
    await page.keyboard.type(ACCOUNT.user);
    await page.keyboard.press('Tab');
    await page.keyboard.type(ACCOUNT.password);
    await page.keyboard.press('Enter');
    await until(async () => /\/recarrega\/$/.test((await server.state()).opening.url), 10000, 'the first page');
    await button(page, 'Já entrei').click();
    await button(strip, 'Este site pede login toda vez').click({ timeout: 60000 });
    await button(strip, 'Guardar usuário e senha').click();
    await window.locator('input[type=text]').first().fill(ACCOUNT.user);
    await window.locator('input[type=password]').fill(ACCOUNT.password);
    await button(window, 'Guardar').click();
    await strip.getByText('Entrei com o usuário e a senha guardados.').waitFor({ timeout: 60000 });
    const logins = sites.reports.filter((r) => r.site === 'recarrega').length;
    await button(page, 'Recarregar a página').click();
    await strip.getByText('Este sistema pediu login de novo.').waitFor({ timeout: 20000 });
    assert.equal(sites.reports.filter((r) => r.site === 'recarrega').length, logins);
    await button(strip, 'Usar a senha guardada').click();
    await strip.getByText('Entrei com o usuário e a senha guardados.').waitFor({ timeout: 60000 });
    await shut();
    await gone();

    // O site recusa um envio: o aviso aparece sobre a imagem.
    await add(page, 'Atendimento', sites.url('/recusa/'));
    await start('Atendimento');
    await click('#codigo');
    await page.locator('#toast').getByText('O site recusou um pedido desta tela (403). Se continuar, ele pode estar bloqueando o endereço de internet da máquina da One Door.').waitFor();
    await shut();
    await gone();
    assert.deepEqual(errors, []);
  } catch (error) {
    throw await showing(error, page);
  } finally {
    await context.close();
    await server.stop();
  }
});
