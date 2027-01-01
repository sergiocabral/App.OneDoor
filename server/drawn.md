# drawn.js: telas desenhadas

Um site feito em Flutter pinta a tela inteira em uma imagem só. Na página não há campo, botão nem texto: a tela de login e a de dentro parecem iguais para a One Door, ela não tem como entrar sozinha, e uma IA lê uma página vazia.

O Flutter sabe descrever a própria tela para quem usa um leitor de telas, mas só começa quando alguém pede. `drawn.js` faz esse pedido e trata os campos que aparecem do jeito que o Flutter espera. O que ele conhece é essa forma de montar páginas, e não os sites feitos com ela.

## O que ele oferece

| Função | O que faz | Quem usa |
| --- | --- | --- |
| `DESCRIBE` | Roda em cada página, no mundo isolado de [native.js](./native.md), antes do site. Pede a descrição da tela | [driver.js](./driver.md) |
| `isDrawn(campo)` | Diz se o campo é de uma tela desenhada | [operate.js](./operate.md) |
| `reach(campo)` | Clica no campo e, se ele é de uma tela desenhada, espera o site passar a ouvi-lo | [signin.js](./signin.md) e [operate.js](./operate.md) |

## Como funciona

1. O Flutter põe na página, fora da vista, um botão que liga a descrição (`flt-semantics-placeholder`). Nas versões antigas ele fica dentro do componente `flt-glass-pane`. Nas novas, solto na página.
2. `DESCRIBE` aperta o botão no instante em que ele aparece. A página ganha campos e botões transparentes por cima da imagem, com os nomes que o site deu a eles, e o botão some. Para quem vê a tela, nada muda.
3. Daí em diante a página serve como qualquer outra: [session.js](./session.md) lê os rótulos, [signin.js](./signin.md) grava e repete a entrada, e [operate.js](./operate.md) dá uma referência a cada elemento.

## Regras que não são óbvias

- **O pedido não pode atrasar.** Ele sai antes do primeiro desenho. Com a descrição ligada mais tarde, o campo que já nasce com o cursor fica surdo: o texto aparece nele e não chega ao site.
- **Um campo só ouve algum tempo depois do clique.** O que for digitado antes aparece e se perde. Ao assumir o campo, o Flutter refaz os atributos dele. `reach` põe uma marca em um deles (`autocorrect`), clica e espera a marca sumir, por até 3 s.
- **O campo da senha pode esconder o texto só depois do clique.** Nas versões antigas ele nasce como um campo comum. Por isso [signin.js](./signin.md) confere de novo antes da primeira letra.
- **O formulário escondido sai da leitura.** O Flutter guarda nele uma cópia do que foi digitado, para o navegador oferecer salvar. Nas versões novas a cópia da senha fica em um campo comum, e uma IA a leria. O navegador daqui nunca oferece salvar, e o formulário não faz falta.
- **Um campo com um botão dentro, como o olho da senha, deixa o mouse passar** nas versões antigas, e a leitura o mostraria sem referência. `DESCRIBE` devolve o mouse a ele.
- **O `autocomplete` de um campo desenhado não diz nada.** Ele muda conforme o campo já foi usado ou não, e fica fora da comparação de [signin.js](./signin.md).
- **O que o site lembra está só na imagem.** Um site que guarda o usuário e a senha de quem entrou pinta os dois na tela, e os campos da página nascem vazios: o texto só chega a um campo quando o site passa a ouvi-lo. A One Door não tem como conferir que a senha já está ali. Em um site assim, quem entra só clica no botão, e é esse clique que [signin.js](./signin.md) aprende e repete.

## Limites conhecidos

- O nome de cada campo e botão é o que o site informa a um leitor de telas. Um campo sem nome aparece sem nome, e a One Door o reconhece pelo lugar na tela.
- Um site que desenha a tela com outra técnica, como um jogo, não tem o que ligar. Continua só como imagem.
- Um sistema que aprendeu o login antes de este arquivo existir tem guardadas duas telas vazias e passos feitos para uma tela em que só existia um campo por vez. As telas vazias não atrapalham: nenhuma tela de verdade se parece com elas. Os passos não servem mais, e a tentativa termina em `changed` sem apresentar a senha. O próximo **Já entrei** troca esses passos pelo que a pessoa fez para entrar, como está em [logins.js](./logins.md).
