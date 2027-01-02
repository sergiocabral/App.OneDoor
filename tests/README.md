# Testes

Os testes rodam na sua máquina, com sites de mentira, em pastas temporárias e portas livres. Nenhum deles acessa a internet, uma conta real ou a pasta de dados que você usa: dá para rodá-los com a One Door ligada. Tudo o que aparece neles é inventado: nomes, e-mails e senhas.

```bash
npm install
node onedoor.js setup                          # o navegador, se ainda não estiver na máquina
npm test                                       # tudo
node --test tests/unit.test.js                 # um grupo
node --test --test-name-pattern="two people" tests/browser.test.js
```

| Grupo | Testes | O que usa |
| --- | --- | --- |
| `unit` | 40 | Só o Node, sem navegador |
| `flow` | 41 | O servidor, com um processo de abertura de mentira e um servidor de e-mail de mentira |
| `browser` | 36 | O servidor e o Chromium, contra os sites de mentira |
| `journey` | 11 | O mesmo, mais um Chromium que abre a página da One Door |
| `start` | 6 | O programa inteiro, ligado, desligado e removido pelo comando |
| `cage` | 4 | O servidor e o Chromium, dentro de uma unidade do systemd com teto de memória. Fora dela, são pulados |

No Mac, o navegador segue o idioma do sistema, e os testes que conferem uma data ou um aviso esperam o português. Em um Mac em outro idioma, troque antes só o do navegador dos testes:

```bash
defaults write com.google.chrome.for.testing AppleLanguages -array pt-BR
defaults delete com.google.chrome.for.testing AppleLanguages      # desfaz
```

O grupo `cage` precisa de um Linux com systemd e de `sudo`:

```bash
sudo systemd-run --quiet --wait --pipe --collect -p User=$USER -p 'Delegate=memory pids' -p DelegateSubgroup=main \
  -p WorkingDirectory="$PWD" "$(command -v node)" --test tests/cage.test.js
```

## Arquivos

| Arquivo | Papel | Manual |
| --- | --- | --- |
| `helpers.js` | Sobe a One Door em pastas temporárias, fala com ela e sobe o servidor de e-mail de mentira | [helpers.md](./helpers.md) |
| `sites.js` | Os sites de mentira e um proxy que os serve | [sites.md](./sites.md) |
| `fake-driver.js` | Processo de abertura de mentira, sem navegador | [fake-driver.md](./fake-driver.md) |
| `slow.js` | O processo de verdade, em uma máquina lenta demais: a aba escondida nunca fica pronta ou, com `FAKE_SLOW=close`, o navegador demora a fechar | |
| `*.test.js` | Um arquivo por grupo, descritos abaixo | |

## unit

Banco, reconhecimento das telas, segredos, e-mail, o texto da leitura e as preferências do navegador, direto nas funções. Garante:

