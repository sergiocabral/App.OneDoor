# fake-driver.js: processo de abertura de mentira

O grupo `flow` testa a fila, a API e a tela compartilhada sem navegador. No lugar de [driver.js](../server/driver.md), o servidor de teste inicia este arquivo, apontado por `ONEDOOR_DRIVER`. Ele responde aos mesmos comandos e manda os mesmos eventos, com telas inventadas. Assim os testes da fila rodam em segundos e não dependem do Chromium.

## O endereço escolhe o comportamento

A primeira parte do nome do site, no endereço do cadastro, diz como o processo se comporta:

| Endereço | Comportamento |
| --- | --- |
| `https://keeps.test/` | Site que guarda o login. Depois de entrar, a tela de dentro volta na abertura seguinte |
| `https://asks.test/` | Site que pede login a cada abertura. Começa sempre na tela de fora |
| `https://same.test/` | Site igual por dentro e por fora. A leitura traz o mesmo endereço e os mesmos rótulos nos dois lados |
| `https://dead.test/` | A carga falha. A leitura volta com `ERR_NAME_NOT_RESOLVED` |
| `https://fail.test/` | O navegador não inicia. `start` falha com `browser_failed` |
| `https://slow.test/` | `start` demora 1,2 s |
| `https://resume.test/` | Mostra a tela de login enquanto retoma a sessão. A tela de dentro só aparece depois de `steady` |
| `https://greets.test/` | Lembra o login como `keeps` e abre um aviso antes de mostrar qualquer coisa |
| `https://late.test/` | Lembra o login como `keeps`, e a primeira leitura demora 1,2 s: dá tempo de entrar antes dela |
| `https://passes.test/` | Lembra o login como `keeps`. Quando ele acaba, a primeira leitura traz uma página de passagem, e a tela de login só aparece depois de `steady`, que demora 0,7 s |

Qualquer outro nome se comporta como `asks`.

## "Digitar" muda a tela

O texto de um evento `x` é lido como um comando:

| Texto | Efeito |
| --- | --- |
| `login` | Passa para a tela de dentro, sem nada para gravar |
| `enter` | Entra com usuário e senha: `recorded` devolve os passos, com os campos **Usuário** e **Senha** |
| `enter-more` | O mesmo, com o campo **Escola** a mais |
| `enter-code` | Entra em um site que pede um código junto: `recorded` devolve `refused: "code"` |
| `press` | Entra só com o botão do site, que já lembrava o usuário e a senha: `recorded` devolve um passo só, o clique |
| `password` | Alguém digita em um campo de senha, sem entrar: sai o evento `keyed` |
| `half` | Entrou, e o site ainda grava o que precisa: a tela não é a de login nem a de dentro |
| `logout` | Volta para a tela de fora |
| `fall` | O mesmo, com o aviso de que a página mudou (`moved`): o login caiu no meio do uso |
| `account` | Vai para uma página de dentro que tem campos de senha, com `moved` |
| `refused` | O site recusa um envio, com o código 403 (`refused`) |
| `refused-first` | O mesmo, sem código: a recusa veio na pergunta que o navegador faz antes |
| `crash` | O processo termina com código 1, como um navegador que parou |
| `alert` | O site abre um aviso do tipo `confirm`, com o texto "Tem certeza?" |
| `tab` | O site abre mais uma aba |
| `file` | O site pede um arquivo (`file_asked`) |
| `copy` | O navegador copia "texto copiado" (`copied`) |
| `ask` | O pedido de arquivo fica esperando (`asked`), como depois de um clique no botão do site |
| `download` | O site baixa `relatório de março.csv`: o arquivo aparece na pasta `downloads` da abertura e o estado passa de `running` a `done` |
| `download-fail` | O download começa e falha |
| `download-slow` | O mesmo download, que leva 5 s para terminar |

## O que ele responde

