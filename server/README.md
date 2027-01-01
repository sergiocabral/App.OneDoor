# Servidor da One Door

A One Door roda em dois tipos de processo. O servidor (`main.js`) fica no ar enquanto ela está ligada: atende a página, a API e a tela compartilhada, e guarda o cadastro. Cada abertura de sistema ganha um processo próprio (`driver.js`), com o Chromium daquele sistema. Esse processo termina quando o sistema fecha.

[Guia do projeto](../README.md) · [Página](../web/README.md) · [Comando](../onedoor.md) · [Testes](../tests/README.md) · [Manutenção](../AGENTS.md)

## Quem fala com quem

- A página fala com `main.js` por HTTP e WebSocket, em `127.0.0.1`. O comando, por onde chegam as IAs, fala por um canal que é só da conta ([place.js](./place.md)).
- `main.js` entrega os pedidos à fila (`queue.js`), que decide quem abre, quem espera e quando fechar.
- A fila pede ao `machine.js` um processo para a abertura. Onde o systemd permite, ele nasce em um grupo com teto de memória.
- Servidor e processo da abertura conversam só pelo canal entre processos do Node. Num sentido vão comandos com resposta. No outro voltam eventos: quadros da tela, endereço, abas e avisos do site.
- Antes de ligar o navegador de um sistema que tem uma saída para a internet escolhida, a fila pergunta a ela se serve (`exits.js`).
- `session.js` trabalha dos dois lados. O processo da abertura lê a tela com ele. A fila compara essa leitura com as telas guardadas no banco (`store.js`).
- `operate.js` roda dentro do processo da abertura. É por ele que uma IA lê a página como texto e age por referência, sem ver a imagem.
- `native.js` também roda ali. A tela compartilhada leva só a página, e ele traz para dentro dela, ou transforma em arquivo ou recado, o que o Chromium mostraria em uma janela própria: a lista de um campo, a impressão, a pergunta "abrir o aplicativo?".
- `drawn.js` também roda ali, e faz um site que pinta a tela em uma imagem só dizer quais campos e botões ela tem.
- `refused.js` também roda ali, e percebe quando o site recusa um envio feito pela tela.
- `leftovers.js` limpa o perfil quando a abertura termina e quando o serviço começa: sai o que o Chromium anota sozinho, e fica o login.
- `mail.js` envia os avisos. A fila o chama quando uma IA encontra o login caído, e o servidor o chama pelas rotas das **Configurações**.
- `secret.js` cifra e abre os segredos dos dois: a senha do servidor de envio e o usuário e a senha de cada sistema.

## Arquivos

| Arquivo | Papel | Manual |
| --- | --- | --- |
| `start.js` | Liga e desliga: confere o que já está no ar, prepara o navegador e inicia o servidor | [start.md](./start.md) |
| `browser.js` | O navegador da máquina: baixa, confere que abre, diz o que falta e o tira | [browser.md](./browser.md) |
| `uninstall.js` | Tira da máquina o que a One Door pôs fora da pasta do programa | [uninstall.md](./uninstall.md) |
| `terminal.js` | Pergunta a quem está no terminal e mostra o que é do administrador | [terminal.md](./terminal.md) |
| `place.js` | A pasta de dados, a porta e o canal do comando | [place.md](./place.md) |
| `main.js` | Servidor: página, API e tela compartilhada | [main.md](./main.md) |
| `queue.js` | Fila: um sistema aberto por vez, quem espera, prazo sem uso e estado do login | [queue.md](./queue.md) |
| `exits.js` | Saídas para a internet, como a de uma VPN: pergunta a uma delas se serve | [exits.md](./exits.md) |
| `driver.js` | Processo de uma abertura: Chromium, quadros, teclado e mouse | [driver.md](./driver.md) |
| `operate.js` | Dentro do processo da abertura: leitura da página com referências, ações por referência e arquivos | [operate.md](./operate.md) |
| `native.js` | Dentro do processo da abertura: o que o navegador mostraria fora da página, como listas, impressão e links de aplicativo | [native.md](./native.md) |
| `clipboard.js` | Dentro do processo da abertura: copiar e colar entre o navegador e quem o usa | [clipboard.md](./clipboard.md) |
| `drawn.js` | Dentro do processo da abertura: lê e preenche um site que pinta a tela em uma imagem só | [drawn.md](./drawn.md) |
| `refused.js` | Dentro do processo da abertura: percebe o envio que o site recusou | [refused.md](./refused.md) |
| `machine.js` | O processo de cada abertura: iniciar, encerrar com tudo o que ele abriu e limitar a memória | [machine.md](./machine.md) |
| `signin.js` | Dentro do processo da abertura: grava como se entra em um site e entra sozinha | [signin.md](./signin.md) |
| `logins.js` | Usuário e senha guardados de cada sistema, e a pausa depois de uma falha | [logins.md](./logins.md) |
| `leftovers.js` | Apaga do perfil o que o navegador anota e o login não usa | [leftovers.md](./leftovers.md) |
| `session.js` | Reconhece a tela de fora (pedindo login) e a tela de dentro | [session.md](./session.md) |
| `store.js` | Banco SQLite: sistemas, tipos, saídas para a internet, aberturas, anotações, logins, avisos enviados e configurações | [store.md](./store.md) |
| `mail.js` | Avisos por e-mail: quem recebe, por onde saem e o texto de cada um | [mail.md](./mail.md) |
| `secret.js` | Cifra as senhas com a chave da pasta de dados | [secret.md](./secret.md) |

