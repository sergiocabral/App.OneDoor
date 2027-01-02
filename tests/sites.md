# sites.js: os sites de mentira

`sites.js` sobe um servidor HTTP local com vários sites pequenos, cada um imitando um jeito de entrar ou um comportamento difícil. Os grupos `browser`, `journey` e `cage` abrem esses sites com o Chromium de verdade. Nenhum dado é real, e nada sai da máquina.

`startSites()` escolhe uma porta livre em `127.0.0.1`. Um servidor só atende todos os sites, cada um em uma pasta do endereço. Dois sites têm uma parte em outra porta, que é outro endereço do mesmo site: a recusa de `/recusa/` e as páginas antigas de `/casca/`.

## Os sites

| Endereço | O que imita | Para que serve |
| --- | --- | --- |
| `/senha/` | Usuário e senha, com cookie que dura um dia | O caso comum: guardar o login, reconhecer dentro e fora, notar a queda |
| `/sessao/` | O mesmo, com cookie sem validade | O login que o Chromium perderia ao fechar e que a One Door repõe |
| `/toda-vez/` | Login que vale só enquanto a aba existe (`sessionStorage`) | O site que pede login a cada abertura |
| `/qr/` | Um QR na tela. O "celular" é o teste, que chama `scan()` ou `/qr/scan` | Login sem nada para digitar, com o mesmo endereço por dentro e por fora |
| `/codigo/` | E-mail em uma tela e código em outra. O código certo é `123456` | Login em duas telas |
| `/igual/` | Uma página que é igual por dentro e por fora | A resposta `unsure` |
| `/instavel/` | Derruba a conexão até o teste chamar `heal()` | A carga que falha e depois volta |
| `/lento/` | Mostra "Carregando…" e só monta a tela de login 2,2 s depois | A tela de "carregando" não pode ser guardada como tela de login |
| `/abas/`, `/abas/segunda` | Um link que abre outra aba e um botão que a fecha | Abas abertas e fechadas pelo site |
| `/eco/` | Um campo, dois botões, um link, um texto para copiar e uma página comprida | Teclado, mouse, rolagem, cópia e os avisos do site |
| `/arquivos/` | Um link de download e um campo de arquivo | Os avisos de download e de pedido de arquivo |
| `/operar/` | Um cadastro de aluno, descrito abaixo | Tudo o que uma IA faz por referência: ler, preencher, escolher, clicar, rolar, navegar, baixar e enviar arquivos |
| `/janelas/` | Uma secretaria com tudo o que um navegador mostra fora da página, descrita abaixo | Listas, datas, máscaras, impressão, PDF, links de aplicativo, campo obrigatório e chave de acesso |
| `/porta/`, `/clinica/`, `/passos/`, `/duplo/` | Sistemas que conferem o usuário e a senha, descritos abaixo | A entrada automática |
| `/recarrega/` | Uma página única que confere a senha e só lembra o login enquanto não é recarregada. Quem entra volta para onde estava, e ali parte da página espera 5 s por uma resposta. Tem um menu e uma página de trocar a senha | O login que cai no meio do uso, a primeira leitura depois de entrar de novo, e a página de dentro que não pode ser confundida com a de login |
| `/carrega/` | Uma barra que anda por uns 6 s, com título e botão na tela. Só grava o login quando a barra termina. Com `?enfeite`, a barra fica parada e faz parte da página | Esperar o site carregar, sem esperar para sempre |
| `/saida/` | Quando a sessão acaba, uma página de passagem por 5 s antes da tela de login | A segunda olhada na tela em dúvida |
| `/casca/` | Um sistema de duas partes, descrito abaixo: uma casca, que sempre parece a de dentro, e as páginas antigas em outro endereço do mesmo site, dentro de um quadro | O login que o site pede no meio do uso e a volta à página que tinha sido pedida |
| `/recusa/` | Botões que enviam pedidos recusados de vários jeitos, e outros que não são recusa | O aviso de que o site recusou um pedido |
| `/icones/` | Links e botões com ícones feitos de letras de uma fonte própria | A leitura sem os ícones |
| `/quem/` | Um site que pergunta ao navegador quem ele é: na página, em um programa de fundo (`Worker`), em um `service worker` e em cada pedido | A apresentação do navegador, que precisa ser a mesma em todos |
| `/desenho/` | Um site feito em Flutter: a tela inteira é uma imagem, e os campos só existem na página depois que alguém liga a descrição para leitores de tela. Um campo só ouve 200 ms depois do clique. Com `?novo`, imita as versões novas. O envio vai para o relato `desenho`, e `heard(nome)` diz o que o site ouviu de um campo. Com `account.kept`, o site lembra o usuário, a senha e a unidade de quem marcou **Lembrar meus dados**: os três campos não têm nome, o que ele lembra aparece só na imagem e só chega a um campo quando o site passa a ouvi-lo, e entrar é clicar em **Entrar**. `spot(nome)` devolve o meio de um campo ou de um botão, para o teste clicar como uma pessoa | O login e a leitura de uma tela sem campo, botão nem texto, e a entrada pelo botão de um site que já lembra o usuário e a senha |
| `/aviso/` | Uma tela de login que abre um `alert` antes de mostrar qualquer coisa | A leitura da tela que só pode acontecer depois da resposta |
| `/pesada/?mb=N` | Reserva 64 MB a cada 30 ms, até N (padrão 3.000) | O teto de memória |
| `/grande/` | Uma tabela de 4.000 linhas com link, botão e campo em cada uma | A leitura da tela não pode travar em uma página grande |

