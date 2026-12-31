# logins.js: usuário e senha guardados

Cada sistema pode ter um usuário e uma senha guardados, para a One Door entrar quando o site pedir login. `logins.js` guarda os passos gravados por [signin.js](./signin.md), cifra os valores com [secret.js](./secret.md) e controla a pausa depois de uma falha. A [fila](./queue.md) pergunta a ele se pode tentar e conta como terminou.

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
| `fields` | Os campos a preencher: `{ key, secret, label }` |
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
| `secret` | O texto cifrado não abre com a chave que está na pasta de dados |
| `stopped` | A tentativa foi interrompida duas vezes seguidas |

A pausa sai quando alguém guarda outros valores, clica em **Tentar na próxima abertura**, entra com a ajuda da senha guardada (o código depois dela, por exemplo) ou pede uma tentativa que dá certo. Um pedido feito por alguém passa por cima da pausa.

## Funções

| Função | O que faz |
| --- | --- |
| `learn(id, visto)` | Guarda os passos de um login confirmado. Se os campos são os mesmos no mesmo endereço, os valores guardados passam para os passos novos |
| `offers(id)` | Vale oferecer para guardar: há passos, e nada guardado ou uma pausa |
| `save(id, valores)` | Cifra e guarda. Campo em branco mantém o valor guardado |
| `forget(id)` | Apaga os valores. Os passos ficam |
| `resume(id)` | Tira a pausa |
| `ready(id, pedido)` | Pode tentar agora? |
| `begin(id)`, `finish(id, fim, antes)` | Abre os valores para uma tentativa e registra como ela terminou |
| `proved(id)` | O login foi confirmado e o que entrou foi a senha guardada |

## Regras que não são óbvias

- **A pausa é escrita antes da tentativa.** Se a máquina cair no meio, fica a marca `interrupted`, que não aparece em `view`. A abertura seguinte tenta mais uma vez. Se ela também for interrompida, vira `stopped`.
- **Sem senha digitada, nada muda.** Um campo que não apareceu não gasta a tentativa nem prova nada.
- **Mudar os passos não tira a pausa.** Ver outra tela de entrada não prova que a senha está certa.
- **O log diz só o resultado,** como `saved login of Escola: refused`. Nenhum valor.
