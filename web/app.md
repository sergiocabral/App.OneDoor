# app.js: o comportamento da página

`app.js` desenha a lista de sistemas, o cadastro e a tela compartilhada. Ele não guarda nada: a situação vem pronta do [servidor](../server/main.md) e a página só a mostra. As ações vão por `POST` na API. A imagem, o teclado e o mouse vão pelo WebSocket.

## Conversa com o servidor

A página abre um WebSocket em `/ws` e reconecta sozinha 1,5 s depois de cair. Enquanto está sem conexão, mostra "Sem conexão com a One Door. Tentando de novo…".

| Mensagem recebida | O que a página faz |
| --- | --- |
| `state` | Guarda a situação e redesenha tudo |
| Quadro binário | Desenha no `canvas` |
| `cursor` | Troca o cursor do mouse sobre a imagem |
| `notice` | Mostra um aviso passageiro sobre a imagem: o site não abriu, travou, pediu um arquivo, começou a baixar um arquivo, mandou imprimir, tentou abrir um aplicativo do aparelho, recusou um campo ou um envio, ou disse algo enquanto a One Door entrava sozinha, ou o download terminou, falhou ou passou do limite |
| `clip` | Põe na área de transferência daqui o texto copiado no site |
| `ended` | Uma abertura terminou. Quem estava nela, ou esperando por ela, vê o motivo e, se havia arquivos, a confirmação de que foram apagados |

O que a página manda está descrito em [main.md](../server/main.md) e, para teclado e mouse, em [driver.md](../server/driver.md).

Tudo o que a página desenha passa por duas funções. `h` cria um elemento com atributos e filhos. `fill` troca o conteúdo de um elemento. As duas ignoram `null` e `false`. Sem isso, um `null` na lista de filhos apareceria escrito na página.

## Como a página decide abrir a tela

A resposta de **Abrir** e a situação nova chegam por caminhos diferentes, em qualquer ordem. Por isso a página guarda em `wanted` o número da abertura que pediu:

1. A resposta chega com o número. Se a abertura já terminou (o aviso `ended` chegou antes), a página mostra o motivo.
2. Se a situação já mostra essa abertura como a atual, a página entra na tela. É também o caso de quem pede um sistema que já está aberto.
3. Senão, a página espera. Quando uma situação trouxer essa abertura como a atual, ela entra. Enquanto isso, o quadro do início mostra "Você está na fila".

Com outro sistema aberto, a API recusa com `busy` e a página pergunta: **Cancelar**, **Trocar agora** ou **Esperar a vez**. Se quem está usando é uma IA, o texto avisa que trocar interrompe o trabalho dela.

Quem está na fila manda `seen` a cada 8 s. Se a página perde a conexão (celular bloqueado, por exemplo) e o pedido sai da fila, ela avisa na volta: "Seu pedido saiu da fila porque esta página ficou sem conexão."

Entrar na tela põe `#tela` no endereço. Assim o botão de voltar do navegador sai da tela sem fechar o sistema, e recarregar a página com a tela aberta volta para ela.

## Início e janelas

A lista, o quadro do sistema aberto e a fila são refeitos a cada situação recebida. A página não guarda cadastro nenhum.

Um único `dialog` mostra o cadastro, a configuração de um sistema, o usuário e a senha dele, as **Configurações**, os **Arquivos**, a ajuda, o histórico e as perguntas. O cadastro manda `POST` para `/api/systems`, e uma recusa vira o texto da tabela `ERRORS`. Código que não está na tabela mostra "Não deu certo. Tente de novo.". Os tipos já usados em outros sistemas aparecem como sugestões de um clique. O histórico pede as 60 últimas aberturas.

Uma janela que mostra algo que muda sozinho, como **Arquivos**, deixa em `redraw` a função que a refaz. A cada situação recebida a página chama essa função, e ao fechar a janela ela é esquecida.

No celular, abrir uma janela não põe o foco em um campo: o teclado cobriria a janela antes de a pessoa ler. A exceção é **Adicionar sistema**, que começa pelo nome.

### Anotações

A janela **Configurar** de um sistema tem a área **Anotações**. A lista vem de `/api/systems/<id>/notes`, e cada anotação mostra o texto, quem escreveu (uma pessoa ou uma IA) e a data. **Anotar** acrescenta e **Remover** apaga, sem esperar o **Salvar** do cadastro. Um problema com a anotação aparece junto dela, e não lá em cima, perto do **Salvar**.

