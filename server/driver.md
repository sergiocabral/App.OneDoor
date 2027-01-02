# driver.js: o processo de uma abertura

Cada abertura roda em um processo próprio. Ele abre o Chromium sem janela, com o perfil do sistema, manda os quadros da tela e aplica teclado e mouse. Fala com o servidor só pelo canal entre processos e nunca registra o que foi digitado. Quem o inicia e o encerra é o [machine.js](./machine.md), a pedido da [fila](./queue.md).

Este arquivo serve a quem vê a tela. Outros seis rodam dentro deste mesmo processo: [operate.js](./operate.md) lê a página como texto e age por referência, para quem opera sem ver, [native.js](./native.md) cuida do que o Chromium mostraria fora da página, [clipboard.js](./clipboard.md) cuida de copiar e colar, [signin.js](./signin.md) grava como se entra no site e repete, [drawn.js](./drawn.md) faz um site que pinta a tela em uma imagem só dizer o que há nela, e [refused.js](./refused.md) percebe quando o site recusa um envio.

## Comandos que ele recebe

| Comando | Argumentos | O que faz |
| --- | --- | --- |
| `start` | `id`, `profile`, `cookies`, `url`, `exit`, `tmp`, `cache`, `view`, `filesMb` | Abre o Chromium e começa a carregar o endereço |
| `settle` | `max` | Espera a página parar de mudar e devolve a leitura da tela |
| `steady` | | Devolve a leitura da tela depois que os pedidos de rede do site terminam, por no máximo 8 s |
| `capture` | | Devolve a leitura da tela de agora. Com um aviso do site aberto, recusa com `dialog_open` |
| `recorded` | `before` | Como alguém entrou desde a última pergunta: `login` com `steps`, com `refused` ou `null`. `before` são as telas de login que a fila conhece, cada uma como uma lista de rótulos: é nelas que um clique no botão de entrar vale |
| `signin` | `steps`, `values`, `outside`, `inside`, `home`, `asked` | Uma tentativa de entrar com o que está guardado. `asked` diz desde quando a abertura estava dentro e em que endereço, ou não vem. Devolve `result`, `typed`, a leitura da tela em que parou (`shot`), `back` quando a entrada foi reconhecida pela volta a uma página que o uso tinha pedido e, em dúvida, que tipo de tela veio depois (`after`), sem nada do site |
| `screen` | `on`, `fresh` | Liga ou desliga os quadros. Com `fresh`, manda também uma foto da tela |
| `nav` | `action`: `back`, `forward`, `reload` ou `home` | Navegação. `home` volta ao endereço do cadastro |
| `tab` | `index`, `close` | Passa para uma aba ou a fecha |
| `dialog` | `id`, `accept`, `text` | Responde a um aviso do site. Sem `id`, responde o que estiver aberto, e é assim que o comando das IAs responde. Devolve `answered`, com o tipo do aviso |
| `snapshot`, `read`, `click`, `fill`, `select`, `press`, `scroll`, `goto`, `eval`, `screenshot`, `upload`, `tabs`, `discard` | descritos em [operate.md](./operate.md) | Leitura e ações por referência, e os arquivos |
| `input` | um evento de mouse ou teclado | Não tem resposta |
| `stop` | | Guarda os cookies, fecha tudo e termina o processo. Espera o navegador gravar o que falta: quem decide que demorou demais é o servidor |

Antes de `start`, só `start` e `stop` são aceitos. Um `start` que falha responde com o erro e termina o processo.

## Eventos que ele manda

