# main.js: página, API e tela compartilhada

`main.js` é o processo que fica no ar. Ele serve a página, responde a API, distribui a tela do sistema aberto a quem estiver olhando e repassa teclado e mouse. As regras de quem abre e quando fecha ficam na [fila](./queue.md). As variáveis de ambiente estão no [índice da pasta](./README.md).

## Ao iniciar

Quem carrega este arquivo é o [start.js](./start.md), depois de conferir que não há outra One Door com a mesma pasta de dados e que o navegador abre.

1. Define a máscara `077`: o que se grava aqui é só desta conta. Prepara a pasta de dados e o canal do comando, com [place.js](./place.md).
2. Cria `profiles/`. Apaga e recria `tmp/`, com as sobras de aberturas que a execução anterior não limpou. Em cada perfil, apaga o que o navegador anotou e o login não usa, com [leftovers.js](./leftovers.md).
3. Abre o banco e marca como `restart` as aberturas que ficaram sem fim. Um banco escrito por uma versão mais nova faz o servidor parar aqui, com erro, como explica o [manual do banco](./store.md).
4. Prepara o teto de memória, onde a máquina oferece (`machine.prepare`).
5. Cria os [segredos](./secret.md), o [envio de e-mail](./mail.md), a guarda dos [logins](./logins.md) e a fila, e lê os quatro arquivos da página para a memória.
6. Abre a porta da página e o canal do comando, e escreve `One Door <versão> is ready: <endereço>`. Uma porta ocupada termina o programa com uma frase que sugere outra.

## Por onde chegam os pedidos

| Onde | Origem | Quem usa |
| --- | --- | --- |
| `127.0.0.1:3667` | `web` | A página, direto ou por um proxy na frente |
| O canal da conta | `local` | O [comando](../onedoor.md), por onde as IAs chegam |

A origem muda três coisas:

- **Quem age.** Só um pedido `local` age como IA: abre um sistema como IA e assina uma anotação como IA.
- **Quem desliga.** `POST /api/stop` só existe para `local`. Quem chega pela página de longe não teria como ligar de novo.
- **As conferências.** Só os pedidos `web` passam pelas duas que vêm a seguir.

Fora isso, as rotas são as mesmas. A página e o comando usam os mesmos pedidos.

**O endereço tem de ser conhecido** (`expected`). O cabeçalho `Host` precisa ser `127.0.0.1`, `localhost`, `[::1]` ou o nome que está em **Endereço desta página**, nas **Configurações**. Qualquer outro recebe 421. A porta não importa, porque um túnel pode trocá-la. Sem essa conferência, um site aberto no navegador comum de alguém poderia fazer o próprio nome apontar para `127.0.0.1` e mandar comandos como se fosse a página. Um proxy na frente precisa manter o `Host` original.

**A página só conversa com ela mesma** (`sameOrigin`). Em tudo que não é `GET`, e na conexão da tela, o cabeçalho `Origin` precisa ter o mesmo endereço do `Host`. Pedido sem `Origin` passa: não vem de um navegador.

As respostas também proíbem que outro site mostre a página dentro da dele (`frame-ancestors 'none'`).

## Rotas

### Página e consulta

| Método e caminho | O que faz |
| --- | --- |
| `GET /`, `/app.js`, `/style.css`, `/icon.svg` | Arquivos da página. Nenhum outro caminho de arquivo existe |
| `GET /api/state` | A situação inteira: `now`, `version`, `systems`, `types`, `exits`, `opening`, `waiting`, `watching`, `idleSeconds`, `filesMb` |
| `GET /api/version` | `version`, `address`, `data` (a pasta), `pid` e `caged` (teto de memória ligado) |
| `GET /api/history?limit=` | Aberturas terminadas, da mais nova para a mais antiga. Padrão 50, máximo 500 |

### Cadastro e anotações

