# onedoor

`onedoor.js` é o programa inteiro: liga e desliga a One Door nesta máquina e leva até ela os pedidos de quem opera pelo terminal. É por ele que uma IA abre um sistema cadastrado, lê a página e age nela, sem ver a tela. As respostas saem em JSON.

[Começar](./README.md) · [Guia para uma IA](./skills/onedoor/SKILL.md) · [Servidor próprio](./docs/server.md) · [Como funciona por dentro](./server/README.md)

O código não conhece nenhum site. A IA descobre o caminho lendo a página, anota o que aprendeu, e a próxima abertura já começa com essas anotações.

## O nome do comando

`node onedoor.js <comando>` funciona sempre, na pasta do programa ou com o caminho completo do arquivo. Para escrever só `onedoor`, rode `npm link` uma vez na pasta do programa. Onde a pasta global do npm é do administrador, `npm link` pede `sudo`. No Linux, um link simbólico para o arquivo também serve: `sudo ln -s /caminho/App.OneDoor/onedoor.js /usr/local/bin/onedoor`. Os exemplos daqui em diante usam `onedoor`.

```text
Usage: onedoor <command> [arguments] [options]
Without "npm link", write: node onedoor.js <command>

This machine
  start [--port N] [--background]     Turn One Door on, in this terminal or, with --background, outside it. The page is
                                      only for this machine: http://127.0.0.1:3667, or the port you choose.
  stop                                Turn it off. An open system is closed first and its login is kept.
  setup                               Download the browser and check that it opens, without turning One Door on. On Linux,
                                      when something is missing, it shows the command for the administrator.
  uninstall [--data]                  Remove from this machine what One Door put outside its own folder, like the browser.
                                      It asks whether to erase your data too: the logins, the saved passwords and the
                                      notes. With nobody at the terminal the data stays, unless you give --data.
  guide                               How an AI works with One Door, from turning it on to using a system. Read it first.

Systems
  list [--type TYPE] [--name PIECE]   Registered systems, all or by type and by a piece of the name.
  add --name NAME --url URL [--types a,b] [--exit EXIT]
  edit SYSTEM [--name NAME] [--url URL] [--types a,b] [--exit EXIT | --no-exit]
                                      --exit chooses by where the system reaches the internet, from the next opening on.
                                      --no-exit goes back to the way this machine goes.
  remove SYSTEM                       Delete the system and its saved login.
  forget SYSTEM                       Erase only the saved login, with the user and password if they are kept.
  login SYSTEM [--stdin | --forget | --resume]
                                      Without options, whether One Door signs in by itself there, and the fields the
                                      site asks for. The saved values never come back. --stdin saves them: one value
                                      per line, in the order of "fields". An empty line keeps the value already saved.
                                      "click": true means that the site remembers the user and the password and its
                                      own button is enough: there is no field, and --stdin with no line turns it on.
                                      --forget erases what is saved. --resume lets One Door try again after a failure
                                      made it stop: "paused" says which one. All of this is known only after
                                      somebody signs in once on the page or by this command.
  note SYSTEM [TEXT] [--stdin] [--remove N]
                                      Without TEXT, the notes of the system. With TEXT, one more note: what you
                                      learned about the system, so that nobody has to find it out again.
  exits [list]                        The other ways to the internet that a system can use, like the proxy of a VPN of
                                      this machine, and the systems that go through each one.
  exits add --name NAME --url http://HOST:PORT
  exits edit EXIT [--name NAME] [--url URL]
                                      The address of a proxy, http:// or socks5://, without user and password.
  exits check EXIT                    Ask it now whether it answers and reaches the site of a system that uses it.
  exits remove EXIT                   Refused while a system uses it.

Opening
  open SYSTEM [--wait] [--keep] [--timeout SECONDS]
  open --type TYPE [--name PIECE] ...  Open by type and by a piece of the name.
                                      Answers when the page is ready: the number of the opening, whether the login
                                      is there (verdict) and the notes. One system is open at a time: --wait takes
                                      a place in line. If the login fell, the answer is login_required and the
                                      opening ends; --keep keeps it open, to look or to sign in. "mail" says whether
                                      somebody was told by e-mail. If nobody was, tell the person yourself. "signin"
                                      says how the saved user and password did, when the site asked for them.
  status                              What is open now, who waits and how many screens are watching.
  close OPENING                       Close it. Always close when you finish.
  down OPENING [--reason TEXT] [--keep]
                                      You looked and the page asks for a login: mark the system, send the notice
                                      by e-mail, if somebody is set to receive it, and close. On a screen that a
                                      person opened it only marks the system: the person is looking at it. With a
                                      user and a password saved, One Door signs in instead, and "signin" is "entered".
  up OPENING                          You looked and the page is signed in: remember how it looks. Use it after
                                      signing in yourself, so that the next openings know that the login is there.
                                      "hint" says what One Door learned from that sign-in, when there is something.
  enter OPENING                       Sign in now with what One Door keeps for the system, even if a failure paused it.

Reading (OPENING is the number given by "open", or the word "current" for whatever is open now)
  snapshot OPENING [--ref REF] [--depth N] [--find TEXT] [--max CHARS] [--plain]
                                      The page as a tree of buttons, fields, links and texts, each with a reference
                                      like [ref=e12] or [ref=f1e12]. --ref shows one branch, --find only the lines
                                      with a text.
                                      "pdf": true means that the tab shows a PDF: keep it with press Control+P.
  read OPENING [--ref REF] [--max CHARS] [--plain]
                                      The visible text of the page, or of one element.
  screenshot OPENING [--ref REF] [--full] [--out FILE] [--force]
  tabs OPENING [--select N] [--close N] [--new URL]

Acting (REF comes from the last snapshot)
  click OPENING REF [--double] [--right] [--modifiers Control,Shift]
  fill OPENING REF [TEXT] [--stdin] [--enter] [--slowly]
                                      Replace the content of a field. --stdin reads the text from standard input,
                                      without the line break at its end: use it for passwords, so that they never
                                      appear in the command line.
  select OPENING REF OPTION...        Choose options of a list, by label or by value.
  press OPENING KEY [--ref REF]       Enter, Escape, Tab, ArrowDown, Control+A... Control+P keeps the page as a PDF,
                                      or the PDF that is open, for "download".
  scroll OPENING [--ref REF] [--down N | --up N | --to top|bottom]
                                      With only --ref, brings the element into view.
  goto OPENING URL|back|forward|reload|home
  eval OPENING [CODE] [--ref REF] [--stdin]
                                      Run JavaScript in the page: an expression or a function. With --ref the
                                      function receives the element.
  dialog OPENING accept|dismiss [--text TEXT]
                                      Answer an alert, a confirmation or a question of the site.
  upload OPENING FILE... [--ref REF]  Give files to the site: to the field or button of REF, or to the request
                                      the site has just made.
  download OPENING [--id N] [--out PATH] [--wait SECONDS] [--force] [--list]
                                      Save here a file the site downloaded. Without --id, the latest. PATH is a
                                      folder that already exists, or the new file.
  discard OPENING --id N | --all      Delete from the machine of One Door a file the site downloaded, or all of them.
                                      What is left is deleted when the opening ends.

Every answer brings in "happened" what took place meanwhile: a dialog, a tab, a download. "login": "entered" means
that the login fell and One Door signed in again: the page is another one, so read it before going on. "login":
"lost" means that it fell and stayed that way. "refused" is a site that turned a request away.

Service
  history [--limit N]                 Last openings and how each one ended.
  settings [show]                     Who receives the notices and through which server they leave.
  settings set [--to a@b,c@d] [--host HOST] [--port N] [--user USER] [--from ADDRESS] [--address URL]
               [--password-stdin]     Change what is given. The password comes only through standard input.
                                      --address is where people open the page. Behind a proxy it is required: One
                                      Door only answers to this machine and to that name.
  settings check                      Sign in to the mail server without sending anything.
  settings test [--to ADDRESS]        Send a test message.
  version                             Version, address, data folder and memory cap of the service that is running.

Answers are JSON on standard output. Exit codes: 0 answer, 1 refused or failed (the JSON says why),
2 invalid usage, 3 One Door is not running. A text that starts with a dash goes after "--" or through --stdin.
ONEDOOR_DATA changes the data folder, for "start" and for every other command. Default: ~/.onedoor.
```

