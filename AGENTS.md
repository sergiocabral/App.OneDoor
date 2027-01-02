# Manutenção da One Door

A One Door guarda o login de sites e mostra um por vez, para pessoas e IAs. Roda no computador de quem a usa ou em um servidor, com Linux, Windows ou macOS. Consulte o [guia de uso](./README.md) e registre aqui o que vale para quem muda o código.

## O que não muda sem decisão do dono

- **Ela é neutra e basta a si mesma.** Nada no repositório cita ou depende da máquina, da rede, da empresa ou dos sistemas de quem a usa. Instalar é `npm install` e `npm start`. VPN e domínio são assunto da máquina: o programa só conhece o endereço das saídas para a internet que alguém cadastrou nele.
- **Qualquer site é cadastrado pela página ou pelo comando.** O código não conhece nenhum sistema. Um tipo só ganha código quando existir um arquivo dele em [automations](./automations/README.md).
- **Um navegador por vez,** com fila e, onde o systemd permite, um teto de memória por abertura. Ela tem de caber em uma máquina pequena, junto de outros programas.
- **A segurança fica fora da aplicação:** a conta do sistema operacional e, em um servidor, o proxy com senha na frente da página. Não há login por pessoa nem níveis de permissão. Quem chega à página ou ao comando vê e controla tudo o que está cadastrado.
- **A página só atende na própria máquina** e recusa pedido feito com um nome que ela não conhece.
- **A IA pode tudo, sem pedir confirmação.** O comando não tem restrições a mais que a página.
- **O login caído só é percebido no uso.** Não há conferência periódica. O e-mail só sai quando uma IA encontra o login caído, um por queda, e só se houver alguém na lista de quem recebe, que é opcional e começa em branco. Para a pessoa, basta a mensagem na tela.
- **Nada do que é digitado na tela é guardado ou registrado.** O reconhecimento do login e a gravação dos passos para entrar usam só rótulos de campos, botões, links e títulos. Usuário e senha só ficam guardados quando alguém os informa no formulário próprio ou pelo comando, cifrados com a chave da pasta de dados, e não voltam por nenhum caminho.
- **A senha guardada é apresentada uma vez por queda.** Se o site recusar, a entrada automática para até alguém agir. Se ficar a dúvida se ele aceitou, ela também para, e só volta sozinha com prova: o sistema abrir já dentro, ser usado e continuar dentro até a abertura fechar, sem ninguém ter digitado uma senha nele desde então. Clicar no botão de entrar de um site que já lembra o usuário e a senha é apresentar a senha, e conta do mesmo jeito.
- **Um sistema com uma saída para a internet escolhida nunca vai por outro caminho.** Sem ela, ele não abre, e quem pediu fica sabendo o motivo.
- **Depois de fechar um sistema, só fica o que o login precisa.**
- **A página é só em português.**

## Antes de alterar

- Confira a branch `main`, o estado local e a revisão do remoto. As mudanças entram por pull request. Assine os commits e não reescreva histórico publicado.
- Escreva documentação e comentários em português. Nomes de arquivos, variáveis, códigos de erro e mensagens do terminal ficam em inglês. A página fica em português.
- Leia o manual ao lado do código antes de mexer: [servidor](./server/README.md), [página](./web/README.md), [comando](./onedoor.md) e [testes](./tests/README.md). Mudou o código, atualize o manual no mesmo pull request. Mudou o que uma IA faz, atualize a [skill](./skills/onedoor/SKILL.md).
- O repositório é público. Código, manuais, testes, commits e pull requests não levam nomes de clientes, máquinas, domínios, endereços IP nem e-mails de verdade. Nos exemplos, use domínios como `loja.exemplo` e `escola.test`.
- O que a One Door põe na máquina, `uninstall` tira. Quem escreve em um lugar novo, dentro ou fora da pasta de dados, ensina isso a [server/uninstall.js](./server/uninstall.md).
- O que muda tem de funcionar nos três sistemas. Caminho de arquivo, sinal de processo, canal local e tecla de atalho são os lugares em que eles diferem.

## Implementar e testar

- Os [testes](./tests/README.md) usam sites de mentira e dados inventados, na própria máquina. Rode `npm test` antes de cada pull request. O GitHub roda os mesmos no Linux, no Windows e no macOS.
- Um defeito corrigido ganha um teste que falha sem a correção. Um teste antigo que passa a falhar protege uma regra: desfaça a mudança antes de mexer no teste.
- Para trocar a versão de uma dependência, use `npm install <pacote>@<versão> --save-exact` e confira o `package-lock.json` no pull request. Uma versão nova do `playwright-core` traz outro navegador: rode a suíte inteira nos três sistemas.
- Testes com conta real exigem um pedido específico de quem é dono da conta. Imagens de tela de sites reais são apagadas depois da conferência.
- Mantenha fora do Git senhas, chaves, cookies, códigos de acesso, dados individuais, imagens de tela e perfis do navegador. Não envie credenciais ao terminal por argumentos nem à IA pela conversa.

## Publicar uma versão

1. Mude `version` em `package.json` e `package-lock.json` pelo mesmo pull request da entrega. A regra é a do [versionamento semântico](https://semver.org/lang/pt-BR/): mudança que quebra o comando, a página ou a leitura dos dados sobe o primeiro número.
2. Com os testes passando nos três sistemas e o pull request na `main`, crie a tag assinada `vX.Y.Z` nela e a versão no GitHub.
3. Os dados de uma versão anterior têm de abrir na nova. O [manual do banco](./server/store.md) explica como mudar as tabelas.