| Método e caminho | O que faz |
| --- | --- |
| `GET /api/systems?type=&name=` | Sistemas por tipo e por trecho do nome |
| `GET /api/systems/:id` | Um sistema e as anotações dele |
| `POST /api/systems` | Cadastra: `name`, `url`, `types` e `exit`, com o nome de uma saída para a internet |
| `POST /api/systems/:id` | Altera o cadastro. Com `asks: false`, o teste de fechar e abrir volta a rodar no próximo **Já entrei** |
| `POST /api/systems/:id/forget` | Apaga o perfil, os cookies, as telas guardadas e o usuário e a senha. O sistema volta a `new` |
| `POST /api/systems/:id/delete` | O mesmo, e apaga o cadastro e as anotações |
| `GET /api/systems/:id/notes` | As anotações do sistema, da mais antiga para a mais nova |
| `POST /api/systems/:id/notes` | Mais uma anotação: `text`. Responde com a anotação e a lista inteira |
| `POST /api/systems/:id/notes/:n/delete` | Remove a anotação `n` |

### Saídas para a internet

| Método e caminho | O que faz |
| --- | --- |
| `GET /api/exits?name=` | As saídas, todas ou por um trecho do nome: `id`, `name`, `url` e `systems`, com os nomes de quem a usa |
| `POST /api/exits` | Cadastra: `name` e `url` |
| `POST /api/exits/:id` | Altera. O que não vier fica como está |
| `POST /api/exits/:id/delete` | Exclui, se nenhum sistema a usa |
| `POST /api/exits/:id/check` | [Pergunta a ela](./exits.md) se serve. Responde `reached`, com o sistema cujo site ela alcançou, ou `null` se nenhum a usa. Se não serve, recusa com `exit_down` |

As regras do nome e do endereço estão no [manual do banco](./store.md).

### Usuário e senha guardados

| Método e caminho | O que faz |
| --- | --- |
| `GET /api/systems/:id/login` | Se dá para guardar, os campos a preencher, se há algo guardado e se a entrada automática parou. Os valores nunca vêm |
| `POST /api/systems/:id/login` | Guarda: `values`, com um valor por campo. Campo em branco mantém o que estava guardado. Quando entrar é só clicar no botão de um site que lembra o usuário e a senha, não há campo: `values` vai vazio, e guardar é aceitar que a One Door clique |
| `POST /api/systems/:id/login/forget` | Apaga o usuário e a senha. O sistema continua conectado, se estava |
| `POST /api/systems/:id/login/resume` | Tira a pausa: a próxima abertura que precisar volta a tentar |

As respostas trazem `login`, no formato do [manual dos logins](./logins.md). Em `state`, cada sistema leva um resumo: `can`, `why`, `saved` e `paused`, mais `click` quando entrar é só clicar no botão do site.

### Configurações

| Método e caminho | O que faz |
| --- | --- |
| `GET /api/settings` | Quem recebe os avisos e por onde saem. A senha nunca vem: só `password: true` ou `false` |
| `POST /api/settings` | Grava o que vier de `to`, `host`, `port`, `user`, `password`, `from` e `address` |
| `POST /api/settings/check` | Entra no servidor de envio com o usuário e a senha guardados, sem enviar nada |
| `POST /api/settings/test` | Envia a mensagem de teste. Com `to`, vai só para esses endereços |

Os campos e as recusas estão no [manual do envio](./mail.md).

### Abertura

| Método e caminho | O que faz |
| --- | --- |
| `POST /api/open` | Pede a abertura. Corpo: `system` (id) ou `type` e `name`, mais `wait`, `replace`, `keep` e `actor` |
| `GET /api/openings/:id?wait=N&rev=R` | Situação de uma abertura. Com `wait` (até 50 s), só responde quando ela muda ou o tempo acaba |
| `POST /api/openings/:id/close` | Fecha o sistema ou tira o pedido da fila. Responde em até 15 s. Com `ask: true`, que é como a página fecha, um login pela metade é recusado com `login_pending` e nada fecha |
| `POST /api/openings/:id/signed-in` | **Já entrei** |
| `POST /api/openings/:id/signin` | Mais uma tentativa com o usuário e a senha guardados. Responde na hora, com a abertura em `signing`. O resultado vem na situação, em `signin` |
| `POST /api/openings/:id/confirm` | Resposta ao teste: `inside` e `always` |
| `POST /api/openings/:id/more-time` | Zera o prazo sem uso |
| `POST /api/openings/:id/down` | A tela é a de login: tenta a senha guardada e, se não resolver, marca o sistema, manda o aviso e fecha. Corpo: `reason` e `keep`. Responde `mail`, `closed` e, se houve tentativa, `signin`. Com `verdict: "inside"`, a senha guardada entrou e a abertura segue |