## Ligar, desligar e remover

| Comando | O que faz |
| --- | --- |
| `start` | Baixa o navegador, se faltar, confere que ele abre e liga a One Door neste terminal. Ctrl+C desliga. É o que `npm start` roda |
| `start --background` | Liga e devolve o terminal. O que ela escreveria nele vai para `onedoor.log`, na pasta de dados |
| `stop` | Fecha o sistema aberto, guarda o login dele e desliga |
| `setup` | Só prepara o navegador, sem ligar |
| `version` | Diz se está ligada, em que endereço, com que pasta de dados e em que processo |
| `uninstall` | Desliga e tira da máquina o navegador e o nome curto do comando. Pergunta se apaga também os dados. É o que `npm run uninstall` roda |

Se a One Door já está ligada, `start` diz onde e termina com 0. Ela não liga com a conta `root`, porque o navegador só isola os sites em uma conta comum.

**Preparar o navegador.** No Linux, ele depende de bibliotecas do sistema e, no Ubuntu, de uma autorização para isolar os sites. Quando falta algo, `start` e `setup` explicam e mostram um comando com `sudo`. Com uma pessoa no terminal, oferecem rodá-lo. Sem ninguém, terminam com 1, e o comando fica na tela para o administrador. Os detalhes estão no [manual do navegador](./server/browser.md).