## Pastas que o servidor usa

| Pasta | Conteúdo |
| --- | --- |
| `<dados>/onedoor.db` | O banco, com os arquivos `-wal` e `-shm` ao lado |
| `<dados>/key` | A chave que abre as senhas guardadas. Nasce na primeira senha |
| `<dados>/onedoor.sock` ou `<dados>/channel` | O canal do comando: o próprio socket, no Linux e no macOS, ou o nome do pipe, no Windows |
| `<dados>/onedoor.log` | O que a One Door escreve, quando liga com `--background` |
| `<dados>/profiles/<sistema>/` | Perfil do Chromium de cada sistema. É onde o login fica guardado |
| `<dados>/profiles/<sistema>.cookies.json` | Cookies sem validade do sistema, que o Chromium perderia ao fechar |
| `<dados>/tmp/open-<abertura>/` | Arquivos temporários de uma abertura. Some quando ela termina |
| `<dados>/tmp/open-<abertura>/cache/` | Cache de disco do Chromium nesta abertura |
| `<dados>/tmp/open-<abertura>/downloads/` | O que o site baixou nesta abertura |
| `<dados>/tmp/open-<abertura>/uploads/<n>/` | Cada arquivo recebido para entregar ao site, em uma pasta numerada |

Os temporários ficam no disco de propósito. O `/tmp` da máquina pode ser memória, e uma sobra ali ocuparia memória até alguém apagar. O servidor apaga e recria `<dados>/tmp` ao iniciar.

**O que fica depois que um sistema fecha** é o que o login precisa: o perfil, com o que o próprio site grava para funcionar, e os cookies sem validade. Arquivos baixados, enviados e impressos, e a cópia que o navegador faz do que passou pela tela, saem com a abertura. Do perfil sai o que o Chromium anota sozinho, como os endereços visitados e o texto digitado nos formulários.

## Variáveis de ambiente

| Variável | Padrão | Efeito |
| --- | --- | --- |
| `ONEDOOR_DATA` | `.onedoor`, na pasta da conta | Pasta de dados (`<dados>` acima). Vale também para o comando |
| `ONEDOOR_PORT` | `3667` | Porta da página, em `127.0.0.1`. `--port` faz o mesmo |
| `ONEDOOR_IDLE_SECONDS` | `600` | Tempo sem uso até o sistema fechar sozinho |
| `ONEDOOR_WARN_SECONDS` | `60` | Antecedência do aviso de fechamento |
| `ONEDOOR_SETTLE_SECONDS` | `20` | Limite da espera pela página parar de mudar antes de ler a tela |
| `ONEDOOR_SEEN_SECONDS` | `30` | Quem espera na fila e some por esse tempo perde a vez |
| `ONEDOOR_RECHECK_SECONDS` | `5` | Intervalo da conferência "a pessoa já entrou?" depois de um aviso de login |
| `ONEDOOR_TICK_MS` | `1000` | Passo do relógio da fila |
| `ONEDOOR_MEMORY_MB` | `1843` | Teto de memória de cada abertura, em MiB. Só vale onde há teto, como explica [machine.md](./machine.md) |
| `ONEDOOR_FILES_MB` | `500` | Teto dos arquivos de cada abertura, em MiB. Vale para o que o site baixa e, à parte, para o que é enviado a ele |
| `ONEDOOR_DRIVER` | `server/driver.js` | Outro programa no lugar do processo da abertura. Só os testes usam. Com ela, as variáveis `FAKE_*` seguem para esse programa |

O processo da abertura não herda o ambiente inteiro do servidor, porque a conta pode ter senhas de outros programas em variáveis. Ele recebe só o que o navegador precisa: o caminho dos programas e das pastas do sistema, o idioma, o fuso, o lugar do navegador e o proxy da máquina (`http_proxy`, `https_proxy`, `all_proxy`, `no_proxy` e `auto_proxy`). A lista é `NEEDED`, em `main.js`.

Três valores são fixos no código: 60 s para o navegador iniciar, 150 s para a fila esperar uma tentativa de entrar e a tela de 1366 x 768.

## O que ainda não existe nesta versão

- Automações por tipo. Os tipos do cadastro só organizam e servem à busca, como explica a pasta [automations](../automations/README.md).
- Conferência periódica do login. A queda só aparece quando alguém abre o sistema.
