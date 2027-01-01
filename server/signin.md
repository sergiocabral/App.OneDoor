# signin.js: entrar sozinha

Quando alguém entra em um site com usuário e senha, `signin.js` observa quais campos e botões foram usados. Com isso, e com os valores que alguém decidir guardar depois em um formulário próprio, a One Door repete a entrada quando o site pedir login. O código não conhece nenhum site.

O arquivo tem três partes. Uma roda dentro da página e conta o que aconteceu. Outra transforma os acontecimentos em passos, sem depender de navegador. A terceira repete os passos, dentro do [processo da abertura](./driver.md). Quem guarda os passos e os valores é [logins.js](./logins.md), e quem decide a hora de entrar é a [fila](./queue.md).

**Nada do que é digitado sai da página.** O observador conta que um campo recebeu texto, nunca qual. Os dois valores guardados vêm só do formulário da página da One Door ou do comando.

## O que o observador conta (`WATCHER`)

Ele entra em cada documento pelo mundo isolado de [native.js](./native.md), antes de o site rodar, e só conta gestos de verdade (`isTrusted`). A exceção é a lista (`select`): um site e o próprio comando `select` trocam a opção por programa, e o que vale é a opção que ficou.

| Acontecimento | Quando |
| --- | --- |
| `type` | A primeira letra em um campo, depois de cada clique ou Enter |
| `click` | Um clique em botão, link ou no que o site usa como botão |
| `enter` | Enter em um campo |
| `pick` | Uma opção escolhida em uma lista ou uma caixa marcada |

Cada um leva a descrição do elemento (tipo, `id`, `name`, `autocomplete`, rótulo, texto), o endereço do quadro, os campos à vista e quais deles já tinham algo escrito. A descrição é a mesma que uma pessoa usaria para reconhecer o campo. Um endereço de e-mail que apareça em um rótulo sai dele. O texto de uma tecla de teclado desenhado pelo site também não vai, porque diria a senha.

O rótulo procura, em ordem: `aria-label`, `aria-labelledby`, `label`, `placeholder`, `title` e o texto ao lado do campo, comum em formulários antigos feitos com tabela. Se o vizinho não tem texto, vale o `aria-label` dele.

`recorded` entrega à fila o que foi visto desde a pergunta anterior: a resposta de `tidy`, descrita abaixo, e `screen`, a leitura da tela em que a senha foi pedida, no formato de [session.js](./session.md). Ela é feita na primeira letra, enquanto o site ainda mostra o login. É o melhor exemplo de tela de fora que existe, e não depende de a primeira leitura da abertura ter chegado a tempo.

## Dos acontecimentos aos passos (`tidy`)

`tidy(events)` devolve uma de três respostas:

| Resposta | Significado |
| --- | --- |
| `{ steps }` | Dá para repetir |
| `{ refused }` | Não dá. `code`: o site pede um código ou uma conferência de robô junto com a senha. `keypad`: a senha entrou por um teclado desenhado na tela |
| `null` | Ninguém digitou uma senha para entrar. Vale para QR, código por e-mail e troca de senha |

Um passo é um destes:

| Passo | O que faz |
| --- | --- |
| `fill`, com `key` | Escreve um valor guardado em um campo. `secret` marca a senha |
| `click`, `enter` | Aperta um botão ou o Enter no caminho. Com `reveal`, só se o campo seguinte não estiver à vista |
| `pick` | Escolhe a mesma opção da lista ou deixa a caixa como a pessoa deixou |
| o último, com `last` | Envia. Sem elemento, é o Enter no campo da senha |

O que ele resolve sozinho:

- **Quem errou e tentou de novo.** Vale o último envio com a senha preenchida.
- **Usuário em uma tela e senha em outra,** no mesmo documento ou em documentos diferentes.
- **Cliques até chegar ao login,** como aceitar cookies ou escolher "Área do aluno". Até três, nos dois minutos anteriores.
- **O olho que mostra a senha** não vira passo, e o campo continua sendo de senha depois dele.
- **Uma busca feita no site antes do login** não vira campo.