### Entrar sozinha

Cada sistema da situação traz em `login` se dá para guardar (`can`), por que não (`why`), se há algo guardado (`saved`), se a entrada automática parou (`paused`) e, quando entrar é só clicar no botão de um site que lembra o usuário e a senha, `click`. A página nunca recebe o usuário nem a senha.

| Onde | O que mostra |
| --- | --- |
| Lista | A marca **Entra sozinha** no sistema em que a One Door entra sem ajuda. **Não entra sozinha** quando a última entrada falhou ou ficou em dúvida, e **Senha recusada** quando o site não aceitou a senha guardada |
| **Configurar**, área **Entrar sozinha** (`aloneZone`) | O que houve e o que fazer, em uma frase por motivo da pausa (`PAUSED`), e os botões que servem a ela: **Guardar usuário e senha**, **Trocar a senha**, **Apagar a senha**, **Tentar na próxima abertura**. Sem nada gravado, explica como a One Door aprende |
| Faixa, depois de um login confirmado | A oferta de guardar, com **Agora não**. Ou o que a One Door aprendeu sozinha (`learned_alone`), ou que não viu como a pessoa entrou (`not_learned`) |
| Faixa, com o login caído | Por que a senha guardada não resolveu, com **Trocar a senha guardada** e, se ainda não houve tentativa, **Usar a senha guardada** |

Com `click`, não há usuário nem senha guardados aqui, e os textos e os botões mudam:

| Onde | Com `click` |
| --- | --- |
| Faixa, depois de um login confirmado | A oferta é **Entrar sozinha**, sem formulário: aceitar manda `{ values: {} }` (`armAlone`) e, se o site está pedindo login, já faz a tentativa |
| **Configurar** | **Entrar sozinha**, enquanto a oferta não foi aceita. Depois, **Parar de entrar sozinha** no lugar de **Apagar a senha**, e nenhum **Trocar a senha**. As frases da pausa são as de `PAUSED_CLICK` |
| Faixa, com o login caído | As frases de `SIGNIN_CLICK`, e **Tentar entrar sozinha** no lugar de **Usar a senha guardada** |
| Lista | Depois de uma recusa, **Não entra sozinha**: não há senha guardada aqui para chamar de recusada |
| Tela, durante a tentativa | "A One Door está entrando pelo botão do site, que lembra o usuário e a senha." |

O formulário (`loginForm`) lê `/api/systems/<id>/login` e mostra os campos com os nomes que o site usa. Com algo já guardado, um campo em branco mantém o valor, e o texto dentro do campo diz isso. Quando a tela do site mudou ou a senha não abre mais, não há o que manter, e o texto não aparece. Se o site está pedindo login naquele momento, guardar já faz a tentativa. **Agora não** vale só para aquela abertura e só nesta página (`declined`). A oferta volta no próximo login.

### Configurações

**Configurações** lê `/api/settings` e mostra quem recebe os avisos, o endereço desta página e o servidor de envio. As saídas para a internet têm a própria seção, logo abaixo. O endereço já vem preenchido com o da própria página, se nunca foi salvo.

- A senha nunca vem do servidor. O campo aparece vazio, com o texto "Guardada. Deixe em branco para manter." quando há uma. Ela só viaja quando a pessoa digita outra.
- Quem troca o servidor ou o usuário digita a senha de novo. Sem ela, o servidor recusa com `password_required`, a janela mostra o motivo e nada muda.
- Quem recebe os avisos é opcional. Em branco, as configurações são salvas do mesmo jeito e nenhum aviso sai. Só o **Enviar teste** precisa de um endereço, e a janela diz isso.
- Uma linha diz se há por onde o e-mail sair: pelo servidor informado ou por lugar nenhum.
- **Seus dados** mostra a pasta de dados, que vem de `/api/version`. É só leitura.
- **Enviar teste** salva antes de enviar, para o teste valer para o que está na tela. O resultado aparece na própria janela: para quem foi, ou por que não saiu.
- O motivo de um envio que falha vem em `reason`, e a tabela `MAIL` o traduz. A resposta do servidor de envio só aparece quando o motivo sozinho não basta (`other` e `envelope`).

### Saídas para a internet

| Onde | O que mostra |
| --- | --- |
| **Configurações** (`exitsZone`) | As saídas cadastradas, com quem usa cada uma e os botões **Testar**, **Alterar** e **Excluir**, e os dois campos para mais uma |
| Cadastro de um sistema (`systemForm`) | A lista **Saída para a internet**, só quando existe alguma. Sem isso, seria uma pergunta com uma resposta só |
| Lista | A marca **Sai por**, com o nome da saída |

