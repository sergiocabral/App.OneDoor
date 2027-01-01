# clipboard.js: copiar e colar

O navegador sem janela tem uma área de transferência só dele, separada da que a máquina usa. `clipboard.js` conversa com ela para que copiar e colar funcionem como em um computador:

- **Colar.** O texto de quem está na página entra na área de transferência do navegador, e o [processo da abertura](./driver.md) aperta Ctrl+V. Para o site é uma colagem comum. Um editor de mensagens, que envia com Enter, mantém as linhas em uma mensagem só, e uma lista de dez mil linhas entra em um ou dois segundos.
- **Copiar.** O que o navegador copia, por Ctrl+C, por Ctrl+X ou por um botão **Copiar** do site, é lido dali e vai para quem mexeu na tela. Vale também para o texto de um PDF aberto.

## O que ele oferece

`openClipboard({ context, page, copied })` prepara tudo. `context` é o navegador, `page` é uma aba que não aparece para ninguém, e `copied(texto)` é chamada a cada texto que o navegador copia. Devolve um objeto com uma função:

| Função | O que faz |
| --- | --- |
| `write(texto)` | Põe o texto na área de transferência. Responde `true` se ela ficou com ele |

Se a preparação falhar ou passar de 20 s (`PATIENCE`), a abertura segue sem ela. O texto colado entra no campo de uma vez (`insertText`), e copiar não traz nada. O motivo da falha vai para o log.

## Como funciona

Só uma página com permissão lê a área de transferência, e nenhum site tem essa permissão. Quem tem é a aba escondida, em um endereço que só existe ali dentro (`http://onedoor.localhost/`): o pedido é atendido pelo próprio processo. Um nome terminado em `localhost` é sempre a própria máquina, e o navegador nem o procura na rede ou no proxy dela. Por uma [saída](./exits.md) escolhida para o sistema ele procuraria: o processo da abertura deixa esse nome (`HOST`) de fora dela.

1. `write` pede à aba que grave o texto (`navigator.clipboard.writeText`).
2. Quando a área de transferência muda, o navegador avisa a aba com o evento `clipboardchange`. Ela lê o texto e o entrega.

## Regras que não são óbvias

- **O que uma pessoa cola não volta como cópia.** O texto que acabou de sair daqui é reconhecido e ignorado.
- **O Windows separa as linhas com dois caracteres.** O texto lido volta a ter um só, para o site e para quem copia receberem o mesmo nos três sistemas.
- **Só texto.** Uma figura copiada no site não sai da tela.
- **Um texto copiado com mais de 262.144 letras não é entregue.**
- **Nada é gravado.** O texto fica na memória do navegador e some com a abertura. Um sistema não vê o que se copiou em outro, e a área de transferência da máquina não é lida nem mudada.