- O cadastro aceita zero ou vários tipos, arruma nome e endereço e recusa nome repetido sem contar acento, maiúsculas e espaços.
- A busca acha um sistema por tipo e por trecho do nome.
- Alterar, esquecer e excluir funcionam, e o número de um sistema excluído não volta a ser usado.
- As aberturas ficam registradas, e as que ficaram sem fim viram `restart`.
- Um banco escrito por uma versão mais nova é recusado, e o arquivo fica como estava. O de uma versão anterior à 1.0 é lido inteiro, menos a opção de VPN, que deixou de existir.
- Os rótulos e os endereços são normalizados: números viram `#`, e a rota depois de `#/` conta.
- Em um site com senha, a tela de fora e a de dentro são distinguidas, também quando as duas têm o mesmo endereço.
- Quando não dá para saber, a resposta é `unsure`.
- Dá para medir quanto de uma tela está dentro de outra. Uma lista de dentro que tem um campo de senha fica em dúvida: pelos rótulos não se distingue da tela de login.
- Cada lado guarda no máximo três exemplos, e um quase igual substitui o anterior.
- Cada sistema guarda as próprias anotações, com quem escreveu, dentro dos limites de tamanho e de quantidade. Excluir o sistema leva as anotações.
- O aviso de login caído fica registrado até o login voltar, e esquecer o login também o apaga.
- Cada sistema escolhe a saída para a internet pelo nome, e um nome que não existe não muda nada no cadastro. Uma saída em uso não é excluída.
- O endereço de uma saída é só `http://` ou `socks5://`, a máquina e a porta. Usuário, senha e o que diria outra coisa na linha de comando do navegador são recusados.
- O banco da 1.2, que não conhecia as saídas, abre nesta versão, e aquela versão ainda abre o desta.
- Uma saída só serve se responder. Uma porta aberta que se cala, um programa que não é proxy, um pedido de senha e um site que ela não alcança têm cada um o seu motivo.
- Um segredo só abre com a mesma chave e o mesmo nome, e cada cifragem dá um resultado diferente. A chave nasce na primeira senha, fechada para as outras contas, e nunca é trocada. Uma chave estragada ou que falta vira recusa, e não uma chave nova.
- As configurações do e-mail são conferidas antes de gravar. A senha fica cifrada no banco e não aparece em nenhuma resposta. Fora da própria máquina, a conexão com o servidor de envio é sempre cifrada.
- A senha guardada não segue para outro servidor nem para outro usuário: a troca sem a senha é recusada e nada muda.
- O aviso de login caído diz qual sistema, quando e como entrar de novo. Quando entrar era só clicar no botão do site, ele não fala em senha guardada. Um envio que falha vira um motivo que a página sabe explicar, sem nada da senha no log.
- Nenhuma recusa responde com 502 nem com 504, no código e na tabela do [manual do servidor](../server/main.md): um proxy na frente da página trocaria a resposta pela página de erro dele.
- A leitura da página é cortada em linha inteira, por galho, por profundidade ou por texto, sem mexer nas referências.
- Os ícones feitos com letras de uma fonte própria saem da leitura. O elemento fica, com a referência, e só some a linha de texto que não tinha mais nada.
- Um envio que o site recusou é contado uma vez por minuto para cada endereço, só com o nome dele e o código. Consultas, respostas em JSON, outros sites e conexões que caíram não contam.
- O erro do navegador vira uma recusa curta, com o motivo que interessa e sem o que foi digitado.
- As preferências que a One Door põe no perfil do navegador não apagam as outras, e um arquivo estragado não impede a abertura.
- O texto que uma pessoa cola não volta como cópia, nem com as quebras de linha do Windows.
- O [manual do comando](../onedoor.md) mostra a mesma ajuda que o comando escreve.
- Uma tela de login que só pede a senha, porque o site lembrou o usuário, também é de fora. Com um aviso do site na frente, nada é concluído.
- O que está escrito em um campo de senha não sai na leitura da página, mesmo com alguém digitando ao mesmo tempo.
- O que uma pessoa fez para entrar vira passos: 18 sequências, com erro e nova tentativa, duas telas, opções marcadas, cliques até o formulário, o olho da senha, busca antes do login, troca de senha, código junto, teclado desenhado e conferência de robô.
- Os campos do formulário têm o nome que o site usa. Um valor em branco mantém o guardado, e uma senha nunca passa sozinha para outro endereço nem para outros campos.
- O usuário e a senha ficam cifrados, amarrados aos passos com que foram guardados. Uma senha que falhou não é apresentada de novo, e uma tentativa interrompida ganha mais uma chance só.
- Em um site que já lembra o usuário e a senha, o clique que fez alguém entrar vira o único passo: 15 sequências, na tela desenhada e no formulário comum. O teclado desenhado continua recusado. Não vale o clique dado fora de uma tela de login conhecida, em um botão que não diz que entra ou que não acertou botão nenhum, nem o de quem também digitou.
- Esse clique só toma o lugar do usuário e da senha guardados quando eles acabaram de não servir para a tela. Passos novos com os mesmos campos herdam os valores, e uma senha recusada continua recusada. A dúvida sobre a senha sai quando a fila diz que o sistema abriu já dentro, foi usado e continuou dentro, e não sai depois de uma recusa nem quando alguém digitou outra senha. O log da dúvida diz que tipo de tela veio depois e se o endereço dela tinha sido pedido no uso, sem nada do site. O log de uma entrada diz quando o site voltou a uma página pedida.