- Os botões das saídas valem na hora, como os das anotações, e o resultado aparece junto deles. **Adicionar saída** e **Salvar saída** já perguntam se ela responde: um endereço errado fica salvo, com o motivo à vista.
- O **Salvar** da janela guarda também uma saída digitada e ainda não adicionada (`keep`). Sem isso, ela se perderia em silêncio.
- Uma saída em uso não é excluída. O servidor diz quem a usa, e a página repete os nomes.
- Quando a saída não serve, o texto sai da tabela `EXIT`, com o nome dela. Se o sistema não abriu por isso, o motivo está no aviso do fim (`ENDED`).
- Com uma saída escolhida, dois avisos falam dela: o de um código `ERR_PROXY_…`, `ERR_TUNNEL_…` ou `ERR_SOCKS_…` ao carregar e o do site que recusou um pedido.

### Arquivos

O botão **Arquivos** só aparece na tela do sistema quando há o que fazer: o site baixou um arquivo nesta abertura ou está pedindo um. Com um pedido esperando, o botão fica na cor cheia.

- **O que o site baixou.** A lista vem da situação (`opening.downloads`), do mais novo para o mais antigo. Um download pronto tem o botão **Baixar**, um link para `/api/openings/<id>/downloads/<n>`. Os outros mostram o estado: baixando, falhou ou passou do limite.
- **Excluir.** Todo arquivo tem o botão, também o que ainda está baixando. Com dois ou mais, há o **Excluir todos**. O pedido vai para `/api/openings/<id>/downloads/<n>/delete`, e o arquivo só sai da lista quando sai do disco. A lista só é refeita quando muda (`listKey`): refazer a cada situação desarmaria o segundo clique.
- **O que o site pediu.** Com `opening.asked`, a janela mostra o campo de escolha e os botões **Enviar ao site** e **Não enviar**. Cada arquivo escolhido vai em um `POST` para `/api/openings/<id>/files`, com o próprio arquivo como corpo. Depois, um `act` com `upload` entrega todos ao site. **Não enviar** manda `upload` com `cancel`, e o site para de esperar.
- A janela se refaz a cada situação, mas a parte do envio só é refeita quando o pedido aparece ou some. Refazer sempre apagaria o arquivo que a pessoa acabou de escolher.
- Um proxy no caminho pode recusar o arquivo antes de ele chegar à One Door, com o status 413 e sem JSON. A página mostra o mesmo texto de arquivo grande demais.
- A janela fecha sozinha se o sistema fechar.

## A tela

A imagem é um `canvas` do tamanho do quadro recebido (1366 x 768). `fit` a encaixa no espaço livre, com aumento de até 1,5 vez, e centraliza. No celular ela fica encostada no topo.

Enquanto a tela está aberta, o resto da página fica escondido também para o teclado e para os leitores de tela (`behind`).

### O véu

Um véu cobre a imagem quando ela não vale. A primeira condição verdadeira decide o conteúdo:

| Condição | O que aparece |
| --- | --- |
| O site abriu um aviso (`alert`, `confirm`, `prompt`) | O aviso, com **OK** e **Cancelar** |
| Estado `starting` | "Abrindo" e o nome do sistema |
| Estado `testing` | "Testando o login". O texto diz que a One Door espera o site terminar de carregar antes de fechar |
| Estado `signing` | "Entrando em" e o nome do sistema |
| Estado `closing` | "Fechando…" |
| Nenhum quadro recebido ainda | "Carregando a tela…" |

`gotFrame` diz se já chegou um quadro do navegador atual. Ele volta a falso quando a página entra na tela, quando a abertura muda e quando o estado passa para `starting` ou `testing`. Nos dois últimos casos há um navegador novo, e a imagem antiga não vale mais. A volta acontece só na passagem de estado: um quadro do navegador novo que chegue ainda durante o teste continua valendo quando o estado volta a `open`.

Se a tela está aberta, o sistema está em `open` e nenhum quadro chegou, a página pede de novo a cada 2 s (`watch`). O servidor responde com o último quadro ou com uma foto da tela.

### A faixa de avisos

A faixa fica acima da imagem e só aparece com o sistema em `open`. Também aqui vale a primeira condição:

