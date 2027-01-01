# Montar um servidor próprio

Este guia vai de um Linux limpo até uma One Door sempre ligada, com a página protegida por HTTPS e senha e uma IA usando o comando por SSH. Os comandos são para Ubuntu. Em outra distribuição mudam só os que instalam programas.

[Começar](../README.md) · [Guia da página](./page.md) · [Comando](../onedoor.md)

**Do que você precisa**

- Um servidor Linux com 2 GiB de memória livre e 2 GB livres no disco. Cada sistema aberto pode usar até 1,8 GiB, e só um abre por vez.
- Uma conta de administrador nele, com `sudo`.
- Para abrir a página pela internet, um domínio que aponte para o servidor e as portas 80 e 443 liberadas. Sem isso, a página abre por um túnel SSH.

## 1. Instalar os programas

```bash
sudo apt-get update
sudo apt-get install -y git curl
curl -fsSL https://deb.nodesource.com/setup_26.x | sudo -E bash -
sudo apt-get install -y nodejs
```

Os sites veem o fuso horário do servidor. Se ele for outro, acerte: `sudo timedatectl set-timezone America/Sao_Paulo`.

## 2. Criar a conta da One Door

Ela roda em uma conta só dela, sem poder de administrador. Assim os logins ficam separados dos outros programas do servidor.

```bash
sudo adduser --disabled-password --gecos "One Door" onedoor
```

## 3. Instalar a One Door

```bash
sudo -iu onedoor
git clone https://github.com/sergiocabral/App.OneDoor.git
cd App.OneDoor
npm ci
node onedoor.js setup
```

O último comando baixa o navegador e, em um servidor limpo, diz que falta uma parte do administrador. Ele mostra um comando que começa com `sudo` e pergunta se deve rodá-lo. **Responda `n`**, porque a conta `onedoor` não é administradora. Copie o comando, saia com `exit` e rode-o na sua conta. Ele instala as bibliotecas e as fontes do navegador e, no Ubuntu, autoriza esse navegador a isolar os sites.

Confira. A resposta tem de ser `The browser is ready`:

```bash
sudo -iu onedoor node App.OneDoor/onedoor.js setup
```

Por fim, crie o comando `onedoor`:

```bash
sudo ln -s /home/onedoor/App.OneDoor/onedoor.js /usr/local/bin/onedoor
```

## 4. Deixar sempre ligada

```bash
sudo tee /etc/systemd/system/onedoor.service > /dev/null <<'UNIT'
[Unit]
Description=One Door
After=network-online.target
Wants=network-online.target

[Service]
User=onedoor
WorkingDirectory=/home/onedoor/App.OneDoor
ExecStart=/usr/bin/node onedoor.js start
Restart=on-failure
RestartSec=3
# Ao parar, a One Door fecha o sistema aberto com calma, para gravar o login.
KillMode=mixed
TimeoutStopSec=40
# Cada sistema aberto fica em um grupo com teto de memória. O que passar do teto é fechado sozinho.
Delegate=memory pids
DelegateSubgroup=main
OOMPolicy=continue

[Install]
WantedBy=multi-user.target
UNIT
sudo systemctl daemon-reload
sudo systemctl enable --now onedoor
```

Ela leva alguns segundos para ligar. Confira:

```bash
sudo -iu onedoor onedoor version
```

A resposta traz a versão, o endereço da página e `"caged": true`, que confirma o teto de memória. Com um systemd anterior ao 254, `caged` vem `false`: tudo funciona, sem o teto.

## 5. Abrir a página

A One Door só atende no próprio servidor, em `http://127.0.0.1:3667`. **Não libere essa porta no firewall.** Quem abre a página usa todos os logins, e ela não pede senha.

### Só para você, por um túnel SSH

No seu computador:

```bash
ssh -L 3667:127.0.0.1:3667 sua-conta@servidor
```

Enquanto a conexão durar, a página abre em `http://127.0.0.1:3667`. Se a One Door também estiver ligada no seu computador, use outra porta nele: `-L 3700:127.0.0.1:3667`.

### Pela internet, com HTTPS e senha

