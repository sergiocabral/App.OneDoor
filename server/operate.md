# operate.js: ler e agir sem ver a tela

Quem usa a One Door pela página enxerga a imagem do sistema. Uma IA não enxerga: ela recebe a página como texto, com uma referência curta em cada botão, campo e link, e age dizendo a referência. `operate.js` faz essa leitura e essas ações. Também cuida dos arquivos que o site baixa e dos que ele pede.

O arquivo roda dentro do [processo da abertura](./driver.md), que lhe empresta a aba em uso, a lista de abas, os avisos do site abertos e a função que manda eventos. O [servidor](./main.md) entrega os comandos pela rota `act`, e o [comando](../onedoor.md) é quem costuma pedir. Nada do que é digitado fica registrado.

## A leitura (`snapshot`)

A leitura vem do Playwright (`ariaSnapshot` no modo para IA). É uma árvore de texto, com um elemento por linha e a margem mostrando quem está dentro de quem:

```text
- heading "Alunos" [level=1] [ref=e2]
- textbox "Nome do aluno" [ref=e5]
- combobox "Turma" [ref=e7]
- checkbox "Bolsista" [ref=e9]
- button "Salvar" [ref=e12]
- link "Relatório" [ref=e14]:
  - /url: /operar/relatorio
```

Um elemento dentro de um `iframe` tem a referência com o número do quadro na frente, como `f1e3`. Um campo desligado sai com `[disabled]`. Um site que pinta a tela em uma imagem só também sai como texto, com os nomes que ele informa a um leitor de telas, como explica [drawn.md](./drawn.md).

O que está escrito em um campo de senha sai como `(password hidden)`. O resto do que está nos campos aparece.

Muitos sites desenham ícones com letras de uma fonte própria, em uma faixa de códigos sem significado. Eles não saem em `snapshot` nem em `read` (`legible` e `wording`). Um botão que só tem ícone continua na leitura, sem nome e com a referência dele. Uma linha de texto que só tinha ícones some.

A página é sempre lida inteira, e só depois o texto é reduzido. Uma leitura parcial invalidaria as referências do resto da página.

| Argumento | Efeito |
| --- | --- |
| `ref` | Só o galho daquele elemento |
| `depth` | Só os primeiros níveis da árvore, de 1 a 500 |
| `find` | Só as linhas que contêm o texto, sem contar acento e maiúsculas, cada uma com os elementos de que faz parte |
| `max` | Tamanho máximo do texto, de 200 a 2.000.000 caracteres. O padrão é 40.000 |

A resposta traz `snapshot`, `lines` (linhas depois dos filtros), `shown` (linhas que couberam) e `truncated`. O corte é sempre em linha inteira.

Uma aba que mostra um PDF não tem texto para ler. A leitura volta vazia, com `pdf: true`, e o mesmo vale para `read`. O caminho é `press` com `Control+P`, que põe o PDF entre os arquivos da abertura.

As referências continuam valendo de uma leitura para a outra enquanto o elemento existir. Depois de uma ação que muda a página, uma leitura nova é o caminho seguro.

## Comandos

| Comando | Argumentos | Resposta |
| --- | --- | --- |
| `snapshot` | `ref`, `depth`, `find`, `max` | A leitura, como acima |
| `read` | `ref`, `max` | `text`: o texto visível da página, ou de um elemento. Também `length` e `truncated` |
| `click` | `ref`, `button` (`left`, `right`, `middle`), `double`, `modifiers` | |
| `fill` | `ref`, `text`, `enter`, `slowly` | Troca o conteúdo do campo. `enter` aperta Enter depois. `slowly` digita tecla por tecla |
| `select` | `ref`, `values` | `selected`: as opções que ficaram escolhidas, pelo valor |
| `press` | `key`, `ref` | Uma tecla ou um atalho, como `Enter` ou `Control+A`, no elemento ou na página. `Control` vale também em um Mac, onde o atalho é com Command |
| `scroll` | `ref`, `by`, `to` (`top`, `bottom`) | `scroll`: a posição depois de parar |
| `goto` | `url`, ou `action` (`back`, `forward`, `reload`, `home`) | |
| `eval` | `code`, `ref` | `result`: o que o código devolveu |
| `screenshot` | `ref`, `full` | `data`: a imagem em PNG. `truncated` quando a página inteira foi cortada |
| `upload` | `files`, `ref`, `cancel` | `files`: quantos arquivos o site recebeu |
| `tabs` | `select`, `close`, `open` | `tabs`: a lista de abas, com `index`, `title`, `url` e `active` |

Toda resposta, menos a de `tabs`, traz também onde a aba em uso ficou: `url`, `title` e `tabs` (quantas abas existem).