## flow

A fila, a API e a tela compartilhada, com o [processo de mentira](./fake-driver.md) no lugar do navegador. Garante:

- A página e os quatro arquivos dela são servidos, e nenhum outro caminho do disco.
- O [comando](../onedoor.md) lista, mostra o que está aberto, o histórico e a versão. Uso errado termina com código 2, e com a One Door desligada o código é 3. As telas guardadas não aparecem em nenhuma resposta.
- Uma IA que encontra o login caído recebe `login_required`, e sai um e-mail por queda: a segunda abertura não gera outro, e a queda seguinte gera. Com a lista de quem recebe em branco o aviso fica desligado (`off`), haja ou não servidor de envio, e a senha dele não é apresentada. Com alguém na lista e sem servidor, ou com o envio falhando, a IA fica sabendo e o aviso sai na vez seguinte. Com `keep`, a IA fica com a tela.
- Uma IA em dúvida olha a tela e marca o login como caído (`down`): a tela vira exemplo de fora, o sistema passa a `login` e o aviso sai. Na tela que uma pessoa abriu, `down` só marca: a abertura continua e não sai e-mail.
- As anotações de um sistema voltam em cada abertura, pela API e pelo comando, com quem escreveu cada uma. Vêm também quando o login caiu e o comando recusa.
- O comando abre um sistema, lê a página, age por referência, responde a um aviso do site e fecha. As recusas trazem o motivo e a dica do que fazer. Um texto que entra pela entrada padrão não aparece na linha de comando. A marca que o Windows põe no começo dele sai, e um texto em outra codificação é recusado.
- O comando espera a vez na fila, desiste no prazo retirando o pedido, e diz quando o login caiu. Quando ninguém foi avisado por e-mail, a dica pede à IA que conte à pessoa.
- Enquanto o comando espera um download, a abertura conta como em uso e não fecha pelo prazo. Quando o comando termina, o prazo volta a valer.
- Os arquivos passam pelo serviço nos dois sentidos: o que o site baixou sai com o nome certo, e o que o site pediu chega a ele. O teto de arquivos vale para o envio anunciado e para o envio em pedaços, e um envio recusado não deixa nada no disco. Só um arquivo recebido nesta abertura pode ser entregue.
- As configurações pelo comando: quem recebe, o servidor, a conferência sem envio e a mensagem de teste. A senha entra pela entrada padrão, e trocar o servidor ou o usuário sem ela é recusado. A falha da conferência chega com o motivo, em uma resposta que um proxy não troca.
- Só a própria página manda pedidos: outra origem é recusada no `POST` e na conexão da tela. Corpo grande demais recebe `too_large`.
- Um pedido feito com um nome que a One Door não conhece é recusado, na página, na API e na conexão da tela. O nome que está em **Endereço desta página** passa. Só o comando desliga.
- O primeiro login inteiro: abrir, entrar, **Já entrei**, o teste de fechar e abrir e a confirmação. Da segunda vez, a One Door reconhece sozinha.
- Todos veem a mesma tela, quem não está olhando não recebe quadros, e o teclado de duas pessoas chega ao mesmo navegador.
- Um login que cai é notado na abertura seguinte, e a volta é notada sem a pessoa clicar em nada.
- Um site que pede login a cada abertura é marcado assim e não é reaberto no **Já entrei**. Clicar antes de entrar não guarda a tela de login como tela de dentro. A marca pode ser desfeita.
- Um site igual por dentro e por fora fica em dúvida. Na própria pergunta a pessoa pode dizer que ele pede login toda vez.
- Um sistema por vez: esperar, trocar, a IA no fim da fila e sem poder trocar, a consulta com espera.
- Quem some da fila perde a vez, e quem sai por conta própria também.
- Sem uso, o sistema avisa, aceita **Mais tempo** e depois fecha. Usar a tela conta como uso.
- A abertura vai pela saída que o sistema tinha no começo dela, também quando o **Já entrei** abre o site de novo. Se a saída não responde, o navegador não é ligado, a abertura termina com `exit_down`, e a página e o histórico ficam sabendo por quê.
- As saídas pelo comando: cadastrar, alterar, testar, excluir e escolher, pelo número ou por um pedaço do nome. Quando um sistema não abre por causa da saída, a IA recebe o motivo e o aviso de não trocar de caminho por conta própria.
- As falhas ficam com o motivo certo: navegador que para (`crashed`), início que falha (`start_failed`) e página que não carrega (`load_failed`, sem guardar tela).
- A fila recusa esquecer ou excluir um sistema em uso e reinicia limpa. **Esquecer login** apaga a pasta do navegador e volta o sistema a `new`.
- Com usuário e senha guardados, o login caído é resolvido na abertura, para pessoa e para IA, e no meio do uso, quando a IA marca a queda. Durante a tentativa ninguém digita nem opera. Os valores não voltam por nenhuma rota, não ficam legíveis no banco e não vão para o log. **Esquecer login** os leva junto.
- Uma senha recusada sai uma vez. As aberturas seguintes não tentam, o e-mail diz por quê, e só um pedido ou uma senha nova soltam a pausa. Quem entra pela tela depois disso recebe a oferta de guardar a nova.
- Uma tentativa em que nada foi digitado não gasta nada nem prova nada. Quando a tela do site ganha outro campo, o que estava guardado deixa de valer, e os valores são pedidos de novo.
- Um código pedido depois da senha fica com a pessoa, e a senha continua valendo. Um site que pede código junto com a senha diz por que não dá para guardar.
- A dúvida sobre a senha guardada só sai sozinha com prova: o sistema abriu já dentro, alguém o usou e ele continuou dentro até fechar. Abrir dentro e fechar sem usar não basta. Se o login cai nessa abertura, a senha não é apresentada de novo. Se alguém digitou uma pela tela, a guardada espera uma pessoa, mesmo que o sistema abra dentro depois. Uma senha recusada também não volta assim.
- O que está guardado e não serve mais para a tela dá lugar ao que alguém fez para entrar, até quando foi só um clique no botão de um site que lembra o usuário e a senha: quem está vendo fica sabendo, e as aberturas seguintes entram sozinhas, para pessoa e para IA. É um clique por queda, e o e-mail diz o que houve quando ele não basta. A dica do comando fala do botão do site, e não de usuário e senha, quando a entrada é só o clique: ao entrar, na recusa e na dúvida. Quando não se viu como a pessoa entrou, a página e o comando avisam que a próxima abertura vai pedir login de novo. Sem nada guardado, o clique aprendido é só uma oferta.
- Em um site que pede login a cada abertura, a oferta de guardar vem na mesma hora, e daí em diante a One Door entra sozinha.
- Um site que mostra a tela de login enquanto retoma a sessão não é dado como caído, nem no teste do **Já entrei**.
- Quem entra em um site lento antes da primeira leitura também ensina a tela de login e recebe a oferta de guardar a senha.
- Um aviso que o site mostra antes de tudo espera resposta, e a leitura e a entrada acontecem depois dele.
- O comando guarda, apaga e tenta de novo (`login`, `enter`), confirma um login feito por uma IA (`up`) e explica cada recusa.
- Fechar com um login pela metade é recusado quando a página pergunta, com o aviso da abertura junto. Na tela de login, depois de confirmado, em um sistema conectado e na abertura de uma IA, fecha direto.
- Em dúvida na primeira leitura, a tela é lida mais uma vez: a página de passagem de um site que perdeu a sessão não esconde a de login. Quem já está digitando não é interrompido pela tentativa.
- Um login que cai no meio do uso: a One Door entra de novo para a IA, antes de responder o comando que o derrubou, e conta o que houve uma vez só. São três vezes em dez minutos. Uma senha recusada sai uma vez. Para a pessoa, nada é digitado, e a senha guardada fica oferecida. Uma página de dentro com campo de senha não é confundida com a de login.
- A entrada no meio do uso leva ao processo de abertura o que o uso tinha pedido: desde quando a abertura estava dentro, e em que endereço. A página a que o site volta continua sendo de dentro até a abertura fechar, mesmo com campo de senha, e nada dela é guardado.
- Um envio que o site recusou chega à pessoa, à próxima resposta da IA e ao log, sem o endereço completo. O pedido de uma pessoa não gasta o aviso da IA.
- Nada de uma abertura fica no disco: um arquivo, vários, um que ainda baixa e o cache do navegador. O fim diz quantos arquivos saíram. O que o navegador anotou no perfil sai junto. Quando o serviço começa, saem as anotações que ficaram em qualquer perfil, e o login continua.
- Avisos do site, abas e navegação chegam à tela compartilhada. Um texto copiado no site vai só para quem acabou de mexer nela, e para ninguém depois de um tempo. Quem não está olhando não mexe nela.
- Uma falha interna não é recusa: quem pediu recebe `internal`, sem detalhes, e o motivo fica no log do serviço.

