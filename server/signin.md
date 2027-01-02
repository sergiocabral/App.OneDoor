# signin.js: entrar sozinha

Quando alguém entra em um site com usuário e senha, `signin.js` observa quais campos e botões foram usados. Com isso, e com os valores que alguém decidir guardar depois em um formulário próprio, a One Door repete a entrada quando o site pedir login. Quando o site já lembra o usuário e a senha e a pessoa só clica no botão de entrar, o que ela repete é esse clique. O código não conhece nenhum site.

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

Dois avisos vão junto, para o caso em que ninguém digita a senha:

| Aviso | O que diz |
| --- | --- |
| `empty` | Há um campo de senha comum à vista, em branco. O campo de uma [tela desenhada](./drawn.md) não conta: ele só mostra o que tem depois de receber o clique |
| `seen` | Os rótulos da tela na hora do clique, como [session.js](./session.md) os lê. Só nos seis primeiros cliques de cada documento em um botão de verdade, porque ler a página inteira a cada clique pesaria. Dos que chegam, ficam os seis últimos |

O rótulo procura, em ordem: `aria-label`, `aria-labelledby`, `label`, `placeholder`, `title` e o texto ao lado do campo, comum em formulários antigos feitos com tabela. Se o vizinho não tem texto, vale o `aria-label` dele.

`recorded` entrega à fila o que foi visto desde a pergunta anterior: a resposta de `tidy`, descrita abaixo, e `screen`, a leitura da tela em que a senha foi pedida, no formato de [session.js](./session.md). Ela é feita na primeira letra, enquanto o site ainda mostra o login. É o melhor exemplo de tela de fora que existe, e não depende de a primeira leitura da abertura ter chegado a tempo. A fila manda junto, em `before`, as telas de login que conhece, cada uma com os rótulos dela: a que a abertura encontrou e as guardadas do sistema.

`noted`, que recebe cada acontecimento, devolve se alguém acabou de digitar em um campo de senha. O processo da abertura avisa a fila (`keyed`): quem guarda uma senha em dúvida precisa saber que outra pode ter entrado.

## Dos acontecimentos aos passos (`tidy`)

`tidy(events, before)` devolve uma de três respostas:

| Resposta | Significado |
| --- | --- |
| `{ steps }` | Dá para repetir |
| `{ refused }` | Não dá. `code`: o site pede um código ou uma conferência de robô junto com a senha. `keypad`: a senha entrou por um teclado desenhado na tela |
| `null` | Não se viu como alguém entrou. Vale para QR, código por e-mail e troca de senha |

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

### Quando o site já lembra o usuário e a senha

Há sites que guardam os dois no navegador de quem marcou "lembrar meus dados" e reabrem com a tela de login já preenchida. A pessoa só clica no botão de entrar, e ninguém digita senha nenhuma. Os passos, nesse caso, são só o clique: as caixas e listas marcadas antes, na mesma tela, e o botão, com `last`. Não há nenhum `fill`, e por isso não há usuário nem senha para guardar aqui: eles ficam com o site.

Esse último passo se chama `press`, e não `click` como o botão dos passos comuns. Uma versão anterior à 1.3.1 não conhece esta receita: diante de um `click` sozinho ela apertaria o botão a cada abertura, sem contar a tentativa nem parar depois de uma recusa. Um nome que ela não conhece não faz nada nela.

O clique só vira passo quando tudo isto é verdade:

- **Ninguém digitou nada,** nem apertou Enter em um campo. Do que foi digitado nada fica, e sem isso não há como repetir.
- **Não havia campo de senha em branco à vista** (`empty`) no clique.
- **O clique acertou um botão de verdade,** e não foi em uma conferência de robô.
- **A tela do clique é uma tela de login conhecida.** Pelo menos dois rótulos, e 70% deles presentes em uma das telas de `before`. Um clique dado já dentro do sistema não serve.
- **O botão é o de entrar.** Com a senha à vista em um campo da página, vale o botão de envio ou o que tem cara de entrar, como nos passos comuns. Em uma tela desenhada nenhum campo mostra a senha, e só resta o que o botão diz: "Entrar", "Acessar", "Login" e parecidos. "OK", "Continuar" e "Confirmar" ficam de fora, porque também fecham avisos e existem dentro do sistema.

Entre os cliques que servem, vale o último. O teclado desenhado pelo site continua sem ter como repetir: nele alguém digitou o usuário, ou o campo da senha estava em branco um clique antes do envio.

`fieldsOf(steps)` dá os campos do formulário, com os nomes que o site usa. `clickOnly(steps)` diz se os passos são só o clique. `assemble` junta o que foi informado ao que já estava guardado: em branco, vale o guardado. `covers` diz se os passos novos são só uma parte dos antigos, como quando o site lembra o usuário e pede apenas a senha: os antigos continuam. `carry` passa os valores guardados para passos novos, só com os mesmos campos e no mesmo endereço.