### O que aconteceu durante o comando (`happened`)

Um clique pode abrir um aviso do site, uma aba, um download ou um pedido de arquivo. Quem não vê a tela só fica sabendo se a resposta contar. Por isso cada comando leva junto a lista do que aconteceu enquanto ele rodava:

| Item de `happened` | Significado |
| --- | --- |
| `{ dialog, kind, message }` | O site abriu um aviso (`alert`, `confirm`, `prompt`) |
| `{ tab, url }` | O site abriu outra aba, que passou a ser a aba em uso |
| `{ download, name }` | O site começou a baixar um arquivo, ou mandou imprimir: a impressão vira um PDF na mesma lista |
| `{ file: true }` | O site pediu um arquivo |
| `{ app }` | O site tentou abrir um aplicativo do aparelho, como `whatsapp`. A página ficou onde estava |
| `{ copied }` | O navegador copiou um texto, por um botão **Copiar** do site ou por `press` com `Control+C`. Vêm até 20.000 letras. É como ler um código que a página só entrega assim |
| `{ field }` | Um campo obrigatório em branco, ou preenchido errado, segurou o envio. O texto traz o rótulo do campo e o motivo |

`app`, `field` e a impressão vêm de [native.js](./native.md), e `copied` vem de [clipboard.js](./clipboard.md). A [fila](./queue.md) acrescenta à mesma lista o que aconteceu com o login e os envios que o site recusou, também entre um comando e outro.

Um aviso do site trava a página. O comando que o provocou para ali e responde `interrupted: true`, com o aviso em `dialog`. Enquanto o aviso estiver aberto, todo comando é recusado com `dialog_open`, e a recusa traz o aviso. Quem responde é o comando `dialog` do [processo da abertura](./driver.md).

### Esperar a página que vem

Depois de `click`, `fill`, `select`, `press`, `goto`, `eval` e `upload`, a resposta só sai quando a página assentou:

1. Um quarto de segundo, para a ação surtir efeito.
2. Se a ação começou uma carga na aba, a resposta espera a página nova chegar e montar o documento, até 10 s em cada passo.
3. Se a ação abriu outra aba, a resposta espera o documento dela.

Assim `url` e `title` já são os da página aonde a ação levou. `snapshot`, `read`, `scroll` e `screenshot` não esperam: só olham.

### Rolagem

- Só com `ref`, o elemento é trazido para a parte visível.
- `by` rola aquela quantidade de pontos, para baixo ou, com número negativo, para cima, até 20.000. A roda do mouse age sobre o que está embaixo do ponteiro: com `ref`, o ponteiro vai até o elemento, e a lista em que ele está é que rola. Sem `ref`, o ponteiro vai para o meio da tela.
- `to` leva ao começo ou ao fim: da lista em que o elemento de `ref` está ou, sem `ref`, da página.

O navegador rola aos poucos, e a resposta sai quando a tela para. `scroll` traz `y`, `height` e `view` da página. Quando há uma lista com rolagem própria em volta do elemento, traz também `inner`, com os mesmos três números da lista.

### JavaScript (`eval`)

`code` pode ser uma expressão ou uma função. A função é chamada sem argumento ou, com `ref`, com o elemento. O código tem 20 s para terminar, e o resultado precisa caber em 500.000 caracteres de JSON. `undefined` volta como `null`.

### Imagem (`screenshot`)

Sem argumento, a imagem é a da parte visível. Com `ref`, só o elemento. Com `full`, a página inteira, cortada em 12.000 pontos de altura: acima disso a imagem fica grande demais para alguém abrir, e a resposta avisa com `truncated`.

## Arquivos

### O que o site baixa

Cada download vira um item com número, nome, estado e tamanho, e o processo manda o evento `download` a cada mudança. O PDF de uma [impressão](./native.md) entra na mesma lista, com os mesmos estados:

| Estado | Significado |
| --- | --- |
| `running` | Baixando |
| `done` | Terminou. O arquivo está na pasta `downloads` da abertura |
| `failed` | O site ou a rede interrompeu |
| `too_large` | Passou do teto e foi cancelado |

Enquanto há download em andamento, uma conferência roda a cada segundo. Ela cancela os downloads em andamento quando a pasta passa do teto de arquivos da abertura (`ONEDOOR_FILES_MB`), ou quando sobra menos de 1 GiB no disco. O nome do arquivo é o que o site sugeriu, sem caminho e sem caracteres de controle, com até 150 caracteres. No Windows saem também os sinais que ele não aceita em um nome, e um nome reservado, como `con`, ganha um `_` na frente.