## browser

A One Door inteira com o Chromium de verdade, contra os [sites de mentira](./sites.md). Uma página de mentira (`viewer`) faz o papel de quem olha a tela. Garante:

- Site com senha: o texto com acento chega certo, o login fica guardado, outra página de dentro continua sendo "dentro", e a queda do login é notada. Nada do que foi digitado fica guardado.
- Os temporários da abertura ficam na pasta dela, no disco, e somem quando ela fecha. Nenhum navegador sobra rodando.
- O login guardado só em cookie sem validade sobrevive ao fechamento do navegador, e o arquivo desses cookies fica fechado para as outras contas.
- O site que pede login a cada abertura é reconhecido como tal.
- QR e código por e-mail: sem nada para digitar ou guardar, o login também é reconhecido.
- O site igual por dentro e por fora fica em dúvida, e a tela de "carregando" de um site lento não é guardada como tela de login.
- Teclado, atalhos, mouse, clique duplo, botão direito, rolagem, cópia e os avisos do site passam pela tela compartilhada. Uma tecla presa é solta quando a página perde o foco.
- O recorte tira o texto do campo, sem deixar um `x` no lugar. O Ctrl vale para o atalho seguinte e não fica preso depois de solto.
- Selecionar tudo e copiar em seguida, sem pausa, traz o texto certo, mesmo com 200 mil letras. O que um botão do site copia vai só para quem clicou, e não toma o lugar do texto que a pessoa cola logo depois. Uma lista de dez mil linhas colada entra inteira.
- O navegador isola os sites e só fala com o processo que o abriu: não há porta de depuração aberta.
- Em uma máquina lenta demais para preparar a aba escondida a tempo, o site abre assim mesmo, na aba dele.
- Em uma máquina que leva segundos para fechar o navegador, a One Door espera: o login feito pouco antes continua, e a limpeza do perfil funciona.
- O registro que o navegador grava quando cai, com um pedaço da memória, some com a abertura (conferido no Linux).
- Duas pessoas apertam o botão do mouse ao mesmo tempo, e o site recebe o clique de cada uma.
- O navegador se apresenta como um Chrome comum, do mesmo jeito na página, nos programas de fundo do site e em cada pedido.
- Quem chega depois vê a tela como ela está agora, mesmo em uma página parada.
- Abas abertas pelo site, os botões de navegação, o download e o pedido de arquivo. Uma página grande não trava a abertura.
- O navegador segue o proxy da máquina (conferido no Linux, onde ele vem de uma variável). Um endereço que não responde mostra o motivo e não vira tela de login. Um site que falha na primeira carga é lido de novo quando volta.
- Um sistema com uma saída escolhida, HTTP ou SOCKS5, só vai por ela: ela vale mais que o proxy da máquina, e até um endereço desta máquina passa por ali. Quando ela cai, o site não é procurado por nenhum outro caminho. Os outros sistemas continuam como estavam.
- Uma chamada de voz ou de vídeo não contorna a saída. O teste conta os pacotes que chegam a um endereço da máquina: sem saída, chegam, e com ela, nenhum (conferido no Linux).
- O navegador só procura o site aberto: nem a aba que cuida de copiar e colar, nem uma senha conhecida de vazamentos digitada na tela levam a outro endereço.
- O que o Chromium mostraria em uma janela própria acontece na página: uma lista de opções abre, é escolhida pelo ponto da tela, pelo teclado e pela digitação, com ou sem acento. Uma data entra como dia, mês e ano, e uma máscara de CPF reage a cada tecla. Um texto de duas linhas colado vira uma mensagem só. Um endereço de aplicativo, em um link, em outra aba, por código ou em um quadro, não trava a página, e o motivo de um campo recusado aparece em português. O pedido de chave de acesso também não trava. O que o navegador só faria em uma janela dele, como o pagamento, a chave de acesso e a escolha de um aparelho USB, não existe para o site.
- O que o site imprime vira um PDF: o recibo que toma o lugar da página só na hora de imprimir, a página inteira, uma janela que o site escreve e fecha, um quadro escondido. A figura do recibo vem com o login do site, e o site ouve cada aviso de impressão uma vez. Um PDF aberto no navegador chega igual ao original, pela impressora, pelo Ctrl+P e pelo botão de baixar. O texto de um PDF aberto pode ser copiado. Uma IA vê a impressão e o texto copiado na resposta do comando e fica sabendo quando a aba mostra um PDF.
- Uma IA lê a página por referências e age nelas: preenche, escolhe, marca, clica, digita tecla por tecla, rola a página e uma lista de dentro, age dentro de um `iframe`, navega, troca de aba, roda JavaScript e tira a imagem. Um aviso do site no meio do comando chega na resposta. Um elemento que sumiu, um campo desligado e um endereço que não responde viram recusas com o motivo. Uma página de 4.000 linhas é lida inteira, e uma busca acha uma linha dela.
- Os arquivos de uma IA: o download sai com o conteúdo e o nome do site, o campo de arquivo e o botão que abre a escolha recebem o arquivo, e um download que passa do teto é interrompido sem deixar sobra.
- Uma IA que encontra o login caído no navegador de verdade: o aviso sai com o nome do sistema e, ficando com a tela, ela entra e o sistema volta a conectado.
- A entrada automática em quatro sites que conferem a senha: um formulário antigo, com os nomes dos campos em outra coluna, uma lista de unidades e uma caixa marcada; uma página montada por código, com campos que mudam de identificador, sessão que demora a voltar, recusa contada em um aviso e uma pergunta no meio; usuário e senha em telas separadas, com o usuário lembrado pelo site; e senha seguida de um código. Em todos, cada tentativa gera um pedido só ao site, e a senha recusada não fica escrita no campo.
- Um site que pinta a tela em uma imagem só, do jeito antigo e do novo: o login é reconhecido com o mesmo endereço por dentro e por fora, a entrada se repete, e a IA lê e preenche a tela. O site só ouve um campo algum tempo depois do clique, e recebe o texto inteiro. A senha recusada sai uma vez, e não entra em um campo que passou a mostrar o que se digita. A cópia dela que o site guarda na página não aparece na leitura.
- Um site desenhado que lembra o usuário e a senha, do jeito antigo e do novo: os campos da página nascem vazios, o clique no botão de entrar é aprendido como oferta e, aceito, repetido para pessoa e para IA, uma vez por queda. Quando o site não aceita o que lembrava, a entrada para.
- Passos guardados para uma tela que o site não mostra mais, com um campo só por vez: a tentativa não digita nada, o clique de quem entra toma o lugar deles, e as aberturas seguintes entram sozinhas. Quando o site esquece o que lembrava, quem entra digitando ensina os campos sem nome, pelo lugar na tela.
- Os passos gravados não têm nada do que foi digitado. Uma IA que entra lendo a página, por comandos, ensina os mesmos passos que uma pessoa.
- Um site que derruba o login quando a página recarrega: pelo menu nada cai, um endereço digitado faz a One Door entrar de novo para a IA, que na primeira leitura já recebe a página inteira, e para a pessoa só aparece o aviso.
- Um sistema de duas partes, com as páginas antigas em outro endereço e dentro de um quadro: quando o site pede login no meio do uso e, depois da senha, volta à página que a IA tinha pedido, a entrada é reconhecida, mesmo com um campo de senha nessa página, e o sistema fica conectado. Se o site volta a uma página que ninguém pediu, fica a dúvida. Uma senha recusada continua recusada. O log diz o motivo, sem nada do site.
- A barra de carregamento que anda segura a leitura da tela e o teste do **Já entrei**. A que faz parte da página não segura. A página de passagem de uma sessão que acabou dá lugar à de login, e a senha guardada entra.
- O envio recusado com código e o recusado na pergunta que o navegador faz antes viram aviso. A recusa em JSON, a consulta e o pedido a outro site, não.
- Um botão que só tem ícone aparece na leitura sem nome e pode ser clicado.
- Um PDF visto na tela, o mesmo PDF impresso, uma planilha e um download interrompido não deixam nada em lugar nenhum da pasta de dados depois de fechar, e o login continua. O mesmo vale para o usuário digitado, o texto escrito em um formulário e um endereço visitado. A busca é pelo conteúdo, e não pelo nome do arquivo. No Windows, os endereços também saem da lista que a barra de tarefas mostra.

