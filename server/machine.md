# machine.js: o processo de cada abertura

O que depende do sistema operacional, e não do navegador, fica aqui: iniciar o processo de uma abertura, encerrá-lo com tudo o que ele abriu e, onde dá, limitar a memória. Quem chama é a [fila](./queue.md), por meio do [servidor](./main.md).

## Teto de memória

Uma página pesada pode usar toda a memória da máquina e derrubar os outros programas dela. No Linux, quando a One Door roda como serviço do systemd com as opções do [guia do servidor](../docs/server.md), cada abertura fica em um grupo de controle próprio (cgroup v2), com limite. Em um computador comum, no Windows e no macOS, não há teto: `prepare` devolve `false`, e tudo segue igual.

`prepare` roda uma vez, ao iniciar o servidor:

1. Lê em `/proc/self/cgroup` o grupo do próprio servidor. Ele precisa se chamar `main`: é o subgrupo que o systemd cria quando o serviço tem `Delegate=memory pids` e `DelegateSubgroup=main`.
2. Liga os controles de memória e de processos no grupo de cima (`cgroup.subtree_control`).
3. Encerra e apaga os grupos `open-*` deixados por uma execução anterior.

O servidor fica em `main` porque, no cgroup v2, um grupo que tem processos não pode distribuir controles a grupos filhos. Com o servidor em um subgrupo, as aberturas ganham grupos irmãos.

Se qualquer passo falhar, o servidor segue sem teto. Dentro de um serviço do systemd, o log registra `memory cap unavailable (…)`. `onedoor version` mostra o resultado em `caged`.

## Iniciar uma abertura (`launch`)

1. Com teto, cria o grupo `open-<id>-<carimbo>` e escreve os limites.
2. Inicia o processo com `node <script>`, ligado ao servidor pelo canal entre processos.
3. Com teto, move o processo para o grupo. Se não conseguir, encerra o processo, apaga o grupo e falha com `cage_failed`. A fila termina essa abertura com `start_failed`.

| Arquivo do grupo | Valor | Efeito |
| --- | --- | --- |
| `memory.max` | `ONEDOOR_MEMORY_MB`, em bytes | Teto da abertura inteira: o navegador e o processo |
| `memory.oom.group` | `1` | Passou do teto: o grupo inteiro é encerrado, e não um processo escolhido ao acaso |
| `pids.max` | `1500` | Limite de processos e linhas de execução |
| `memory.swap.max` | `0` | Sem troca para o disco, quando a máquina oferece o controle |

`launch` devolve o jeito de falar com o processo:

| Campo | Uso |
| --- | --- |
| `call(cmd, args, ms)` | Comando com resposta. Falha com `driver_timeout` depois de `ms`, ou com `driver_gone` se o processo morrer. Uma recusa do processo chega com o código, a frase e os dados que ele mandou (`extra`) |
| `send(cmd, args)` | Comando sem resposta: teclado, mouse, ligar a tela |
| `stop(ms)` | Pede para fechar com calma, para o navegador gravar o login. Depois de `ms` (20 s por padrão), encerra tudo à força |
| `done` | Promessa que resolve quando o processo termina, com `code`, `signal`, `peakMb` e `oom` |
| `pid`, `caged` | O processo e se ele está em um grupo com teto |

Com teto, o pico de memória (`memory.peak`) e a marca de encerramento por memória (`oom_kill` em `memory.events`) são lidos antes de o grupo ser apagado. A remoção é tentada por até 4 s, porque o grupo só some quando o último processo sai.

O que o processo escreve na saída vai para o log do servidor como `opening <id>: …`, com cada linha cortada em 500 caracteres.

## Encerrar tudo

O processo da abertura tem filhos: o navegador é uma dezena de processos. Nenhum pode sobrar.

| Onde | Como |
| --- | --- |
| Linux com teto | `cgroup.kill`, que não deixa ninguém para trás |
| Linux sem teto e macOS | O processo nasce em um grupo próprio, e o sinal `SIGKILL` vai para o grupo |
| Windows | `taskkill /T /F`, que segue a árvore a partir do processo, enquanto ele está vivo. O Windows não tem grupo de processos |

O navegador que escapasse também terminaria sozinho: ele fecha quando o canal com o processo da abertura cai.

No Windows, `done` ainda espera o navegador soltar o perfil, por até 60 s. A trava dele, o arquivo `lockfile`, some quando o processo principal sai. Antes disso, a limpeza do perfil falharia, e a próxima abertura o encontraria em uso.

Também no Windows, um auxiliar do Chromium pode ficar mais alguns segundos, e já ficou 15. Ele mede o processador logo que o navegador abre e só sai quando acaba a conta. Não segura o perfil nem os temporários, e a próxima abertura não espera por ele.

## Regras que não são óbvias

- **O navegador só abre dentro do grupo.** O processo nasce fora, é movido e só então recebe `start`. Como ele não faz nada antes de `start`, nada do Chromium fica fora do teto. Uma abertura que não entra no grupo não começa.
- **Evento é reconhecido antes de resposta.** Toda mensagem com `event` é um evento, mesmo quando traz `id`: o aviso do site usa `id` para o número do aviso. Se a ordem fosse a contrária, esse evento seria tomado como resposta de um comando e se perderia.
- **Quem estava esperando resposta fica sabendo.** Ao fim do processo, todos os comandos pendentes falham com `driver_gone`.
- **Os quadros viajam como bytes.** O canal usa a serialização `advanced`, que manda os dados binários sem transformar em texto.
- **No Windows o processo não nasce separado** (`detached`): lá isso abriria uma janela de terminal.