**A porta.** O padrão é 3667. `--port`, ou a variável `ONEDOOR_PORT`, escolhe outra. A página só atende nesta máquina.

**A pasta de dados.** O padrão é `.onedoor`, na pasta da conta, e `start` mostra o caminho completo. A variável `ONEDOOR_DATA` escolhe outra, e vale para `start` e para todos os outros comandos: é por essa pasta que eles acham a One Door ligada. Com duas pastas e duas portas, duas funcionam ao mesmo tempo.

**Remover.** `uninstall` só apaga os dados com um sim no terminal ou com `--data`. Sem ninguém no terminal e sem `--data`, eles ficam. O que é do administrador, como a autorização do navegador no Ubuntu, aparece em comandos com `sudo`. No fim falta só apagar a pasta do programa. O que fica de propósito está no [manual da remoção](./server/uninstall.md).

## O percurso de uma IA

```bash
onedoor list --type escola --name sul     # qual sistema
onedoor open 3                            # abre e diz se o login está lá
onedoor snapshot 12 --find matrícula      # lê a página, ou só as linhas com um texto
onedoor fill 12 e7 "Ana Souza" --enter    # age pela referência que a leitura deu
onedoor snapshot 12                       # lê de novo: a página mudou
onedoor note 3 "A busca de alunos fica em Cadastros > Alunos."
onedoor close 12                          # sempre fechar ao terminar
```

`3` é o número do sistema, e `12` é o número da abertura, que `open` devolve. No lugar do número da abertura vale a palavra `current`, para o que estiver aberto agora.

Só um sistema fica aberto por vez na máquina, e pessoas usam a mesma fila. Por isso **fechar ao terminar** não é opcional: enquanto a abertura existir, ninguém mais abre nada. Uma abertura esquecida fecha sozinha depois de 10 minutos sem comando, com o resultado `idle`.

## Abrir

`open` só responde quando a página está pronta e a One Door já sabe dizer se o login está lá. A resposta:

| Campo | Conteúdo |
| --- | --- |
| `opening` | O número da abertura, para os outros comandos |
| `system` | O cadastro, como em `list`: `id`, `name`, `url`, `types`, `state`, `exit` (por onde ele vai à internet, ou `null` pelo caminho da máquina) e os demais campos |
| `verdict` | `inside`, `unsure` ou, só com `--keep`, `outside` |
| `url` | Onde a página está |
| `dialog` | Só quando o site abriu com um aviso na frente. É preciso responder antes de qualquer outra coisa |
| `notes` | As anotações do sistema, cada uma com `id` e `text`. Vêm também quando o sistema não abre |
| `signin` | Só quando o site pediu login e a One Door tem como entrar sozinha: como ela se saiu |
| `click` | `true`, junto de `signin`, quando o que a One Door faz para entrar ali é só clicar no botão do site, que lembra o usuário e a senha. Nada foi digitado |
| `mail` | Só quando o login caiu: o que houve com o aviso |
| `hint` | O próximo passo, em uma frase |

| `verdict` | O que fazer |
| --- | --- |
| `inside` | O login está lá. Ler a página e trabalhar |
| `unsure` | A One Door não soube dizer. Ler a página. Se for a tela de login, `onedoor down`. Se já estiver dentro, ou se o site não tem login, `onedoor up`. Um sistema em que ninguém entrou ainda sempre responde assim, e `hint` avisa |
| `outside` | Só aparece com `--keep`: a tela é a de login. `mail` diz se alguém foi avisado. Depois de entrar, `onedoor up` |

`--wait` entra na fila quando há outro sistema aberto. Sem ele, a recusa é `busy`, com a abertura em uso dentro. Uma IA nunca tira o sistema de uma pessoa. `--timeout` é quanto esperar pela página, de 5 s a um dia. O padrão são 15 minutos. Passado o prazo, o pedido é retirado e a recusa é `timeout`.

`open --type escola --name sul` abre por tipo e por um trecho do nome. Se mais de um sistema combinar, a recusa `ambiguous` traz os nomes.

## Usuário e senha guardados

Com usuário e senha guardados, a One Door entra sozinha quando o site pede login, antes de `open` responder. A IA recebe a tela já dentro, com `signin: "entered"`.

```bash
onedoor login 3                                  # os campos do site, e se há algo guardado
printf '%s\n%s\n' "$USUARIO" "$SENHA" | onedoor login 3 --stdin
onedoor login 3 --forget                         # apaga os dois
```