Em `POST /api/open`, quem pede pelo canal é IA, a não ser que mande `actor: "person"`. Quem pede pela página é sempre pessoa. `replace` só vale para pessoa: uma IA nunca tira o sistema de alguém. `keep` só vale para IA: ela fica com a tela mesmo que o login tenha caído. Com `type` e `name`, a busca precisa achar um sistema só. Se achar vários, a recusa `ambiguous` traz os nomes em `matches`.

`rev` é o campo `rev` da última situação que quem pergunta recebeu. Se a abertura já mudou desde então, a resposta sai na hora. Sem ele, uma mudança que acontecesse entre uma consulta e a seguinte passaria despercebida, e quem espera ficaria parado até o fim de `wait`.

### Agir no sistema aberto

| Método e caminho | O que faz |
| --- | --- |
| `POST /api/openings/:id/act` | Um comando para o processo da abertura: `cmd` e `args`. Responde `result` |
| `GET /api/openings/:id/screenshot?ref=&full=1` | A imagem da tela em PNG: a parte visível, um elemento ou a página inteira |
| `GET /api/openings/:id/downloads/:n` | Um arquivo que o site baixou nesta abertura. `last` no lugar do número é o mais recente |
| `POST /api/openings/:id/downloads/:n/delete` | Apaga esse arquivo da máquina. `all` no lugar do número apaga todos. Responde `deleted`, com quantos saíram, e a abertura |
| `POST /api/openings/:id/files?name=` | Recebe um arquivo para entregar ao site. O corpo do pedido é o próprio arquivo. Responde `file` e `bytes` |

`cmd` aceita só os nomes desta lista, cada um com o prazo que pode levar:

| `cmd` | Prazo | Descrito em |
| --- | --- | --- |
| `nav`, `tab`, `dialog` | 20 s | [driver.md](./driver.md) |
| `snapshot` | 40 s | [operate.md](./operate.md) |
| `read`, `select`, `press`, `scroll` | 30 s | [operate.md](./operate.md) |
| `click`, `eval` | 35 s | [operate.md](./operate.md) |
| `goto`, `tabs` | 50 s | [operate.md](./operate.md) |
| `fill`, `upload` | 60 s | [operate.md](./operate.md) |

Em um pedido de IA, a resposta de `act` traz também, em `happened`, o que aconteceu desde o comando anterior: o login que caiu e um envio que o site recusou, como explica a [fila](./queue.md). Se a One Door precisar entrar de novo no meio do comando, a resposta demora o tempo do site.

Enviar um arquivo ao site tem dois passos. Primeiro o arquivo chega por `files`, e a resposta traz um nome (`file`, como `3/contrato.pdf`). Depois `act` com `cmd: "upload"` e esse nome em `args.files` o entrega ao site. O servidor só aceita nomes que ele mesmo devolveu nesta abertura.

`systems` nunca inclui as telas guardadas. Elas não saem do servidor.

O corpo é um objeto JSON de até 65.536 bytes, ou 524.288 em `act`, para caber um texto longo de `fill` ou de `eval`. Corpo vazio vale `{}`. Em `files` o corpo não é JSON, e o limite é o teto de arquivos da abertura.

## Recusas

