# secret.js: segredos cifrados

A One Door guarda dois tipos de segredo: a senha do servidor de envio de e-mail e o usuário e a senha de cada sistema em que ela [entra sozinha](./logins.md). Eles ficam no [banco](./store.md) cifrados com AES-256-GCM, e a chave fica em um arquivo da pasta de dados, `key`.

`createSecrets(arquivo)` recebe o caminho da chave e devolve:

| Função | O que faz |
| --- | --- |
| `seal(nome, texto)` | Cifra o texto e devolve o resultado em uma linha, pronto para guardar |
| `open(nome, cifrado)` | Devolve o texto original |

As duas falham com `secret_unavailable` quando a chave não pode ser lida ou não é a que cifrou o texto. Quem chama é o [envio de e-mail](./mail.md), com o nome `onedoor-mail`, e [logins.js](./logins.md), com o nome `onedoor-login-<sistema>`.

## O que isso protege, e o que não

- **Quem copia só o banco não leva as senhas.** Sem o arquivo `key`, o texto cifrado não abre.
- **Quem copia a pasta inteira leva.** É assim que uma cópia de segurança volta em outra máquina com as senhas funcionando. Por isso a cópia merece o mesmo cuidado das senhas.
- **Quem usa a conta do sistema operacional também abre.** A One Door precisa abrir a senha sozinha, a qualquer hora, e o que ela pode ler a conta também pode. A proteção é a conta.
- **O nome faz parte do segredo.** Um texto cifrado como `onedoor-mail` não abre com outro nome, nem a senha de um sistema com o nome de outro.

Se o arquivo `key` sumir, os segredos não abrem mais. O envio falha com o motivo `secret`, a entrada automática para com a pausa `secret`, e a página pede para informar tudo de novo.

## Regras que não são óbvias

- **A chave nasce na primeira senha guardada,** com 32 bytes sorteados e modo `0600`. Quem nunca guarda uma senha não tem o arquivo.
- **Uma chave que existe nunca é trocada.** A nova é escrita à parte e só então ganha o nome, para uma queda no meio não deixar meia chave. Um arquivo do tamanho errado é tratado como estragado, e não é substituído.
- **Cada cifragem dá um resultado diferente,** mesmo com o mesmo texto. Comparar dois textos cifrados não diz se as senhas são iguais.
- **O nome segue uma forma fixa:** letras minúsculas, números e hífen, até 61 caracteres. Um nome fora disso é erro de programação, não uma recusa.