Os sites com senha aceitam qualquer usuário e senha, menos `/recarrega/`, `/desenho/`, `/casca/` e os quatro que conferem. Por dentro, `/senha/` e `/sessao/` têm um menu com **Alunos**, **Financeiro**, **Relatórios** e **Sair**, para o teste navegar entre páginas.

## O site para operar

`/operar/` junta em uma página os casos que quem opera sem ver a tela precisa resolver:

| Na página | O que testa |
| --- | --- |
| Campos **Nome do aluno** e **Observações**, a lista **Turma**, a marcação **Bolsista** e o botão **Salvar** | Preencher, escolher e clicar por referência. O que foi salvo vai para o relato `saved` |
| Campo **Matrícula**, desligado | A recusa de uma ação que não pode acontecer, sem repetir o que seria digitado |
| Campo **Busca por tecla** | O site que só reage ao teclado: conta as teclas apertadas antes do Enter (`search` e `keys`) |
| Botão **Excluir** | Abre um `confirm` do site no meio do comando. A resposta vai para o relato `confirm` |
| Botão **Carregar mais** | Cria o botão **Item tardio** 1,5 s depois: um elemento que ainda não existia na última leitura |
| Links **Ver detalhe** e **Abrir relatório** | Uma página nova na mesma aba, e outra em aba nova |
| Links **Baixar boletim** e **Baixar arquivo enorme** | Um download pequeno, com nome acentuado (`boletim de março.csv`), e um de 80 MB que chega aos poucos, para o teto de arquivos |
| Campo **Documento** e botão **Escolher comprovante** | O campo de arquivo direto e o botão que abre a escolha de um campo escondido. Nome, tamanho e começo de cada arquivo vão para os relatos `file` e `hidden` |
| Lista **Turmas antigas**, com 60 itens e rolagem própria | Rolar uma lista dentro da página |
| O quadro **Quadro de avisos** (`/operar/quadro`) | Ler e agir dentro de um `iframe`. O relato é `frame` |
| Três mil pontos de altura e o texto **Fim da página** | Rolar a página e tirar a imagem inteira |
| `window.contador`, que vale 7 | Rodar JavaScript e receber o valor |

A página relata também teclas com nome (`key`), botão direito (`menu`) e clique duplo (`double`), como a página Eco.

## O site das janelas

`/janelas/` tem os elementos em lugares fixos, porque o teste clica pelo ponto da tela, como uma pessoa. Os pontos estão nos testes de `browser` e `journey`.

