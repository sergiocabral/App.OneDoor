# helpers.js: apoio dos testes

`helpers.js` sobe uma One Door de verdade em pastas temporárias e conversa com ela pelos mesmos caminhos da página e do comando. Os grupos `flow`, `browser`, `journey` e `cage` usam este arquivo. O que cada grupo garante está no [índice dos testes](./README.md).

## startServer

`startServer({ env, prepare })` cria uma pasta de dados temporária, escolhe uma porta livre e inicia `server/main.js` como processo separado. Só devolve depois que o log traz `is ready`. Se o servidor sair antes disso, o erro mostra o fim do log. `prepare(pasta)`, se vier, roda antes: é como um teste põe um banco antigo no lugar.

O ambiente do servidor de teste parte do ambiente do próprio teste, mais:

| Variável | Valor |
| --- | --- |
| `ONEDOOR_DATA` | A pasta temporária |
| `ONEDOOR_PORT` | A porta livre, para a página de mentira e o Chromium do percurso |
| `ONEDOOR_TICK_MS` | `100`, para os prazos curtos dos testes valerem |
| O que vier em `env` | Sobrepõe o resto |

O objeto devolvido:

| Campo | Uso |
| --- | --- |
| `api(method, path, body)` | Pedido pelo canal da conta, como o comando |
| `web(method, path, body, headers)` | Pedido pela porta, como a página |
| `command(args, { input, cwd })` | Roda o [comando](../onedoor.md), como uma IA o chama no terminal, e devolve `code`, `out` e `err`. `input` entra pela entrada padrão, e `cwd` é a pasta em que o comando roda (por padrão, a temporária) |
| `raw(target, method, path, body, { chunked, headers })` | Pedido que não é JSON: envia um arquivo ou recebe um. `target` é `web` ou `local`. Com `chunked`, o envio vai em pedaços, sem anunciar o tamanho. Devolve `status`, `headers` e `data` (os bytes) |
| `viewer()` | Uma página de mentira, descrita abaixo |
| `state()` | A situação atual |
| `system(name)` | Um sistema da situação, pelo nome |
| `add(input)` | Cadastra um sistema e falha se a API recusar |
| `opening(check, ms, what)` | Espera a abertura atual passar em `check` |
| `halt()` | Desliga o servidor pelo canal, como `onedoor stop` |
| `restart()` | Desliga e liga de novo com a mesma pasta de dados |
| `stop()` | Desliga e apaga a pasta |
| `logs()` | Tudo o que o servidor escreveu |
| `pid()` | O número do processo do servidor |
| `url`, `port`, `dir`, `data` | Endereço e pastas, para conferências diretas |

`api` e `web` devolvem `status`, `body` (já como objeto, quando é JSON) e `headers`.

## viewer

`server.viewer()` devolve uma página de mentira. Ela faz o papel de `web/app.js` sem navegador: abre o WebSocket da tela, guarda o que chega e manda teclado e mouse.

| Campo | Uso |
| --- | --- |
| `seen.state` | A última situação recebida |
| `seen.frames`, `seen.lastFrame` | Quantos quadros chegaram e o último |
| `seen.messages` | As outras mensagens: `ended`, `notice`, `cursor`, `clip` |
| `seen.closed` | Se a conexão foi fechada |
| `ready()` | Espera a conexão e a primeira situação |
| `watch(on)` | Começa ou para de ver a tela |
| `type(text)`, `key(key, code)`, `click(x, y)` | Texto pronto, uma tecla apertada e solta, e um clique com o botão esquerdo |
| `send(message)` | Qualquer outra mensagem |
| `close()` | Fecha a conexão |

## startMail

`startMail({ user, password })` sobe um servidor de e-mail de mentira em uma porta livre de `127.0.0.1`. Ele fala o suficiente de SMTP para o `nodemailer` de verdade entregar uma mensagem: `EHLO`, `AUTH PLAIN` e `AUTH LOGIN`, `MAIL`, `RCPT`, `DATA` e `QUIT`.

| Campo | Uso |
| --- | --- |
| `port`, `user`, `password` | O que informar nas **Configurações** do teste. Por padrão, `avisos@escola.test` e `senha-de-teste` |
| `messages` | As mensagens aceitas: `from`, `to`, `authed`, `subject`, `sender` e `text` |
| `logins` | Os usuários que tentaram entrar, na ordem |
| `close()` | Derruba as conexões e encerra |

Só o usuário e a senha certos entram. Sem entrar, `MAIL` é recusado. Um destinatário que começa com `recusado@` é recusado com "caixa inexistente", para testar o envio que o servidor não aceita.

`readMail(texto)` lê uma mensagem como o servidor a recebeu e devolve `subject`, `sender` e `text`, já sem a codificação do transporte. O teste confere o texto com acento como a pessoa o leria.

## Outras funções

| Função | Uso |
| --- | --- |
| `until(check, ms, what)` | Repete `check` a cada 60 ms até devolver algo verdadeiro. No fim do prazo, falha com `timeout waiting for <what>` e o último erro visto |
| `sleep(ms)` | Espera fixa. Prefira `until` |
| `freePort()` | Uma porta livre em `127.0.0.1` |
| `request(target, method, path, body, headers)` | O pedido HTTP usado por `api` e `web` |
| `browsersAlive(server)` | Os processos do navegador daquela One Door ainda em execução |
| `noBrowser(server)` | Confere que não sobrou nenhum depois de fechar |

## Regras que não são óbvias

- **Processo morto que ainda não foi recolhido também não conta.** Ele já terminou e não ocupa memória. No Linux, cada linha devolvida traz o número do processo, o nome, o estado, o papel do processo no Chromium e o grupo de controle, para ajudar a entender uma sobra.
- **Um processo encerrado pelo teto de memória leva um instante para sumir.** O grupo de controle some na hora, e os processos, já mortos, ainda aparecem por um momento. O teste do teto espera por `browsersAlive` vazio em vez de conferir uma vez só.
- **No Windows, um auxiliar do navegador pode sair depois.** Ele mede o processador logo que o navegador abre e só termina quando acaba a conta, o que já levou 15 s. `noBrowser` exige que o processo principal tenha saído na hora e espera pelo auxiliar.
- **`browsersAlive` só vê o que é do teste.** Ele procura a pasta temporária daquela One Door na linha de comando de cada processo e, no Linux, também no ambiente. Navegadores de outros testes, ou os seus, não contam.
- **`viewer` usa o `WebSocket` do próprio Node.** Não depende do pacote `ws`, que é o do servidor.
- **O servidor é desligado pelo canal, e não por um sinal.** No Windows um sinal o mataria sem ele fechar nada.
- **`stop` apaga tudo.** Perfis, banco e canal do teste somem com a pasta temporária.
- **O servidor de e-mail de mentira não cifra a conexão.** A One Door só aceita isso para a própria máquina, e é o caso: ele escuta em `127.0.0.1`. A regra de que a senha não viaja aberta para fora é conferida no grupo `unit`, direto nas opções passadas ao `nodemailer`.
- **O comando roda na pasta temporária.** `screenshot` e `download` gravam na pasta atual quando não recebem `--out`, e um teste não pode deixar arquivo no checkout.
