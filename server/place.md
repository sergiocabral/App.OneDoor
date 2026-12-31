# place.js: onde ficam os dados e por onde o comando fala

O servidor e o [comando](../onedoor.md) precisam concordar em duas coisas: a pasta de dados e o canal entre eles. As duas saem daqui.

| Campo | O que é |
| --- | --- |
| `data` | A pasta de dados: `ONEDOOR_DATA` ou, sem ela, `.onedoor` na pasta da conta |
| `PORT` | A porta padrão da página, 3667. É DOOR no teclado de um telefone |
| `channel()` | O endereço do canal. Vazio quando esta pasta nunca foi usada |
| `prepare()` | O mesmo, para quem vai abrir o canal: cria a pasta, com modo `0700` |
| `about()` | A frase que diz a quem está no terminal onde ficam os dados |

## O canal

O comando não usa a porta da página. Ele tem um canal próprio, que é só da conta que ligou a One Door. É por ele que o [servidor](./main.md) sabe que quem pede é uma IA, e só por ele se desliga a One Door.

| Sistema | Canal | Por que só a conta entra |
| --- | --- | --- |
| Linux e macOS | O arquivo `onedoor.sock`, na pasta de dados | A pasta e o arquivo são da conta |
| Windows | Um pipe chamado `\\.\pipe\onedoor-<32 letras e números>` | O nome é sorteado e fica no arquivo `channel`, dentro da pasta da conta |

O sistema limita o caminho de um socket. O menor limite, o do macOS, é de 103 bytes, e vale para todos: uma pasta de dados com caminho longo demais é recusada com uma frase que diz isso.