| Na página | O que testa |
| --- | --- |
| As listas **Cidade**, com 62 opções, e **Turno**, com a aparência trocada pelo site | A lista que abre na página. A escolha vai para `cidade` e `enfeitada` |
| Os campos **Nascimento** (data) e **CPF**, com uma máscara que só anda com a tecla | O texto que entra tecla por tecla (`data`, `cpf`) |
| **Imprimir recibo**, **página**, **em outra janela** e **em um quadro** | Os quatro jeitos comuns de um site imprimir. Cada papel tem um link com o próprio nome (`https://recibo.test/`), que fica legível dentro do PDF. Os avisos `beforeprint` e `afterprint` vão para `aviso` |
| A figura do recibo (`/janelas/logo.svg`) | Relata em `logo` se o pedido veio com o cookie do site |
| **Abrir boleto** e **Imprimir boleto** | Um PDF em outra aba e em um quadro |
| **Chamar no aplicativo**, **em outra aba**, **por código** e **por um quadro** | Endereços que só um aplicativo do aparelho abriria |
| O campo **Nome do aluno**, obrigatório, e **Enviar ficha** | O motivo de um campo recusado. O envio vai para `ficha` |
| **Entrar com chave de acesso** | O pedido de passkey, que não pode travar a página (`chave`) |
| **Copiar código** | Copia um texto de duas linhas, com um número que sobe a cada clique |
| O campo **Mensagem**, que envia com Enter e cuida da colagem, e **Observações** | Colar mais de uma linha (`colada`, `enviada`, `texto`) |
| O botão com um número | Conta os cliques em `livre`: é como o teste sabe que a página ainda responde |

Um site só pode pedir chave de acesso em um endereço seguro. O teste o abre por `localhost`, que o Chromium trata assim.

## Os sites que conferem a senha

O usuário e a senha certos estão em `ACCOUNT`, exportado pelo arquivo. A senha tem acento, espaço, aspas e `&`, que são os caracteres que um caminho mal feito estraga. Cada site recusa o que não for igual e relata em `reports` tudo o que recebeu: é assim que o teste conta quantas vezes a senha saiu.

| Endereço | Como é a entrada |
| --- | --- |
| `/porta/` | Um formulário antigo, com os nomes dos campos em outra coluna de uma tabela. A lista **Unidade** precisa estar em **Norte**, e há uma caixa **Lembrar de mim** |
| `/clinica/` | Uma página montada por código. Os campos trocam de identificador a cada visita, o nome flutua por cima deles e o botão não é de formulário. Quem já entrou vê a tela de login por 3 s, enquanto a sessão volta. A recusa vem em um `alert`. Com `account.busy`, o site faz uma pergunta (`confirm`) no meio da entrada |
| `/passos/` | O usuário em uma tela e a senha em outra. O site lembra o usuário e, da segunda vez, só pede a senha. A sessão vale só enquanto o navegador está aberto |
| `/duplo/` | Usuário e senha e, em seguida, um código em um campo que esconde o texto. O certo é `123456` |

## O sistema de duas partes

`/casca/` imita um sistema que foi refeito por cima do antigo. A casca tem um menu com **Início**, **Alunos** e **Turmas**, o botão **Novo cadastro** e o campo **Pesquisar**. O menu troca o endereço sem carregar a página. Em **Alunos** e **Turmas**, a casca mostra a lista em um quadro, e a lista fica em outro endereço do mesmo site, na porta que `annex()` informa.

A lista tem o campo **Nome ou matrícula**, a lista **Situação**, o botão **Filtrar** e um campo que esconde o texto, de 8 por 6 pixels. Sites de verdade põem um campo assim só para o navegador não oferecer a senha guardada. É ele que faz a página de dentro parecer tela de login.

Cada parte tem a sua sessão. `forget('antigo')` vence só a da parte antiga: a casca continua igual e, quando o quadro carrega, ele avisa a casca, que leva a página inteira à tela de login, no endereço antigo. O login confere o usuário e a senha de `account`, relata o que recebeu como `casca` e devolve a página que tinha sido pedida. Com `account.astray`, ele devolve a lista de turmas, que ninguém pediu.

