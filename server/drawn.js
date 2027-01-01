'use strict';
// Telas desenhadas. Um site feito em Flutter pinta a tela inteira em uma imagem só: não há campo, botão nem texto na página.
// Ele sabe descrever a tela para quem usa um leitor de telas, mas só começa a pedido. Aqui esse pedido é feito, e os campos
// que aparecem são tratados como ele espera. O que se conhece é o Flutter, e não os sites feitos com ele.

// Roda dentro de cada página, no mundo isolado. O Flutter deixa fora da tela um botão que liga a descrição. Depois do clique,
// a página ganha campos e botões transparentes por cima da imagem, e o botão some.
function DESCRIBE() {
  const sheet = new CSSStyleSheet();
  // Um campo com um botão dentro, como o olho da senha, deixa o mouse passar por ele, e a leitura o mostraria sem referência.
  // E o formulário escondido é uma cópia do que foi digitado, para o navegador guardar. Nas versões novas a cópia da senha
  // fica em um campo comum: uma IA a leria.
  sheet.replaceSync(`flt-semantics > input, flt-semantics > textarea { pointer-events: auto !important; }
    flt-text-editing-host form { display: none !important; }`);
  const paneOf = (node) => (node.localName === 'flt-glass-pane' ? node : node.firstElementChild && node.querySelector('flt-glass-pane'));
  let pane = null;
  // No instante em que o botão aparece, antes do primeiro desenho. Mais tarde, o campo que já nasce com o cursor ficaria surdo.
  new MutationObserver((changes) => {
    // Só olha o que entrou na página. Procurar nela inteira, a cada mudança, pesaria em um site grande.
    if (!pane || !pane.isConnected) {
      pane = null;
      for (const { addedNodes } of changes) for (const node of addedNodes) pane = pane || paneOf(node);
    }
    if (!pane) return;
    // Nas versões antigas ele fica dentro do componente, e nas novas, solto na página.
    const button = document.querySelector('flt-semantics-placeholder') || (pane.shadowRoot && pane.shadowRoot.querySelector('flt-semantics-placeholder'));
    if (!button) return;
    if (!document.adoptedStyleSheets.includes(sheet)) document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    button.click();
  }).observe(document, { childList: true, subtree: true });
}

// ---- Campos ----

const MARK = 'onedoor';
const LISTENS = 3000; // espera por um campo que ainda não ouve

const isDrawn = (el) => el.evaluate((field) => field.getAttribute('data-semantics-role') === 'text-field').catch(() => false);

// Clica em um campo. O Flutter só passa a ouvir o campo um quadro depois do clique, e o que for digitado antes aparece nele e
// se perde. Ao assumir o campo, ele refaz os atributos dele: a marca posta aqui some, e é por isso que se espera.
async function reach(el) {
  const deaf = await el
    .evaluate((field, mark) => {
      if (field.getAttribute('data-semantics-role') !== 'text-field' || field.getRootNode().activeElement === field) return false;
      field.setAttribute('autocorrect', mark);
      return true;
    }, MARK)
    .catch(() => false);
  // O nome do campo às vezes flutua por cima dele e recebe o clique, como aconteceria com uma pessoa.
  await el.click({ force: true, timeout: 2000 }).catch(() => {});
  if (!deaf) return;
  await el
    .evaluate(
      (field, [mark, ms]) =>
        new Promise((done) => {
          const until = performance.now() + ms;
          const look = () => (field.getAttribute('autocorrect') !== mark || performance.now() > until ? done() : setTimeout(look, 30));
          look();
        }),
      [MARK, LISTENS],
    )
    .catch(() => {});
}

module.exports = { DESCRIBE, isDrawn, reach };