| Evento | Conteúdo |
| --- | --- |
| `frame` | Um quadro JPEG da aba em uso, com largura e altura |
| `page` | Endereço da aba em uso e a lista de abas: título, endereço e qual está ativa |
| `dialog` | Um aviso do site esperando resposta (`id`, `kind`, `message`, `value`), ou `id: null` quando foi respondido |
| `cursor` | O cursor a mostrar: `pointer` sobre um link, `text` sobre um campo e assim por diante |
| `note` | `load_failed` (com o motivo), `loaded`, `file_asked`, `download_started` (com o nome), `page_crashed`. De [native.js](./native.md): `print_started` (com o nome do PDF), `app_link` (com o começo do endereço) e `field_invalid` (com o motivo). De [signin.js](./signin.md): `site_said`, com o texto de um aviso do site respondido durante a tentativa |
| `download` | Um arquivo que o site baixa: `id`, `name`, `state`, `size` e `path`. Sai a cada mudança de estado |
| `copied` | O texto que o navegador copiou (`text`), por uma tecla ou por um botão do site |
| `asked` | O site pediu um arquivo e espera (`on: true`), ou o pedido foi atendido ou deixou de valer (`on: false`) |
| `moved` | A aba em uso mudou de endereço ou de documento, ou outra aba passou a ser a em uso. É quando o login pode ter caído |
| `refused` | O site recusou um envio: `host` e `status`, como explica [refused.md](./refused.md) |
| `keyed` | Alguém digitou em um campo de senha. Não leva conteúdo nenhum: nem o campo, nem a tecla. Serve à fila para saber que uma senha guardada em dúvida deixou de ser a única apresentada ao site |

## Chromium

- Perfil persistente do sistema, sem janela, com o isolamento de cada site ligado (sandbox) e a página em 1366 x 768. É o navegador inteiro, o mesmo que abre com janela, e não a versão reduzida para automação. Como ele chega à máquina está em [browser.md](./browser.md).
- Idioma `pt-BR` e o fuso horário da máquina. A variável `TZ`, se existir, vale mais.
- O navegador segue o proxy da máquina: o das configurações do sistema ou o das variáveis `http_proxy`, `https_proxy`, `all_proxy`, `no_proxy` e `auto_proxy`.
- Com uma [saída para a internet](./exits.md) (`exit`), ele vai só por ela (`through`). O proxy da máquina deixa de valer, e até um endereço desta máquina é pedido à saída. A única exceção é o endereço da aba escondida, que não sai daqui.
- Uma chamada de voz ou de vídeo procura o caminho mais curto, por fora do proxy, e mostraria ao site o endereço verdadeiro da máquina. Com uma saída, `--webrtc-ip-handling-policy=disable_non_proxied_udp` proíbe, e a chamada pode não funcionar. O Chromium ignora em silêncio uma opção que não conhece, e o nome desta já mudou: um teste conta os pacotes que saem.
- Sem a marca de automação: o site vê um Chrome comum do sistema em que a One Door roda. O nome do navegador é trocado em dois lugares, porque um só não basta: a opção `--user-agent` vale para os processos de fundo do site, e `Emulation.setUserAgentOverride`, em cada aba, completa os detalhes que o site pode pedir (`userAgentData`). A versão é a do navegador de verdade, lida do Playwright.
- As partes que o Chromium desenha na página, como a ordem de uma data e o aviso de campo obrigatório, saem em português. Os recursos que dependem de uma janela do navegador ficam desligados. A lista e os motivos estão em [native.md](./native.md).
- Cache de disco na pasta temporária da abertura (`job.cache`), com limite de 256 MiB. Ele some com ela.
- Antes de abrir, as travas `Singleton*` do perfil são apagadas. Elas sobram de um encerramento forçado, e a fila garante um navegador por perfil.
- Os temporários vão para `job.tmp`. O processo cria a pasta e aponta `TMPDIR`, `TEMP` e `TMP` para ela antes de carregar o Playwright. O servidor apaga a pasta no fim da abertura. O `/tmp` da máquina pode ser memória, e uma sobra ali ocuparia memória até alguém apagar.
- Quando uma página ou o navegador cai, o Chromium grava um registro da queda com um pedaço da memória, onde pode estar o que se via ou se digitava. Ele iria para a pasta da conta e ficaria lá. `BREAKPAD_DUMP_LOCATION` o põe em `crashes`, dentro de `job.tmp`, e ele some com a abertura.

`start` responde assim que o navegador está no ar. A carga do endereço segue sozinha, e quem está vendo a tela acompanha.

## Abas, avisos e arquivos