## O que o teste controla e confere

| Função | Uso |
| --- | --- |
| `port`, `url(path)` | A porta do servidor e o endereço completo de um site |
| `reports` | O que os sites receberam: os campos enviados nos logins e os relatos da página Eco |
| `eco(key)` | Os relatos da página Eco com aquele campo, na ordem |
| `operar(key)` | Os valores daquele campo nos relatos do site para operar, na ordem |
| `janelas(key)` | O mesmo, para o site das janelas |
| `hits` | Todos os pedidos recebidos, como `GET /senha/login` |
| `scan()` | O "celular" leu o QR |
| `heal()` | O site instável volta a responder |
| `annex()` | A porta do endereço em que ficam as páginas antigas de `/casca/` e a tela de login dele |
| `gate()` | A porta de um segundo endereço do mesmo site, que recusa tudo, até a pergunta que o navegador faz antes de enviar |
| `account` | O usuário e a senha que os sites aceitam agora (`user`, `password`), `busy`, `bare`, com que o campo da senha de `/desenho/` mostra o que se digita, `kept`, com o que `/desenho/` lembra de quem entrou (`user`, `password`, `unit`), ou `null`, e `astray`, com que `/casca/` devolve quem entrou a uma página que ninguém pediu. Mudar a senha aqui é como a pessoa trocar a senha no site |
| `forget(name)` | O site esquece quem estava dentro, como quando a sessão vence. Vale para `senha`, `sessao`, `qr`, `codigo`, `lento`, `porta`, `clinica`, `carrega`, `saida`, `casca` e `antigo`, que é a parte antiga de `/casca/` |
| `reset()` | Limpa `reports` e `hits`, volta `account` ao começo e deixa o site instável quebrado de novo |
| `close()` | Encerra o servidor |

A página Eco relata ao servidor o que acontece nela, um relato por vez: o valor do campo (`value`), teclas com nome (`key`), cliques (`click`, com a contagem), clique duplo (`double`), botão direito (`menu`), posição do mouse ao apertar e soltar (`down`, `up`), rolagem (`scrollY`) e as respostas aos avisos (`alert`, `confirm`). É assim que o teste sabe o que chegou ao site de verdade.

`BOLETIM` e `BOLETO`, exportados pelo arquivo, são o boletim que o site entrega e o PDF do site das janelas. O teste compara com eles o arquivo que saiu pela One Door.

## Os proxies de mentira

`startProxy(porta)` faz o papel do proxy de uma empresa. Leva qualquer endereço aos sites de mentira e guarda em `seen` cada um que foi pedido. O teste o informa pela variável `http_proxy`, abre um endereço que não existe em lugar nenhum e confere que a página veio por ali. Uma conexão cifrada (`CONNECT`) só é anotada: não tem destino. Com `OPTIONS *`, ele responde sem anotar: é como a One Door pergunta se uma saída para a internet está no ar.

`startSocks(porta)` faz o mesmo em SOCKS5, como o `ssh -D`: aceita quem chega sem usuário, leva qualquer endereço aos sites de mentira e guarda em `seen` o nome e a porta pedidos.

## Regras que não são óbvias

- **`forget` troca a "geração" do site.** O cookie antigo deixa de valer, sem o teste precisar mexer no navegador.
- **Os relatos da página Eco saem em fila.** Cada um espera o anterior terminar. Sem isso, dois relatos seguidos podiam chegar fora de ordem, e o teste leria um valor antigo como o último.
- **O site instável não conta tentativas.** O Chromium tenta de novo sozinho depois de uma falha, e um site que voltasse "na terceira visita" abriria antes de o teste olhar. Ele só volta com `heal()`.
- **Os relatos são do arquivo inteiro.** Um servidor só atende todos os testes do grupo. Por isso cada teste começa com `reset()`.
- **A senha dos logins aparece em `reports`.** É de propósito: o teste confere que ela chegou ao site e que não ficou nas telas nem nos passos guardados pela One Door.
