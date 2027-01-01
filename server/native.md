# native.js: o que o navegador mostraria fora da página

A tela compartilhada leva só a página do site. O Chromium mostra outras coisas em janelas dele, por cima ou ao lado da página: a lista de opções de um campo, a impressão, a pergunta "abrir o aplicativo?". Ninguém vê essas janelas, e algumas travam o sistema até alguém responder. `native.js` faz cada uma acontecer dentro da página, virar arquivo ou virar recado.

O arquivo roda dentro do [processo da abertura](./driver.md), que chama `prepare` antes de o navegador subir e `attach` em cada aba.

## O que muda em cada caso

| O que o site faz | Sem este arquivo | Com ele |
| --- | --- | --- |
| Mostra uma lista de opções (`select`) | A lista abre em uma janela que ninguém vê | A lista abre na página. Digitar procura a opção, com ou sem acento |
| Pede uma data (`input type="date"`) | O campo sai em mês, dia e ano, e o calendário abre em outra janela | O campo sai em dia, mês e ano, e a pessoa digita. O ícone do calendário some |
| Manda imprimir (`window.print`), ou a pessoa aperta Ctrl+P | A janela de impressão trava a página para sempre | A impressão vira um PDF nos arquivos da abertura |
| Mostra um PDF, e alguém clica na impressora ou aperta Ctrl+P | O mesmo | O próprio PDF vai para os arquivos |
| Abre um endereço de aplicativo (`whatsapp:`, `mailto:`, `tel:`) | A pergunta "abrir o aplicativo?" trava a página | A página fica onde estava, e sai o aviso `app_link` |
| Recusa um formulário por causa de um campo | O balão com o motivo não aparece, e parece que nada aconteceu | Sai o aviso `field_invalid`, com o campo e o motivo |
| Pede a chave de acesso (passkey) | A janela trava a página até o prazo do site acabar | O recurso não existe para o site, que oferece o outro caminho |
| Recebe uma senha que já apareceu em um vazamento | O navegador pergunta ao Google sobre ela e pede para trocá-la em uma janela que trava a aba: a página aparece, e nenhum clique funciona | Não há pergunta nem janela |
| Usa o pagamento do próprio navegador | A janela trava a aba | O recurso não existe para o site, que usa o próprio formulário |
| Usa o seletor de arquivos novo, o login do Google no navegador, uma janela flutuante ou um aparelho ligado à máquina (USB, serial) | A janela não aparece, e o site espera para sempre | O recurso não existe para o site, que usa o caminho comum ou diz que não dá |
| Pede para capturar a tela | O navegador fecha | O recurso não existe para o site |

## Três peças

**Preferências do perfil** (`PREFERENCES`). `prepare` as escreve em `Default/Preferences` antes de cada abertura, sem mexer nas outras. Uma desliga a janela de impressão. Outra só deixa o navegador abrir os endereços que ele mesmo sabe abrir (`WEB`). É a rede de segurança do que escapa da página, como um endereço de aplicativo dentro de um `iframe`: ali só o quadro mostra um erro. As demais desligam o "Salvar a senha?", o preenchimento automático e a conferência de senhas vazadas do Chromium. As janelas deles ninguém veria, e o navegador ainda anotava o usuário digitado em cada site. Quem guarda usuário e senha é a One Door, e só quando alguém pede.

**Opções de abertura.** `FEATURES` é a lista de recursos desligados. `ENV` e `ARGS` põem em português as partes que o Chromium desenha dentro da página: o Linux lê a primeira, e o Windows, a segunda. No Mac nenhuma das duas vale, e essas partes ficam no idioma do próprio Mac.

**Dois programas em cada página,** que entram antes de o site rodar:

| Programa | Onde roda | O que faz |
| --- | --- | --- |
| `INSIDE` | Mundo isolado. O site não vê as variáveis dele | Listas, data, links de aplicativo, campo recusado e o leitor de PDF. O observador do login de [signin.js](./signin.md) e o programa de [drawn.js](./drawn.md) entram junto |
| `OUTSIDE` | Mundo do site | Troca `window.print` e `window.open`, que só existem ali, tira o pagamento do navegador (`PaymentRequest`) e cuida do Ctrl+P |

Eles falam com o processo por um canal do Chromium (`Runtime.addBinding`). O nome do canal é sorteado a cada abertura, e o programa o guarda e o apaga da página antes de o site rodar. Cada aba tem o seu canal, e um `iframe` de outro site também, porque roda em outro processo. `session(page)` devolve a conexão de uma aba para quem mais precisar dela. O processo da abertura pode mandar mais código no mundo isolado (`also`), e o que ele conta chega em `heard`: é assim que o observador do login e o programa das telas desenhadas funcionam, sem um canal a mais.

