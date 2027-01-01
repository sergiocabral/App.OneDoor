# mail.js: os avisos por e-mail

A One Door manda dois e-mails: o aviso de que um sistema precisa de login, quando uma IA encontra o login caído, e a mensagem de teste das **Configurações**. O aviso é opcional: a lista de quem recebe começa em branco e, enquanto estiver assim, nenhum aviso sai. Este arquivo guarda quem recebe e por onde o e-mail sai, escreve as duas mensagens e explica por que um envio não deu certo. Quem decide se o aviso sai, um por queda, é a [fila](./queue.md).

`createMailer` recebe o [banco](./store.md), os [segredos](./secret.md) e o log. Devolve cinco funções, que o [servidor](./main.md) liga às rotas de `/api/settings` e à fila.

| Função | O que faz |
| --- | --- |
| `view()` | As configurações como a página e o comando podem ver |
| `save(dados)` | Confere e grava. Campo que não veio fica como estava |
| `check()` | Conversa com o servidor de envio e apresenta o usuário e a senha, sem enviar nada |
| `test(para)` | Envia a mensagem de teste a quem recebe os avisos, ou aos endereços dados |
| `fallen(sistema, { reason, signin, click })` | Envia o aviso de login caído. `signin` diz como terminou a tentativa de entrar sozinha, se houve. `click` diz que entrar ali era só clicar no botão do site, que lembra o usuário e a senha |

## O que fica guardado

As configurações ficam na tabela `settings` do banco, em duas chaves.

| Chave | Conteúdo |
| --- | --- |
| `mail` | `to` (quem recebe), `host`, `port`, `user`, `from` e `password` |
| `address` | O endereço da página. Vai no aviso, para a pessoa saber onde entrar, e é o nome que o [servidor](./main.md) aceita além da própria máquina |

A senha é guardada cifrada, pelo [secret.js](./secret.md). Ela nunca volta: `view()` diz só se existe (`password: true`).

`view()` devolve também `ready`, que diz se há por onde sair e para quem mandar.

| Campo | Regra | Recusa |
| --- | --- | --- |
| `to` | Opcional. Lista, ou texto separado por vírgula, ponto e vírgula ou espaço. Até 10 endereços, sem repetição. Vazio desliga os avisos | `address_invalid` (com o endereço), `too_many_addresses` |
| `host` | Nome ou endereço do servidor, em minúsculas. Vazio desliga o servidor | `host_invalid` |
| `port` | De 1 a 65535. O padrão é 587 | `port_invalid` |
| `user` | Até 254 caracteres, sem quebra de linha | `user_invalid` |
| `password` | Até 1.000 caracteres, sem quebra de linha. Vazia apaga a guardada | `password_invalid`, `secret_unavailable` |
| `from` | Um endereço, ou vazio | `address_invalid` |
| `address` | Endereço `http` ou `https`, sem usuário e senha, até 300 caracteres. Fica sempre com a barra no fim | `url_invalid` |

Tudo é conferido antes de gravar: um campo errado não deixa os outros salvos pela metade. Sem servidor, o usuário e a senha não têm a quem servir e são apagados junto, e a porta volta ao padrão. Sem usuário não há login no servidor, e a senha sai junto.

A senha guardada vale para o servidor e o usuário com que foi informada. Trocar um dos dois sem informar a senha no mesmo pedido é recusado com `password_required`, e nada muda. A porta pode mudar sem a senha.

## Por onde o e-mail sai

Pelo servidor informado na página ou pelo comando, com o `nodemailer`. Sem servidor, o envio é recusado com `mail_not_configured`. Uma máquina que tem o próprio serviço de e-mail entra como qualquer outro servidor, com `localhost` e a porta 25.

| Situação | Conexão |
| --- | --- |
| Porta 465 ou 2465 | Cifrada desde o começo |
| Qualquer outra porta | Começa aberta e só continua depois de cifrada (`STARTTLS` obrigatório). O certificado do servidor é conferido |
| O servidor é a própria máquina (`localhost`, `::1`, `127.…`) | Pode seguir sem cifra, e o certificado não é conferido |

Os prazos são 10 s para conectar, 10 s para o servidor se apresentar, 20 s sem tráfego e 8 s para o nome resolver. O usuário e a senha só são apresentados quando há usuário.

O remetente é o campo `from`. Sem ele, vale o usuário, se o usuário for um endereço. Sem isso, `onedoor@<nome da máquina>`. O nome que aparece é sempre "One Door".

## As mensagens

As duas são texto puro, em português.

**Teste.** Assunto `One Door: teste dos avisos`. Diz que os avisos estão chegando, para que serve o endereço e a hora do envio.

**Login caído.** Assunto `One Door: <nome do sistema> precisa de login`. Diz qual sistema pediu login, quando, o que a IA anotou ao marcar (se anotou) e os três passos para entrar de novo: abrir a página, clicar em **Abrir** no sistema, entrar e clicar em **Já entrei**. Se havia usuário e senha guardados, diz por que não resolveram e lembra de guardá-los de novo. Com `click`, não há senha guardada para citar: o texto fala do botão do site, e o lembrete é aceitar que a One Door entre sozinha de novo. Termina avisando que sai um aviso por queda.

A hora é a da máquina, com o fuso escrito ao lado. O que a IA anotou entra em uma linha só, com até 300 caracteres.

## Quando o envio falha

Toda falha vira a recusa `mail_failed`, com o motivo em `reason` e, quando o servidor disse algo, a primeira linha da resposta em `detail`.

| `reason` | Quando |
| --- | --- |
| `auth` | O servidor recusou o usuário ou a senha |
| `dns` | O nome do servidor não foi encontrado |
| `connect` | Não deu para conectar, ou a conexão caiu ou ficou muda |
| `tls` | A conexão cifrada não foi aceita |
| `envelope` | O servidor recusou o remetente ou um destinatário |
| `secret` | A senha guardada não abre mais. É preciso informá-la de novo |
| `other` | Qualquer outro erro |

O log ganha `mail failed: [CÓDIGO] primeira linha da resposta`. As outras recusas do envio são `mail_not_configured` (não há por onde sair) e `no_recipients` (ninguém para receber).

## Regras que não são óbvias

- **Fora da própria máquina, a senha só viaja cifrada.** Um servidor que não oferece cifra na porta informada faz o envio falhar com `tls`, em vez de mandar a senha aberta.
- **No aviso, "para quem" é conferido antes de "por onde sai".** Com a lista em branco, `fallen` é recusado com `no_recipients` mesmo sem servidor, e a fila entende que os avisos estão desligados. No teste a ordem é a contrária: com nada configurado, a recusa é `mail_not_configured`, que diz o que falta primeiro.
- **Sem ninguém para receber, a senha guardada nem é aberta.** As duas conferências vêm antes de falar com o servidor de envio.
- **`check` não envia nada.** Serve para conferir o servidor, o usuário e a senha sem escrever a ninguém.
- **O `nodemailer` não lê arquivos nem busca endereços** (`disableFileAccess`, `disableUrlAccess`). As mensagens são só texto, e nada do que vai nelas pode apontar para um arquivo da máquina.
- **A senha nunca aparece no log nem nas respostas.** Da falha, só o código e a primeira linha que o servidor respondeu.
- **A senha guardada não segue para outro servidor.** Sem a recusa `password_required`, bastaria trocar o servidor na página e pedir um teste para a One Door apresentar a senha a ele. Com o mesmo nome de servidor, o certificado conferido garante que quem recebe é o mesmo, e por isso a porta fica livre.