## journey

O percurso de uma pessoa pela página. Um Chromium sem janela abre a página da One Door, e a One Door abre os sites de mentira. Garante:

- **No computador:** cadastrar com erro e depois certo, abrir, digitar com acento, **Já entrei** com as duas telas, mouse, rolagem, aviso do site, copiar, colar e recortar, esperar a vez, sair da fila, trocar, o botão de voltar do navegador, configurar, esquecer o login e excluir.
- **No celular:** a página cabe na largura, um toque clica, um dedo rola só a página do site, segurar e arrastar é o arrasto do mouse, dois dedos aproximam só a imagem, o teclado manda texto com acento, apagar e Enter, e virar o aparelho mantém o toque no lugar certo. Com o teclado aberto, tocar em um botão não o fecha nem tira os outros do lugar, e ele sai da frente durante uma espera.
- **Duas pessoas:** o cadastro aparece para as duas sem recarregar, o que uma digita chega ao site da outra, fechar com outra tela vendo pede confirmação, quem não fechou recebe o motivo, recarregar com a tela aberta volta para a tela, e a página se recupera quando a One Door reinicia.
- **Configurações, anotações e arquivos, no computador:** ver a pasta dos dados, salvar sem ninguém para receber, com erro e depois certo, enviar o teste e ver o resultado na janela, trocar o servidor sem a senha e ver a recusa, anotar e remover uma anotação, baixar o que o site baixou, enviar o arquivo que o site pediu e desistir de enviar. Quando uma IA encontra o login caído, quem está na página fica sabendo, o sistema aparece como **Precisa de login** e o e-mail chega ao servidor de mentira.
- **O que apareceria em outra janela, pela página:** colar duas linhas em uma mensagem, colar um texto maior que o limite e ver o aviso, o botão de copiar do site, baixar o PDF que o site imprimiu, o Ctrl+P que imprime o site e não a página da One Door, logo depois de fechar uma janela, os avisos de aplicativo e de campo obrigatório. No celular, um toque abre a lista e outro escolhe, a data entra pelo teclado do aparelho, e duas linhas coladas por esse teclado são uma mensagem só.
- **Um clique a caminho quando a imagem se move,** com o mouse e com o dedo: uma faixa some e outra surge no instante do clique, e ele cai no ponto do site em que a pessoa mirou. Um clique dado depois usa a posição nova.
- **Entrar sozinha, pela página:** a oferta depois do **Já entrei**, o formulário com os nomes do site, o login caído que se resolve sozinho, a senha recusada, a troca da senha guardada ali mesmo, **Configurar** com cada situação, e um site que pede login a cada abertura, com alguém que digita antes de a One Door terminar de ler a tela.
- **Por que ela parou de entrar sozinha, pela página:** a marca **Não entra sozinha** depois de uma dúvida, a explicação e os botões em **Configurar**, a frase da abertura seguinte, a oferta de guardar a senha de agora quando alguém digitou uma pela tela, e a volta com **Tentar na próxima abertura**.
- **Um site que lembra o login, pela página:** a oferta **Entrar sozinha** sem formulário, a frase de quando a One Door entra pelo botão do site, **Configurar** sem senha para trocar, a recusa, **Parar de entrar sozinha**, e o aviso de que alguém entrou sem que se visse como.
- **Saídas para a internet, pela página:** sem nenhuma, não há o que escolher. Depois, cadastrar com erro e certo, escolher para um sistema, abrir por ela, mudar o nome, a recusa de excluir a que está em uso, o teste que falha, o sistema que não abre, com o motivo, e voltar ao caminho da máquina.
- **Fechar, excluir e cair, pela página:** a pergunta antes de fechar com o login pela metade, com as três respostas, os dois cliques para excluir um arquivo e todos, a confirmação no fim, o login que cai com a senha guardada oferecida, e o aviso do envio recusado.
- **No celular,** os três botões do cabeçalho viram ícones com nome para leitor de tela, e os campos das **Configurações** cabem na largura.
- **No topo da página,** o nome fica no meio da altura do ícone, no computador e no celular.
- Nos percursos do computador e do celular, a página não mostra `null`, `undefined`, `NaN` nem `[object` (`tidy`) e não tem erro de JavaScript.

