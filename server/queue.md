# queue.js: a fila e o estado do login

A fila mantém um sistema aberto por vez. Ela decide quem abre, quem espera, quando o sistema fecha por falta de uso e o que dizer a quem está olhando. Também é ela que compara a tela com as [telas guardadas](./session.md) e ajusta o estado do login de cada sistema no [banco](./store.md).

`createQueue` recebe o banco, os [logins guardados](./logins.md), as pastas, os limites, a função que inicia o [processo da abertura](./machine.md) e a função que envia o aviso de login caído (`notify`, que é o [envio de e-mail](./mail.md)). Não conhece HTTP nem WebSocket: o [servidor](./main.md) chama as funções e escuta os eventos.

## Estados de uma abertura

| Estado | Significado |
| --- | --- |
| `queued` | Esperando a vez |
| `starting` | A vez chegou, e o navegador está subindo |
| `open` | Navegador no ar, tela disponível |
| `testing` | Teste do **Já entrei**: o navegador fechou e está abrindo de novo |
| `signing` | A One Door está entrando com o usuário e a senha guardados, ou pelo botão do site que já lembra deles. Ninguém digita nem clica até terminar |
| `closing` | Fechando |
| `closed` | Terminada. O motivo fica em `result` |

| Resultado | Quando |
| --- | --- |
| `closed` | Alguém fechou |
| `idle` | Passou o prazo sem uso |
| `replaced` | Uma pessoa trocou por outro sistema |
| `memory` | O processo passou do teto de memória |
| `crashed` | O processo morreu por outro motivo |
| `start_failed` | O navegador não iniciou, o processo não entrou no grupo com teto de memória, ou a reabertura do teste falhou. O log traz o código e o motivo |
| `exit_down` | A [saída para a internet](./exits.md) escolhida para o sistema não serviu, e o navegador não foi ligado |
| `cancelled` | Saiu da fila antes da vez, por conta própria ou por sumiço |
| `restart` | O serviço parou com o sistema aberto |
| `not_found` | O cadastro não existia mais quando a vez chegou. É raro: a API recusa excluir um sistema aberto ou na fila |
| `login_required` | Uma IA encontrou o login caído e não pediu para ficar com a tela |

## O que a página recebe de cada abertura

| Campo | Significado |
| --- | --- |
| `id`, `system`, `name`, `actor` | A abertura, o sistema, o nome dele e quem pediu: `person` ou `ai` |
| `exit` | O nome da saída para a internet por onde ela vai, ou `null` se é pelo caminho da máquina |
| `rev` | Contador que sobe quando muda o estado, o veredito ou o aviso. Serve a quem consulta com espera |
| `state` | Um dos estados acima |
| `since` | Quando o navegador começou, em milissegundos |
| `note` | Aviso para quem está vendo: `{ code, detail, at }` ou `null` |
| `verdict` | `inside`, `outside` ou `unsure`. `null` antes da primeira leitura da tela e, na abertura de uma IA, enquanto o destino de um login caído não foi decidido |
| `url`, `tabs` | Endereço da aba em uso e a lista de abas |
| `dialog` | Aviso do site esperando resposta: `{ id, kind, message, value }` |
| `downloads` | Os arquivos que o site baixou nesta abertura, até os 50 mais recentes: `{ id, name, state, size }` |
| `asked` | O site pediu um arquivo e ainda espera |
| `signin` | Como terminou a tentativa de entrar sozinha. `null` se não houve |
| `click` | `true`, junto de `signin`, quando o que a One Door faz para entrar neste sistema é só clicar no botão do site. Sem isso, o campo não aparece |
| `learned` | Alguém entrou nesta abertura, deu certo, e a One Door viu como: dá para guardar o usuário e a senha ou, em um site que já lembra deles, aceitar que ela entre pelo botão |
| `mail` | O que houve com o aviso de login caído: `sent`, `already_sent`, `off`, `not_configured` ou `failed`. `null` se o login não caiu, ou se quem abriu foi uma pessoa |
| `closesIn` | Segundos até fechar por falta de uso. Só aparece depois do aviso |
| `position` | Lugar na fila, só em `queued` |
| `result` | Só depois de terminar |
| `reason`, `status` | Só depois de um `exit_down`: por que a saída não serviu |

