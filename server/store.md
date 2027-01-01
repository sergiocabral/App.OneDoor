# store.js: o banco

O cadastro fica em um arquivo SQLite, `onedoor.db`, aberto com o módulo `node:sqlite` do próprio Node. Não há servidor de banco nem dependência a mais. O [servidor](./main.md) abre o arquivo uma vez, e a [fila](./queue.md) lê e grava por ele.

O banco usa o modo WAL, chaves estrangeiras ligadas e espera de até 4 s por uma trava.

A versão do desenho das tabelas fica em `user_version` e hoje é 2, o valor da constante `SCHEMA`. Uma mudança que impede a volta a uma versão anterior do programa entra como um novo bloco `if (version < N)` em `openStore`, e `SCHEMA` sobe junto.

Uma tabela a mais não impede a volta: a versão anterior ignora o que não conhece. Por isso `notes`, `alerts`, `logins`, `exits` e `system_exits` são criadas com `CREATE TABLE IF NOT EXISTS` a cada início, sem subir o número.

A passagem do 1 para o 2 lê o banco das versões anteriores à 1.0, em que cada sistema tinha uma coluna para a VPN. Ela sai, e o resto fica como estava.

Um arquivo com versão maior que `SCHEMA` foi escrito por uma versão mais nova do programa. É o que acontece quando alguém volta a uma antiga. Nesse caso `openStore` falha com `the database is from a newer version`, o servidor não inicia e o arquivo fica como estava. É melhor não iniciar do que estragar os dados.

## Tabelas

| Tabela | O que guarda |
| --- | --- |
| `systems` | Um cadastro por linha: nome, endereço, estado do login, as telas guardadas e as datas |
| `types` | Os tipos de cada sistema, um por linha. Somem junto com o sistema |
| `openings` | Cada pedido de abertura: quem pediu, quando começou e terminou, como terminou e o pico de memória |
| `settings` | Pares de chave e valor em JSON. Hoje são duas chaves, `mail` e `address`, descritas no [manual do envio](./mail.md) |
| `notes` | As anotações de cada sistema: o texto, quem escreveu (`person` ou `ai`) e quando. Somem junto com o sistema |
| `alerts` | Uma linha por sistema cujo aviso de login caído já saiu nesta queda. Some junto com o sistema |
| `logins` | Como a One Door entra sozinha em cada sistema: os passos, o usuário e a senha cifrados e a pausa depois de uma falha. As colunas estão no [manual dos logins](./logins.md). Some junto com o sistema |
| `exits` | As saídas para a internet: o nome e o endereço do proxy |
| `system_exits` | Por qual saída um sistema vai. Sem linha aqui, ele vai pelo caminho da máquina. Some junto com o sistema |

## Regras do cadastro

| Campo | Regra | Recusa |
| --- | --- | --- |
| Nome | Obrigatório, até 60 caracteres. Espaços repetidos viram um | `name_required`, `name_too_long` |
| Nome | Único sem contar acento, maiúsculas e espaços: "Escola Modelo" e "escola  modelo" são o mesmo nome | `name_taken` |
| Endereço | Sem `http://` ou `https://` na frente, ganha `https://`. Só esses dois protocolos, sem usuário e senha no endereço, até 2.000 caracteres | `url_required`, `url_invalid` |
| Tipos | Lista ou texto separado por vírgula. Cada tipo vira minúsculas sem acento, com hífen no lugar de espaços e símbolos. Até 30 caracteres cada, até 8 por sistema, sem repetição, em ordem alfabética | `type_too_long`, `too_many_types` |

As recusas são erros da classe `Refusal`, com o código em `code` e, às vezes, dados em `extra`. O servidor transforma cada uma em resposta da API.

## Saídas para a internet

Uma saída é um proxy por onde um sistema pode ir no lugar do caminho da máquina, como o de uma VPN. Quem confere se ela serve é [exits.js](./exits.md).

| Campo | Regra | Recusa |
| --- | --- | --- |
| Nome | Obrigatório, até 30 caracteres | `exit_name_required`, `exit_name_too_long` |
| Nome | Único sem contar acento, maiúsculas e espaços, como o dos sistemas | `exit_name_taken` |
| Endereço | `http://` ou `socks5://`, a máquina e a porta, e nada depois dela. Sem protocolo, vale `http://` | `exit_url_invalid` |
| Endereço | Sem usuário e senha | `exit_url_login` |

Um sistema escolhe a saída pelo nome, em `exit`. Em branco, volta ao caminho da máquina. Um nome que não existe é recusado com `exit_unknown`, e nada do cadastro muda.

Uma saída em uso não é excluída: os sistemas dela iriam por outro caminho sem ninguém pedir. A recusa é `exit_in_use`, com os nomes em `systems`.

O endereço vai para a linha de comando do navegador, e ali uma vírgula ou um espaço diria outra coisa: dois caminhos, ou outra opção. Por isso `tidyExit` só aceita a forma exata, e o que vai para o banco é o endereço já arrumado.

## Anotações

Uma anotação é um texto livre sobre um sistema: onde fica cada coisa, o que evitar. Uma IA anota o caminho que descobriu, e a próxima não precisa descobrir de novo.