| Código | Status | Quando |
| --- | --- | --- |
| `not_found` | 404 | Sistema, abertura, anotação ou caminho que não existe |
| `no_download`, `file_not_found` | 404 | O site não baixou aquele arquivo nesta abertura, ou o nome em `upload` não é de um arquivo recebido nela |
| `busy` | 409 | Já há um sistema aberto e o pedido não trouxe `wait` nem `replace`. A resposta traz a abertura em uso |
| `system_open` | 409 | Esquecer ou excluir um sistema aberto ou na fila |
| `login_unknown` | 409 | Guardar usuário e senha de um sistema em que ninguém entrou com senha ainda, ou cujo login não dá para repetir |
| `login_not_saved` | 409 | Pedir uma tentativa ou tirar a pausa sem usuário e senha guardados |
| `login_pending` | 409 | Fechar com `ask` quando alguém começou a entrar e o login não foi confirmado. A resposta traz em `note` o aviso da abertura: com `confirm`, falta só a resposta do teste |
| `exit_in_use` | 409 | Excluir uma saída para a internet que algum sistema usa. A resposta traz os nomes em `systems` |
| `exit_down` | 409 | A saída não serviu, no teste dela ou ao reabrir o site depois do **Já entrei**. A resposta traz `exit`, `reason` e, às vezes, `status` |
| `not_ready` | 409 | Ação em uma abertura que não está em `open`. A resposta traz o estado em `state` |
| `ambiguous` | 409 | Busca por tipo e nome com mais de um resultado |
| `dialog_open` | 409 | O site está com um aviso aberto. A resposta traz o aviso em `dialog` |
| `mail_failed` | 409 | O e-mail não saiu. A resposta traz o motivo em `reason` e, quando o servidor de envio respondeu, a primeira linha da resposta em `detail` |
| `opening_closed` | 410 | A abertura já terminou. A resposta traz como, em `result` |
| `too_large` | 413 | Corpo grande demais, ou arquivo que passa do teto da abertura (com `limitMb`) |
| `disk_full` | 507 | Receber o arquivo deixaria menos de 1 GiB livre no disco |
| `bad_origin` | 403 | Pedido da página vindo de outra origem |
| `unknown_host` | 421 | Pedido feito com um nome que a One Door não conhece. Em `/`, a resposta é um texto que ensina a liberá-lo |
| `bad_request`, `unknown_command` | 400 | Corpo que não é objeto JSON, envio interrompido no meio, `cmd` fora da lista |
| Recusas do cadastro, das saídas, das anotações, das configurações, do usuário e senha e do processo da abertura | 400 | `name_required`, `note_too_long`, `address_invalid`, `login_password_required`, `ref_not_found`, `driver_timeout` e os demais códigos |
| `internal` | 500 | Falha inesperada. O log ganha `request failed: …` |

Nenhuma recusa responde com 502 nem com 504. Um proxy na frente da página costuma trocar essas duas respostas pela página de erro dele, e o motivo, que vem no corpo, se perderia: quem testa o e-mail veria "fora do ar" em vez de "senha recusada". Um teste de `tests/unit.test.js` confere a lista do código e esta tabela.

Toda recusa tem código em minúsculas. Uma recusa que vem do processo da abertura traz também `detail`, uma frase curta com o motivo, de até 400 caracteres. Um erro com código do Node ou do SQLite, como `EACCES` ou `ERR_SQLITE_ERROR`, não é recusa: quem pediu recebe só `internal`, e o código vai para o log entre colchetes.

## Tela compartilhada

A página abre um WebSocket em `/ws`. Mensagens de texto são JSON com o campo `t`. Mensagens binárias são quadros JPEG da tela. Uma mensagem da página pode ter até 262.144 bytes.

| Do servidor para a página | Para quem |
| --- | --- |
| `{"t":"state","you":…,"state":{…}}`, ao conectar e a cada mudança | Todos |
| Quadro JPEG | Quem está vendo a tela |
| `{"t":"cursor","value":…}` | Quem está vendo |
| `{"t":"notice","code":…,"detail":…}`: `load_failed`, `page_crashed`, `file_asked`, `download_started`, `download_done`, `download_failed`, `download_too_large`, `print_started`, `app_link`, `field_invalid`, `site_said`, `site_refused` | Quem está vendo |
| `{"t":"clip","text":…}`: o texto que o navegador copiou | Quem clicou ou apertou uma tecla por último, até 5 s antes |
| `{"t":"ended","id":…,"system":…,"name":…,"actor":…,"result":…,"files":…}` e, se a saída para a internet não serviu, `exit`, `reason` e `status` | Todos |

| Da página para o servidor | Efeito |
| --- | --- |
| `{"t":"watch","on":true}` | Começa ou para de receber a tela |
| `m`, `d`, `u`, `w`, `k`, `x`, `p`, `release` | Mouse, teclado e colagem, descritos no [processo da abertura](./driver.md). Só de quem está vendo. O servidor acrescenta o número da página, para não misturar as mãos de duas pessoas |
| `{"t":"seen","id":…}` | "Continuo esperando esta abertura" |

