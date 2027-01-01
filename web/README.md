# Página da One Door

A página é feita de quatro arquivos, sem etapa de montagem e sem biblioteca de fora. O [servidor](../server/main.md) lê os quatro ao iniciar e só entrega esses caminhos. Uma mudança em qualquer um só aparece depois de desligar e ligar a One Door.

[Guia do projeto](../README.md) · [Servidor](../server/README.md) · [Testes](../tests/README.md)

| Arquivo | Papel |
| --- | --- |
| `index.html` | A estrutura fixa: cabeçalho, lista de sistemas, a tela do sistema aberto e a janela de diálogo |
| `style.css` | A aparência, no computador e no celular |
| `app.js` | Todo o comportamento. Manual em [app.md](./app.md) |
| `icon.svg` | O ícone da One Door, uma porta entreaberta. Aparece na aba do navegador e ao lado do nome |

A página existe só em português. Nomes de variáveis e comentários seguem a regra do repositório: código em inglês, comentários em português.

## Partes da página

- **Início.** A lista dos sistemas cadastrados, o quadro do sistema aberto agora e da fila, e os botões **Adicionar sistema**, **Histórico**, **Configurações** e **Como usar**. No celular, os três últimos viram ícones.
- **Tela do sistema.** Ocupa a página inteira quando alguém clica em **Abrir** ou **Ver tela**. Tem a barra de cima (voltar, nome e endereço, navegação, **Arquivos** quando há arquivo, **Teclado** no celular, **Já entrei**, **Fechar**), as abas quando o site abre mais de uma, a faixa de avisos e a imagem do sistema.
- **Janela.** Um único `dialog` serve ao cadastro, à configuração de um sistema, ao usuário e senha dele, às **Configurações**, aos **Arquivos**, ao histórico, à ajuda e às perguntas de fila e de fechamento.

## As palavras da página

| Palavra | O que quer dizer |
| --- | --- |
| Sistema | Um cadastro: nome, endereço e tipos. O mesmo site pode ter vários cadastros, cada um com o próprio login |
| Tipos | Rótulos livres do cadastro. Dizem quais [automações](../automations/README.md) valem para o sistema. Sem tipo, ele é genérico |
| Abrir | Pede a abertura do sistema e entra na tela dele |
| Ver tela | Entra na tela do sistema que já está aberto |
| Fechar | Encerra o sistema para todos. O login continua guardado |
| Configurar | Altera o cadastro de um sistema, guarda as anotações dele, cuida do usuário e da senha guardados, esquece o login ou exclui o sistema |
| Anotações | O que vale lembrar sobre um sistema. Pessoas e IAs leem e escrevem as mesmas. As IAs recebem as anotações cada vez que abrem o sistema |
| Configurações | Da One Door inteira: quem recebe os avisos por e-mail, o endereço desta página, o servidor de envio e as saídas para a internet |
| Saída para a internet | Por onde um sistema chega ao site. O normal é o caminho da máquina da One Door. As outras são proxies que alguém cadastrou, como o de uma VPN |
| Testar | Pergunta a uma saída se ela responde e, se algum sistema a usa, se chega ao site dele |
| Enviar teste | Salva as **Configurações** e manda uma mensagem de teste a quem recebe os avisos |
| Arquivos | O que o site baixou nesta abertura, para baixar daqui, e o envio de um arquivo que o site pediu |
| Enviar ao site, Não enviar | As duas respostas quando o site pede um arquivo |
| Já entrei | A pessoa avisa que fez o login. A One Door fecha, abre de novo e pergunta se continua dentro |
| Estou dentro, Pediu login | As duas respostas ao teste do **Já entrei** |
| Este site pede login toda vez | Marca o sistema como um que não guarda o login entre aberturas |
| Testar de novo | Desfaz essa marca: o teste volta a rodar no próximo **Já entrei** |
| Entrar sozinha | Com usuário e senha guardados, a One Door entra quando o site pede login. Em um site que já lembra os dois, o botão com esse nome aceita que ela clique no botão de entrar dele |
| Parar de entrar sozinha | Nesse mesmo tipo de site, desfaz o aceite. Não há senha guardada para apagar |
| Tentar entrar sozinha | Nesse mesmo tipo de site, mais uma tentativa agora |
| Guardar usuário e senha | Abre o formulário com os campos do site. Só aparece depois que a One Door viu um login |
| Trocar a senha | O mesmo formulário, com algo já guardado. Campo em branco mantém o que estava |
| Apagar a senha | Apaga o usuário e a senha guardados. O sistema continua conectado, se estava |
| Usar a senha guardada | Mais uma tentativa agora, mesmo depois de uma recusa |
| Tentar na próxima abertura | Solta a entrada automática que parou depois de uma falha |
| Agora não | Dispensa a oferta de guardar, só nesta abertura |
| Esquecer login | Apaga o login guardado: o perfil do navegador daquele sistema, as telas aprendidas e o usuário e a senha. O cadastro fica |
| Excluir sistema | Apaga o cadastro e o login guardado. O histórico fica |
| Esperar a vez, Trocar agora | As duas saídas quando outro sistema está aberto |
| Sair da fila | Desiste de esperar |
| Mais tempo | Zera o prazo sem uso, quando a contagem para fechar aparece |
| Teclado | No celular, abre e esconde o teclado |