## Pedir a abertura (`ask`)

- Pessoa que pede o sistema que já está aberto entra na mesma abertura: todos veem a mesma tela. Pessoa que já espera por ele recebe o mesmo pedido de volta.
- Sem nada aberto e sem fila, a abertura começa na hora.
- Com algo aberto, o pedido sem `wait` nem `replace` é recusado com `busy`, e a recusa leva a abertura em uso.
- `wait` põe o pedido no fim da fila. `replace` põe na frente e termina a abertura atual com `replaced`.
- `keep` vale só para IA: com o login caído, ela fica com a tela em vez de a abertura terminar.

## Do pedido à primeira leitura (`begin`)

1. A saída para a internet do sistema é lida do banco e vale até o fim da abertura. Se há uma, a fila [pergunta a ela](./exits.md) se chega ao site. Se não chega, a abertura termina com `exit_down`.
2. O processo da abertura é iniciado com o perfil do sistema. O banco registra o início.
3. A fila pede `settle`: o processo espera a página parar de mudar e devolve a leitura da tela. Essa primeira leitura fica guardada em `before`.
4. A leitura é comparada com as telas guardadas (`read`). Se o veredito é `unsure` e o sistema tem uma tela de login guardada, a tela é lida mais uma vez depois que o site termina os pedidos de rede (`steady`). Alguns sites mostram uma página de passagem quando percebem que a sessão acabou, e só depois a de login. A fila anota se a tela encontrada é a de login (`atLogin`): o veredito é `outside` ou, em um sistema que ainda não tem tela de login guardada, ninguém mexeu antes de a leitura terminar.
5. Se a leitura já é a de dentro, a fila pergunta ao processo se alguém entrou enquanto o site carregava: esse login também vale para guardar a senha. Se ninguém mexeu, o sistema abriu já dentro, e a fila anota isso (`began`). Ainda não prova que o site aceitou uma senha guardada que tinha ficado em dúvida: a prova vem no fim da abertura, como está em **Fechar**.
6. Se o veredito é `outside` e há um login guardado, a One Door entra (`enter`), como descrito em **Entrar sozinha**.
7. Na abertura de uma IA, se o veredito continua `outside`, o destino é decidido antes de a IA receber a resposta, como descrito mais abaixo, em **Login caído encontrado por uma IA**. Até lá, o veredito sai como `null`. Assim ela não começa a usar uma tela que vai fechar.

## O que a leitura decide (`read`)

| Leitura | Efeito no sistema | Aviso |
| --- | --- | --- |
| A carga falhou | Nada. Uma página de erro nunca vira tela de login | `load_failed`, com o motivo em `detail` |
| `inside` | Passa a `connected` | Nenhum |
| `outside`, sistema `new` | Nada | `sign_in` |
| `outside`, sistema `connected` | Passa a `login` | `login_lost` |
| `outside`, sistema `login` | Nada | `login_lost` |
| `unsure`, sistema `new` | Nada | `sign_in` |
| `unsure`, sistema `login` | Nada | `login_maybe` |
| `unsure`, sistema `connected` | Nada | Nenhum |

Depois de `load_failed`, se o processo avisar que uma carga deu certo (`loaded`), a primeira leitura é refeita (`reread`). O mesmo acontece quando o site abre com um aviso na frente: a página não responde enquanto alguém não responde a ele, e a leitura vale depois disso.

## Entrar sozinha (`enter`)

Com a tela de login à vista e um login guardado, a abertura passa a `signing` e o processo faz [uma tentativa](./signin.md). Vale para pessoa e para IA. Cada tentativa termina em um destes valores de `signin`:

| `signin` | O que houve | O que a fila faz |
| --- | --- | --- |
| `entered` | Entrou | Sistema `connected`, aviso `signed_alone`. O `detail` do aviso é `click` quando bastou o botão do site |
| `refused` | O site não aceitou | Veredito `outside`, aviso `login_lost`, pausa |
| `changed` | Os passos guardados não servem para a tela que o site mostrou | Mantém o veredito da tela em que parou. Pausa só se a senha chegou a ser apresentada |
| `unsure` | A senha foi apresentada e veio uma tela desconhecida | Veredito `unsure`, aviso `login_maybe`, pausa |
| `secret` | A senha guardada não abre mais | Veredito `outside`, aviso `login_lost`, pausa |
| `paused` | Não houve tentativa: a anterior falhou, e ninguém agiu desde então | Segue como sistema sem senha guardada |

**Apresentar a senha** é digitá-la no campo ou, em um site que já lembra o usuário e a senha, clicar no botão de entrar dele. Nos dois casos o site recebe uma senha para conferir, e a conta é a mesma: uma vez por queda. A abertura guarda em `typed` se isso aconteceu.

Uma sessão que o próprio site retomou, sem nada ser apresentado, não é entrada: `signin` volta a `null` e a abertura é comum.

| Quando a tentativa acontece | Observação |
| --- | --- |
| Na primeira leitura da abertura | Uma vez. Se a queda só apareceu na segunda olhada e a pessoa já clicou ou digitou, a tentativa não acontece: ela seria interrompida |
| Quando o login cai no meio do uso, na abertura de uma IA | Uma vez por queda, em até três quedas a cada 10 minutos. Está descrito em **O login que cai no meio do uso** |
| Em `down` | Se ainda não houve tentativa nesta abertura, ou se a última entrou há mais de 5 minutos |
| Em `signIn`, a pedido de alguém | Passa por cima da pausa. Responde na hora, e o resultado aparece em `signin` |

**Sem tentativa, a tela é lida de novo.** Quando a leitura é `outside` na abertura de uma IA e não há senha para tentar, a fila espera o site terminar os pedidos de rede (`steady`) antes de concluir que o login caiu. Há sites que mostram a tela de login enquanto retomam a sessão.

## O que um login confirmado ensina (`proven`)

O processo observa como alguém entra. Quando o login é confirmado, em qualquer dos caminhos abaixo, `proven` pergunta o que ele viu (`recall`) e entrega aos [logins](./logins.md), que decidem o que fazer com o que já estava guardado. Se foi a senha guardada que entrou, com a ajuda de alguém que digitou o código em seguida, a pausa sai.

**Um clique só vale em uma tela de login conhecida.** Junto com a pergunta vão as telas de login que a fila conhece: a que a abertura encontrou, quando era a de login (`atLogin`), e as guardadas do sistema. É com elas que o processo separa o clique no botão de entrar de um clique dado já dentro do sistema, como está em [signin.js](./signin.md).

**Os passos que acabaram de falhar dão lugar ao que a pessoa fez** (`stale`). Vale quando, nesta queda, a tentativa terminou em `changed`, `paused` ou `secret` sem a senha ser apresentada: o que está guardado não serviu para a tela, e o jeito como alguém entrou agora vale mais. Sem essa falha, passos guardados com usuário e senha nunca são trocados por um clique.

| O que houve | Aviso | O que quer dizer |
| --- | --- | --- |
| Os passos novos entraram, com os valores que já estavam guardados ou só com o botão do site, e não há pausa | `learned_alone` | A próxima abertura já entra sozinha, sem ninguém guardar nada de novo |
| A tentativa desta queda terminou em `changed`, alguém entrou, e não se viu como | `not_learned` | O que está guardado continua sem servir, e a próxima abertura vai pedir login de novo. A página e o comando dizem o que fazer |
| Qualquer outro caso | O do caminho que confirmou | Nada a acrescentar |

