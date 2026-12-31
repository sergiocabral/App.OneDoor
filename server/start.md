# start.js: ligar e desligar

Os comandos `start` e `stop` de [onedoor.js](../onedoor.md) chamam este arquivo. Ele não fala com o serviço por conta própria: recebe do comando a função que faz os pedidos (`ask`).

**`start`**

1. Recusa a conta `root`: o navegador só isola os sites em uma conta comum.
2. Pergunta pelo canal se já há uma One Door ligada com esta pasta de dados. Se há, diz o endereço e a pasta e termina com 0.
3. Deixa o navegador pronto, com [browser.js](./browser.md).
4. Sem `--background`, carrega [main.js](./main.md) neste mesmo processo. O Ctrl+C, o fim do terminal e o systemd chegam direto a ele.
5. Com `--background`, inicia `main.js` como um processo solto, com a saída em `onedoor.log`, na pasta de dados. Só termina quando ele responde. Se ele parar antes disso, ou demorar mais de 30 s, termina com 1 e aponta o arquivo.

Ligada, ela diz o endereço da página e onde estão os dados, com a frase de [place.js](./place.md).

**`stop`** manda o pedido de parar pelo canal e espera o processo terminar, por até 30 s. Um sistema aberto é fechado antes, para o login dele ser gravado. No Windows esse é o único jeito de desligar com calma o que ficou solto: lá um sinal encerra o programa na hora.