`discard`, com `ids`, apaga arquivos da lista e do disco. Um download em andamento é cancelado, e o pedaço que já chegou sai junto. Devolve em `erased` os números que existiam. Quem o chama é a [fila](./queue.md), pela rota própria: ele não está entre os comandos de `act`.

### O que o site pede

Com alguém ouvindo, o Chromium não abre a janela de arquivos da própria máquina: o pedido chega a este arquivo. Ele fica guardado, o processo manda o evento `asked` e o aviso `file_asked`, e `upload` sem `ref` entrega os arquivos a esse pedido. Se a página mudar de endereço antes, o pedido deixa de valer.

Com `ref`, `upload` resolve sozinho:

- Se a referência é o próprio campo de arquivo, os arquivos vão direto para ele.
- Se é o botão que abre a escolha, o comando clica, espera o pedido por até 6 s e entrega os arquivos a ele. Esse pedido não passa pela página: é atendido ali mesmo.

`cancel` responde ao pedido com uma escolha vazia. É o **Não enviar** da página.

Os arquivos de `files` são caminhos dentro da pasta da abertura. Quem transforma o nome recebido pelo servidor nesse caminho, e recusa qualquer outro, é a [fila](./queue.md).

## Recusas

O erro do Playwright é longo e muda de versão para versão. `failure` o reduz a um código e a uma frase curta.

| Código | Quando |
| --- | --- |
| `bad_ref` | A referência não tem a forma `e12` ou `f1e3` |
| `ref_not_found` | Nenhum elemento tem aquela referência agora. A página mudou: é preciso ler de novo |
| `timeout` | A ação não aconteceu no prazo. A frase diz o que estava no caminho, como `element is not enabled` ou o elemento que cobria o clique |
| `dialog_open` | Há um aviso do site sem resposta. A recusa traz o aviso |
| `load_failed` | A página não carregou. A frase é o código `ERR_…` do Chromium |
| `bad_key` | A tecla não existe |
| `url_invalid`, `unknown_action` | Endereço que não é `http` ou `https`, ou ação fora da lista |
| `option_required`, `code_required`, `file_required` | Faltou a opção, o código ou o arquivo |
| `no_file_request` | O site não está esperando um arquivo, ou o elemento clicado não pediu |
| `no_tab`, `no_page` | A aba pedida não existe, ou não há aba em uso |
| `eval_failed` | O código deu erro na página. A frase é o erro |
| `too_large` | Texto longo demais para `fill` (100.000 caracteres, ou 2.000 com `slowly`), ou resultado grande demais em `eval` |
| `action_failed` | Outro erro, com a primeira linha dele |

## Regras que não são óbvias

- **O que foi digitado não volta em mensagem de erro.** Quando `fill` falha, o erro do Playwright cita o texto que ia ser digitado. `failure` recebe esse texto e joga fora toda linha que o contenha. Uma senha que não coube em um campo desligado não aparece na resposta nem no log.
- **Quem diz que um campo é de senha é o próprio campo** (`conceal`). A leitura do Playwright traz o que está escrito em cada um, sem separar os de senha. A referência leva ao campo, e o tipo dele decide. Comparar só o texto não bastaria: entre a leitura e a comparação, alguém pode ter digitado mais uma letra. O texto só é comparado em um campo que veio sem referência.
- **Em uma tela desenhada, `fill` clica no campo antes de escrever** e espera o site passar a ouvi-lo. Sem isso o texto aparece no campo e se perde. O motivo está em [drawn.md](./drawn.md).
- **Do registro do Playwright, vale a última linha que diz algo.** As linhas de espera e de nova tentativa (`waiting 500ms`, `retrying click action`) são puladas, e o contador na frente (`2 × `) sai.
- **Uma troca de endereço dentro da página não é carga nova.** A espera depois da ação só começa quando a aba faz um pedido de navegação. Um sistema feito em uma página só, que muda o endereço sem carregar nada, não segura a resposta.
- **Um clique que vira download não espera página nenhuma.** O download avisa a espera, e a resposta sai.
- **Depois de uma carga que falha, o Chromium põe a página de erro na tela.** `goto` espera 0,4 s antes de recusar, para o comando seguinte não ser atropelado por ela. Se mesmo assim a página de erro de uma carga anterior interromper a carga nova, `goto` tenta mais uma vez.
- **O pedido de arquivo atendido por referência apaga o pedido pendente da mesma página.** Sem isso a página continuaria oferecendo o envio de um arquivo que já foi entregue.
- **`snapshot` em uma página enorme demora, mas não trava.** Uma tabela de 4.000 linhas, com 36.000 linhas de leitura, leva cerca de 4 s. `find` acha uma linha dela sem trazer o resto.