`state` é o mesmo de `GET /api/state`. O campo `you` diz se aquela página conta entre as que veem a tela (`watching`). Com ele a página sabe se há outras telas além dela antes de fechar um sistema.

## Regras que não são óbvias

- **Os arquivos da página são lidos uma vez, ao iniciar.** Mudar `web/` exige desligar e ligar de novo. Todos saem com `cache-control: no-store`.
- **O último quadro fica guardado** (`lastFrame`), para quem chega receber a imagem na hora. O Chromium só manda quadro quando a imagem muda, e uma página parada não manda nenhum. Esse quadro é apagado em três situações: um navegador novo começa (evento `blank`: outra abertura, ou o mesmo sistema reaberto para o teste do login); uma abertura termina, menos quando o resultado é `cancelled`, porque quem só saiu da fila nunca teve tela; e ninguém mais está vendo, porque os quadros param e o guardado ficaria velho.
- **Quem já está vendo e manda `watch` de novo ficou sem imagem.** Recebe o quadro guardado. Se não houver, a fila pede ao processo da abertura uma foto da tela (`queue.refresh`).
- **Conexão lenta recebe só o quadro mais novo.** Com mais de 400.000 bytes na fila de envio, a página é marcada como atrasada e os quadros intermediários são descartados. Um relógio de 150 ms entrega o mais novo quando a fila esvazia.
- **Sinal de vida a cada 25 s.** Sem tráfego, os proxies no caminho fecham a conexão. Quem não responde a um sinal é desconectado no seguinte.
- **A situação vai agrupada.** Várias mudanças em 40 ms viram um envio só.
- **Corpo grande demais é lido até o fim e descartado.** Assim a recusa `too_large` chega a quem pediu, em vez de a conexão cair no meio.
- **`close` não espera para sempre.** Se o navegador demorar mais de 15 s para fechar, a resposta sai e o fechamento continua.
- **Mudança de cadastro avisa todas as páginas.** Depois de qualquer `POST` em `/api/systems` ou em `/api/exits`, a situação é reenviada.
- **Um texto copiado no site vai para uma pessoa só** (`hand`). Várias podem estar vendo a tela, e a cópia tomaria a área de transferência de todas. Passados 5 s sem ninguém mexer, ela não vai para ninguém: quem copiou foi o próprio site ou uma IA, que recebe o texto na resposta do comando.
- **O arquivo recebido vai direto para o disco.** Ele não passa pela memória do servidor. O teto é conferido duas vezes: pelo tamanho anunciado, antes de gravar, e pelo que chega de fato, porque um envio em pedaços não anuncia o tamanho. O teto vale para a soma do que já foi enviado nesta abertura.
- **A recusa de um arquivo só sai depois que o pedaço gravado foi apagado.** Quem recebe `too_large` pode contar que nada ficou no disco. O resto do envio é lido e jogado fora, para a resposta chegar a quem mandou.
- **Um download sai como anexo,** com o nome que o site deu, e nunca é aberto pelo navegador de quem baixa (`content-disposition: attachment` e `nosniff`). O conteúdo é de um site qualquer.
- **A imagem da página inteira pode vir cortada.** Nesse caso a resposta traz o cabeçalho `x-onedoor-truncated: 1`. Se um aviso do site aparece na hora da foto, a resposta é a recusa `dialog_open`.
- **Os arquivos de uma abertura somem com ela.** Downloads, envios e o cache do navegador ficam na pasta temporária da abertura, que a fila apaga no fim. Quem não quer esperar usa a rota `delete`.

## Ao terminar

Com `POST /api/stop`, `SIGTERM`, `SIGINT` ou `SIGHUP` (o terminal que foi fechado), o servidor fecha as conexões da tela com o código 1001, para de aceitar pedidos e encerra a fila: quem esperava sai como `cancelled` e o sistema aberto termina como `restart`, com o login guardado. O limite é de 25 s. Depois o banco é fechado e o processo sai com código 0.