| Regra | Recusa |
| --- | --- |
| O texto é obrigatório. Espaços nas pontas saem, e as quebras de linha ficam | `note_required` |
| Até 1.000 caracteres | `note_too_long` |
| Até 40 anotações por sistema | `too_many_notes` |
| O sistema precisa existir | `not_found` |

Cada anotação guarda quem escreveu: `ai` para quem chegou pelo canal do comando, `person` para quem usou a página.

## Estado do login

| Estado | Significado |
| --- | --- |
| `new` | Nunca teve um **Já entrei** confirmado |
| `connected` | Da última vez que foi vista, a tela era a de dentro |
| `login` | Da última vez que foi vista, a tela pedia login |

`asks` é uma marca à parte: o site pede login a cada abertura, e o teste de fechar e abrir não roda para ele.

## Funções

| Função | O que faz |
| --- | --- |
| `systems()`, `system(id)` | Todos os sistemas, em ordem de nome, ou um só. Cada um vem com os tipos, as telas guardadas, o nome da saída (`exit`, ou `null`) e a quantidade de anotações (`notes`) |
| `find({ type, name })` | Sistemas com aquele tipo e com aquele trecho no nome. Os dois filtros são opcionais |
| `types()` | Todos os tipos em uso, para a página sugerir |
| `add(input)`, `update(id, input)` | Cadastra e altera. `update` mantém o que não veio |
| `exits(name)`, `exit(id)` | As saídas, todas ou as que têm aquele trecho no nome, ou uma só. Cada uma vem com os nomes de quem a usa, em `systems` |
| `exitOf(id)` | A saída de um sistema, ou `null` |
| `addExit(input)`, `updateExit(id, input)`, `removeExit(id)` | Cadastram, alteram e excluem uma saída. `updateExit` mantém o que não veio |
| `remove(id)` | Apaga o cadastro e os tipos dele |
| `setState(id, state)` | Muda o estado do login e anota a hora da conferência. Ao passar para `connected`, apaga o registro do aviso: a queda acabou |
| `saveScreens(id, { outside, inside, asks })` | Grava as telas guardadas e a marca `asks`. Campo que não veio não muda |
| `forget(id)` | Volta o sistema a `new`, sem telas, sem `asks`, sem a hora da conferência, sem o registro do aviso e sem o usuário e a senha guardados. As anotações ficam |
| `login(id)` | A linha de `logins` do sistema, ou `null` |
| `saveSteps(id, steps, refused)` | Grava os passos para entrar, ou o motivo de não haver como. Os valores cifrados ficam como estavam |
| `saveLogin(id, sealed)`, `forgetLogin(id)` | Gravam ou apagam os valores cifrados. Os dois tiram a pausa. Os passos ficam |
| `pauseLogin(id, code)`, `usedLogin(id)` | Escrevem ou tiram a pausa, e registram que a senha guardada entrou |
| `alerted(id)`, `setAlerted(id)` | Dizem quando saiu o aviso desta queda (ou `null`) e registram que saiu |
| `notes(id)`, `addNote(id, text, actor)`, `removeNote(id, n)` | Listam as anotações, da mais antiga para a mais nova, acrescentam uma e removem uma |
| `ask(system, actor)` | Registra um pedido de abertura e devolve o número dele |
| `started(id, systemId)` | Marca o início, uma vez só, e a última abertura do sistema |
| `ended(id, result, peakMb)` | Marca o fim, uma vez só |
| `opening(id)`, `history(limit)` | Uma abertura, ou as terminadas, da mais nova para a mais antiga (1 a 500, padrão 50) |
| `closeLeftovers()` | Marca como `restart` as aberturas sem fim. O servidor chama ao iniciar |
| `setting(key, fallback)`, `setSetting(key, value)` | Leem e gravam uma configuração |

## Regras que não são óbvias

- **Os números não são reaproveitados.** Um sistema excluído não cede o número a outro. O perfil do navegador fica em uma pasta com esse número, e um número repetido entregaria o login de um site a outro cadastro.
- **O histórico sobrevive à exclusão.** `openings` guarda o nome do sistema na hora do pedido e não tem ligação obrigatória com `systems`.
- **`started` e `ended` só gravam a primeira vez.** O teste do **Já entrei** reinicia o navegador sem mudar a hora de início, e um fim duplicado não troca o motivo.
- **As telas guardadas são JSON dentro de `systems`**, nos campos `outside` e `inside`. O formato de cada uma está em [session.md](./session.md). Nelas há rótulos de botões e campos, nunca o que foi digitado.
- **O banco não guarda perfis nem cookies.** Eles ficam em pastas ao lado, que o servidor apaga ao esquecer o login ou excluir o sistema.
- **Uma versão anterior à 1.3 não conhece as saídas.** Quem volta a uma delas abre todos os sistemas pelo caminho da máquina, sem aviso. As saídas continuam no banco para quando a nova voltar.
- **Esquecer o login não apaga as anotações.** Elas falam do sistema, não do login. Só excluir o sistema as apaga.
- **As senhas estão no banco, cifradas.** O que está em `settings` (o servidor de envio) e em `logins` (cada sistema) só abre com a chave que está na pasta de dados, como explica o [manual dos segredos](./secret.md). Uma cópia só do banco não leva senha nenhuma.
