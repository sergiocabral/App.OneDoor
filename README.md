# One Door

A One Door guarda o login de qualquer site e deixa pessoas e IAs usarem o mesmo navegador, um site por vez. Você cadastra o site, entra nele uma vez e, nas próximas aberturas, ele já volta dentro.

- **Pessoas** usam por uma página, no computador ou no celular.
- **IAs** usam pelo terminal: leem a tela como texto, clicam, preenchem, baixam e enviam arquivos.

O programa não conhece nenhum site. Serve para um WhatsApp Web, um banco, uma loja ou o sistema da empresa, sem integração nem chave de API.

## Começar

Funciona no Linux, no Windows e no macOS. Você precisa do [Node.js](https://nodejs.org) 26 ou mais novo, do Git e de 1 GB livre no disco.

```bash
git clone https://github.com/sergiocabral/App.OneDoor.git
cd App.OneDoor
npm install
npm start
```

Na primeira vez, `npm start` baixa o navegador que a One Door usa. No fim ele mostra o endereço da página, `http://127.0.0.1:3667`, que só abre neste computador, e a [pasta dos seus dados](#seus-dados).

- **No Linux,** pode faltar algo que só o administrador instala. `npm start` mostra o comando com `sudo`, explica e oferece rodá-lo. É uma vez só.
- **No Windows,** o PowerShell pode recusar o `npm` por causa da regra que bloqueia scripts. Use o Prompt de Comando ou escreva `npm.cmd` no lugar de `npm`.
- **Para desligar,** aperte Ctrl+C ou feche o terminal. O login de cada site continua guardado. No Windows, se o terminal perguntar se deve finalizar o arquivo em lotes, responda `S`.
- **Para deixar ligada sem prender o terminal,** use `node onedoor.js start --background` e, para desligar, `node onedoor.js stop`.
- **Para atualizar,** desligue, rode `git pull` e `npm install` e ligue de novo. Os seus dados continuam.

## Usar pela página

1. **Adicionar sistema.** Dê um nome e informe o endereço da página de login. O mesmo site pode ter vários cadastros, um por conta.
2. **Abrir.** A tela do site aparece na página. Entre do jeito que ele pedir: senha, QR ou código.
3. **Já entrei.** A One Door fecha o site, abre de novo e pergunta se você continua dentro. Assim ela aprende a reconhecer quando o login cai.
4. **Guardar usuário e senha.** É opcional. Com eles, a One Door entra de novo sozinha quando o login vence.
5. **Fechar.** O login continua guardado.

O [guia da página](./docs/page.md) explica arquivos, anotações, avisos por e-mail e o resto.

## Usar com uma IA

Serve qualquer IA que rode comandos no terminal deste computador. Peça assim:

```text
Rode "node onedoor.js guide" na pasta App.OneDoor e siga o guia.
Depois me diga quais mensagens não lidas eu tenho no WhatsApp, sem abrir nenhuma conversa.
```

O comando `guide` ensina a IA a ligar a One Door, achar o sistema, ler a tela, agir e fechar. O mesmo texto está em [skills/onedoor](./skills/onedoor/SKILL.md), no formato de skill, para quem prefere instalá-lo na ferramenta de IA.

```bash
node onedoor.js list                  # os sistemas cadastrados
node onedoor.js open 3                # abre e diz se o login está lá
node onedoor.js snapshot 12           # a tela em texto, com uma referência em cada botão e campo
node onedoor.js click 12 e14          # age pela referência
node onedoor.js close 12              # fecha
```

Com `npm link`, uma vez, o comando passa a ser só `onedoor`. Se o PowerShell o recusar, escreva `onedoor.cmd`. O [manual do comando](./onedoor.md) traz todas as opções.

**A IA pode tudo o que você pode na tela, sem pedir confirmação.** Quem dá o limite é o seu pedido e as permissões da ferramenta de IA.

## Seus dados

Tudo fica no seu computador, na pasta `.onedoor` da sua conta:

| Sistema | Pasta |
| --- | --- |
| Windows | `C:\Users\<sua conta>\.onedoor` |
| macOS | `/Users/<sua conta>/.onedoor`, que o Finder não mostra por ser oculta |
| Linux | `/home/<sua conta>/.onedoor`, também oculta |

O caminho exato aparece no terminal quando ela liga e em **Configurações**, na página.

A One Door não envia nada a ninguém: só acessa os sites que você cadastra, o endereço de onde baixa o navegador e, se você configurar, o seu servidor de e-mail e as suas saídas para a internet.

- **Quem usa a sua conta neste computador usa os seus logins.** O navegador guarda as sessões como o seu navegador comum. Não há senha para abrir a página.
- **Usuários e senhas guardados ficam cifrados,** com uma chave na mesma pasta. Copiar a pasta inteira leva os logins e as senhas. Trate a cópia como trataria as senhas.
- **No Windows, os logins só valem na conta em que foram feitos.** A pasta copiada para outro computador leva as senhas, e os sites pedem login de novo.
- **O que você digita na tela não é guardado.** O que um site baixa é apagado quando ele fecha.
- **A página só atende neste computador.** Qualquer programa e qualquer conta dele conseguem abri-la.

## Remover

Na pasta do programa:

```bash
npm run uninstall
```

O comando desliga a One Door, apaga o navegador que ela baixou e tira o nome curto `onedoor`, se você o criou. Antes, mostra a pasta dos seus dados e pergunta se apaga também. Só um sim apaga: com Enter, eles ficam.

Apagar os dados não avisa os sites. No WhatsApp, por exemplo, este computador continua entre os aparelhos conectados até você o tirar da lista, no celular.

No Linux, pode faltar uma parte do administrador, e o comando com `sudo` aparece na tela. No fim, apague a pasta `App.OneDoor`. Se você já a apagou, baixe de novo no mesmo lugar, rode `npm install` e depois o comando. O [manual da remoção](./server/uninstall.md) diz o que fica de propósito.

## Em um servidor

Para deixar a One Door sempre ligada, abrir a página de qualquer lugar e ter uma IA usando por SSH, siga o guia [Montar um servidor próprio](./docs/server.md). Ele vai de um Linux limpo até a página com HTTPS e senha.

## Limites

- **Captcha e detecção de robô.** Alguns sites recusam este navegador. Só testando cada um.
- **O que vem depois da senha não é repetido.** Um código por e-mail ou por aplicativo fica com a pessoa.
- **Sem chave de acesso (passkey) e sem autenticação HTTP básica.** O site que só aceita uma delas não serve.
- **Site que pinta a tela inteira em uma imagem.** Os feitos em Flutter funcionam como os outros. Nos demais, como um jogo, a IA só tem a imagem, e o login não é reconhecido.
- **WhatsApp Web.** Cada cadastro ocupa um dos aparelhos conectados do número. Fechado, ele não recebe mensagens e atualiza ao abrir. Chamadas, áudio e vídeo podem não funcionar.
- **Um link de aplicativo não abre.** Endereços como `mailto:` dependem de um programa instalado, e a tela mostra só o navegador.
- **O site vê o endereço de internet deste computador.** O navegador segue o proxy configurado nele, como qualquer outro. Se o computador tem uma VPN que oferece um proxy, dá para escolher quais sites saem por ela, como explica o [guia da página](./docs/page.md).
- **Datas em um Mac em inglês.** Nos campos de data que o navegador desenha, a ordem segue o idioma do Mac: em inglês, o mês vem antes do dia.

## Documentação

| Para | Leia |
| --- | --- |
| Usar a página | [docs/page.md](./docs/page.md) |
| Montar um servidor | [docs/server.md](./docs/server.md) |
| Operar pelo terminal | [skills/onedoor](./skills/onedoor/SKILL.md) e [onedoor.md](./onedoor.md) |
| Mudar o código | [AGENTS.md](./AGENTS.md), [server](./server/README.md), [web](./web/README.md) e [tests](./tests/README.md) |

## Licença

[MIT](./LICENSE)