O aviso fica guardado em `taught` até a próxima queda. Se a pessoa confirmar de novo na mesma abertura, ele é repetido: a segunda confirmação não apaga o que a primeira tinha a dizer.

**Uma senha digitada durante a dúvida.** Quando alguém digita em um campo de senha, o processo avisa (`keyed`), sem dizer o quê. Se a senha guardada do sistema estava em dúvida, ela passa a esperar uma pessoa (`retyped`, nos [logins](./logins.md)): já não dá para saber qual das duas o site aceitou.

## O login que cai no meio do uso (`follow`)

Há sites que esquecem o login quando a página recarrega, ou depois de um tempo parados. O processo avisa cada mudança de página (`moved`). Com o veredito em `inside`, a fila confere se a página nova ainda é a de dentro:

1. Lê a tela, no relógio ou assim que o comando de uma IA termina.
2. Só conta como queda a tela que o reconhecimento dá como de fora **e** que é conhecida: parecida com uma tela de login guardada deste sistema (0,4 ou mais), ou no endereço de uma delas. Uma página de dentro com campo de senha, como a de trocar a própria senha, não conta.
3. Lê de novo depois que o site termina os pedidos de rede (`steady`). Um site que retoma a sessão mostra a tela de login por um instante. Só com as duas leituras iguais o login caiu.

A conferência termina quando a tela é a de dentro, 1,5 s ou mais depois da mudança, ou passados 15 s. Sem tela de login guardada não há conferência.

| Quem abriu | O que a fila faz (`lost`) |
| --- | --- |
| IA | O sistema passa a `login`, e a One Door entra de novo com a senha guardada. São no máximo três entradas dessas a cada 10 minutos: um site que derruba o login sem parar não recebe a senha sem parar. Depois de entrar, a fila espera o site terminar os pedidos de rede (`steady`): ele costuma voltar para onde estava e só completa a página quando o servidor dele responde |
| Pessoa | O sistema passa a `login`, com o aviso `login_lost`. Nada é digitado, porque a pessoa pode ter saído de propósito. A página oferece a senha guardada |

**A volta à página pedida.** A cada leitura que dá a tela como de dentro, a fila anota a hora e o endereço. Com a tentativa vai esse par (`asked`): desde quando a abertura estava dentro, e onde. É com ele que o [processo](./signin.md) reconhece a entrada quando o site, depois da senha, volta para uma página que o uso tinha pedido, mesmo que ela tenha um campo de senha ou não se pareça com as telas guardadas. A fila fica com essa tela até o fim da abertura (`back`) e a trata como de dentro (`look`): nem a conferência depois de uma mudança de página, nem a última olhada marcam o sistema como sem login por causa dela. Nada dela vai para o banco. Uma abertura que não chegou a estar dentro não manda `asked`.

Nenhum e-mail sai aqui. A IA fica sabendo pela resposta do comando, como está em **Agir e consultar**, e chama `down` se a tela continuar pedindo login.

## Login caído encontrado por uma IA

Uma pessoa que abre um sistema e vê a tela de login entra de novo. Uma IA não lê QR nem recebe código por e-mail: alguém precisa saber que aquele sistema caiu. Por isso o aviso só existe para as aberturas de IA.

| Situação | O que acontece |
| --- | --- |
| A primeira leitura da abertura de uma IA é `outside`, e a senha guardada não resolveu ou não existe | O aviso sai (`fallen`). Sem `keep`, a abertura termina com `login_required`. Com `keep`, continua aberta, com o veredito `outside` |
| A leitura é `unsure` | Nada. A IA recebe `unsure`, olha a página e decide. Se for a tela de login, chama `down` |
| A IA chama `down` | A tela de agora é guardada como exemplo de fora e o sistema passa a `login`. Se a senha guardada entrar, a resposta traz `verdict: "inside"` e a abertura segue. Senão o aviso sai e a abertura fecha, a não ser com `keep` |
| A IA chama `down`, mas a One Door percebeu a mesma queda e já entrou de novo | Nada é guardado nem marcado. A resposta traz `verdict: "inside"` |
| `down` em uma abertura de pessoa | O mesmo, com o aviso `login_lost` na tela. A abertura não fecha e não sai e-mail: a pessoa está olhando |

