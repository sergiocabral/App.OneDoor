# Guia da página

A página mostra os sistemas cadastrados e a tela do que estiver aberto. O endereço aparece quando a One Door liga, e é `http://127.0.0.1:3667` se nada foi mudado. Todos que estão com ela aberta veem a mesma tela e podem usar teclado e mouse.

[Começar](../README.md) · [Montar um servidor](./server.md) · [Comando](../onedoor.md)

## Os cinco passos

1. **Adicionar sistema.** Dê um nome e informe o endereço da página de login. O mesmo site pode ser cadastrado várias vezes, com nomes diferentes: cada cadastro tem o próprio navegador guardado. Um WhatsApp Web por número é um exemplo.
2. **Abrir.** A tela do site aparece na página. Entre do jeito que ele pedir: senha, QR ou código.
3. **Já entrei.** A One Door fecha o navegador, abre de novo e pergunta se você continua dentro. Com **Estou dentro**, ela guarda como é a tela de fora e a de dentro. É assim que ela reconhece, nas próximas aberturas, se o login caiu. Se o site volta sempre para a tela de login, escolha **Este site pede login toda vez**.
4. **Guardar usuário e senha**, se o site usar os dois. É opcional, e está explicado em **Entrar sozinha**.
5. **Fechar.** O login continua guardado. Se você começou a entrar e ainda não clicou em **Já entrei**, a página pergunta antes: há sites que perdem o login se fecharem cedo demais. Sem uso por 10 minutos, o sistema fecha sozinho, com um aviso antes e o botão **Mais tempo**.

No celular, um dedo rola, um toque clica, segurar e arrastar seleciona e dois dedos aproximam. O botão **Teclado** abre o teclado. Copiar e colar valem entre a tela e o seu aparelho, com os atalhos de sempre ou com um botão **Copiar** do próprio site.

## Entrar sozinha

Um login guardado vence de tempos em tempos. Com o usuário e a senha guardados, a One Door entra de novo sem ajuda, para uma pessoa ou para uma IA.

1. Entre no site pela tela, uma vez, e clique em **Já entrei**. Enquanto você entra, a One Door vê quais campos e botões foram usados. O que você digita na tela não é guardado.
2. Clique em **Guardar usuário e senha** e preencha o formulário. Os campos têm os nomes que o próprio site usa.
3. Daí em diante, quando o site pedir login, a tela mostra **Entrando em…** e volta já dentro.

O login também pode cair com o sistema aberto. Para uma IA, a One Door entra de novo e o trabalho continua. Para você, ela só avisa e oferece **Usar a senha guardada**, porque você pode ter saído de propósito.

**Um site que já lembra o usuário e a senha.** Alguns sites trazem os dois preenchidos e só esperam o clique no botão de entrar. Entre por esse botão e clique em **Já entrei**: a página oferece **Entrar sozinha**, e daí em diante a One Door clica por você. Nada é guardado aqui, porque o usuário e a senha ficam com o site.

É uma tentativa por queda. Se o site recusar, a One Door para, diz o motivo e espera alguém trocar a senha: insistir bloquearia a conta em muitos sites. **Trocar a senha**, **Apagar a senha** e **Tentar na próxima abertura** ficam em **Configurar**.

**Quando ela fica em dúvida.** Depois da senha, o site pode mostrar uma tela que a One Door não conhece, como um pedido de código. Sem saber se ele aceitou, ela também para. Essa dúvida sai sozinha, com prova: o sistema abre já dentro, alguém o usa e ele continua dentro até a abertura fechar. Aí o site tinha aceitado, e ela volta a entrar sem ajuda. Abrir dentro não basta: há sites que mostram a tela de dentro com a sessão vencida e só pedem o login no primeiro clique. Se nesse meio-tempo alguém digitou uma senha pela tela, ela espera você: **Tentar na próxima abertura** se a senha continua a mesma, **Trocar a senha** se mudou.

**Quando a tela de entrada muda.** Se o que está guardado não serve para a tela que o site mostra, a One Door não digita nada e pede que você entre pela tela e clique em **Já entrei**. Ela aprende com o que você fez. Se os campos são os mesmos, volta a entrar sozinha sem pedir a senha de novo, e a página diz isso. Se ela não conseguiu ver como você entrou, a página também avisa: da próxima vez, entre digitando o usuário e a senha.

O usuário e a senha ficam cifrados na pasta de dados da One Door. Nenhuma tela, comando ou aviso os mostra de novo, e eles só são digitados no endereço em que o login foi feito.