Um valor por linha, na ordem de `fields`. Uma linha vazia mantém o que estava guardado. Os valores ficam cifrados na máquina e não voltam em resposta nenhuma.

Os campos só são conhecidos depois que alguém entra uma vez, pela página ou por este comando: a One Door vê quais campos e botões foram usados, nunca o que foi digitado. `can: false` diz que ela ainda não viu, ou que não dá para repetir (`why`: `code` para um site que pede código ou conferência junto com a senha, `keypad` para um teclado desenhado na tela).

**Um site que já lembra o usuário e a senha** traz os dois preenchidos e só espera o clique no botão de entrar. Depois que alguém entra assim, `onedoor login 3` responde `click: true`, com `fields` vazio: não há valor para guardar. `onedoor login 3 --stdin`, sem linha nenhuma, aceita que a One Door clique nesse botão sozinha, e `--forget` desfaz. Nesses sistemas, `click: true` acompanha `signin` nas respostas, e a dica fala do botão do site, e não de usuário e senha.

| `signin` | O que houve | O que fazer |
| --- | --- | --- |
| `entered` | Entrou | Trabalhar |
| `refused` | O site não aceitou o usuário ou a senha | Contar à pessoa. A mesma senha não é apresentada de novo sozinha |
| `changed` | O que está guardado não serve para a tela que o site mostrou, e nada foi apresentado | Entrar pela tela, se tiver como, e `onedoor up`: a One Door aprende com o que foi feito |
| `unsure` | A senha foi apresentada e veio uma tela desconhecida | Ler a página. Pode ser um pedido de código |
| `paused` | A One Door parou de entrar sozinha neste sistema: a última entrada falhou ou ficou em dúvida | Contar à pessoa. `onedoor login SISTEMA` diz o motivo |
| `secret` | A senha guardada não abre mais nesta máquina | Pedir que ela seja guardada de novo |

É uma tentativa por queda. `onedoor enter ABERTURA` faz mais uma a pedido, mesmo com a entrada parada. `onedoor login SISTEMA --resume` só tira a pausa, e a próxima abertura tenta. Insistir com uma senha recusada pode bloquear a conta no site.

Em `onedoor login SISTEMA`, `paused` diz por que a One Door parou de entrar sozinha ali. Na página, o sistema aparece com a marca **Não entra sozinha**, ou **Senha recusada**.

| `paused` | O que houve | Como volta |
| --- | --- | --- |
| `refused` | O site não aceitou o que foi apresentado | Alguém guarda outra senha, ou pede mais uma tentativa |
| `unsure` | Depois da senha veio uma tela desconhecida, e não se sabe se o site aceitou | Sozinha, quando o sistema abrir já dentro, for usado e fechar ainda dentro, sem ninguém ter digitado senha nele. Ou com `--resume` |
| `retyped` | A entrada estava em dúvida, e alguém digitou uma senha pela tela. Não dá mais para saber qual das duas o site aceitou | Uma pessoa decide: `--resume` se a senha é a mesma, ou guarda a nova |
| `changed` | A tela de entrada mudou, e o que está guardado não serve mais para ela | Alguém guarda o usuário e a senha de novo |
| `stopped` | A entrada foi interrompida duas vezes seguidas | `--resume` |
| `secret` | A senha guardada não abre mais nesta máquina | Alguém guarda de novo |

## Entrar por conta própria

Uma IA que tem como entrar, por exemplo em um site de teste, abre com `--keep`, entra pela tela e confirma:

```bash
onedoor open 3 --keep
onedoor fill 12 e3 ana@escola.test
printf '%s' "$SENHA" | onedoor fill 12 e5 --stdin --enter
onedoor up 12                                    # a tela de agora é a de dentro
```

`up` guarda a tela como exemplo de dentro, e as próximas aberturas passam a reconhecê-la. A dica da resposta (`hint`) diz o que a One Door aprendeu com esse login:

| Dica | O que quer dizer |
| --- | --- |
| Dá para entrar sozinha da próxima vez | Ela viu os campos, ou viu que bastou o botão do site. Se a pessoa quiser, `onedoor login SISTEMA --stdin` guarda os valores ou aceita o clique |
| Ela viu como foi a entrada e já faz sozinha | O que estava guardado não servia para a tela. O que foi feito agora entrou no lugar, com os mesmos valores. Não há mais nada a fazer |
| Ela não viu como foi a entrada | O que está guardado continua sem servir, e a próxima abertura vai pedir login de novo. Conte à pessoa: da próxima vez, entrar pela página digitando o usuário e a senha, e clicar em **Já entrei** |

Sem dica, não havia nada a aprender.

