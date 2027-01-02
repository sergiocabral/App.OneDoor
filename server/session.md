# session.js: tela de fora e tela de dentro

A One Door não conhece nenhum site. Para saber se um login caiu, ela guarda exemplos de duas telas de cada sistema: a de fora, que pede login, e a de dentro. A cada abertura, compara a tela atual com as guardadas e responde `inside`, `outside` ou `unsure`. Na dúvida, diz que está em dúvida.

Este arquivo não tem estado. O [processo da abertura](./driver.md) usa `collect` e `shape` para ler a tela. A [fila](./queue.md) usa `judge`, `alike` e `remember` para comparar e guardar, e a [tentativa de entrar](./signin.md) usa `within`. As telas ficam no [banco](./store.md), nos campos `outside` e `inside` de cada sistema.

## O que é lido da página (`collect`)

`collect` roda dentro da página, em cada documento, e por isso não usa nada de fora da própria função. Ele recolhe só rótulos de quatro tipos de elemento visível:

| Tipo | De onde vem | Limite |
| --- | --- | --- |
| `field` | Campos de texto, listas e áreas de texto: o tipo do campo e o rótulo (`aria-label`, `placeholder`, `title`, `name` ou `id`) | 40 |
| `button` | Botões, abas e itens de menu: o texto | 80 |
| `link` | Links: o texto | 80 |
| `title` | Títulos `h1` a `h3`: o texto | 30 |

Devolve também se há um campo de senha visível. Elementos dentro de componentes com `shadowRoot` entram. A leitura para em 20.000 elementos.

Um site que pinta a tela em uma imagem só não tem nenhum desses elementos. Quem os faz aparecer é [drawn.js](./drawn.md).

O que a pessoa digitou nunca é lido. O único `value` consultado é o de botões feitos com `input`, onde ele é o texto do botão.

## Como a leitura é guardada (`shape`)

| Campo | Conteúdo |
| --- | --- |
| `where` | O endereço sem a parte que muda: origem e caminho, mais a rota depois de `#/`, sem parâmetros |
| `title` | O título da página, normalizado |
| `password` | Se há campo de senha visível |
| `features` | Até 220 rótulos sem repetição, como `button:entrar` e `field:password senha` |
| `at` | Quando foi lida |

Cada rótulo é normalizado (`label`): sem acento, em minúsculas, com até 60 caracteres, e com todo número trocado por `#`. Números mudam a cada visita: "3 mensagens novas", datas, contadores. Sem isso, a mesma tela pareceria outra no dia seguinte.

A rota depois de `#/` entra em `where` porque muitos sistemas feitos em uma página só navegam por ela.

## Comparar (`judge`)

`alike(a, b)` mede a semelhança entre duas leituras: rótulos em comum divididos pelo total de rótulos das duas, de 0 a 1.

`within(a, b)` mede quanto da primeira está na segunda: a parte dos rótulos de `a` que `b` também tem. Serve para achar uma tela de login dentro de uma página maior, em que `alike` daria pouco.

`judge(agora, telasDeFora, telasDeDentro)` soma pontos para "fora" e para "dentro", comparando a tela atual com cada par de telas guardadas, e fica com o par que mais separa os dois lados.

| Sinal | Pontos |
| --- | --- |
| Dos rótulos que só a tela de fora tem, 60% ou mais estão na tela atual | 2 para fora |
| Idem, entre 35% e 60% | 1 para fora |
| Dos rótulos que só a tela de dentro tem, 50% ou mais estão na tela atual | 2 para dentro |
| Idem, entre 20% e 50% | 1 para dentro |
| As duas telas têm endereços diferentes e a atual está no de fora | 2 para fora |
| Idem, e a atual está no de dentro | 2 para dentro |
| A tela de dentro não tem campo de senha, e a atual tem | 2 para fora |
| Só a tela de fora tem campo de senha, e a atual não tem | 1 para dentro |

Os dois primeiros grupos só contam quando há pelo menos dois rótulos exclusivos daquele lado.

O veredito é `outside` com 2 pontos ou mais para fora e pelo menos 2 de vantagem. É `inside` na situação espelhada. O resto é `unsure`.

Quando só a tela de fora é conhecida, a regra é outra e vale apenas no mesmo endereço: a tela atual é `outside` se for muito parecida com a guardada (semelhança de 0,7 ou mais, com três rótulos ou mais), ou se as duas tiverem campo de senha e forem parecidas (0,4 ou mais). Fora disso, `unsure`. Sem nenhuma tela de fora guardada, a resposta é sempre `unsure`. É o caso do sistema novo, antes do primeiro **Já entrei**, e do sistema em que a pessoa entrou antes de a primeira leitura terminar, que ficou só com o exemplo de dentro. A [fila](./queue.md) explica de onde vem cada exemplo e o que uma IA faz na dúvida.

## Guardar exemplos (`remember`)

Cada lado guarda até três exemplos, o mais novo primeiro. Um exemplo novo substitui o que for quase igual a ele: mesmo endereço e semelhança de 0,85 ou mais. Vários exemplos servem a sistemas que abrem em páginas diferentes conforme o dia.

## Regras que não são óbvias

- **Uma página de dentro diferente continua sendo "dentro".** O menu e os botões do sistema se repetem de página em página, e metade dos rótulos exclusivos da tela de dentro basta.
- **Site igual por dentro e por fora fica em dúvida.** Sem rótulos exclusivos, endereço diferente ou campo de senha, nenhum lado soma pontos. A fila então pergunta à pessoa em vez de adivinhar.
- **O campo de senha vale mesmo em uma tela que não é a guardada.** Há sites que pedem o usuário em uma tela e a senha em outra, e que depois lembram o usuário e abrem direto na segunda.
- **Uma página de dentro com campo de senha fica em dúvida.** Uma lista com o campo que o site põe ali só para o navegador não oferecer a senha guardada soma pontos para os dois lados. Pela tela não dá para saber. Quando isso acontece logo depois de a One Door entrar no meio do uso, quem decide é o endereço que o uso tinha pedido, na [tentativa](./signin.md).
- **Com um aviso do site na frente, a resposta é `unsure`.** A leitura chega marcada com `blocked`, só com o endereço, e ele sozinho não prova nada.
- **O par que mais separa vale.** Um exemplo antigo e ruim não atrapalha um exemplo novo e bom.
- **Mesmo endereço por dentro e por fora não é problema.** A diferença pode estar só nos rótulos, como em um site que troca o QR pela lista de conversas sem mudar de endereço.