## start

O caminho de quem acabou de instalar, pelo comando e com o navegador de verdade, até remover. Garante:

- Ligada fora do terminal, a One Door responde ao comando, abre um site e, ao desligar, não deixa navegador, arquivo temporário nem canal. O cadastro fica. Ligar duas vezes não muda nada.
- Ligada no terminal, ela só atende nesta máquina, avisa quando a porta está ocupada e termina com Ctrl+C.
- Ao ligar, ela diz onde estão os dados.
- `uninstall` desliga a One Door e tira o navegador e o nome curto. O que está em uma pasta do administrador fica, com o comando para tirá-lo. Os dados também ficam. Com `--data` eles saem, o que não é da One Door continua na pasta, e o comando lembra que os sites não ficam sabendo.
- Com uma pessoa no terminal, `uninstall` pergunta antes de apagar os dados, e só um sim apaga. O navegador que outro programa usa fica.
- No Linux, um navegador sem autorização para abrir não deixa registro da queda na conta.
- O guia para a IA vem com o programa, e os arquivos que ele cita abrem de qualquer pasta.

Os testes de `uninstall` usam um navegador de mentira e uma pasta global do npm só deles. O navegador e o comando `onedoor` da sua máquina ficam como estão. A remoção de verdade é o último passo do grupo rápido no GitHub.