**Um aviso por queda.** A tabela `alerts` do banco guarda que o aviso daquela queda já saiu. Enquanto o sistema não voltar a `connected`, outras aberturas de IA encontram o login caído e não geram outro e-mail. Quando alguém entra de novo, o registro é apagado, e a queda seguinte ganha um aviso novo.

O que houve com o aviso fica em `mail`, na situação da abertura:

| `mail` | Significado |
| --- | --- |
| `sent` | O e-mail saiu agora |
| `already_sent` | O aviso desta queda já tinha saído |
| `off` | A lista de quem recebe está em branco, que é o padrão: os avisos estão desligados |
| `not_configured` | Há quem receba, mas não há por onde enviar |
| `failed` | O envio falhou. O motivo vai para o log |

Só `sent` fica registrado. Depois de `off`, `not_configured` ou `failed`, a próxima abertura de IA que encontrar o login caído tenta de novo, com as **Configurações** daquele momento.

Uma abertura que já terminou ainda responde com `mail`, `signin` e `click` por algum tempo: a fila guarda o resultado das 50 últimas. É por aí que o [comando](../onedoor.md) conta à IA, junto com `login_required`, se o aviso saiu. O motivo de um `exit_down` vem do mesmo lugar.

## Já entrei (`signedIn`) e a resposta (`confirm`)

1. A fila lê a tela de agora. Se ela já é reconhecida como de dentro, o sistema passa a `connected` com o aviso `already_in`, sem reabrir nada. Em um site que pede login toda vez, o aviso é `saved_asks`.
2. Em site marcado como "pede login a cada abertura" (`asks`), reabrir só faria pedir de novo. Se a tela ainda parece a de login, o aviso é `still_outside`. Senão ela é guardada como tela de dentro e o aviso é `saved_asks`.
3. Nos demais, começa o teste: estado `testing`. A fila espera o site terminar de carregar, por até três vezes o limite de `settle`. O WhatsApp, logo depois do QR, ainda está gravando o que precisa para lembrar do login. Então o navegador fecha guardando o login, outro sobe com o mesmo perfil e a tela é lida de novo.
4. A tela reaberta é comparada com a do **Já entrei**, como de dentro, e com as telas de login desta abertura, como de fora. Se parece a de fora, ela é lida mais uma vez depois que o site termina os pedidos de rede. Se continuar assim, o aviso é `asked_again`. Senão é `confirm`: a pessoa diz se continua dentro.

| Resposta em `confirm` | O que é guardado | Aviso |
| --- | --- | --- |
| `inside: true` | A tela de agora como de dentro. As telas de login desta abertura como de fora. `asks` volta a falso, se a resposta é ao teste. Sistema `connected` | `saved` |
| `inside: false` | A tela reaberta como de fora. Sistema `connected` volta a `login` | `try_again` |
| `inside: false, always: true` | O mesmo, e `asks` passa a verdadeiro. A tela do **Já entrei** como de dentro e as telas de login desta abertura como de fora | `asks_always` |

`confirm` com `inside: true` vale também sem o teste: é como uma IA diz que já está dentro depois de olhar a página.

**As telas de login desta abertura** (`entrances`) são duas: a da primeira leitura e aquela em que a senha foi digitada, que o processo lê na primeira letra. Só contam se forem diferentes da tela de dentro (semelhança abaixo de 0,5). Em um site lento, alguém pode entrar antes de a primeira leitura terminar. Ela mostra então o que veio depois do login, e só a outra vale.

Os avisos `saved`, `saved_asks`, `already_in`, `back_in`, `signed_alone` e `learned_alone` somem sozinhos depois de 8 s. O `not_learned` fica: ele pede uma ação.