O [Caddy](https://caddyserver.com) faz os dois e renova o certificado sozinho. Instale pelo [repositório oficial](https://caddyserver.com/docs/install#debian-ubuntu-raspbian):

```bash
sudo apt-get install -y debian-keyring debian-archive-keyring apt-transport-https
curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/gpg.key | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt | sudo tee /etc/apt/sources.list.d/caddy-stable.list
sudo chmod o+r /usr/share/keyrings/caddy-stable-archive-keyring.gpg /etc/apt/sources.list.d/caddy-stable.list
sudo apt-get update
sudo apt-get install -y caddy
```

Escolha uma senha longa e rode `caddy hash-password`. Ele pede a senha e devolve o texto que vai no arquivo `/etc/caddy/Caddyfile`, que fica assim, com o seu domínio e o seu usuário:

```text
onedoor.exemplo.com {
	basic_auth {
		ana $2a$14$texto-que-o-comando-devolveu
	}
	reverse_proxy 127.0.0.1:3667
}
```

Recarregue o Caddy e diga à One Door qual é o endereço. Ela recusa pedidos que cheguem por um nome que não conhece:

```bash
sudo systemctl reload caddy
sudo -iu onedoor onedoor settings set --address https://onedoor.exemplo.com/
```

**Outro proxy também serve,** se fizer quatro coisas: usar HTTPS, pedir senha, manter o cabeçalho `Host` original e deixar passar WebSocket. O limite de tamanho de envio dele vale para os arquivos que você entrega a um site.

## 6. Dar o comando a uma IA

A IA usa a mesma conta que liga a One Door. Para entrar por SSH, ela precisa da chave pública autorizada nessa conta:

```bash
sudo -iu onedoor sh -c 'mkdir -p -m 700 .ssh && cat >> .ssh/authorized_keys && chmod 600 .ssh/authorized_keys' < chave-da-ia.pub
```

Da máquina da IA:

```bash
ssh onedoor@servidor onedoor guide
ssh onedoor@servidor onedoor list
```

Se a IA roda no próprio servidor, em outra conta, o caminho é `sudo -iu onedoor onedoor list`. O `sudo` anota cada comando no log do sistema, com o que foi escrito nele: o texto que não pode ficar lá entra por `--stdin`.

**Quem tem esse acesso usa todos os logins,** sem confirmação. Dê uma chave a cada IA, para poder tirar uma sem mexer nas outras.

## 7. Sair por uma VPN

É opcional. Os sites veem o endereço de internet do servidor. Alguns só atendem quem está em certo país, e outros recusam endereços de servidor. Um sistema pode sair por um proxy, e os outros continuam como estão. O proxy pode ser:

- **O de uma VPN no próprio servidor.** Vários programas de VPN oferecem um, HTTP ou SOCKS5, também em um contêiner.
- **Outra máquina sua, por SSH.** Enquanto `ssh -N -D 127.0.0.1:1080 sua-conta@outra-maquina` estiver no ar, `socks5://127.0.0.1:1080` leva os sites a ver o endereço dela. Para valer sempre, ponha o comando em um serviço do systemd.

**Deixe a porta do proxy só em `127.0.0.1`.** A One Door não manda senha a ele. Com a porta aberta para a internet, qualquer pessoa sairia por ali.

Cadastre a saída e escolha quem passa por ela, na página ou no terminal:

```bash
sudo -iu onedoor onedoor exits add --name VPN --url http://127.0.0.1:8888
sudo -iu onedoor onedoor edit 3 --exit VPN
sudo -iu onedoor onedoor exits check VPN
```

Se a saída cair, o sistema não abre. O [guia da página](./page.md) explica o resto.

## Manter

**Ver o que aconteceu**

```bash
systemctl status onedoor
journalctl -u onedoor --since today
```

**Atualizar.** O comando `setup` baixa o navegador novo, se a versão mudou:

```bash
sudo -iu onedoor sh -c 'cd App.OneDoor && git pull && npm ci && node onedoor.js setup'
sudo systemctl restart onedoor
```

**Copiar os dados.** Tudo fica em `/home/onedoor/.onedoor`. Pare a One Door antes, para a cópia sair inteira:

```bash
sudo systemctl stop onedoor
sudo sh -c 'umask 077 && tar -C /home/onedoor -czf onedoor-dados.tar.gz .onedoor'
sudo systemctl start onedoor
```

A cópia tem os logins e as senhas guardadas, com a chave que as abre. Só o administrador consegue ler o arquivo. Guarde-o como guardaria as senhas. Para voltar, pare o serviço, apague a pasta, extraia a cópia com `sudo tar -C /home/onedoor -xzf onedoor-dados.tar.gz` e ligue de novo.

**Remover**

```bash
sudo systemctl disable --now onedoor
sudo rm /etc/systemd/system/onedoor.service /usr/local/bin/onedoor
sudo systemctl daemon-reload
sudo apparmor_parser -R /etc/apparmor.d/onedoor-onedoor
sudo rm /etc/apparmor.d/onedoor-onedoor
sudo deluser --remove-home onedoor
```

O último comando apaga também os dados. As duas linhas do `apparmor` só valem onde `setup` criou esse arquivo, como no Ubuntu. O Node e o Caddy ficam, porque outros programas podem usá-los.

## Se não funcionar

| O que aparece | O que fazer |
| --- | --- |
| `Este endereço ainda não está liberado na One Door` | Rode `onedoor settings set --address` com o endereço que está no navegador |
| `One Door is not running` | Veja `systemctl status onedoor`. Se está ligada, você está em outra conta: use a conta `onedoor` |
| `The browser did not open on this machine` | Rode de novo o passo 3, da parte `setup` em diante |
| `Port 3667 is in use by another program` | Ponha `--port 3700` no fim da linha `ExecStart` e a mesma porta no Caddyfile |
| A página abre, mas a tela fica preta ou "Sem conexão" | O proxy não está deixando passar WebSocket |