- Aba nova aberta pelo site passa a ser a aba em uso. Ao fechar a aba em uso, a última da lista assume. Ao fechar a única aba, outra abre no endereço do cadastro, para a tela não ficar vazia.
- Uma aba pode ser só da aplicação, sem aparecer na lista nem na tela (`hiddenPage`). É onde [native.js](./native.md) imprime uma cópia da página e onde [clipboard.js](./clipboard.md) copia e cola. O Chromium põe toda aba nova na frente, e a que fica atrás para de desenhar: por isso a aba em uso volta para a frente em seguida.
- As abas do site são as que já existem quando o navegador abre e as que surgem depois, menos a escondida. Uma máquina lenta leva segundos para preparar a escondida. A abertura espera até 20 s por ela e segue, sem nunca a tomar pela do site.
- `alert`, `confirm` e `prompt` ficam parados até o comando `dialog` responder. O aviso de "sair da página" (`beforeunload`) é aceito sozinho.
- `dialog` sem `id` e sem aviso aberto é recusado com `no_dialog`. Com um `id` que já foi respondido, não faz nada: duas pessoas podem clicar no mesmo aviso.
- O site que pede um arquivo gera `file_asked`, e o pedido fica guardado até alguém entregar o arquivo ou desistir. O site que oferece um download gera `download_started`, e o arquivo vai para a pasta `downloads` dos temporários da abertura. Os dois casos estão em [operate.md](./operate.md).

## Quadros

Os quadros vêm do `screencast` do Playwright na aba em uso, em JPEG com qualidade 72. O Chromium só manda quadro quando a imagem muda. Por isso `screen` com `fresh` tira uma foto e a envia como quadro: é o que serve a quem chega em uma página parada.

Se o servidor atrasar, ficam no máximo dois quadros em envio. O mais novo espera e os intermediários são descartados.

## Mouse e teclado

| Evento | Campos | Efeito |
| --- | --- | --- |
| `m` | `x`, `y` | Move o mouse |
| `d`, `u` | `x`, `y`, `b` (0 esquerdo, 1 meio, 2 direito) | Aperta e solta o botão |
| `w` | `x`, `y`, `dx`, `dy` | Rolagem, com limite de 4.000 por evento em cada eixo |
| `k` | `a` (`down` ou `up`), `key`, `code` | Tecla |
| `x` | `back`, `text` | Apaga `back` caracteres para trás (até 200) e digita `text` (até 20.000 caracteres) |
| `p` | `text` | Cola `text` (até 60.000 caracteres) |
| `release` | | Solta as teclas que ficaram apertadas e o botão do mouse que essa pessoa segurava |

Cada evento traz também `by`, o número da página que o mandou.

- Os eventos são aplicados um por vez, na ordem. Movimentos seguidos viram o último, e rolagens seguidas são somadas, para a tela não ficar atrás da mão. Um evento que falha não segura o próximo.
- As coordenadas são limitadas à área da página.
- O clique duplo e o triplo são contados aqui: a mesma pessoa, o mesmo botão, menos de 500 ms e menos de 6 pontos de distância.
- **Duas pessoas ao mesmo tempo.** Enquanto uma segura o botão, só ela move o ponteiro e rola. Se outra clica, o botão da primeira é solto antes, onde está. Sem isso, o navegador entenderia que a primeira arrastou alguma coisa até ali, e o segundo clique se perderia. Se a conexão de alguém cai com o botão apertado, ele é solto.
- O texto digitado chega pronto em `x`, já com os acentos: quem compõe a letra é o aparelho de quem digita. Um texto de até 60 letras comuns entra no site tecla por tecla. Um campo de data, uma máscara de CPF e uma busca que reage ao teclado não percebem um texto que aparece pronto. O resto entra de uma vez (`insertText`): frase longa, emoji e o que chega com Ctrl, Alt ou Command apertado.
- O texto colado (`p`) vai para a [área de transferência](./clipboard.md) do navegador, e o processo aperta Ctrl+V. Usa o Ctrl que a pessoa ainda segura ou, se ela já soltou, aperta e solta o dele. As quebras de linha com dois caracteres, do Windows, viram as de um.
- Copiar e recortar são só teclas. O navegador copia de verdade, e o texto sai no evento `copied`. Assim Ctrl+A e Ctrl+C em seguida, sem pausa, copiam o que acabou de ser selecionado.
- Em `k`, só valem as teclas com nome da lista (`Enter`, `Tab`, setas, `Control`, `F1` a `F12` e as demais de `NAMED`). Uma tecla de um caractere usa a posição física (`KeyC`, `Digit1`) quando a página a informa, para um atalho como Ctrl+C valer em qualquer teclado.
- **No macOS os atalhos são com Command.** A página manda sempre `Control`, qualquer que seja o aparelho de quem usa, e aqui ele vira `Meta` quando a One Door roda em um Mac.