## A tentativa (`enter`)

1. Anota para onde o site pode voltar depois de entrar: o endereço em que a abertura estava dentro e os endereços de página que o uso pediu desde então (`asked`, que vem da [fila](./queue.md)). A lista fecha aqui, antes de a senha ser apresentada.
2. Responde os avisos do site que só têm **OK**. Com uma pergunta aberta, para em `unsure`.
3. Com `home`, volta ao endereço do cadastro se a tela de login não estiver à vista.
4. Espera os pedidos de rede do site terminarem (`steady`). Há sites que mostram a tela de login por alguns segundos enquanto retomam a sessão. Se ela voltar, termina em `entered`, sem digitar nada.
5. Procura cada campo pela descrição (`FINDER`), em quadros do mesmo endereço em que ele foi gravado, e escreve tecla por tecla. Em uma [tela desenhada](./drawn.md), espera antes o site passar a ouvir o campo.
6. Aperta o botão de entrar. Se ele não responde ao mouse, usa o Enter no campo da senha.
7. Espera a resposta e diz como terminou.

Com passos que só têm o clique, os itens 5 e 6 viram um só: a tela de login é a daquele momento, e o botão é apertado. Se ele não é encontrado ou não responde ao mouse, a tentativa termina em `changed`, sem nada apresentado.

| Resultado | Quando |
| --- | --- |
| `entered` | A tela é a de dentro. Ou o site voltou para uma página que o uso tinha pedido, como descrito abaixo |
| `refused` | O site recebeu a senha e continua pedindo a mesma senha, na mesma tela |
| `changed` | Um campo não foi encontrado, ou o site não fez nenhum pedido depois do envio: a tela de entrada é outra |
| `unsure` | A tela que veio não é nenhuma das conhecidas, o site fez uma pergunta ou o prazo acabou |

`typed` diz se a senha chegou a ser apresentada ao site: digitada aqui, ou enviada por ele mesmo no clique de uma receita que só tem o clique. Em `unsure`, `after` descreve a tela que veio depois, sem nada do site: se o endereço é o mesmo de uma tela de login da tentativa (`same`), se o uso já tinha pedido esse endereço (`asked`), se ela se parece com uma tela de login (`like`), quantos tipos de campo ela tem (`fields`), se algum esconde o texto (`hides`), se o site ainda esperava resposta (`busy`) e se o prazo acabou (`late`). É o que vai para o log. Prazos: 15 s para um campo aparecer, 30 s pela resposta e 120 s para tudo.

**A volta à página pedida.** Quem perde o login no meio do uso costuma ser levado de volta à página que tinha pedido. Ela pode não se parecer com nenhuma tela de dentro guardada, ou ter um campo de senha, como o que alguns sites põem em uma lista só para o navegador não oferecer a senha guardada. Pela tela, a resposta seria `unsure`. A tentativa responde `entered`, com `back`, quando tudo isto vale:

- a senha foi digitada aqui e o site fez algum pedido depois do envio;
- a tela parou, sem pedido em andamento, em um endereço anotado no item 1. A comparação ignora maiúsculas;
- ela não é uma tela de login: não está no endereço de nenhuma conhecida, não tem o campo da senha que foi preenchido e não traz 40% ou mais dos rótulos de uma.

As telas de login conhecidas são as guardadas do sistema e as que a tentativa atravessou. Um endereço que só apareceu depois da senha não conta: é o próprio site que o pede, e ele não prova nada. A regra não vale para passos que só têm o clique, nem em uma abertura que não chegou a estar dentro.

## Regras que não são óbvias

- **Uma tentativa é um envio.** O clique no botão é ensaiado antes, sem apertar. Assim um clique que falhou não vira um segundo envio.
- **O clique que entra sozinho conta como a senha apresentada.** Quem a envia é o site, e para ele é uma tentativa de login como outra qualquer. Se ele continuar pedindo login, o resultado é `refused`, e a entrada automática para.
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
- Um site que, depois da senha, volta para a página pedida e ali mesmo pede um código, sem mudar de endereço, é dado como `entered`. Quem está usando vê o pedido na tela.
- QR, código por e-mail e teclado desenhado não têm o que guardar.
- O clique de quem foi mais rápido que a primeira leitura da tela só é aprendido quando o sistema já tem a tela de login guardada. Na primeira entrada de um sistema novo, vale esperar o aviso da página antes de clicar.
- Quem corrige um campo e entra pelo botão, em um site que lembra o resto, não ensina nada: do que foi digitado nada fica. A fila avisa a pessoa (`not_learned`).
- Uma tela de entrada dentro de um quadro sem endereço próprio (`sandbox`) não é observada.
