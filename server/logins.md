# logins.js: usuário e senha guardados

Cada sistema pode ter um usuário e uma senha guardados, para a One Door entrar quando o site pedir login. `logins.js` guarda os passos gravados por [signin.js](./signin.md), cifra os valores com [secret.js](./secret.md) e controla a pausa depois de uma falha. A [fila](./queue.md) pergunta a ele se pode tentar e conta como terminou.

Em um site que já lembra o usuário e a senha, os passos são só o clique no botão de entrar. Aí não há valor nenhum: o que fica cifrado são os passos, com os valores em branco, e `view` diz `click`.

## O que fica no banco

Uma linha por sistema na tabela `logins` do [banco](./store.md):

| Coluna | Conteúdo |
| --- | --- |
| `steps` | Os passos para entrar: campos, botões e opções. Nenhum valor |
| `refused` | Por que não dá para repetir: `code` ou `keypad` |
| `sealed` | Os passos e os valores, juntos e cifrados, com o nome `onedoor-login-<sistema>` |
| `saved_at`, `used_at` | Quando foi guardado e quando entrou pela última vez |
| `paused`, `paused_at` | Por que a entrada automática parou, e quando |

Os passos vão cifrados junto com os valores de propósito. A senha só é digitada nos campos e no endereço com que foi guardada: trocar os passos no banco não a leva para outro site.

## O que sai (`view`)

| Campo | Significado |
| --- | --- |
| `can` | Há passos gravados: dá para guardar |
| `why` | Por que não dá: `code`, `keypad` ou `null` |
| `fields` | Os campos a preencher: `{ key, secret, label }`. Nenhum, quando os passos são só o clique |
| `click` | `true` quando entrar é só clicar no botão do site. Fora disso, a chave não vem |
| `saved`, `savedAt`, `usedAt` | Se há valores guardados, desde quando, e a última vez em que entraram |
| `paused`, `pausedAt` | A pausa, se houver |

O usuário e a senha nunca saem, por nenhuma rota.

## Pausa

A senha guardada é apresentada uma vez por queda. Se não resolver, a entrada automática para até alguém agir. Insistir bloquearia a conta em muitos sites.

| `paused` | O que houve |
| --- | --- |
| `refused` | O site recusou |
| `changed` | A tela de entrada mudou, ou os campos agora são outros |
| `unsure` | A senha foi digitada e veio uma tela desconhecida, como um pedido de código |
| `retyped` | A senha guardada estava em dúvida (`unsure`) e alguém digitou uma pela tela |
| `secret` | O texto cifrado não abre com a chave que está na pasta de dados |
| `stopped` | A tentativa foi interrompida duas vezes seguidas |

A pausa sai quando alguém guarda outros valores, clica em **Tentar na próxima abertura**, entra com a ajuda da senha guardada (o código depois dela, por exemplo) ou pede uma tentativa que dá certo. Um pedido feito por alguém passa por cima da pausa.

**A dúvida sai sozinha, com prova.** Se o sistema abre já dentro, é usado e chega ao fim da abertura sem pedir login, e ninguém digitou uma senha desde a dúvida, foi a guardada que o site aceitou: `settled` tira a pausa `unsure`. Quem decide que houve essa prova é a [fila](./queue.md), no fim da abertura. Abrir dentro não basta: há sites que mostram a tela de dentro com a sessão vencida. Se alguém digitou uma senha pela tela nesse meio-tempo, já não dá para saber qual das duas o site aceitou: `retyped` troca a pausa, e ela só sai com uma pessoa. A senha recusada também só volta com uma pessoa.

## Funções

| Função | O que faz |
| --- | --- |
| `learn(id, visto, { stale })` | Guarda os passos de um login confirmado. Se os campos são os mesmos no mesmo endereço, os valores guardados passam para os passos novos. Devolve `alone` quando a One Door volta a entrar sozinha por eles, sem mais nada a pedir |
| `offers(id)` | Vale oferecer para guardar: há passos, e nada guardado ou uma pausa |
| `save(id, valores)` | Cifra e guarda. Campo em branco mantém o valor guardado |
| `forget(id)` | Apaga os valores. Os passos ficam |
| `resume(id)` | Tira a pausa |
| `ready(id, pedido)` | Pode tentar agora? |
| `begin(id)`, `finish(id, fim, antes)` | Abre os valores para uma tentativa e registra como ela terminou |
| `proved(id)` | O login foi confirmado e o que entrou foi a senha guardada. Não vale para a pausa `retyped` |
| `settled(id)` | O sistema abriu já dentro, foi usado e ficou dentro: a dúvida sobre a senha guardada acabou |
| `retyped(id)` | Alguém digitou uma senha pela tela enquanto a guardada estava em dúvida |

## O que `learn` faz com o que já estava guardado

`stale` diz que o que estava guardado acabou de não servir nesta queda, sem nem chegar a ser apresentado: a tela mudou, a entrada estava em pausa ou o texto cifrado não abre. O que a pessoa fez para entrar vale mais do que ele.

| O que estava guardado | O que se viu agora | O que acontece |
| --- | --- | --- |
| Nada cifrado | Qualquer coisa | Os passos ficam como oferta, para a pessoa aceitar ou guardar os valores |
| Usuário e senha | Passos com os mesmos campos | Os valores passam. Só a pausa `changed` sai junto. Com `stale` e sem pausa, devolve `alone` |
| Usuário e senha | Passos com outros campos | Pausa `changed`: a pessoa informa de novo |
| Usuário e senha | Só parte dos campos, sem `stale` | Nada: o site lembrou o usuário, e os passos antigos continuam |
| Usuário e senha | Só o clique, com `stale` | O clique toma o lugar, e o usuário e a senha saem: não têm mais onde entrar. Devolve `alone` |
| Usuário e senha | Só o clique, sem `stale` | Nada: sem uma falha agora há pouco, os passos com o usuário e a senha continuam valendo |
| Só o clique | O mesmo clique | Uma pausa que houvesse sai, porque o clique acabou de dar certo |
| Só o clique | Outro clique | O novo toma o lugar |
| Só o clique | Passos com campos | O que estava guardado é apagado, e a pessoa informa o usuário e a senha |

## Regras que não são óbvias

- **A pausa é escrita antes da tentativa.** Se a máquina cair no meio, fica a marca `interrupted`, que não aparece em `view`. A abertura seguinte tenta mais uma vez. Se ela também for interrompida, vira `stopped`.
- **Sem senha apresentada, nada muda.** Um campo que não apareceu não gasta a tentativa nem prova nada.
- **Mudar os passos não tira a pausa.** Ver outra tela de entrada não prova que a senha está certa.
- **O log diz só o resultado,** como `saved login of Escola: refused`. Nenhum valor. Em dúvida, ele diz também que tipo de tela veio depois, sem nada do site: se o endereço é o mesmo, se é um que o uso já tinha pedido (`an address the use had asked for`) ou outro (`another address`), se a tela parece uma de login, quantos tipos de campo há e se algum esconde o texto. É o que explica a dúvida a quem for olhar. Quando a entrada foi reconhecida pela volta a uma página pedida, o log diz isso. Nenhum endereço é escrito.
- **Uma versão anterior lê o que esta guarda.** A pausa `retyped` é um texto como os outros, e uma versão que não a conhece a mostra como pausa comum. Os passos que só têm o clique terminam em um passo chamado `press`, que ela não conhece: a tentativa dela não aperta nada, termina em dúvida sem apresentar a senha, e a tela fica com quem abriu. Ao atualizar de novo, esses passos voltam a valer.