**O que vem depois da senha fica de fora.** O primeiro gesto em uma tela que não pede senha já é de depois do login. Um código pedido em seguida, ou a escolha de uma unidade em outra tela, continua com a pessoa.

`fieldsOf(steps)` dá os campos do formulário, com os nomes que o site usa. `assemble` junta o que foi informado ao que já estava guardado: em branco, vale o guardado. `covers` diz se os passos novos são só uma parte dos antigos, como quando o site lembra o usuário e pede apenas a senha: os antigos continuam. `carry` passa os valores guardados para passos novos, só com os mesmos campos e no mesmo endereço.

## A tentativa (`enter`)

1. Responde os avisos do site que só têm **OK**. Com uma pergunta aberta, para em `unsure`.
2. Com `home`, volta ao endereço do cadastro se a tela de login não estiver à vista.
3. Espera os pedidos de rede do site terminarem (`steady`). Há sites que mostram a tela de login por alguns segundos enquanto retomam a sessão. Se ela voltar, termina em `entered`, sem digitar nada.
4. Procura cada campo pela descrição (`FINDER`), em quadros do mesmo endereço em que ele foi gravado, e escreve tecla por tecla. Em uma [tela desenhada](./drawn.md), espera antes o site passar a ouvir o campo.
5. Aperta o botão de entrar. Se ele não responde ao mouse, usa o Enter no campo da senha.
6. Espera a resposta e diz como terminou.

| Resultado | Quando |
| --- | --- |
| `entered` | A tela é a de dentro |
| `refused` | O site recebeu a senha e continua pedindo a mesma senha, na mesma tela |
| `changed` | Um campo não foi encontrado, ou o site não fez nenhum pedido depois do envio: a tela de entrada é outra |
| `unsure` | A tela que veio não é nenhuma das conhecidas, o site fez uma pergunta ou o prazo acabou |

`typed` diz se a senha chegou a ser digitada. Prazos: 15 s para um campo aparecer, 30 s pela resposta e 120 s para tudo.

## Regras que não são óbvias

- **Uma tentativa é um envio.** O clique no botão é ensaiado antes, sem apertar. Assim um clique que falhou não vira um segundo envio.
- **A senha só entra no endereço em que foi gravada,** e só em um campo que esconde o texto, se era assim na gravação. O campo de uma [tela desenhada](./drawn.md) pode só esconder depois do clique: se nenhum outro serve, ele é clicado e conferido de novo antes da primeira letra. Se ainda mostra o texto, a tentativa termina em `changed`.
- **O campo precisa ser parecido o bastante.** Cada característica igual soma pontos: `id` e `name` valem 4 (2 se só o número mudou), rótulo e texto 4, os demais 1 ou 2. Abaixo de 4 pontos, não é ele. Em uma tela desenhada que não dá nome aos campos, o lugar do campo entre os outros vale 4. Só para escrever nele: depois do envio, o lugar não prova que a tela de login continua ali.
- **Um campo que pede código nunca recebe a senha,** mesmo quando esconde o texto. `CODE` reconhece os nomes comuns. "Código da escola" não está entre eles.
- **Um `alert` do site é respondido durante a tentativa,** e o texto dele vai para quem está vendo (`site_said`). Muitos sites contam a recusa assim. Um `confirm` ou `prompt` interrompe a tentativa e fica para quem está usando.
- **A senha recusada é apagada do campo.** Ela não fica escrita na tela. Um campo comum, que já é de outra tela, não é tocado.
- **Os gestos da própria tentativa não contam** como gravação.
- **`FINDER` precisa ser uma função de verdade.** O Playwright trata um texto como expressão e não o chama. Por isso ele é montado com `new Function`, com as duas partes dentro.
- **Nenhum texto do Playwright sai daqui.** As mensagens de erro dele repetem o que foi digitado.

## Limites conhecidos

- Passos depois da senha não são repetidos.
- QR, código por e-mail e teclado desenhado não têm o que guardar.
- Uma tela de entrada dentro de um quadro sem endereço próprio (`sandbox`) não é observada.