## Fechar (`finish` e `close`)

`close` de um pedido que está na fila só o tira de lá, com `cancelled`. `close` da abertura atual chama `finish`.

A página fecha com `ask`, que é perguntar antes. Se há um login pela metade (`halfway`), a resposta é a recusa `login_pending`, com o código do aviso em `note`, e nada fecha: a pessoa decide, e a página repete o pedido sem `ask`. O login está pela metade quando tudo isto é verdade:

- Quem abriu foi uma pessoa, e o sistema não está `connected`.
- A tela não pede senha, e não é reconhecida como de dentro nem de fora.
- A tela mudou desde a primeira leitura (semelhança abaixo de 0,7). Quem só olhou a tela de login fecha direto.

`finish` roda uma vez só por abertura:

1. Estado `closing`.
2. Última olhada, quando o sistema estava em `open` e o motivo é `closed`, `idle` ou `replaced`: a tela é lida e o estado do login é ajustado. Quem entrou e esqueceu do **Já entrei** não fica marcado como sem login. É também aqui que sai a dúvida sobre uma senha guardada (`settled`, nos [logins](./logins.md)): a abertura começou dentro sem ninguém ter mexido (`began`), alguém a usou, pela tela ou por um comando que age na página, o login não caiu e a tela do fim não é a de login.
3. O processo para, guardando os cookies. O pico de memória volta com ele.
4. O banco registra o fim. A pasta temporária da abertura (`open-<id>`) é apagada, e com ela os arquivos que o site baixou, os que foram enviados a ele e o cache do navegador. Do perfil sai o que o navegador anotou e o login não usa, com [leftovers.js](./leftovers.md).
5. Sai o evento `ended`, com a quantidade de arquivos apagados, e o próximo da fila começa.

## O relógio

A cada `ONEDOOR_TICK_MS`, com um sistema em `open`:

- Prazo sem uso vencido: termina com `idle`.
- Faltando `ONEDOOR_WARN_SECONDS` ou menos: `closesIn` passa a aparecer, e a página mostra a contagem.
- Com uma mudança de página ainda não conferida: a tela é lida, como em **O login que cai no meio do uso**.
- Com o aviso `login_lost` ou `login_maybe` e alguma tela de dentro guardada: a cada `ONEDOOR_RECHECK_SECONDS` a tela é lida. Se a pessoa já entrou, o sistema passa a `connected` com o aviso `back_in`, sem ela clicar em nada.

Conta como uso: teclado e mouse, os botões de navegação, abas e avisos do site, **Já entrei**, a resposta do teste, **Mais tempo**, qualquer comando de `act`, enviar e baixar um arquivo. A abertura de uma IA fecha pelo mesmo prazo sem uso: uma IA que esquece de fechar não segura a fila.

Quem está na fila precisa dar sinal: a página manda `seen` e a consulta com espera (`waitChange`) também conta. Depois de `ONEDOOR_SEEN_SECONDS` sem sinal, o pedido sai com `cancelled`.

## Agir e consultar

`act` entrega um comando ao processo da abertura. Só vale com a abertura em `open`. Fora disso, a recusa diz por quê:

| Recusa | Quando |
| --- | --- |
| `not_ready`, com `state` | A abertura existe e não está em `open`: na fila, abrindo, em teste, entrando sozinha ou fechando |
| `opening_closed`, com `result` | A abertura já terminou. Quem opera por número fica sabendo como |
| `not_found` | Não existe abertura com esse número |

**O comando de uma IA leva o que aconteceu desde o anterior** (`ai`). Antes de começar, ele espera a conferência do login terminar (`calm`), por até 60 s. Ao terminar, se mudou a página, a conferência é feita antes de a resposta sair. O que houver de novo entra em `happened`, junto com o que o [processo](./operate.md) contou (`inform`):