## Login guardado

Cookies com validade ficam no perfil. Cookies sem validade somem quando o Chromium fecha, e há sites que guardam o login só neles. O processo grava esses cookies em `<sistema>.cookies.json` a cada 60 s e ao parar, e repõe os que faltarem ao abrir. O arquivo é escrito ao lado e renomeado, com modo `0600`.

## Ler a tela (`settle` e `capture`)

`capture` roda `collect` de [session.js](./session.md) na aba em uso, no documento principal e nos `iframe` dele, até 12 documentos. Devolve a leitura no formato de `shape`, mais o motivo da falha de carga, se houver.

`settle` mede a página a cada meio segundo: endereço, estado da carga, número de elementos e tamanho do texto. A página está calma quando, três vezes seguidas, a medida quase não muda em relação à anterior. Então ele lê a tela. Se a leitura tem menos de dois itens, a tela provavelmente é a de "carregando", e ele continua esperando. No limite de `max`, devolve o que houver.

A medida inclui as barras de carregamento à vista (`progress`, `role="progressbar"` e `aria-busy="true"`) e o ponto em que cada uma está. Uma barra cheia não conta. Com uma barra na tela, três medidas iguais não bastam: são doze, cerca de 6 s, e sem pedido de rede em andamento. Passado isso, a barra faz parte da página, como a de espaço usado de uma conta.

Com um aviso do site aberto, a página não responde a nada, nem à medida. `settle` devolve na hora uma leitura vazia, com `blocked`, e quem está usando responde o aviso primeiro.

`steady` serve para um site que mostra a tela de login enquanto retoma a sessão. Ele conta os pedidos em andamento que mudam a tela (documento, programa, `fetch` e `XMLHttpRequest`) e espera 1,5 s sem nenhum.

**Os endereços que o uso pediu.** O processo anota cada endereço de página que o site pediu ou mostrou, em qualquer quadro, com a hora da última vez: os pedidos de navegação e as trocas de endereço sem pedido, como as de um site de uma página só. Guarda só o endereço sem a parte que muda, como o `where` de [session.js](./session.md), em minúsculas, até 300 deles, e só na memória deste processo. Nada vai para o log nem para o banco. Serve à [tentativa de entrar](./signin.md), para saber para onde o site pode voltar depois da senha. A hora de uma leitura da tela (`at`) é a do começo dela, antes de o endereço ser lido: uma troca de endereço no meio da leitura conta como posterior a ela.

## Regras que não são óbvias

- **O Chromium tenta de novo sozinho.** Depois de uma carga que falha, ele recarrega por conta própria em cerca de um segundo, e de novo mais adiante. Por isso `loaded` pode chegar sem ninguém clicar em nada, e a fila refaz a leitura.
- **`load_failed` vale para a carga pedida pelo processo** (o endereço do cadastro e o botão de página inicial). O motivo é o código `ERR_…` do Chromium, `TIMEOUT` ou `FAILED`.
- **Com a carga falha, `settle` não espera a calma inteira.** Uma medida igual basta, e a leitura volta com `failed`.
- **O processo fecha quando fica sem servidor.** Se o canal cai, ele guarda os cookies e termina.
- **Códigos de saída:** 0 ao parar a pedido e 3 se o Chromium fechou sozinho. Qualquer saída fora de hora termina a abertura, e a fila registra `memory` ou `crashed`.
- **O texto de um campo de senha não é copiado.** Quem recusa é o próprio Chromium.
- **A recusa de um comando leva dados junto.** Além do código e da frase, a resposta de erro carrega `extra`. É assim que `dialog_open` chega a quem pediu com o aviso do site dentro.