| Condição | Faixa |
| --- | --- |
| O prazo sem uso está acabando | "Vai fechar em N s por falta de uso", com **Mais tempo** |
| Aviso `confirm` | "Fechei e abri de novo. Você continua dentro do sistema?", com **Estou dentro**, **Pediu login** e **Este site pede login toda vez** |
| Aviso `asked_again` | "O site pediu login de novo depois de reabrir", com **Entrar e testar de novo**, **Este site pede login toda vez** e **Na verdade estou dentro** |
| Aviso `load_failed` | "O site não abriu", com o motivo e a sugestão de conferir o endereço |
| Aviso `login_lost` ou `login_maybe` | O site pediu login. Com senha guardada, por que ela não resolveu (`SIGNIN`) e os botões para trocá-la ou tentar com ela |
| `learned` na situação, sem **Agora não** nesta abertura | A oferta de guardar o usuário e a senha |
| Outro aviso da tabela `NOTES` | O texto do aviso |

Os avisos e os textos estão nas tabelas `NOTES`, `SIGNIN`, `PAUSED`, `CANNOT`, `NOTICES`, `ENDED`, `RESULTS`, `EXIT` e `ERRORS`, no começo do arquivo. Os códigos vêm da [fila](../server/queue.md).

O botão **Já entrei** aparece junto com a primeira leitura da tela. Fica escondido enquanto não há veredito, quando a One Door já sabe que a pessoa está dentro e durante a pergunta do teste.

### Quando o sistema fecha

O motivo de um fim vai para `pendingEnd`. Quem está na tela vê o aviso ao sair dela. Se outro sistema entrou no lugar, a tela continua e o aviso aparece sobre a imagem. Quem mandou fechar não recebe aviso do próprio fechamento, a não ser que houvesse arquivos: aí a página confirma que eles foram apagados. O número vem em `files`, e com 0 ela não fala de arquivos.

Quando uma IA encontra o login caído e a abertura dela termina, o fim é `login_required`. Quem estava vendo lê que o sistema pediu login e que é preciso abrir, entrar de novo e clicar em **Já entrei**. No histórico, essa abertura aparece como "Pediu login", e o sistema fica na lista como **Precisa de login**.

Antes de fechar, a página pergunta em três casos:

| Caso | Pergunta |
| --- | --- |
| Uma IA está usando o sistema | **Cancelar** ou **Fechar para todos** |
| Outras telas estão vendo. Para contar as outras, a página desconta a si mesma com o campo `you` da situação | A mesma |
| Alguém começou a entrar e o login não foi confirmado | **Continuar aqui**, **Fechar assim mesmo** ou **Já entrei** |

No terceiro caso quem decide é o servidor, que olha a tela: a página manda o pedido com `ask` e recebe a recusa `login_pending`. **Já entrei** ali vale o mesmo que o botão da tela. Se o teste de fechar e abrir já foi feito (`note` é `confirm`), vale como **Estou dentro**. Enquanto o sistema ainda está abrindo, a página fecha sem perguntar.

O teste do **Já entrei** pode levar mais de um minuto em um site que carrega devagar, e um proxy no caminho pode desistir antes. `confirmLogin` não trata isso como falha enquanto a situação mostra `testing`: o resultado chega pela situação.

## Mouse

| Ação | O que vai para o servidor |
| --- | --- |
| Mover | `m`, no máximo um a cada 33 ms, sempre com a posição mais nova |
| Apertar e soltar | `d` e `u`, com o botão |
| Roda do mouse | `w`, com a soma do que rolou em 33 ms |
| Botão direito | Vai como botão 2. O menu do navegador daqui não abre |

As posições são convertidas para os pontos da tela do sistema, qualquer que seja o tamanho em que a imagem aparece.

**Quando a imagem se move, vale onde a pessoa mirou.** Uma faixa que surge ou some, a barra de abas ou uma segunda linha de botões empurram a imagem. `fit` percebe e guarda a posição de antes em `pushed`. Por 0,3 s (`AIM`), um clique ou um toque é convertido por ela, porque quem apertou já vinha com a mão a caminho. Sem isso, o clique cairia em outro botão do site.

**Um clique não vira arrasto.** O mouse solta no mesmo ponto em que apertou, se não andou mais de 3 pontos. Um movimento que ainda esperava a vez é descartado quando o botão desce ou sobe (`dropMove`): se chegasse com o botão apertado, o site veria um arrasto e perderia o clique.

## Toque

