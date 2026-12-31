# refused.js: o envio que o site recusou

Às vezes o site abre, mas recusa o que a pessoa manda por ele. Um caso real: o site aceita mostrar a tela de login e bloqueia o pedido do código de acesso, porque não gosta do endereço de internet de onde ele vem. A tela fica parada, sem dizer nada, e parece defeito da One Door.

Este arquivo percebe a recusa e avisa. Ele roda dentro do [processo da abertura](./driver.md), que lhe entrega cada resposta e cada pedido que falhou.

## O que conta como recusa

As três condições precisam ser verdade:

1. **É um envio.** O método não é `GET`, `HEAD` nem `OPTIONS`, e o pedido é de página, `fetch` ou `XMLHttpRequest`.
2. **É do site cadastrado.** `siteOf` compara as duas últimas partes do nome (`exemplo.com`), ou as três em terminações como `.com.br`. Assim `api.exemplo.com.br` e `www.exemplo.com.br` são o mesmo site. Um endereço em números só é igual a ele mesmo.
3. **Quem barrou veio antes do sistema.** Vale um destes casos:

| O que aconteceu | `status` |
| --- | --- |
| Resposta 403, 406, 429 ou 451 que não é JSON | O código da resposta |
| O navegador perguntou antes se podia enviar, como faz entre endereços diferentes, e o site recusou a pergunta | `null`: o navegador não diz o código |

## O que não conta

| Situação | Por quê |
| --- | --- |
| Uma recusa em JSON | É o próprio sistema respondendo, como em "senha incorreta", e ele mostra o aviso dele |
| Uma consulta (`GET`) recusada | É comum e quase nunca impede o trabalho |
| Anúncio, medidor de acesso e outros endereços | Muitos falham sempre, e ninguém nota |
| Um pedido cancelado pelo site ou que caiu com a conexão | O navegador dá outro motivo, e não é recusa |

## O que sai daqui

`tell({ host, status })`, no máximo uma vez por minuto para cada endereço. O processo manda isso no evento `refused`, e a [fila](./queue.md) distribui:

- **Pessoa:** um aviso passageiro na tela, com o código quando há, que diz qual pode ser o motivo.
- **IA:** um item em `happened`, na resposta do comando.
- **Log:** `opening 12 (Nome): api.exemplo.com refused a request (403)`.

Só sai o nome do endereço. O caminho e os parâmetros podem trazer dados de quem usa.

## O limite do que se sabe

A recusa não diz o motivo. Bloqueio do endereço de internet é o mais comum, sobretudo em um servidor ou atrás de uma VPN, mas pode ser um limite de tentativas ou um filtro contra robôs. Por isso o aviso diz "se continuar": uma recusa isolada pode não significar nada.