| Estado na lista | Quando aparece |
| --- | --- |
| Novo, sem login | O sistema nunca teve um **Já entrei** confirmado |
| Conectado | Da última vez, a tela era a de dentro |
| Precisa de login | Da última vez, a tela pedia login |
| Pede login toda vez | O sistema tem essa marca |
| Entra sozinha | O sistema tem essa marca e a One Door entra nele sem ajuda, com a senha guardada ou pelo botão do site: ela entra a cada abertura |
| Aberto agora | É o sistema aberto neste momento |

Embaixo do nome ficam os tipos e as outras marcas do sistema, como **Sai por VPN**, com o nome da saída escolhida. **Entra sozinha** aparece no sistema em que a One Door entra sem ajuda. **Não entra sozinha** e **Senha recusada** aparecem quando ela parou de tentar, e **Configurar** diz por quê.

## Estilo

- `[hidden]` vale sempre (`display: none !important`). Sem isso, um elemento com `display: flex` continuaria aparecendo mesmo marcado como escondido.
- A tela do sistema é fixa e ocupa a altura visível, guardada na variável `--tall`. No celular essa altura encolhe quando o teclado abre, e o `app.js` atualiza a variável.
- A área da imagem tem `touch-action: none`: os gestos de toque são tratados pela página, e o navegador do celular não rola nem aproxima por conta própria.
- O campo `#typing` é invisível, com 1 ponto de lado, e recebe tudo o que é digitado. A letra dele tem 16 pontos: com letra menor, o navegador do iPhone aproxima a página ao focar um campo.
- Abaixo de 720 pontos de largura, cada linha da lista vira uma coluna só, o nome no cabeçalho diminui e os botões ficam mais estreitos.
- No histórico, só a coluna do sistema (classe `name`) pode quebrar no meio da palavra, porque só o nome pode ser longo. As outras colunas quebram entre palavras.
- As cores saem de duas variáveis, `--brand` e `--tint`, e o ícone repete a primeira em um tom mais escuro.
- Os três botões do cabeçalho mostram o nome no computador. Abaixo de 720 pontos o nome some e aparece o desenho, com o nome em `aria-label` e em `title`.
- Uma janela tem um botão principal só, o de cor cheia. Em **Arquivos**, é **Enviar ao site** quando o site pede um arquivo e **Fechar** quando não pede.
- Os campos das janelas, incluindo a lista de saídas, usam letra de 16 pontos, pelo mesmo motivo do campo `#typing`.
- Quem pede menos movimento no sistema operacional não vê animações.