| Gesto | Efeito |
| --- | --- |
| Um toque | Clique no ponto tocado |
| Um dedo arrastando | Rola a página do site. Ao soltar, a rolagem continua um pouco e vai parando |
| Segurar por 450 ms e arrastar | Arrasto do mouse, para selecionar texto ou mover algo. O aparelho vibra ao começar, quando oferece vibração |
| Dois dedos | Aproxima e afasta só a imagem daqui, de 1 a 5 vezes. Nada vai para o site |

Um toque vira rolagem quando o dedo anda mais de 10 pontos antes dos 450 ms. Com a imagem aproximada, o toque continua caindo no ponto certo, porque a conta usa a posição real da imagem.

## Teclado

Um campo invisível (`#typing`) recebe o que a pessoa digita e a página manda o texto pronto, em mensagens `x`. É assim que acentos, o corretor e o teclado do celular funcionam: quem compõe a letra é o aparelho de quem digita.

- O campo guarda sempre um caractere de marcação. Se ele some, a pessoa apagou para trás no teclado do celular, e a página manda um `Backspace`.
- Durante uma composição (acento, teclado que sugere palavras), a página compara o que já mandou com o que há no campo e manda só a diferença: quantos caracteres apagar e o texto novo.
- Uma quebra de linha no texto digitado vira a tecla `Enter`.
- Teclas com nome (`Enter`, setas, `Tab`, `F5`) vão como `k`, ao apertar e ao soltar. No Mac, a tecla Command vai como `Control`. `F11`, `F12` e as teclas de trava, como `CapsLock`, ficam com o aparelho de quem digita.
- Atalhos com Ctrl ou Command e uma letra vão como tecla. Letra sozinha e símbolo feito com AltGr vão como texto.
- **Copiar e recortar** são teclas como as outras. O navegador de lá copia, e o texto volta em `clip` para a área de transferência daqui. Um botão **Copiar** do site faz o mesmo caminho.
- **Colar**: o texto daqui segue inteiro em uma mensagem `p`, com as quebras de linha que tem. Como texto digitado, cada linha terminaria em `Enter`, e um site de mensagens enviaria uma mensagem por linha. O limite é de 60.000 letras. Acima disso só o começo é colado, e a página avisa. O teclado do celular cola escrevendo no campo, sem avisar: um texto que chega de uma vez com uma quebra de linha no meio também vai em `p`.
- Quando a página perde o foco, manda `release`, e nenhuma tecla fica presa do outro lado.

No computador, o foco volta para o campo depois de qualquer clique nos botões da tela e quando uma janela, como **Arquivos**, fecha sobre ela. No celular, o teclado só abre e fecha pelo botão **Teclado**: tocar em outro botão com o teclado aberto o deixa aberto, e ele só sai quando uma espera cobre a tela. Se fechasse no toque, o texto do botão mudaria, os vizinhos podiam trocar de linha debaixo do dedo, e o toque cairia fora.

## Relógios

| Intervalo | O que faz |
| --- | --- |
| 500 ms | Atualiza a contagem de fechamento |
| 2 s | Pede a imagem de novo, se a tela está aberta sem nenhum quadro |
| 8 s | Diz ao servidor que continua esperando na fila |
| 30 s | Redesenha a lista, para os textos "há 5 min" andarem |

## Regras que não são óbvias

- **Ações que apagam pedem um segundo clique.** **Esquecer login**, **Excluir sistema**, **Apagar a senha** e os botões de excluir arquivos e saídas trocam o texto para "Confirmar" e voltam ao normal em 5 s. Os dois primeiros ficam desligados com o sistema aberto ou na fila.
- **O formulário da senha não vem preenchido pelo aparelho.** O campo da senha diz que ela é nova (`autocomplete="new-password"`), e os outros pedem para não ser preenchidos. Sem isso, o navegador daqui poderia pôr ali a senha desta página.
- **O véu e a faixa só são refeitos quando mudam.** Cada um tem uma chave (`veilKey`, `stripKey`). Refazer a cada situação recriaria o campo de resposta a um aviso do site, apagando o que a pessoa já digitou, e tiraria o foco dos botões.
- **Só o quadro mais novo é desenhado.** Se chega um quadro enquanto outro é desenhado, ele espera, e um mais novo toma o lugar dele.
- **Os horários do histórico são os do aparelho** de quem olha, e não os da máquina da One Door.
- **"há 5 min" usa o relógio do servidor.** A página soma o tempo que passou desde a última situação, e um aparelho com a hora errada não muda o texto.
