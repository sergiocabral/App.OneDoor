# browser.js: o navegador da máquina

A One Door usa um navegador só dela, o Chromium que o Playwright baixa, na versão que a dependência fixa. Este arquivo cuida de ele chegar à máquina e de conferir que ele abre. Quem chama são os comandos `start` e `setup`. A forma de abrir (`HOW`) também sai daqui, para o teste usar a mesma do [processo da abertura](./driver.md).

O navegador fica na pasta de sempre do Playwright: `~/.cache/ms-playwright` no Linux, `~/Library/Caches/ms-playwright` no macOS e `%LOCALAPPDATA%\ms-playwright` no Windows. A variável `PLAYWRIGHT_BROWSERS_PATH` escolhe outra.

## Deixar pronto (`ensure`)

1. Se o navegador da versão certa não está na máquina, baixa.
2. Abre e fecha o navegador, em um processo à parte. É a única prova que vale: em cada sistema falta uma coisa diferente.
3. Se ele não abriu no Linux, reconhece o motivo e mostra o comando do administrador. Com alguém no terminal, oferece rodá-lo com `sudo`.

| Motivo | O que é |
| --- | --- |
| `libraries` | Faltam bibliotecas do sistema que o navegador usa |
| `sandbox` | O Linux não deixa uma conta comum isolar processos, e o navegador se recusa a abrir sem isolar os sites |
| `other` | Qualquer outro. As últimas linhas do navegador vão para a tela |

## A parte do administrador (`setup` com `sudo`)

Só existe no Linux. O comando mostrado já traz o caminho do navegador, em `--browser`.

1. Instala as bibliotecas e as fontes, com o instalador do próprio Playwright, que conhece Ubuntu e Debian. Em outra distribuição, lista as que faltam para o administrador instalar.
2. Onde o AppArmor restringe o isolamento, como no Ubuntu desde a versão 23.10, escreve e carrega a regra `/etc/apparmor.d/onedoor-<conta>`. Ela só dá uma permissão (`userns`), só ao navegador da One Door na conta que é dona dele, e continua valendo quando a versão do navegador muda.

## Regras que não são óbvias

- **O isolamento nunca é desligado.** Abrir sem ele resolveria a falta de autorização, e deixaria um site mal-intencionado a um defeito do navegador de distância dos arquivos da conta. Se não dá para isolar, a One Door não liga.
- **Não é a versão reduzida.** O Playwright oferece um navegador menor para rodar sem janela. Ele não tem leitor de PDF e se comporta de outro jeito em algumas telas.
- **O navegador baixado é apagado quando a versão muda.** O Playwright tira o que nenhuma instalação usa mais.
- **A prova não deixa rastro.** Um navegador que não consegue abrir grava o registro da queda na pasta da conta, com um pedaço da memória. Na prova, esse registro vai para uma pasta temporária, apagada em seguida.