## Quando o login caiu

Uma IA não lê QR nem recebe código por e-mail. Quando ela encontra o login caído, a One Door avisa por e-mail quem estiver nas **Configurações**, e sai um aviso por queda. A lista de quem recebe é opcional e começa em branco: aí nenhum e-mail sai, e quem conta à pessoa é a própria IA.

| Situação | Resposta |
| --- | --- |
| `open` e a tela é a de login | Recusa `login_required`, com `mail` e as anotações. A abertura já terminou |
| `open --keep` e a tela é a de login | Resposta normal, com `verdict: "outside"` e `mail`. A tela fica aberta, para olhar ou para entrar |
| `verdict: "unsure"` e a página pede login | `onedoor down ABERTURA --reason "pede o QR de novo"`: marca o sistema, manda o aviso e fecha. Com senha guardada, a One Door entra em vez disso, e a resposta traz `verdict: "inside"` |

`mail` diz o que houve com o aviso:

| `mail` | Significado | Alguém foi avisado? |
| --- | --- | --- |
| `sent` | O e-mail saiu agora | Sim |
| `already_sent` | O desta queda já tinha saído | Sim |
| `off` | Ninguém está na lista de quem recebe | Não |
| `not_configured` | Há quem receba, mas falta o servidor de envio | Não |
| `failed` | O envio falhou, e o motivo está no que a One Door escreve no terminal ou em `onedoor.log` | Não |

Nos três últimos, o `hint` da resposta começa pedindo à IA que conte à pessoa que o sistema precisa de login.

`down` com `--keep` marca e avisa sem fechar. Em uma tela que uma pessoa abriu, `down` só marca o sistema: a pessoa está olhando, e a abertura é dela.

A One Door só reconhece a queda sozinha quando tem guardada a tela de login daquele sistema. Um sistema sem esse exemplo responde `unsure`, e é a IA que olha e decide. O `down` guarda o exemplo que faltava.

### Quando o site mostra a entrada a quem já entrou

Alguns sites mostram a tela de login naquele endereço mesmo com o login valendo. Então `open` responde `login_required` sem que nada tenha caído, e a One Door, com a senha guardada, entra de novo a cada abertura. A saída é cadastrar o endereço de uma página de dentro:

```bash
onedoor open 3 --keep
onedoor goto 12 https://loja.exemplo/pedidos     # abriu sem pedir login?
onedoor up 12
onedoor edit 3 --url https://loja.exemplo/pedidos
```

Trocar o endereço não apaga o login guardado. Quando ele cair de verdade, o site leva daquela página para a entrada, e a One Door reconhece.

### Quando o login cai no meio do trabalho

Alguns sites esquecem o login quando a página recarrega, e outros deixam vencer a sessão de uma parte do sistema. A One Door percebe e, com a senha guardada, entra de novo antes de responder. Se o site voltar para a página que o uso tinha pedido, ela reconhece a entrada mesmo que essa página não se pareça com as telas de dentro guardadas ou tenha um campo de senha. A resposta do comando conta o que houve em `happened`, com a orientação em `hint`:

| Em `happened` | O que fazer |
| --- | --- |
| `{ "login": "entered" }` | Ler a página de novo: ela recarregou, e as referências antigas não valem. Confira em `url` onde o site voltou: uns voltam à página em que estavam, outros à tela inicial |
| `{ "login": "lost" }` | Olhar a tela. Se ela pede login, `onedoor down`. `signin`, se vier, diz como a senha guardada se saiu, e `click: true`, que a entrada ali é só o botão do site |

Se isso acontece depois de `goto` ou `reload`, o site não aceita recarregar: vá pelos menus dele, e anote. São até três entradas dessas a cada 10 minutos. Uma IA que sai do sistema de propósito também é levada de volta para dentro.

## Ler

| Comando | Para quê |
| --- | --- |
| `snapshot` | A página como uma árvore de botões, campos, links e textos, cada um com uma referência como `[ref=e12]` ou, dentro de um quadro ou depois de recarregar, `[ref=f1e12]` |
| `read` | O texto visível da página, ou de um elemento |
| `screenshot` | Uma imagem em PNG, gravada em um arquivo: a parte visível, um elemento (`--ref`) ou a página inteira (`--full`) |
| `tabs` | As abas abertas. Também troca de aba (`--select`), fecha (`--close`) e abre (`--new`) |

`snapshot` é o comando principal. Em uma página grande, a resposta vem cortada em 40.000 caracteres, com `truncated: true` e a contagem de linhas. Para reduzir: `--find TEXTO` traz só as linhas com o texto e os elementos em volta, `--ref` traz um galho, `--depth` traz os primeiros níveis, e `--max` muda o tamanho. `--plain` devolve só o texto, sem o JSON em volta. As últimas linhas, que começam com `#`, dizem se houve corte (`# cut:`) e o que aconteceu enquanto isso (`# happened:` e `# hint:`).