| Item | Significado |
| --- | --- |
| `{ login: "entered" }` | O login caiu e a One Door entrou de novo. `url` e `title` da resposta são os de agora |
| `{ login: "lost", signin, click }` | O login caiu e a tela continua a de login. `signin` diz como a senha guardada se saiu, se houve tentativa, e `click: true`, que a entrada ali é só o botão do site |
| `{ refused, status }` | O site recusou um envio: o nome dele e, quando há, o código. Vem de [refused.js](./refused.md) |

Cada item sai uma vez. Se a pessoa ou a IA entrar de novo antes disso, os de `login` são descartados. Um comando que chega pela página não os gasta.

`waitChange(id, ms, rev)` espera a abertura mudar. Quem chama passa o `rev` que já viu. Se o contador já é outro, a resposta sai na hora.

## Arquivos

| Função | O que faz |
| --- | --- |
| `receive(id, nome)` | Diz onde gravar um arquivo que vai ser entregue ao site: `uploads/<n>/<nome>` na pasta temporária da abertura. Devolve o nome curto (`<n>/<nome>`), que é o que volta em `upload` |
| `act(id, 'upload', { files })` | Troca cada nome curto pelo caminho de verdade. Um nome que não é desta abertura, que tenta sair da pasta ou que não existe é recusado com `file_not_found` |
| `download(id, n)` | Um arquivo que o site baixou, pelo número ou, sem número, o mais recente. Recusas: `no_download`, `not_ready` (ainda baixando) e `download_failed` |
| `discard(id, n)` | Apaga do disco um arquivo que o site baixou, ou todos com `all`, sem esperar a abertura fechar. Um que ainda está baixando para. Devolve quantos saíram (`deleted`). O espaço volta a valer no teto da abertura |

A lista de downloads vem dos eventos `download` do processo, que traz o caminho do arquivo. O caminho nunca sai na situação: a página e o comando só recebem número, nome, estado e tamanho. Um arquivo só é entregue se estiver dentro da pasta temporária da abertura.

## Eventos

| Evento | Quando |
| --- | --- |
| `change` | Qualquer mudança na situação |
| `frame` | Um quadro da tela |
| `blank` | Um navegador novo começou: o quadro anterior não vale mais |
| `cursor` | O cursor a mostrar mudou |
| `copied` | O navegador copiou um texto |
| `notice` | Aviso passageiro: `load_failed`, `file_asked`, `download_started`, `page_crashed`, `print_started`, `app_link`, `field_invalid`, `site_said` e `site_refused`, vindos do processo, e `download_done`, `download_failed` e `download_too_large`, quando um download termina |
| `ended` | Uma abertura terminou, também quando só saiu da fila. `files` diz quantos arquivos foram apagados com ela, entre baixados e enviados. É 0 se a pasta não pôde ser apagada: a página não promete o que não aconteceu. Depois de um `exit_down`, traz também `exit`, `reason` e `status` |

## Regras que não são óbvias

