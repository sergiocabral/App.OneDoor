# terminal.js: a conversa com quem está no terminal

Os comandos que preparam e removem o navegador às vezes dependem de uma resposta ou do administrador. As duas conversas saem daqui.

- **`agree(pergunta, usual)`** faz uma pergunta de sim ou não. `usual` é a resposta de quem só aperta Enter e aparece em maiúscula: `[Y/n]` ou `[y/N]`. Aceita `y`, `yes`, `s` e `sim`. Qualquer outra coisa é não.
- **`administrator(antes, comandos, depois)`** mostra os comandos com `sudo`, entre uma frase que diz por que são precisos e outra que diz o que fazem. Com alguém no terminal, oferece rodá-los. Sem ninguém, eles ficam na tela para o administrador. Devolve se todos deram certo.

Quem chama `agree` confere antes se há alguém no terminal. Sem ninguém, a pergunta não teria resposta.