Os ícones que o site desenha com letras de uma fonte própria não aparecem. Um botão que só tem ícone sai sem nome, com a referência.

Uma aba que mostra um PDF não tem texto para ler: `snapshot` e `read` voltam vazios, com `pdf: true`. `onedoor press ABERTURA Control+P` guarda o PDF nos arquivos da abertura, e `onedoor download` o traz.

As referências valem enquanto o elemento existir. Depois de uma ação que muda a página, leia de novo. Uma referência que não existe mais é recusada com `ref_not_found`.

O formato da leitura e os detalhes de cada comando estão no [manual da operação](./server/operate.md).

## Agir

| Comando | O que faz |
| --- | --- |
| `click ABERTURA REF` | Clica. `--double`, `--right` e `--modifiers Control,Shift` mudam o clique |
| `fill ABERTURA REF TEXTO` | Troca o conteúdo de um campo. `--enter` aperta Enter depois. `--slowly` digita tecla por tecla, para o site que só reage ao teclado |
| `select ABERTURA REF OPÇÃO...` | Escolhe opções de uma lista, pelo rótulo ou pelo valor |
| `press ABERTURA TECLA` | Uma tecla ou um atalho: `Enter`, `Escape`, `Tab`, `ArrowDown`, `Control+A`. Com `--ref`, no elemento. `Control+P` guarda a página em PDF, ou o PDF que está aberto, para o `download` |
| `scroll ABERTURA` | `--down N` e `--up N` rolam, `--to top` e `--to bottom` vão a uma ponta. Com `--ref`, rola a lista em que o elemento está. Só com `--ref`, traz o elemento para a parte visível |
| `goto ABERTURA ENDEREÇO` | Vai a um endereço. `back`, `forward`, `reload` e `home` no lugar do endereço navegam |
| `eval ABERTURA CÓDIGO` | Roda JavaScript na página: uma expressão ou uma função. Com `--ref`, a função recebe o elemento |
| `dialog ABERTURA accept` | Responde a um aviso do site. `dismiss` recusa, e `--text` preenche uma pergunta |
| `upload ABERTURA ARQUIVO...` | Entrega arquivos ao site: ao campo ou ao botão de `--ref` ou, sem `--ref`, ao pedido que o site acabou de fazer |
| `download ABERTURA` | Grava aqui um arquivo que o site baixou: o mais recente, ou o de `--id`. `--list` mostra os que existem |
| `discard ABERTURA` | Apaga da pasta da One Door o arquivo de `--id`, ou todos com `--all`. A cópia que o `download` gravou na sua pasta continua: apague-a quando terminar |

**Confira o efeito de cada ação com outra leitura.** `click` e `press` respondem quando o site recebeu o comando, e o site pode não fazer nada com ele. Se a página não mudou, veja a imagem com `screenshot`, tente `press ABERTURA Enter --ref REF` ou abra a mesma página em outra aba, com `tabs ABERTURA --new ENDEREÇO`.

Cada resposta diz onde a página ficou (`url`, `title`, `tabs`) e o que aconteceu durante o comando, em `happened`: um aviso do site, uma aba nova, um download, um pedido de arquivo. Quem não vê a tela fica sabendo por ali. O que o site manda imprimir aparece como um download em PDF. O texto que um botão **Copiar** do site copia aparece em `copied`. Um campo obrigatório que ficou em branco aparece como `field`, com o motivo. Um link que abriria um aplicativo do aparelho, como `whatsapp://`, aparece como `app` e não leva a lugar nenhum: procure na página o caminho pelo navegador. Um envio que o site recusou aparece como `refused`, com o nome do endereço e o código, se houver: a tela costuma ficar parada, e o site pode estar bloqueando o endereço de internet por onde o sistema sai.

Um aviso do site (`alert`, `confirm`) trava a página. O comando que o provocou responde `interrupted: true`, com o aviso em `dialog`, e os comandos seguintes são recusados com `dialog_open` até alguém responder com `onedoor dialog`.

`download` espera o arquivo terminar de baixar, por até 2 minutos ou o que `--wait` disser. Enquanto espera, o comando avisa o serviço de que a abertura está em uso, e o prazo sem uso não a fecha no meio do download. O arquivo é gravado com o nome que o site deu, na pasta atual ou na pasta de `--out`, que precisa existir. `--out` também aceita o nome do arquivo novo. Um arquivo que já existe só é trocado com `--force`. Os arquivos de uma abertura são apagados da máquina quando ela fecha: baixe antes de fechar. `discard` apaga antes disso. O que o site baixa em uma abertura pode somar até 500 MB, e o que é enviado a ele também. Apagar devolve o espaço. Um download que passa disso é interrompido, e um envio é recusado com `too_large`.