- **Quem classifica um processo que morreu é o aviso de saída dele.** Um comando pendente falha com `driver_gone`, e esse erro nunca vira `start_failed`. O fim do processo diz se foi memória (`memory`) ou outra coisa (`crashed`).
- **A saída é a do começo da abertura.** Trocá-la em **Configurar** com o sistema aberto só muda a próxima. O teste do **Já entrei** reabre o navegador pela mesma: o site veria dois endereços no mesmo login, e o teste não diria nada sobre ele.
- **A saída é conferida a cada navegador ligado,** também no teste do **Já entrei**. Depois disso, se ela cair, as páginas do site param de carregar, e nenhuma vai por outro caminho.
- **A tela é da tentativa enquanto ela dura.** Em `signing`, teclado, mouse e comandos são recusados. Um clique no meio mudaria o que está sendo digitado.
- **Só um login ensina os passos** (`fresh`). Uma senha digitada em uma abertura que já começou dentro é outra coisa, como trocar a própria senha. O mesmo vale para um botão clicado lá dentro.
- **Abrir já dentro não prova que a senha em dúvida foi aceita.** Há sites que mostram a tela de dentro com a sessão vencida e só pedem o login no primeiro clique. A dúvida sai no fim de uma abertura que começou dentro sem ninguém ter tocado na tela antes da primeira leitura, foi usada e terminou sem a tela de login. Quem entrou mais rápido que a leitura pode ter digitado outra senha, e esse caso não prova nada. Se o login cair nessa abertura, a senha em dúvida não é apresentada de novo.
- **Usar é agir na página.** Contam o teclado e o mouse de uma pessoa e os comandos `click`, `fill`, `select`, `press`, `goto`, `upload` e a navegação. Ler a página não conta: um site pode mostrar a tela de dentro até o primeiro pedido.
- **Quem clica antes da primeira leitura não ensina o clique em um sistema novo.** Sem tela de login guardada, a fila só aceita como tela de login a que encontrou sem ninguém mexer. Na abertura seguinte o clique vale, se a tela de login ficou guardada ou se a pessoa esperou a tela aparecer.
- **Quem diz que o site pede login toda vez já pode guardar a senha.** O que se viu do login vale na hora, e ninguém precisa entrar à mão de novo.
- **O que o navegador anterior mostrava é apagado antes de ligar o novo.** Um site pode abrir com um aviso enquanto o navegador ainda está subindo, e ele não pode se perder: sem ele, ninguém consegue responder, e a página fica parada.
- **Durante o teste, o navegador antigo fecha de propósito.** `restarting` impede que essa saída conte como queda. Ele é desligado logo depois de o antigo parar: se o novo morrer, a abertura termina como em qualquer outra hora.
- **Só os eventos do processo atual valem.** No teste, um evento atrasado do navegador antigo é ignorado.
- **Um sistema que já abre logado não ensina uma tela de login.** A primeira leitura dele é igual à de dentro, e não vira tela de fora.
- **Uma tela de fora quase igual à confirmada como de dentro estava errada** (semelhança de 0,85 ou mais) e é descartada na confirmação.
- **`refresh` só age com o sistema em `open` e alguém vendo.** Pede ao processo uma foto da tela, para a página parada.
- **A tela só é transmitida com alguém vendo.** `watch` liga e desliga os quadros no processo quando o número de telas passa de zero ou volta a zero.
- **Sem exemplo da tela de fora, tudo fica em dúvida.** A One Door só responde `outside` ou `inside` para um sistema que tem a tela de login guardada. Ela é guardada na confirmação do **Já entrei**, pela resposta **Pediu login** ou por `down`. Um sistema público, sem login nenhum, nunca gera aviso por engano. Em troca, em um site sem senha, como os de QR, quem entra antes de a primeira leitura terminar não deixa exemplo de fora: as aberturas desse sistema saem como `unsure`, a IA olha a página e, quando encontra a tela de login, marca com `down`, o que guarda o exemplo que faltava.
- **Dois pedidos ao mesmo tempo não viram dois e-mails.** O aviso em andamento de um sistema é compartilhado por quem chegar enquanto ele não termina.
- **O estado `login` não espera o e-mail.** O sistema é marcado na leitura, antes do envio. Se o envio falhar, a página já mostra **Precisa de login**.
- **O cache do navegador fica na pasta da abertura.** Ele guarda uma cópia do que passou pela tela, até de um PDF que ninguém baixou. Um cache único seria mais rápido, mas nada garantiria que essas cópias sumissem. O preço é baixar as partes do site de novo a cada abertura.
- **O login não depende do cache.** O que o site grava para lembrar de alguém fica no perfil, que continua.
- **Uma IA que sai do sistema de propósito entra de novo.** Para a fila, sair e cair são a mesma tela. Quem quer deixar o sistema sem login fecha a abertura depois de sair.
- **Navegador novo, lista nova.** No teste do **Já entrei** o navegador reinicia, e os downloads e o pedido de arquivo do anterior ficaram com ele: a lista da abertura volta a vazia.