| Como o site pede login | O que a One Door faz |
| --- | --- |
| Usuário e senha, em uma ou em duas telas | Entra sozinha |
| Já lembra o usuário e a senha, e só espera o clique no botão de entrar | Clica sozinha, se você aceitar |
| Usuário e senha, depois um código | Digita os dois e deixa o código com você |
| QR, ou só um código por e-mail | Não há o que guardar: quem entra é uma pessoa |
| Código ou conferência de robô na mesma tela da senha, ou teclado desenhado na tela | Não consegue repetir, e a página explica |
| Pede login a cada abertura | Entra a cada abertura |

O que vem depois da senha não é repetido: um código ou a escolha de uma unidade em outra tela ficam com a pessoa. Uma lista na mesma tela da senha entra junto.

## Tipos

**Tipos** são opcionais e separados por vírgula, como `mensageria, whatsapp`. Eles servem para organizar e para procurar, também pelo comando: `onedoor list --type mensageria`.

## Estados de um sistema

| Na página | Significado |
| --- | --- |
| Novo, sem login | Cadastrado, ainda sem o teste do **Já entrei** |
| Conectado | Na última abertura a tela era a de dentro |
| Precisa de login | Na última abertura o site pediu login |
| Pede login toda vez | O site não guarda a sessão entre aberturas. A One Door reconhece quando você entrou, mas é preciso entrar a cada abertura |
| Entra sozinha | O mesmo tipo de site, quando a One Door entra nele sem ajuda |
| Aberto agora | É o sistema na tela compartilhada |

Ao lado do nome, a marca **Entra sozinha** mostra que a One Door entra sem ajuda quando o site pede login. **Não entra sozinha** e **Senha recusada** pedem a sua atenção: a última entrada falhou ou ficou em dúvida, e ela parou de tentar. O sistema continua abrindo, e quem entra é você. **Configurar** diz o que houve e o que fazer.

A queda de um login só aparece no próximo uso. Não há conferência periódica.

## Anotações

Em **Configurar**, cada sistema tem as suas **Anotações**: onde fica cada coisa, o que demora, o que evitar. Pessoas e IAs leem e escrevem as mesmas. Uma IA recebe as anotações cada vez que abre o sistema, e assim não precisa descobrir o caminho de novo. Não anote senha nem código de acesso: as anotações aparecem para todos que usam a página.

## Arquivos

Quando o site baixa um arquivo ou pede um, o botão **Arquivos** aparece na tela do sistema.

- **Baixar.** O que o site baixou fica guardado enquanto o sistema está aberto. Clique em **Baixar** para trazer o arquivo ao seu aparelho.
- **Excluir.** Apaga o arquivo na hora. **Excluir todos** aparece quando há mais de um. O que não for excluído é apagado quando o sistema fecha, e a página confirma.
- **Enviar.** Clique na tela, no botão do site que pede o arquivo. O pedido aparece em **Arquivos**: escolha o arquivo e clique em **Enviar ao site**.
- **Imprimir.** O que o site manda imprimir vira um PDF em **Arquivos**. O Ctrl+P faz o mesmo com a página que está na tela ou com o PDF que está aberto.

Os arquivos de uma abertura podem somar até 500 MB em cada sentido. Em um servidor, o proxy na frente da página pode ter um limite menor para o envio.

## Avisos por e-mail

Uma pessoa que abre um sistema e vê a tela de login entra de novo. Uma IA não lê QR nem recebe código. Quando ela encontra o login caído e não há senha guardada que resolva, a One Door pode mandar um e-mail com o nome do sistema e os passos para entrar. Sai um aviso por queda: enquanto ninguém entrar de novo, outras tentativas não geram outro e-mail.

O aviso é opcional. A lista de quem recebe começa em branco e, assim, nenhum e-mail sai: a IA que encontrou o login caído é quem conta à pessoa.

Em **Configurações**:

- **Quem recebe os avisos (opcional).** Um ou mais e-mails, separados por vírgula.
- **Endereço desta página.** Vai no aviso, para a pessoa saber onde entrar. Em um servidor, é também o endereço que a One Door passa a aceitar.
- **Servidor de envio.** Servidor, porta, usuário e senha do seu provedor de e-mail. A senha fica cifrada e não aparece de novo. Para trocar o servidor ou o usuário, informe a senha outra vez.
- **Enviar teste.** Salva e manda uma mensagem de teste a quem recebe os avisos. O resultado aparece na própria janela.
- **Saídas para a internet.** Está em **Sair por uma VPN**, logo abaixo.
- **Seus dados.** A pasta em que ficam os logins, as senhas guardadas e as anotações, no computador em que a One Door roda. É só para saber: por aqui ela não muda.