## Anotar

```bash
onedoor note 3                         # as anotações do sistema
onedoor note 3 "O relatório de notas demora cerca de 20 s para abrir."
onedoor note 3 --remove 5              # remove a anotação 5
```

As anotações ficam no cadastro e voltam em todo `open`. Servem para a próxima IA, e para a mesma IA em outro dia, não precisar descobrir o caminho de novo. Anote o que economiza tempo: onde fica cada coisa, o que demora, o que não fazer. Cada sistema guarda até 40 anotações de até 1.000 caracteres. Pessoas leem e escrevem as mesmas anotações pela página, em **Configurar**.

Não anote senha, código de acesso nem dado de pessoa. As anotações aparecem para todos que usam a página.

## Cadastro e configurações

`add`, `edit`, `remove` e `forget` fazem o mesmo que a página. Em `add` e `edit`, `--exit` escolhe por onde o sistema vai à internet, como a seção seguinte explica. `remove` apaga o cadastro, o login guardado e as anotações. `forget` apaga só o login guardado. Nos dois casos, o usuário e a senha vão junto.

`settings` mostra quem recebe os avisos e por onde eles saem. `settings set --to ""` esvazia a lista, e os avisos ficam desligados. `settings set` muda o que for informado. `settings check` entra no servidor de envio com o usuário e a senha guardados, sem enviar nada. `settings test` envia a mensagem de teste. A senha do servidor de envio nunca aparece em resposta nenhuma: `password` é só `true` ou `false`. Ela vale para o servidor e o usuário com que foi informada: `settings set --host` ou `--user` com outro valor pede `--password-stdin` no mesmo comando, ou a recusa é `password_required`.

## Saídas para a internet

Um sistema vai à internet pelo caminho da máquina em que a One Door roda. Quando um site só atende quem vem de outro lugar, a pessoa cadastra uma **saída**, que é o endereço de um proxy, como o de uma VPN, e escolhe quais sistemas passam por ela:

```bash
onedoor exits add --name VPN --url http://127.0.0.1:8888
onedoor exits check VPN                  # ela responde?
onedoor edit 3 --exit VPN                # vale a partir da próxima abertura
onedoor exits                            # todas, com os sistemas que passam por cada uma
onedoor edit 3 --no-exit                 # volta ao caminho da máquina
```

A saída é dada pelo número ou por um pedaço do nome. O endereço começa com `http://` ou `socks5://`, termina com a porta e não leva usuário nem senha.

`exits check` pede à saída que chegue ao site do primeiro sistema que passa por ela, e `reached` traz o nome dele. Sem nenhum sistema, confere só se ela responde, e `reached` vem `null`. Se ela não serve, a recusa é `exit_down`:

| `reason` | O que houve |
| --- | --- |
| `silent` | Ninguém respondeu. A VPN ou o proxy está fora do ar, ou o endereço está errado |
| `protocol` | Quem responde ali não é um proxy daquele tipo |
| `login` | O proxy pede usuário e senha |
| `site` | O proxy respondeu e não chegou ao site. `status` traz o código que ele deu, se deu algum |

**A mesma pergunta é feita a cada abertura.** Se a saída não serve, o navegador nem é ligado, e `open` responde `not_opened`, com `result: "exit_down"`, `exit`, `reason` e, às vezes, `status`. O sistema nunca vai por outro caminho sozinho.

**Uma IA só troca a saída de um sistema quando a pessoa pede.** Uma saída que caiu ou um site que recusou não é motivo: com a troca, o site passa a ver outro endereço de internet e pode pedir login de novo.

## Segredos

Um texto que não pode aparecer na linha de comando entra pela entrada padrão:

```bash
printf '%s' "$SENHA" | onedoor fill 12 e7 --stdin
printf '%s' "$SENHA" | onedoor settings set --password-stdin
printf '%s\n%s\n' "$USUARIO" "$SENHA" | onedoor login 3 --stdin
```

Um argumento de linha de comando fica visível para as outras contas da máquina e para o histórico do terminal. A entrada padrão não, e a quebra de linha do fim é descartada. `note` e `eval` também aceitam `--stdin`, para textos longos ou que começam com hífen.

**No PowerShell do Windows,** os acentos viram `?` antes de chegar ao comando, e `< arquivo` não existe. Rode a primeira linha uma vez em cada terminal e mande o arquivo com `Get-Content`:

```powershell
$OutputEncoding = [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
Get-Content -Encoding UTF8 senha.txt | onedoor fill 12 e7 --stdin
```