- `settle` e `capture` devolvem uma leitura pronta, no formato de [session.js](../server/session.md): a tela de fora tem campo de senha e o botão "entrar"; a de dentro tem menu e o botão "sair".
- Com um aviso do site sem resposta, `capture` recusa com `dialog_open`, e `settle` devolve uma leitura vazia, com `blocked`.
- `recorded` devolve, uma vez, como alguém entrou desde a pergunta anterior, com a tela em que a senha foi digitada. Registra quantos rótulos tem cada tela de login que a fila mandou junto (`recorded`).
- `signin` registra os valores recebidos. Quando a abertura já esteve dentro, a fila manda `asked`, e ele registra se veio o instante e qual é o endereço. Termina conforme a senha: `errada` é recusada (`refused`), `codigo` leva a uma tela que pede um código (`unsure`, com a descrição do que veio depois), `muda` não acha os campos (`changed`, sem digitar), `sessao` encontra a sessão de volta (`entered`, sem digitar) e uma que começa com `demora` leva 1,5 s. Com `volta` e com `asked`, o site devolve quem entrou a uma lista de dentro que tem campo de senha, e a resposta traz `back`. Qualquer outra entra. Com um passo só, o clique, não há senha: ele entra, a não ser que o site tenha esquecido o usuário e a senha (`stuck`, no arquivo em que o site de mentira lembra o login), e aí termina em `changed` com o clique já dado. O teste também pode escrever em `stuck` como o clique termina: `refused`, ou `unsure`, com a descrição do que veio depois.
- `enter`, `enter-more` e `enter-code` mandam antes o evento `keyed`, como o observador de verdade faz quando alguém digita em um campo de senha.
- `screen` manda um quadro na hora e outro a cada 80 ms enquanto estiver ligado. O quadro é sempre o mesmo JPEG mínimo.
- `nav` só registra o pedido. A ação `fault` falha com o código `EACCES`, como o sistema operacional falharia: é o que testa a resposta a uma falha interna. `tab` registra e, ao fechar, tira uma aba da lista. `dialog` registra e avisa que o aviso do site foi respondido. Sem `id` e sem aviso aberto, recusa com `no_dialog`.

## Os comandos de quem opera sem ver

Os comandos de [operate.js](../server/operate.md) ficam registrados e devolvem respostas fixas, com `url`, `title` e `tabs` como o processo de verdade:

| Comando | Resposta |
| --- | --- |
| `snapshot` | Duas linhas: o título e o botão **Sair** por dentro, o campo de e-mail e o botão **Entrar** por fora |
| `read` | "Painel" por dentro e "Acesse sua conta" por fora |
| `click` | Nada. Na referência `e9`, abre o aviso "Tem certeza?" e responde `interrupted`, com o aviso |
| `fill` | Nada. Na referência `e2` com o texto `entrar`, passa para a tela de dentro |
| `select`, `scroll`, `eval`, `tabs` | Uma resposta no formato de verdade. `eval` de `document.title` devolve o título |
| `screenshot` | Um PNG mínimo, de 67 bytes. Com `full`, vem marcado como cortado |
| `goto` | Vai ao endereço. Com `cai` no endereço, o login cai no meio do comando |
| `upload` | Registra o nome e o conteúdo de cada arquivo recebido e encerra o pedido de arquivo |
| `discard` | Registra os números recebidos e apaga os arquivos da pasta `downloads` |

Qualquer comando com a referência `e404` é recusado com `ref_not_found`. Com um aviso do site sem resposta, todos são recusados com `dialog_open`, e a recusa leva o aviso em `extra`.

## O registro

Com `FAKE_LOG` definido, cada passo vira uma linha JSON nesse arquivo: o início (com a pasta do cache, o tamanho da tela e a saída para a internet recebidos), cada evento de teclado e mouse e cada pedido de navegação, aba e aviso. O teste lê o arquivo por `server.fake()`, definido em `flow.test.js`, para conferir o que chegou ao processo.

O servidor só repassa as variáveis `FAKE_*` ao processo quando `ONEDOOR_DRIVER` está definido.

## Regras que não são óbvias

- **O login de `keeps`, `greets`, `late` e `passes` fica em um arquivo dentro do perfil** (`fake.json`). Por isso **Esquecer login**, que apaga a pasta do perfil, também faz este processo esquecer.
- **Ele escreve um arquivo na pasta do cache** (`copia`) **e outro no perfil** (`Default/Sessions/Tabs_1`), como o navegador faria. É como o teste confere que os dois somem com a abertura.
- **O grupo `flow` roda sem teto de memória.** Quem testa o teto é o grupo `cage`, com o processo de verdade.
- **Mudou um comando ou um evento em `driver.js`? Mude aqui também.** Os dois precisam falar a mesma língua, ou os testes da fila passam a testar outra coisa.