## Sair por uma VPN

O site vê o endereço de internet da máquina da One Door. Se ele só atende quem está em outro lugar, e essa máquina tem uma VPN que oferece um proxy, o sistema pode sair por ela:

1. Em **Configurações**, no bloco **Saídas para a internet**, dê um nome e informe o endereço do proxy. Ele se parece com `http://127.0.0.1:8888` ou `socks5://127.0.0.1:1080`. Ao adicionar, a One Door já pergunta se ele responde, e **Testar** pergunta de novo.
2. Em **Configurar**, no sistema, escolha em **Saída para a internet** por onde ele sai. Dá para escolher também ao adicionar o sistema.

Na lista, a marca **Sai por…** mostra a saída de cada sistema. Os que não têm marca saem pela máquina, como antes.

- **A One Door não liga a VPN.** Ela só conhece o endereço. O [guia do servidor](./server.md) mostra de onde vem um proxy desses.
- **Se a saída não responder, o sistema não abre,** e a página diz por quê. Ele nunca vai por outro caminho sozinho.
- **A troca vale na próxima vez que o sistema abrir.** O site passa a ver outro endereço e pode pedir login de novo.
- **Uma saída em uso não é excluída.** A página diz quais sistemas saem por ela.
- **Um proxy que pede usuário e senha não serve.**
- **Use só uma saída em que você confia.** Quem cuida dela fica sabendo quais sites você abre. Em um site que começa com `http://`, sem o cadeado, pode ver e mudar tudo o que passa.

## Um por vez

Só um sistema fica aberto. Quem pede outro escolhe entre **Esperar a vez** e **Trocar agora**, que fecha o que está aberto. **Histórico** mostra as últimas aberturas, quem abriu, por quanto tempo e como cada uma terminou.

## O que fica guardado depois de fechar

Fica o que o login precisa: a sessão de cada sistema e o que o próprio site grava para funcionar, como as conversas no WhatsApp Web. Os arquivos baixados e enviados, a cópia que o navegador faz do que passou pela tela e o que ele anota sozinho, como os endereços visitados e o texto digitado em um formulário, são apagados quando o sistema fecha.

Em **Configurar**, **Esquecer login** apaga também o resto daquele sistema.

## Quando algo não dá certo

- **"O site recusou um pedido desta tela."** O site abriu, mas negou algo que você enviou por ele, e a tela costuma ficar parada. Se continuar, ele pode estar bloqueando o navegador ou o endereço de internet por onde o sistema sai.
- **O site não abre.** O aviso traz o motivo. O navegador da One Door segue a rede e o proxy da máquina em que ela roda, a não ser que o sistema tenha uma saída escolhida.
- **O sistema não abre, e o aviso fala da saída.** Ela não respondeu ou não chegou ao site. Confira se a VPN está ligada e use **Testar**, em **Configurações**. Se ela não vai voltar, escolha outra em **Configurar**.
- **Um link não faz nada.** Endereços como `whatsapp://` e `mailto:` abrem um programa instalado, e a tela mostra só o navegador. A página avisa quando o site tenta.
- **O sistema sempre abre na tela de login, mesmo logo depois de entrar.** Alguns sites mostram a entrada naquele endereço até a quem já entrou. Entre, vá a uma página de dentro, veja o endereço dela no alto da tela e ponha-o em **Configurar**, no lugar do atual. O login guardado continua.
- **A One Door não reconhece que o login caiu.** Ela precisa da tela de login guardada, o que acontece no primeiro **Já entrei**. Sem ela, fica em dúvida, e quem está usando decide.
- **"Você está dentro, mas não vi como entrou."** A One Door não conseguiu usar o que tinha guardado na tela de login deste site, e também não viu o que você fez para entrar. Isso acontece, por exemplo, quando alguém entra antes de a tela terminar de aparecer. Na próxima abertura, espere a tela de login, entre digitando o usuário e a senha e clique em **Já entrei**.
- **Uma IA que sai de um sistema com senha guardada é levada de volta para dentro.** Sair e o login cair são a mesma tela.
- **Celular em pé.** A tela do sistema tem 1366 pontos de largura e aparece pequena. Aproxime com dois dedos ou vire o aparelho.
