# Automações por tipo

Esta pasta está vazia de propósito. Nesta versão nenhum tipo tem código.

Um sistema cadastrado pode ter zero ou vários tipos, como `mensageria` e `whatsapp`. Sem tipo, ele é genérico: fica com o login guardado, aparece na tela compartilhada e pode ser operado por uma pessoa ou por uma IA. O tipo só diz quais automações valem para aquele sistema. Hoje ele serve para organizar e para buscar, como em `onedoor list --type mensageria --name vendas`.

Quando um tipo ganhar automações, elas ficam aqui, um arquivo por tipo, com o manual ao lado. A regra para escrever uma:

- A automação recebe um sistema já aberto e logado. Ela não faz login nem guarda senha.
- Ela vale para todo sistema que tenha o tipo, qualquer que seja o nome ou o endereço cadastrado.
- Ela confere a tela antes de agir e para com um erro claro quando a tela não é a esperada.
- Os testes dela usam um site de mentira em [tests](../tests/README.md), nunca uma conta real.

O [guia de manutenção](../AGENTS.md) lista o que não muda sem decisão do dono.
