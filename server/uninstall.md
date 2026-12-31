# uninstall.js: remover da máquina

O comando `uninstall` de [onedoor.js](../onedoor.md) chama este arquivo. Ele desfaz o que a instalação e o uso puseram fora da pasta do programa. Essa pasta fica para a pessoa apagar no fim, porque é dela que o comando roda.

1. Recusa a conta `root`. O navegador, o nome curto e os dados são da conta que usa a One Door.
2. Se há dados e alguém no terminal, mostra a pasta e pergunta se apaga também. Só um sim apaga. Sem ninguém no terminal, os dados ficam, a não ser com `--data`. A pergunta vem antes do resto: quem desiste com Ctrl+C não perde nada.
3. Desliga a One Door que usa essa pasta de dados. Se ela não desliga, para aqui.
4. Tira o navegador, com [browser.js](./browser.md).
5. Tira o nome curto do comando: o que `npm link` criou e um link feito à mão em uma pasta do `PATH`. Só mexe no que leva a esta cópia do programa.
6. Apaga os dados, se foi esse o pedido, e lembra que os sites não ficam sabendo. Quem encerra a sessão do lado do site é a pessoa, nele ou no aplicativo dele.
7. Mostra o que só o administrador consegue tirar e, com alguém no terminal, oferece rodar com `sudo`. No Ubuntu é a autorização do navegador. O nome curto também entra aqui, se está em uma pasta do administrador.

Termina com 0 quando tirou tudo o que cabe a esta conta e com 1 quando algo não saiu, por exemplo por estar em uso. Rodar de novo tira só o que falta.

## O que fica de propósito

| O que | Por que |
| --- | --- |
| As bibliotecas e as fontes que `setup` instalou no Linux | São pacotes do sistema, e outro programa pode ter passado a usá-las |
| O navegador, quando outro programa da conta também usa o Playwright na mesma versão | Ele deixaria de abrir. A autorização do Ubuntu fica junto |
| As preferências do próprio navegador: no Windows, as chaves `Software\Chrome for Testing` e `Software\Google\Chrome for Testing` do registro, e no macOS, `~/Library/Preferences/com.google.chrome.for.testing.plist` | Não têm nada dos sites e valem para qualquer programa que o use |
| No macOS, as pastas `com.google.chrome.for.testing` e `com.google.chrome.for.testing.helper` no cache do sistema, que `getconf DARWIN_USER_CACHE_DIR` mostra | O próprio macOS as cria, com cerca de 1 MB preparado para a placa de vídeo e nada dos sites |
| O cache e os registros do npm | São do npm, que os usa em qualquer projeto |

## Regras que não são óbvias

- **Da pasta de dados só sai o que a One Door escreve.** `ONEDOOR_DATA` pode apontar para uma pasta que já tinha outras coisas. A lista é `WRITTEN`, e a pasta só some se ficar vazia. Quem cria um arquivo novo nela põe o nome na lista.
- **O npm é chamado pelo caminho que ele mesmo informa.** Dentro de `npm run`, `npm_execpath` diz qual npm está em uso. No Windows, fora dele, o `npm` é um arquivo de lotes, que só abre por meio de um shell.