O texto tem de chegar em UTF-8. Em outra codificação ele é recusado com o código 2, em vez de entrar com letras trocadas.

A One Door não guarda nem registra o que é digitado em um campo. Quando um `fill` falha, a recusa não repete o texto. Em `snapshot`, um campo de senha preenchido aparece como `(password hidden)`.

## Recusas

Uma recusa sai em JSON, com `error` e, quando há o que dizer, `detail` (o motivo em uma frase) e `hint` (o que fazer). O código de saída é 1.

| `error` | Significado |
| --- | --- |
| `busy` | Outro sistema está aberto. Use `--wait`, ou trabalhe na abertura que já existe |
| `login_required` | O site pede login, e uma pessoa precisa entrar pela página. `notes` traz as anotações do sistema |
| `not_opened` | A abertura terminou antes de ficar pronta. `result` diz como: `start_failed`, `crashed`, `memory` e os demais. Com `exit_down`, a saída para a internet do sistema não serviu, e `exit` e `reason` dizem qual e por quê |
| `timeout` | O sistema não abriu no prazo, ou a ação não aconteceu. `detail` diz o que estava no caminho |
| `opening_closed` | A abertura já terminou. `result` diz como. Abra de novo |
| `not_ready` | A abertura ainda não aceita comandos. `state` diz em que ponto está. `signing` é a One Door entrando com a senha guardada: tente de novo em alguns segundos |
| `nothing_open` | `current` foi usado sem nada aberto |
| `ref_not_found`, `bad_ref` | A referência não existe mais, ou não tem a forma `e12` ou `f1e12` |
| `dialog_open` | O site está com um aviso aberto |
| `ambiguous`, `not_found` | Mais de um sistema combina com o nome, ou nenhum |
| `load_failed` | A página não carregou. `detail` traz o código `ERR_…`. Os que começam com `ERR_PROXY`, `ERR_TUNNEL` e `ERR_SOCKS` falam da saída do sistema, ou do proxy da máquina, e não do site |
| `no_file_request`, `no_download`, `download_failed`, `too_large`, `disk_full` | Arquivos: o site não pediu, não baixou, o download falhou, passou do teto, ou falta espaço no disco |
| `mail_not_configured`, `no_recipients`, `mail_failed` | Mensagem de teste: falta o servidor, falta quem receba (`--to` dá um endereço só para o teste), ou o envio falhou (`reason` diz por quê) |
| `login_unknown` | Ninguém entrou com usuário e senha naquele sistema ainda, ou não dá para repetir o login. Os campos não são conhecidos |
| `login_not_saved` | Não há usuário e senha guardados |
| `login_password_required` | A linha da senha veio vazia, e não há uma guardada |
| `password_required` | O servidor de envio ou o usuário mudou, e a senha guardada não segue junto. Informe-a com `--password-stdin` |
| `exit_unknown`, `exit_ambiguous` | Nenhuma saída tem aquele número ou aquele nome, ou mais de uma tem. Veja `onedoor exits` |
| `exit_in_use` | A saída não é excluída enquanto algum sistema passa por ela. `systems` diz quais |
| `exit_down` | Em `exits check`, a saída não serviu. `reason` diz por quê |

Os outros códigos estão nos manuais do [servidor](./server/main.md), da [operação](./server/operate.md), do [envio](./server/mail.md) e do [banco](./server/store.md).

## Códigos de saída

| Código | Significado |
| --- | --- |
| 0 | Resposta normal |
| 1 | Houve uma recusa ou uma falha. A recusa sai em JSON, com `error` |
| 2 | Uso inválido: comando, opção ou número de argumentos errado. A mensagem sai no erro padrão |
| 3 | A One Door está desligada, usa outra pasta de dados ou foi ligada por outra conta |

## Quem pode usar

O comando fala com a One Door por um canal que é só da conta que a ligou: um arquivo na pasta de dados, no Linux e no macOS, ou um pipe de nome sorteado, no Windows. Outra conta da mesma máquina recebe o código 3. De longe, use SSH com a mesma conta, como mostra o [guia do servidor](./docs/server.md).

## Diferença para a página

A página e o comando usam os mesmos pedidos. O serviço trata como IA quem chega pelo canal do comando e como pessoa quem chega pela página, e isso muda três coisas:

- Uma IA não troca o sistema que uma pessoa está usando: ela espera a vez.
- O aviso por e-mail só existe para a abertura de uma IA. Uma pessoa vê a tela de login e entra.
- A anotação feita pelo comando fica assinada como de uma IA.

Fora isso, o que a página pode, o comando também pode, sem pedir confirmação. As telas guardadas para reconhecer o login nunca saem do serviço, nem por este comando.
