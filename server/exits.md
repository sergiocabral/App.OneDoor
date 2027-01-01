# exits.js: as saídas para a internet

Uma saída é um proxy por onde um sistema chega à internet, no lugar do caminho da máquina. É assim que só um site sai por uma VPN. O cadastro fica no [banco](./store.md), e quem põe o navegador na saída é o [processo da abertura](./driver.md). Este arquivo faz uma coisa só: pergunta a uma saída se ela serve, antes de o navegador ser ligado.

`reach(exit, site)` termina sem devolver nada se ela serve. Se não serve, lança a recusa `exit_down`, com o nome da saída em `exit`, o motivo em `reason` e, às vezes, um código em `status`.

| Quem chama | O site da pergunta |
| --- | --- |
| A [fila](./queue.md), cada vez que vai ligar o navegador de um sistema que tem saída | O endereço do sistema |
| O [servidor](./main.md), em `POST /api/exits/:id/check` | O do primeiro sistema que usa a saída, ou nenhum |

## A pergunta

| Saída | Site | O que é perguntado | Ela serve se |
| --- | --- | --- | --- |
| `http://` | `https://` | Um túnel até o site (`CONNECT`) | A resposta é da família 200 |
| `http://` | `http://`, ou nenhum | Só se ela fala HTTP (`OPTIONS *`) | Vem qualquer resposta HTTP, menos a 407 |
| `socks5://` | Qualquer um | A saudação sem usuário e uma conexão pelo nome do site | As duas são aceitas |
| `socks5://` | Nenhum | Só a saudação | Ela é aceita |

| `reason` | O que houve |
| --- | --- |
| `silent` | Ninguém atendeu, a conexão caiu sem resposta ou passaram 10 s |
| `protocol` | Quem atende não é um proxy daquele tipo |
| `login` | O proxy pede usuário e senha |
| `site` | O proxy respondeu e não chegou ao site. `status` é o código dele, do HTTP ou do SOCKS5, quando ele dá um: o do `ssh -D` só desliga |

## Regras que não são óbvias

- **Uma porta aberta não prova nada.** Um contêiner publica a porta antes de o programa dentro dele estar pronto, e a conexão é aceita assim mesmo. Só a resposta conta.
- **A pergunta é a mesma que o navegador fará.** Há proxy que responde e não chega àquele site. Perguntar antes dá o motivo certo, em vez de uma página de erro do navegador.
- **Um site `http://` não é procurado.** Ali o navegador não pede túnel, e muitos proxies recusam um túnel até a porta 80. Pedir a própria página seria uma visita a mais ao site.
- **O túnel da pergunta é fechado em seguida.** Nada é enviado ao site por ele.
- **Quem procura o nome do site é a saída.** O nome vai por extenso, e a máquina não pergunta por ele na rede dela.
- **Proxy com usuário e senha não serve.** O navegador não aceita os dois no endereço, e a One Door não guarda mais esse segredo. Quem precisa deles põe na frente um proxy local que não os peça.