## cage

O teto de memória, com o controle de grupos que o systemd entrega ao serviço. Roda em uma unidade temporária, com as opções do [guia do servidor](../docs/server.md) que criam o teto. Garante:

- Cada abertura roda em um grupo próprio, com os limites certos de memória e de processos. O Chromium fica dentro do grupo.
- Ao fechar, o grupo some, nada fica rodando e o pico de memória vai para o histórico.
- Uma página que consome memória sem parar é encerrada sozinha, com o resultado `memory`. O serviço continua de pé e abre outro sistema em seguida.
- Um serviço que para leva o navegador junto. O início seguinte limpa o que sobrou e registra `restart`.
- Uma abertura que não consegue entrar no grupo não começa: o processo é encerrado e o grupo some.

## Ao escrever um teste

- Use só dados inventados e os sites de `sites.js`. Teste com conta real exige um pedido específico e não entra nesta pasta.
- Em `browser` e `journey`, comece cada teste com `sites.reset()`: os relatos dos sites são compartilhados pelo arquivo inteiro.
- Espere por uma condição (`until`, `server.opening`) em vez de dormir um tempo fixo.
- Um teste antigo que passa a falhar protege uma regra: desfaça a mudança antes de mexer no teste. As outras regras estão no [guia de manutenção](../AGENTS.md).
