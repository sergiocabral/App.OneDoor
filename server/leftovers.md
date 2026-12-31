# leftovers.js: o que o navegador anota e o login não usa

O perfil de um sistema existe para guardar o login. O Chromium aproveita a mesma pasta para anotar outras coisas, pensadas para quem navega: reabrir as abas como estavam, sugerir endereços, completar formulários. A One Door sempre abre o sistema no endereço do cadastro, então nada disso serve a ninguém, e parte são dados de quem usou.

`sweep(perfil, log)` apaga essas anotações. Só pode rodar com o navegador parado.

## O que sai

| Pasta ou banco | O que guarda |
| --- | --- |
| `Default/Sessions`, `Sessions_Encrypted`, `Session Storage` | As abas, para reabrir como estavam. Leva junto o texto digitado nos campos comuns de um formulário |
| `Default/History`, `Favicons`, `Top Sites`, `Shortcuts`, `Network Action Predictor` | Os endereços visitados, com os parâmetros, e as sugestões tiradas deles |
| `segmentation_platform`, `Default/Segmentation Platform` | Métricas de uso, também com endereços |
| `Default/Login Data`, `Web Data` e os bancos parecidos | Senhas e preenchimento automático do Chromium. As duas funções ficam desligadas pelas [preferências do perfil](./native.md). Os arquivos nascem assim mesmo |
| `BrowserMetrics` | Medições do próprio navegador, em arquivos de 4 MB |
| `Crash Reports`, `Crashpad` | Registros de uma queda do navegador, com um pedaço da memória. Hoje eles nascem nos [temporários da abertura](./driver.md), e estas pastas só existem em um perfil antigo |

**No Windows sai também um arquivo de fora do perfil.** A barra de tarefas mostra, no ícone de cada programa, uma lista que o próprio programa escreve. O Chromium põe nela os endereços mais visitados e as abas fechadas, com os parâmetros e os títulos, em `%APPDATA%\Microsoft\Windows\Recent\CustomDestinations`. `sweep` apaga a que cita a pasta do perfil. As dos outros programas ficam. Os desenhos dela, no perfil (`JumpListIcons…`), saem junto.

## O que fica

Tudo de que um site precisa para lembrar de alguém: `Cookies`, `Local Storage`, `IndexedDB`, `Service Worker`, `WebStorage` e as preferências. O que o próprio site decide gravar ali é dele, como as conversas no WhatsApp Web.

## Quando roda

| Quem chama | Quando |
| --- | --- |
| [queue.js](./queue.md) | No fim de cada abertura, depois que o navegador parou |
| [main.js](./main.md) | Ao iniciar o serviço, em todos os perfis. Pega o que sobrou de uma parada à força |

## Regras que não são óbvias

- **A lista é do que sai, não do que fica.** Uma pasta nova do Chromium continua no disco até alguém olhar para ela. O contrário poderia apagar um login. Ao mudar a versão do Chromium, o teste do grupo `browser` procura em toda a pasta de dados um texto digitado, um endereço e um usuário, e acusa o banco novo que os guardar.
- **Uma falha não impede o fim da abertura.** Um arquivo preso, o que só acontece no Windows, é tentado de novo por uns 5 s, sem parar o servidor. O que não pôde ser apagado vai para o log, com o número do perfil e sem mais nada, e a próxima limpeza tenta de novo.