## Listas

Na hora em que vai abrir, por clique, espaço, Enter ou seta, o campo recebe a marca `data-onedoor-list`. A marca muda a aparência dele para `base-select`, a lista que o próprio Chromium desenha na página, e sai quando a lista fecha. Fora desse momento o campo é o do site. Se o site desenhou a seta do campo (`appearance: none`), a marca vale `bare` e a seta do Chromium fica escondida.

A escolha chega ao site como a de uma pessoa: os eventos são de verdade.

Com a lista aberta, digitar leva à opção que começa com o texto. A procura do navegador não serve, porque o primeiro espaço já escolheria: "São Pedro" pararia em "São". Escolher, fechar, clicar ou andar com as setas encerra a procura, e 1,5 s sem digitar também.

## Impressão

1. O site chama `window.print`, ou a pessoa aperta Ctrl+P e o site não usa esse atalho para outra coisa.
2. A página recebe `beforeprint` e é copiada em texto (`COPY`), como está naquele instante: o que foi digitado e desenhado vai junto, e programas e senhas ficam de fora. Depois ela recebe `afterprint` e segue.
3. O processo compara a página com a cópia. Se nada mudou, imprime a própria página. Muitos sites deixam só o recibo na página, imprimem e põem o resto de volta, ou fecham a janela em seguida: nesses casos, e quando a impressão é de um quadro, ele abre a cópia em uma aba escondida e imprime essa aba.
4. O PDF, em papel A4 ou no tamanho que o site definir, entra na lista de arquivos com o título da página como nome.

A aba escondida abre no mesmo endereço, com a cópia no lugar da resposta do site. Assim as imagens e os estilos carregam com o login. Programas ficam desligados nela, e o `service worker` do site não interfere.

Um PDF aberto no navegador já é o arquivo. Em vez de imprimir, `KEEP` o baixa, igual ao original.

Uma impressão espera a anterior, porque o Chromium recusa duas ao mesmo tempo. Ficam no máximo cinco na espera. A mesma página pedida de novo em menos de 5 s não gera outro arquivo: há sites que mandam imprimir ao carregar e outra vez pela janela que os abriu.

## O que ele conta

| Acontecimento | Para quem vê a tela (`note`) | Para quem opera (`happened`) |
| --- | --- | --- |
| Impressão | `print_started`, com o nome do PDF. Depois, os avisos de um download | `{ download, name }` |
| Endereço de aplicativo | `app_link`, com o começo do endereço, como `whatsapp` | `{ app }` |
| Campo recusado | `field_invalid`, com o rótulo e o motivo | `{ field }` |

Nada disso vai para o log. O motivo de um campo recusado é o texto do Chromium, que às vezes cita o que está no campo, nunca em um campo de senha.

## Regras que não são óbvias

- **`document.write` apaga os ouvintes.** Um site que reescreve o próprio documento leva embora tudo o que estava ligado nele, dos dois mundos. Um observador percebe a raiz nova e liga tudo de volta.
- **Desligar a chave de acesso são duas coisas.** O recurso desligado (`WebAuth`) some para os sites que perguntam antes. Um site que pede direto ainda abriria a janela: `WebAuthn.enable` sem interface deixa o pedido sem resposta, e a página continua livre.
- **Um endereço novo que o navegador saiba abrir precisa entrar em `WEB`.** Tudo o que não está lá é tratado como de aplicativo.
- **O site ouve cada aviso de impressão uma vez.** O Chromium repete `beforeprint` e `afterprint` na hora do PDF, e os dele não chegam ao site.
- **Só conta o campo recusado depois de um clique ou de um Enter.** Há sites que conferem o campo a cada letra, sem mostrar nada a ninguém.
- **`window.open` devolve uma janela que ainda não tem o programa.** O site pode escrever nela e mandar imprimir na mesma hora. Por isso o `print` dela é trocado no próprio `window.open`.
- **No leitor de PDF, o papel é um quadro com o endereço do site.** Um Ctrl+P com o foco no papel imprimiria o leitor: `inViewer` reconhece o caso e baixa o arquivo.

## Limites conhecidos

- As sugestões de um campo (`datalist`), o menu do botão direito e a escolha de cor do Chromium continuam sem aparecer. Nenhum deles trava a página.
- Uma imagem que o site não deixa ler pode faltar na cópia impressa.
- Imprimir uma página que tem um campo de texto com milhares de linhas demora. O tempo é do próprio navegador e cresce com o quadrado das linhas: cerca de 4 s com cinco mil e 20 s com dez mil.
- A janela de usuário e senha do próprio navegador (autenticação HTTP básica) não aparece, e a página termina em erro.
