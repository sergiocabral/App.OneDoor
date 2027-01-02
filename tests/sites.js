'use strict';
// Sites de mentira para os testes: cada pasta imita um jeito de entrar. Nenhum dado é real.
const http = require('node:http');
const net = require('node:net');

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

const html = (title, body, script = '') => `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<title>${title}</title><style>body{font:16px sans-serif;margin:0;padding:24px}header{background:#2456a6;color:#fff;margin:-24px -24px 20px;padding:14px 24px}
input,button{font:inherit;padding:8px;margin:4px 0;display:block}nav a{margin-right:14px}</style></head>
<body><header>${title}</header>${body}<script>${script}</script></body></html>`;

const LOGIN = (base, note = '') =>
  html(
    'Acesse sua conta',
    `<h1>Acesse sua conta</h1>${note}<form method="post" action="${base}/login">
     <input name="user" aria-label="E-mail" placeholder="E-mail" autofocus>
     <input name="password" type="password" aria-label="Senha" placeholder="Senha">
     <button>Entrar</button></form><a href="${base}/ajuda">Esqueci minha senha</a>`,
  );
const APP = (base, where = 'Painel da escola') =>
  html(
    where,
    `<h1>${where}</h1><nav><a href="${base}/alunos">Alunos</a><a href="${base}/financeiro">Financeiro</a>
     <a href="${base}/relatorios">Relatórios</a><a href="${base}/sair">Sair</a></nav>
     <button>Novo cadastro</button><input aria-label="Buscar aluno" placeholder="Buscar aluno"><p>3 mensagens novas</p>`,
  );

const BOLETIM = 'aluno;média\nAluno inventado;8,5\n';

const ECO = html(
  'Eco',
  `<h1>Eco</h1>
   <input id="nome" aria-label="Nome" autofocus style="position:absolute;left:40px;top:120px;width:300px">
   <button id="avisar" style="position:absolute;left:40px;top:180px;width:200px;height:40px">Avisar</button>
   <button id="perguntar" style="position:absolute;left:260px;top:180px;width:200px;height:40px">Perguntar</button>
   <a id="link" href="#topo" style="position:absolute;left:480px;top:185px;width:200px;height:30px;cursor:pointer">Um link qualquer</a>
   <p id="copiar" style="position:absolute;left:40px;top:240px;width:600px;margin:0">Texto para copiar: açaí 123</p>
   <div style="height:4000px"></div><p>Fim da página</p>`,
  `// Um relato por vez, para chegarem na ordem em que aconteceram.
   let line = Promise.resolve();
   const send = (data) => (line = line.then(() => fetch('/eco/report', { method: 'POST', body: JSON.stringify(data) })).catch(() => {}));
   const nome = document.getElementById('nome');
   nome.addEventListener('input', () => send({ value: nome.value }));
   addEventListener('keydown', (e) => e.key.length > 1 && send({ key: e.key, ctrl: e.ctrlKey, shift: e.shiftKey }));
   addEventListener('click', (e) => send({ click: e.target.id || e.target.tagName, count: e.detail }));
   addEventListener('dblclick', (e) => send({ double: e.target.id || e.target.tagName }));
   addEventListener('contextmenu', (e) => send({ menu: e.target.id || e.target.tagName }));
   addEventListener('mousedown', (e) => send({ down: [e.clientX, e.clientY] }));
   addEventListener('mouseup', (e) => send({ up: [e.clientX, e.clientY] }));
   let timer; addEventListener('scroll', () => { clearTimeout(timer); timer = setTimeout(() => send({ scrollY: Math.round(scrollY) }), 150); });
   document.getElementById('avisar').onclick = () => { alert('Olá, ' + nome.value); send({ alert: 'done' }); };
   document.getElementById('perguntar').onclick = () => send({ confirm: confirm('Continuar?') });`,
);

// Como o navegador se apresenta: na página, em um processo à parte dela, no serviço que o site deixa instalado e nos pedidos.
const WHO = `const who = () => [navigator.userAgent, JSON.stringify(navigator.userAgentData.brands), navigator.language];`;
const QUEM = html(
  'Quem é',
  '<h1>Quem é</h1>',
  `${WHO}
   const tell = (data) => fetch('/quem/report', { method: 'POST', body: JSON.stringify(data) });
   (async () => {
     const details = await navigator.userAgentData.getHighEntropyValues(['fullVersionList', 'platform', 'platformVersion', 'architecture', 'bitness']);
     await tell({ page: who(), details, robot: navigator.webdriver, zone: Intl.DateTimeFormat().resolvedOptions().timeZone });
     new Worker('/quem/worker.js').onmessage = (e) => tell({ worker: e.data });
     await navigator.serviceWorker.register('/quem/service.js');
     navigator.serviceWorker.onmessage = (e) => tell({ service: e.data });
     (await navigator.serviceWorker.ready).active.postMessage('who');
   })();`,
);
const QUEM_WORKER = `${WHO} postMessage(who());`;
const QUEM_SERVICE = `${WHO} onmessage = (e) => e.source.postMessage(who());`;

// Cadastro para ser operado por referências: campos, lista de opções, marcação, aviso do site, elemento que chega depois,
// campo travado, quadro dentro da página, aba nova, downloads e pedidos de arquivo.
const OPERAR = html(
  'Secretaria',
  `<h1>Cadastro de aluno</h1><p id="status" role="status">Nada salvo ainda</p>
   <input id="nome" aria-label="Nome do aluno">
   <select id="turma" aria-label="Turma"><option value="">Escolha</option><option value="manha">Manhã</option><option value="tarde">Tarde</option><option value="noite">Noite</option></select>
   <label><input id="bolsista" type="checkbox"> Bolsista</label>
   <textarea id="obs" aria-label="Observações"></textarea>
   <input id="matricula" aria-label="Matrícula" value="2026-001" disabled>
   <input id="busca" aria-label="Busca por tecla">
   <button id="salvar">Salvar</button><button id="excluir">Excluir</button><button id="mais">Carregar mais</button><div id="tardios"></div>
   <nav><a href="/operar/detalhe">Ver detalhe</a><a href="/operar/relatorio" target="_blank">Abrir relatório</a>
   <a href="/operar/boletim.csv">Baixar boletim</a><a href="/operar/enorme.bin">Baixar arquivo enorme</a></nav>
   <input id="documento" type="file" aria-label="Documento" multiple>
   <button id="comprovante">Escolher comprovante</button><input id="oculto" type="file" hidden>
   <div id="lista" role="list" aria-label="Turmas antigas" style="height:120px;overflow:auto;border:1px solid #999">
   ${Array.from({ length: 60 }, (_, i) => `<div role="listitem" style="height:24px">Turma de ${1960 + i}</div>`).join('')}</div>
   <iframe src="/operar/quadro" title="Quadro de avisos" style="width:500px;height:170px"></iframe>
   <div style="height:3000px"></div><p id="fim">Fim da página</p>`,
  `let line = Promise.resolve();
   const send = (data) => (line = line.then(() => fetch('/operar/report', { method: 'POST', body: JSON.stringify(data) })).catch(() => {}));
   const $ = (id) => document.getElementById(id);
   window.contador = 7;
   $('salvar').onclick = () => { const saved = { nome: $('nome').value, turma: $('turma').value, bolsista: $('bolsista').checked, obs: $('obs').value };
     $('status').textContent = 'Salvo: ' + saved.nome; send({ saved }); };
   $('excluir').onclick = () => { const yes = confirm('Excluir o aluno?'); $('status').textContent = yes ? 'Aluno excluído' : 'Aluno mantido'; send({ confirm: yes }); };
   $('mais').onclick = () => setTimeout(() => { const late = document.createElement('button'); late.textContent = 'Item tardio';
     late.onclick = () => send({ late: true }); $('tardios').append(late); }, 1500);
   let keys = 0;
   $('busca').addEventListener('keydown', (e) => { if (e.key === 'Enter') send({ search: $('busca').value, keys }); else keys++; });
   addEventListener('keydown', (e) => e.key.length > 1 && e.key !== 'Enter' && send({ key: e.key, ctrl: e.ctrlKey, on: e.target.id || e.target.tagName }));
   addEventListener('contextmenu', (e) => send({ menu: e.target.id || e.target.tagName }));
   addEventListener('dblclick', (e) => send({ double: e.target.id || e.target.tagName, shift: e.shiftKey }));
   const read = (input, kind) => input.addEventListener('change', async () => { const files = [];
     for (const file of input.files) files.push([file.name, file.size, (await file.text()).slice(0, 60)]); send({ [kind]: files }); });
   read($('documento'), 'file'); read($('oculto'), 'hidden');
   $('comprovante').onclick = () => $('oculto').click();`,
);

// Tudo o que depende do navegador, e não só da página: lista de opções, data, impressão, PDF, link de aplicativo, campo
// obrigatório, chave de acesso, copiar e colar. Os elementos têm lugar fixo, porque o teste clica pelo ponto da tela.
const place = (left, top, width = 260, height = 30) => `style="position:absolute;left:${left}px;top:${top}px;width:${width}px;height:${height}px;margin:0;padding:2px 6px;box-sizing:border-box"`;
const PAPEL = (name) => `<h1>${name}</h1><p>Aluno inventado</p><p><a href="https://${name.toLowerCase()}.test/">Conferir</a></p><img src="/janelas/logo.svg" width="60" height="60">`;
const BOLETO = Buffer.from(
  `%PDF-1.4
1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj
2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj
3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 400 300]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj
4 0 obj<</Length 47>>stream
BT /F1 18 Tf 40 200 Td (Boleto inventado) Tj ET
endstream endobj
5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj
trailer<</Root 1 0 R>>
%%EOF
`,
  'latin1',
);
const JANELAS = html(
  'Secretaria',
  `<select id="cidade" aria-label="Cidade" ${place(40, 80)}>${Array.from({ length: 60 }, (_, i) => `<option>Cidade ${i + 1}</option>`).join('')}<option>São Paulo</option><option>São Pedro</option></select>
   <select id="enfeitada" aria-label="Turno" ${place(40, 120).replace('style="', 'style="appearance:none;background:#eef;border:1px solid #88a;')}><option>Manhã</option><option>Tarde</option><option>Noite</option></select>
   <input id="data" type="date" aria-label="Nascimento" ${place(40, 160)}><input id="cpf" aria-label="CPF" ${place(40, 200)}>
   <button id="recibo" ${place(40, 240)}>Imprimir recibo</button><button id="pagina" ${place(40, 280)}>Imprimir página</button>
   <button id="outra" ${place(40, 320)}>Imprimir em outra janela</button><button id="quadro" ${place(40, 360)}>Imprimir em um quadro</button>
   <button id="boleto" ${place(40, 400)}>Abrir boleto</button><button id="boletoquadro" ${place(40, 440)}>Imprimir boleto</button>
   <a id="app" href="whatsapp://send?phone=1" ${place(40, 480)}>Chamar no aplicativo</a><a id="appaba" target="_blank" href="whatsapp://send?phone=1" ${place(320, 480)}>Chamar em outra aba</a>
   <button id="applocal" ${place(40, 520)}>Chamar por código</button><button id="appquadro" ${place(320, 520)}>Chamar por um quadro</button>
   <form id="ficha"><input id="nome" required aria-label="Nome do aluno" ${place(40, 560)}><button ${place(40, 600)}>Enviar ficha</button></form>
   <button id="chave" ${place(40, 640)}>Entrar com chave de acesso</button>
   <button id="copiar" ${place(320, 80)}>Copiar código</button>
   <div id="editor" contenteditable role="textbox" aria-label="Mensagem" ${place(700, 80, 400, 60).replace('style="', 'style="border:1px solid #999;')}></div>
   <textarea id="texto" aria-label="Observações" ${place(700, 160, 400, 60)}></textarea>
   <button id="livre" ${place(700, 240)}>0</button><p ${place(700, 300)}><a href="https://pagina.test/">A página inteira</a></p>`,
  `let line = Promise.resolve();
   const send = (data) => (line = line.then(() => fetch('/janelas/report', { method: 'POST', body: JSON.stringify(data) })).catch(() => {}));
   const $ = (id) => document.getElementById(id);
   for (const id of ['cidade', 'enfeitada']) $(id).onchange = (e) => send({ [id]: e.target.value, trusted: e.isTrusted });
   $('data').onchange = (e) => send({ data: e.target.value });
   // Máscara do tipo mais antigo: só anda com a tecla.
   $('cpf').onkeypress = () => setTimeout(() => { let v = cpf.value.replace(/\\D/g, ''); v = v.replace(/^(\\d{3})(\\d)/, '$1.$2').replace(/^(\\d{3}\\.\\d{3})(\\d)/, '$1.$2').replace(/(\\.\\d{3})(\\d)/, '$1-$2'); cpf.value = v; send({ cpf: v }); });
   $('recibo').onclick = () => { const all = document.body; const only = document.createElement('body'); only.innerHTML = ${JSON.stringify(PAPEL('Recibo'))};
     document.title = 'Recibo 12/2026'; all.replaceWith(only); window.print(); only.replaceWith(all); document.title = 'Secretaria'; };
   for (const kind of ['beforeprint', 'afterprint']) addEventListener(kind, () => send({ aviso: kind }));
   $('pagina').onclick = () => window.print();
   $('outra').onclick = () => { const w = window.open('', '_blank'); w.document.write('<title>Outra janela</title>' + ${JSON.stringify(PAPEL('Outra'))}); w.document.close(); w.print(); w.close(); };
   $('quadro').onclick = () => { const f = document.createElement('iframe'); f.hidden = true; f.srcdoc = '<title>Do quadro</title>' + ${JSON.stringify(PAPEL('Quadro'))};
     f.onload = () => { f.contentWindow.print(); f.remove(); }; document.body.append(f); };
   $('boleto').onclick = () => window.open('/janelas/boleto.pdf');
   $('boletoquadro').onclick = () => { const f = document.createElement('iframe'); f.src = '/janelas/boleto.pdf'; f.style = 'position:absolute;left:700px;top:360px;width:300px;height:200px';
     f.onload = () => f.contentWindow.print(); document.body.append(f); };
   $('applocal').onclick = () => { location.href = 'msteams:/l/chat'; };
   $('appquadro').onclick = () => { const f = document.createElement('iframe'); f.src = 'zoommtg://join'; f.hidden = true; document.body.append(f); };
   $('ficha').onsubmit = (e) => { e.preventDefault(); send({ ficha: nome.value }); };
   $('chave').onclick = () => { send({ chave: 'pedida' }); navigator.credentials.get({ publicKey: { challenge: new Uint8Array(16), timeout: 60000, rpId: 'localhost', allowCredentials: [] } }).catch(() => {}); };
   let copies = 0;
   $('copiar').onclick = () => navigator.clipboard.writeText('código ' + ++copies + '\\nsegunda linha');
   // Editor de mensagens: Enter envia, e o texto colado entra com as linhas que tinha.
   $('editor').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); send({ enviada: editor.innerText }); editor.textContent = ''; } };
   $('editor').onpaste = (e) => { e.preventDefault(); editor.innerText += e.clipboardData.getData('text/plain'); send({ colada: editor.innerText, real: e.isTrusted }); };
   $('texto').oninput = () => send({ texto: texto.value });
   $('livre').onclick = (e) => { e.target.textContent = +e.target.textContent + 1; send({ livre: +e.target.textContent }); };`,
);

// Sistemas que conferem o usuário e a senha, para a entrada automática. Por fora, cada um tem um formulário diferente.
const ACCOUNT = { user: 'ana@escola.test', password: 'Sénha 1 & "só" minha' };

// Formulário antigo: nomes dos campos em outra coluna, sem ligação com eles, uma lista de unidades e um botão de envio.
const PORTA = (user, wrong) =>
  html(
    'Secretaria',
    `<h1>Secretaria</h1>${wrong ? '<p role="alert">Usuário ou senha inválidos.</p>' : ''}<form id="Form1" method="post" action="/porta/entrar"><table>
     <tr><td>Usuário:</td><td><input id="txtLogin" name="ctl00$txtLogin" type="text" value="${user}"></td></tr>
     <tr><td>Senha:</td><td><input id="txtSenha" name="ctl00$txtSenha" type="password"></td></tr>
     <tr><td>Unidade:</td><td><select id="ddlUnidade" name="ctl00$ddlUnidade"><option value="1">Centro</option><option value="2">Norte</option></select></td></tr></table>
     <label><input id="chkLembrar" name="ctl00$chkLembrar" type="checkbox"> Lembrar de mim</label>
     <input id="btnok" name="ctl00$btnok" type="submit" value="Entrar"></form><a href="/porta/ajuda">Esqueci minha senha</a>`,
  );
const DENTRO = (title, items, button) => `<h1>${title}</h1><nav>${items.map((item) => `<a href="#${item}">${item}</a>`).join(' ')}</nav><button>${button}</button>`;

// Página única: os campos trocam de identificador a cada visita, o nome flutua por cima deles e o botão não envia
// formulário. Quem já entrou vê a tela de login por três segundos, enquanto a sessão é retomada.
const CLINICA = html(
  'Clínica',
  '<div id="app"></div>',
  `const key = Math.random().toString(36).slice(2, 8);
   const post = async (path, data) => (await fetch(path, { method: 'POST', body: JSON.stringify(data) })).json();
   const field = (name, type) => '<div style="position:relative;height:48px"><input id="' + name + '-' + key + '" type="' + type + '" style="position:absolute;top:0;left:0;width:260px;height:26px">'
     + '<label for="' + name + '-' + key + '" style="position:absolute;top:0;left:0;width:260px;height:44px;z-index:2;color:#777">' + (type === 'password' ? 'Senha' : 'Usuário') + '</label></div>';
   const inside = () => { app.innerHTML = ${JSON.stringify(DENTRO('Agenda de hoje', ['Pacientes', 'Orçamentos', 'Financeiro'], 'Nova consulta'))}; };
   const outside = () => { app.innerHTML = '<h1>Acesse a clínica</h1>' + field('usuario', 'text') + field('senha', 'password') + '<button type="button">Entrar</button><a href="#ajuda">Esqueci a senha</a>';
     const [user, password] = app.querySelectorAll('input');
     app.querySelector('button').onclick = async () => { const answer = await post('/clinica/entrar', { user: user.value, password: password.value });
       if (!answer.token) return alert('Usuário ou senha inválidos');
       if (answer.busy && !confirm('Já existe uma sessão aberta. Deseja continuar?')) return;
       localStorage.token = answer.token; inside(); }; };
   outside();
   if (localStorage.token) post('/clinica/sessao', { token: localStorage.token }).then((answer) => answer.ok && inside());`,
);

// O usuário vai em uma tela e a senha em outra, com o mesmo botão. Depois da primeira vez, o site só pede a senha.
const PASSOS = html(
  'Portal do aluno',
  '<div id="app"></div>',
  `const post = async (path, data) => (await fetch(path, { method: 'POST', body: JSON.stringify(data) })).json();
   const draw = (body, next) => { app.innerHTML = '<form>' + body + '<p id="erro" role="alert"></p><button>Continuar</button></form>'; const form = app.firstChild;
     form.onsubmit = (e) => { e.preventDefault(); next(form.querySelector('input').value); }; };
   const word = (user) => draw('<h1>Olá</h1><p>' + user + '</p><input type="password" autocomplete="current-password" aria-label="Digite sua senha">', async (password) => {
     const answer = await post('/passos/entrar', { user, password });
     if (!answer.token) { erro.textContent = 'Senha incorreta. Tente de novo.'; return; }
     localStorage.user = user; sessionStorage.token = answer.token; show(); });
   const show = () => { if (sessionStorage.token) app.innerHTML = ${JSON.stringify(DENTRO('Boletim', ['Notas', 'Faltas', 'Provas'], 'Falar com a escola'))};
     else if (localStorage.user) word(localStorage.user);
     else draw('<h1>Entrar</h1><input type="email" autocomplete="username" aria-label="E-mail da família">', (user) => setTimeout(() => word(user), 700)); };
   show();`,
);

// Página única que só lembra o login enquanto não é recarregada: um endereço digitado ou o botão de recarregar leva de volta à
// tela de entrada, e quem entra volta para onde estava. Ali o menu aparece antes do resto, que espera uma resposta demorada.
// Tem também uma página de dentro com campo de senha.
const RECARREGA = html(
  'Consultório',
  '<div id="app"></div>',
  `let token = null;
   let late = false;
   const post = async (path, data) => (await fetch(path, { method: 'POST', body: JSON.stringify(data) })).json();
   const to = (path) => { history.pushState(null, '', path); draw(); };
   const menu = '<nav><a href="/recarrega/pacientes">Pacientes</a><a href="/recarrega/agenda">Agenda</a><a href="/recarrega/conta">Minha conta</a></nav>';
   const draw = () => {
     const path = location.pathname;
     if (!token && path !== '/recarrega/entrar') return to('/recarrega/entrar?de=' + encodeURIComponent(path));
     if (!token) {
       app.innerHTML = '<h1>Entrar no consultório</h1><form><input aria-label="Usuário" placeholder="Usuário" autofocus><input type="password" aria-label="Senha" placeholder="Senha"><button>Acessar</button></form><a href="#ajuda">Esqueci a senha</a>';
       const [user, password] = app.querySelectorAll('input');
       user.focus();
       app.querySelector('form').onsubmit = async (e) => { e.preventDefault(); const answer = await post('/recarrega/sessao', { user: user.value, password: password.value });
         if (answer.token) { token = answer.token; const back = new URLSearchParams(location.search).get('de'); late = back !== '/recarrega/'; to(back); } };
       return;
     }
     if (path === '/recarrega/conta') app.innerHTML = '<h1>Trocar a senha</h1><input type="password" aria-label="Senha atual"><input type="password" aria-label="Senha nova"><button>Salvar</button>';
     else {
       app.innerHTML = '<h1>' + ({ '/recarrega/pacientes': 'Pacientes', '/recarrega/agenda': 'Agenda' }[path] || 'Início') + '</h1>' + menu;
       const rest = () => location.pathname === path && app.insertAdjacentHTML('beforeend', '<button>Nova consulta</button><button>Sair</button>');
       if (late) fetch('/recarrega/dados').then(rest); else rest();
       late = false;
     }
     for (const link of app.querySelectorAll('nav a')) link.onclick = (e) => { e.preventDefault(); to(link.getAttribute('href')); };
   };
   setTimeout(draw, 700);`,
);

// Carrega aos poucos, com uma barra que anda e uma tela que já tem título e botão. Só guarda o login quando termina: quem
// fecha antes perde o que fez. Com "?enfeite", há também uma barra que nunca sai do lugar.
const CARREGA = (turn, still) =>
  html(
    'Conversas',
    '<div id="app"></div>',
    `const steps = ${still ? 0 : 8};
     let joined = false;
     const done = () => { if (joined) localStorage.carregado = '${turn}';
       app.innerHTML = localStorage.carregado === '${turn}'
       ? '<h1>Conversas</h1><nav><a href="#g">Grupos</a><a href="#c">Contatos</a></nav><button>Nova conversa</button><button>Arquivadas</button>'
       : '<h1>Conecte o aparelho</h1><button id="ler">Ler o código</button><a href="#ajuda">Como conectar</a><a href="#termos">Termos</a>';
       ${still ? "app.insertAdjacentHTML('beforeend', '<p>Espaço usado</p><progress value=\\'40\\' max=\\'100\\'></progress>');" : ''}
       const ler = document.getElementById('ler'); if (ler) ler.onclick = () => { joined = true; load(); }; };
     const load = () => { let at = 0;
       app.innerHTML = '<h1>Organizando as mensagens</h1><button>Cancelar</button><progress value="0" max="8" style="width:300px"></progress>';
       const step = () => { if (at >= steps) return done(); app.querySelector('progress').value = ++at; setTimeout(step, 700); }; step(); };
     load();`,
  );

// Quando a sessão acaba, passa por uma página que não é a de dentro nem a de login, enquanto limpa o que guardou.
const SAIDA = (inside) =>
  html(
    'Mensageiro',
    inside
      ? '<h1>Caixa de entrada</h1><nav><a href="#e">Enviadas</a><a href="#r">Rascunhos</a></nav><button>Escrever</button><button>Marcar como lida</button>'
      : '<div id="app"><h1>Sua sessão terminou</h1><a href="#inicio">Página inicial</a></div>',
    inside
      ? ''
      : `const draw = () => { app.innerHTML = '<h1>Entrar no mensageiro</h1><form method="post" action="/saida/entrar"><input name="user" aria-label="Usuário" autofocus><input name="password" type="password" aria-label="Senha"><button>Entrar</button></form><a href="#ajuda">Precisa de ajuda?</a>'; };
         ${inside === null ? 'draw();' : "fetch('/saida/limpar', { method: 'POST' }).then(draw);"}`,
  );

// Sistema de duas partes: uma casca em um endereço, que sempre parece a de dentro, e as páginas antigas em outro endereço do
// mesmo site, dentro de um quadro. A sessão da parte antiga vence sozinha. Aí o quadro avisa a casca, que leva a página
// inteira à tela de login, e quem entra volta para a página que tinha pedido. A lista antiga tem um campo de senha minúsculo,
// posto ali só para o navegador não oferecer a senha guardada.
const CASCA = (old) =>
  html(
    'Escola',
    '<div id="app"></div>',
    `const to = (path) => { history.pushState(null, '', path); draw(); };
     const menu = '<nav><a href="/casca/">Início</a><a href="/casca/cadastros/alunos">Alunos</a><a href="/casca/cadastros/turmas">Turmas</a></nav>'
       + '<button>Novo cadastro</button><input aria-label="Pesquisar" placeholder="Pesquisar">';
     const draw = () => {
       const list = { '/casca/cadastros/alunos': 'alunos', '/casca/cadastros/turmas': 'turmas' }[location.pathname];
       app.innerHTML = menu + (list ? '<iframe title="Lista" src="${old}/antigo/' + list + '?embedded=1" style="width:900px;height:320px;border:0"></iframe>' : '<h1>Bem-vinda</h1><p>3 avisos novos</p>');
       for (const link of app.querySelectorAll('nav a')) link.onclick = (e) => { e.preventDefault(); to(link.getAttribute('href')); };
     };
     addEventListener('message', (e) => { if (e.origin === '${old}' && e.data === 'entrar') location.href = '${old}/antigo/entrar?de=' + encodeURIComponent(location.pathname); });
     addEventListener('popstate', draw);
     draw();`,
  );
const ANTIGO = {
  entrar: (back, wrong) =>
    html(
      'Escola',
      `<h1>Entrar na escola</h1>${wrong ? '<p role="alert">Usuário ou senha inválidos.</p>' : ''}<form method="post" action="/antigo/entrar?de=${encodeURIComponent(back)}">
       <input id="txtLogin" name="txtLogin" aria-label="Usuário" autofocus><input id="txtSenha" name="txtSenha" type="password" aria-label="Senha">
       <input id="btnok" type="submit" value="Entrar"></form><a href="/antigo/ajuda">Esqueci minha senha</a>`,
    ),
  lista: (name) =>
    html(
      name,
      `<h1>${name}</h1><form><input name="nome" aria-label="Nome ou matrícula">
       <input type="password" name="lembrada" style="width:8px;height:6px;padding:0;border:0;display:inline-block">
       <select name="situacao" aria-label="Situação"><option>(Selecione)</option><option>Ativo</option></select>
       <input type="submit" value="Filtrar"></form><table><tr><th>Nome</th><th>Situação</th></tr></table>`,
    ),
  fora: html('Escola', '<p>Sessão expirada.</p>', `if (parent !== self) parent.postMessage('entrar', '*'); else location.replace('/antigo/entrar');`),
};

// Envios que o site recusa de jeitos diferentes, e outros que não são recusa.
const RECUSA = (port, gate) =>
  html(
    'Atendimento',
    `<h1>Atendimento</h1><button id="codigo">Pedir código</button><button id="antes">Pedir por outro endereço</button>
     <button id="explica">Entrar com senha errada</button><button id="consulta">Consultar</button><button id="medidor">Medir acesso</button><p id="fim">pronto</p>`,
    `const send = (url, how = {}) => () => { fim.textContent = 'enviando'; return fetch(url, { method: 'POST', ...how }).catch(() => {}).then(() => (fim.textContent = 'pronto')); };
     codigo.onclick = send('/recusa/bloqueado');
     antes.onclick = send('http://127.0.0.1:${gate}/envio', { headers: { 'content-type': 'application/json' }, body: '{}' });
     explica.onclick = send('/recusa/explica');
     consulta.onclick = send('/recusa/bloqueado', { method: 'GET' });
     medidor.onclick = send('http://localhost:${port}/recusa/bloqueado');`,
  );

// Um site feito em Flutter: a tela inteira é uma imagem, e o endereço é o mesmo dentro e fora. Os campos só existem na página
// depois que alguém aperta o botão escondido que descreve a tela para um leitor de telas. Quem manda neles é o programa do
// site, que só ouve um campo algum tempo depois do clique: o que entrou antes se perde. No jeito antigo, o botão fica dentro do
// componente e o campo da senha só esconde o texto quando o programa o assume. No novo, ele já nasce assim, e a cópia da senha
// que sobra na página fica em um campo comum. Com "bare", o campo da senha mostra o que se digita. Com "kept", o site lembra
// o usuário e a senha de quem marcou "lembrar meus dados": os campos não têm nome, o que ele lembra aparece só na imagem e
// só chega a um campo quando o programa o assume, e entrar é clicar no botão.
const DESENHO = (bare, kept) => `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Ponto</title></head><body style="margin:0"><script>
  const novo = location.search === '?novo';
  const bare = ${!!bare};
  const kept = ${JSON.stringify(kept || null)};
  const make = (tag, parent, about = {}) => { const el = document.createElement(tag); for (const key in about) el.setAttribute(key, about[key]); parent.append(el); return el; };
  const at = (x, y, w, h) => 'position:absolute;left:' + x + 'px;top:' + y + 'px;width:' + w + 'px;height:' + h + 'px;';
  const OUTSIDE = kept
    ? [['field', 'Usuário', 460, 160, 360, 50], ['field', 'Senha', 460, 230, 360, 50], ['button', '', 775, 235, 40, 40], ['field', 'Unidade', 460, 300, 360, 50],
      ['check', 'Lembrar meus dados', 460, 365, 220, 30], ['button', 'Versão antiga', 460, 415, 170, 40], ['button', 'Entrar', 650, 415, 170, 40],
      ['button', 'Esqueci minha senha', 560, 475, 160, 30]]
    : [['field', 'Usuário', 460, 200, 360, 50], ['field', 'Senha', 460, 270, 360, 50], ['button', 'Mostrar senha', 775, 275, 40, 40],
      ['button', 'Entrar', 590, 345, 100, 40], ['button', 'Esqueci minha senha', 560, 400, 160, 30]];
  const INSIDE = [['field', 'Buscar funcionário', 460, 100, 360, 50], ['button', 'Limpar', 775, 105, 40, 40],
    ['button', 'Registrar ponto', 460, 200, 160, 40], ['button', 'Espelho de ponto', 460, 260, 160, 40], ['button', 'Sair', 460, 320, 160, 40]];
  const known = kept ? { 'Usuário': kept.user, Senha: kept.password, Unidade: kept.unit } : {}; // o que o programa do site sabe de cada campo
  const heard = (name) => known[name];
  const inputs = new Map();
  let screen = OUTSIDE, described = false, listening = null, wanted = null, canvas, copies, host;
  const field = (name) => inputs.get(name);
  // O meio de um campo ou de um botão da tela, para quem testa clicar nele como uma pessoa.
  const spot = (name) => { const [, , x, y, w, h] = screen.find((one) => one[1] === name); return [x + w / 2, y + h / 2]; };
  const listen = (name) => {
    listening = name;
    const el = described ? field(name) : make('input', make('form', copies));
    el.setAttribute('autocomplete', 'off'); el.setAttribute('autocorrect', 'on');
    if (name === 'Senha' && !bare) el.type = 'password';
    el.value = known[name] || '';
    el.oninput = () => (known[name] = el.value);
    el.focus();
  };
  const focus = (name) => { if (name === wanted || name === listening) return; wanted = name; setTimeout(() => wanted === name && ((wanted = null), listen(name)), 200); };
  const draw = () => {
    const pen = canvas.getContext('2d'); pen.clearRect(0, 0, 1366, 768); pen.font = '16px sans-serif'; host.replaceChildren(); inputs.clear();
    for (const [kind, name, x, y, w, h] of screen) {
      // O que o site lembra de um campo só existe na imagem.
      const drawn = kind === 'field' && kept && screen === OUTSIDE ? (name === 'Senha' ? '•'.repeat(String(known[name] || '').length) : known[name] || '') : name;
      pen.strokeRect(x, y, w, h); pen.fillText(drawn, x + 10, y + 28);
      if (!described) continue;
      // O campo com um botão dentro deixa o mouse passar.
      const holds = screen.some((other) => other[0] === 'button' && other[2] > x && other[2] < x + w && other[3] >= y && other[3] < y + h);
      const about = kind === 'button' ? { role: 'button', ...(name ? { 'aria-label': name } : {}) } : kind === 'check' ? { role: 'checkbox', 'aria-checked': 'true', 'aria-label': name } : {};
      const node = make('flt-semantics', host, { style: at(x, y, w, h) + 'pointer-events:' + (kind === 'field' && holds ? 'none' : 'all'), ...about });
      if (kind !== 'field') continue;
      const named = kept && screen === OUTSIDE ? {} : { 'aria-label': name };
      const input = make('input', node, { ...named, 'data-semantics-role': 'text-field', autocomplete: 'off', autocorrect: 'off', style: at(0, 0, w, h) + 'box-sizing:border-box' });
      inputs.set(name, input);
      if (novo && name === 'Senha' && !bare) input.type = 'password';
      input.onfocus = () => focus(name);
    }
  };
  const enter = async () => {
    const answer = await (await fetch('/desenho/entrar', { method: 'POST', body: JSON.stringify({ user: known['Usuário'] || '', password: known.Senha || '' }) })).json();
    if (!answer.token) return;
    copies.replaceChildren();
    for (const name of novo || !described ? ['Usuário', 'Senha'] : []) {
      const copy = make('input', make('form', copies), { style: 'width:0;height:0;padding:0;border:0' });
      if (!described && name === 'Senha') copy.type = 'password';
      copy.value = known[name];
    }
    listening = null; screen = INSIDE; draw();
  };
  setTimeout(() => {
    const view = make('flutter-view', document.body, { style: 'position:absolute;inset:0' });
    const pane = make('flt-glass-pane', view).attachShadow({ mode: 'open' });
    canvas = make('canvas', pane, { width: 1366, height: 768 });
    copies = make('flt-text-editing-host', view);
    host = make('flt-semantics-host', view, { style: 'position:absolute;left:0;top:0' });
    const button = make('flt-semantics-placeholder', novo ? document.body : pane, { role: 'button', tabindex: '0', 'aria-label': 'Enable accessibility', style: at(-1, -1, 1, 1) });
    button.addEventListener('click', () => { described = true; button.remove(); draw(); });
    view.addEventListener('pointerup', (e) => {
      const hit = screen.findLast(([, , x, y, w, h]) => e.clientX >= x && e.clientX < x + w && e.clientY >= y && e.clientY < y + h);
      if (!hit) return;
      if (hit[0] === 'field') focus(hit[1]);
      else if (hit[1] === 'Entrar') enter();
    });
    draw();
  }, 600);
</script></body></html>`;

// Ícones feitos com letras de uma fonte própria, como fazem muitos sistemas.
const ICONES = html(
  'Vendas',
  `<h1>Vendas</h1><nav><a href="#apps"><i>\ue001</i> Aplicativos</a><a href="#pedidos">Pedidos <i>\uf054</i></a></nav>
   <button id="so"><i>\ue8b8</i></button><p><i>\uf007</i></p><p>Total do dia: 12</p>`,
  "so.onclick = () => (document.title = 'clicado');",
);

function startSites() {
  const reports = [];
  const hits = [];
  const generation = { senha: 1, sessao: 1, qr: 1, codigo: 1, lento: 1, porta: 1, clinica: 1, carrega: 1, saida: 1, casca: 1, antigo: 1 };
  const account = { ...ACCOUNT, busy: false, bare: false, kept: null, astray: false };
  let scanned = false;
  let broken = true;
  let gate = 0; // porta de um endereço do mesmo site que recusa tudo, até a consulta que o navegador faz antes de enviar
  let annex = 0; // porta do endereço em que ficam as páginas antigas do sistema de duas partes
  const valid = (req, name) => new RegExp(`(^|; )${name}=ok${generation[name]}(;|$)`).test(req.headers.cookie || '');
  const body = (req) =>
    new Promise((resolve) => {
      let text = '';
      req.on('data', (chunk) => (text += chunk));
      req.on('end', () => resolve(text));
    });
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://site');
    const path = url.pathname;
    hits.push(`${req.method} ${path}`);
    const page = (text, headers = {}) => {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', ...headers });
      res.end(text);
    };
    const go = (to, headers = {}) => {
      res.writeHead(303, { location: to, ...headers });
      res.end();
    };
    const json = (data, headers = {}) => {
      res.writeHead(200, { 'content-type': 'application/json', ...headers });
      res.end(JSON.stringify(data));
    };

    // Senha com cookie que dura (senha) e com cookie que some ao fechar o navegador (sessao).
    for (const name of ['senha', 'sessao']) {
      const base = '/' + name;
      if (!path.startsWith(base + '/') && path !== base) continue;
      const keep = name === 'senha' ? '; Max-Age=86400' : '';
      if (path === base + '/login' && req.method === 'POST') {
        const form = new URLSearchParams(await body(req));
        reports.push({ site: name, user: form.get('user'), password: form.get('password') });
        return go(base + '/', { 'set-cookie': `${name}=ok${generation[name]}; Path=${base}${keep}` });
      }
      if (path === base + '/sair') return go(base + '/login', { 'set-cookie': `${name}=; Path=${base}; Max-Age=0` });
      if (path === base + '/login' || path === base + '/ajuda') return valid(req, name) ? go(base + '/') : page(LOGIN(base));
      if (!valid(req, name)) return go(base + '/login');
      return page(APP(base, path === base + '/' ? 'Painel da escola' : 'Lista de ' + path.split('/')[2]));
    }

    // Sistemas que conferem o usuário e a senha.
    if (path === '/porta/entrar' && req.method === 'POST') {
      const form = new URLSearchParams(await body(req));
      const [user, password, unit] = ['txtLogin', 'txtSenha', 'ddlUnidade'].map((name) => form.get('ctl00$' + name));
      reports.push({ site: 'porta', user, password, unit, keep: form.get('ctl00$chkLembrar') });
      await sleep(400);
      if (user !== account.user || password !== account.password || unit !== '2') return go('/porta/entrar?erro=' + encodeURIComponent(user));
      return go('/porta/', { 'set-cookie': `porta=ok${generation.porta}; Path=/porta; Max-Age=86400` });
    }
    if (path === '/porta/' && valid(req, 'porta')) return page(html('Secretaria', DENTRO('Secretaria da escola', ['Alunos', 'Turmas', 'Boletos'], 'Nova matrícula')));
    if (path === '/porta/entrar') return page(PORTA(url.searchParams.get('erro') || '', url.searchParams.has('erro')));
    if (path === '/porta/') return go('/porta/entrar');
    if (path === '/clinica/' || path === '/passos/') return page(path === '/clinica/' ? CLINICA : PASSOS);
    if (path === '/clinica/entrar' || path === '/passos/entrar') {
      const { user, password } = JSON.parse(await body(req));
      reports.push({ site: path.split('/')[1], user, password });
      await sleep(900);
      return json(user === account.user && password === account.password ? { token: `ok${generation.clinica}`, busy: account.busy } : {});
    }
    if (path === '/clinica/sessao') {
      const { token } = JSON.parse(await body(req));
      await sleep(3000);
      return json({ ok: token === `ok${generation.clinica}` });
    }

    if (path === '/recarrega/dados') {
      await sleep(5000);
      return json({});
    }
    if (path.startsWith('/recarrega/')) {
      if (req.method !== 'POST') return page(RECARREGA);
      const { user, password } = JSON.parse(await body(req));
      reports.push({ site: 'recarrega', user, password });
      await sleep(400);
      return json(user === account.user && password === account.password ? { token: 'ok' } : {});
    }
    if (path === '/carrega/') return page(CARREGA(generation.carrega, url.searchParams.has('enfeite')));
    if (path === '/saida/limpar') {
      await sleep(5000);
      return json({ ok: true });
    }
    if (path === '/saida/entrar') {
      const form = new URLSearchParams(await body(req));
      reports.push({ site: 'saida', user: form.get('user'), password: form.get('password') });
      return go('/saida/', { 'set-cookie': `saida=ok${generation.saida}; Path=/saida; Max-Age=86400` });
    }
    // Quem nunca entrou vê direto a tela de login.
    if (path === '/saida/') return page(SAIDA(valid(req, 'saida') || (/saida=/.test(req.headers.cookie || '') ? false : null)));

    if (path === '/recusa/') return page(RECUSA(port(), gate));
    if (path === '/recusa/bloqueado') {
      res.writeHead(403, { 'content-type': 'text/html' });
      return res.end('<h1>Bloqueado</h1>');
    }
    if (path === '/recusa/explica') {
      res.writeHead(403, { 'content-type': 'application/json' });
      return res.end('{"erro":"Senha incorreta"}');
    }
    if (path === '/icones/') return page(ICONES);
    if (path === '/desenho/') return page(DESENHO(account.bare, account.kept));
    if (path === '/desenho/entrar') {
      const { user, password } = JSON.parse(await body(req));
      reports.push({ site: 'desenho', user, password });
      return json(user === account.user && password === account.password ? { token: 'ok' } : {});
    }

    // Senha e, em seguida, um código que muda a cada vez.
    if (path === '/duplo/' && req.method === 'POST') {
      const form = new URLSearchParams(await body(req));
      if (form.has('code')) return form.get('code') === '123456' ? go('/duplo/app') : go('/duplo/');
      reports.push({ site: 'duplo', user: form.get('user'), password: form.get('password') });
      if (form.get('user') !== account.user || form.get('password') !== account.password) return go('/duplo/');
      return page(html('Confirme', '<h1>Confirme que é você</h1><form method="post"><input name="code" type="password" aria-label="Código de verificação" autofocus><button>Confirmar</button></form>'));
    }
    if (path === '/duplo/') return page(LOGIN('/duplo').replace('/duplo/login', '/duplo/'));
    if (path === '/duplo/app') return page(html('Estoque', DENTRO('Estoque', ['Produtos', 'Pedidos', 'Fornecedores'], 'Nova entrada')));

    // Site que abre um aviso antes de mostrar qualquer coisa.
    if (path === '/aviso/') return page(LOGIN('/senha').replace('<header>', "<script>alert('Sistema em manutenção no domingo')</script><header>"));

    // Login que só vale enquanto a aba existe: o site pede de novo a cada abertura.
    if (path === '/toda-vez/') {
      return page(
        html(
          'Clínica',
          `<div id="fora"><h1>Entrar na clínica</h1><form id="f"><input id="u" aria-label="Usuário" placeholder="Usuário" autofocus>
           <input type="password" aria-label="Senha" placeholder="Senha"><button>Acessar</button></form></div>
           <div id="dentro" hidden><h1>Agenda de hoje</h1><nav><a href="#p">Pacientes</a><a href="#o">Orçamentos</a></nav>
           <button>Nova consulta</button><button>Sair da clínica</button></div>`,
          `const show = () => { const inside = !!sessionStorage.dentro; fora.hidden = inside; dentro.hidden = !inside; };
           f.onsubmit = (e) => { e.preventDefault(); sessionStorage.dentro = '1'; show(); }; show();`,
        ),
      );
    }

    // QR: a página espera o "celular" (o teste chama /qr/scan).
    if (path === '/qr/scan') {
      scanned = true;
      return json({ ok: true });
    }
    if (path === '/qr/status') {
      if (!scanned) return json({ in: false });
      scanned = false;
      return json({ in: true }, { 'set-cookie': `qr=ok${generation.qr}; Path=/qr; Max-Age=86400` });
    }
    if (path === '/qr/') {
      if (valid(req, 'qr')) {
        return page(
          html(
            'Mensagens',
            `<h1>Conversas</h1><button>Nova conversa</button><button>Menu</button><button>Status</button>
             <input aria-label="Pesquisar" placeholder="Pesquisar"><p>Maria: oi</p><p>João: até amanhã</p>`,
          ),
        );
      }
      return page(
        html(
          'Mensagens',
          `<h1>Escaneie para entrar</h1><canvas id="c" width="220" height="220"></canvas>
           <a href="#telefone">Entrar com número de telefone</a><a href="#ajuda">Precisa de ajuda?</a>`,
          `const c = document.getElementById('c').getContext('2d');
           for (let y = 0; y < 22; y++) for (let x = 0; x < 22; x++) if ((x * 7 + y * 13 + x * y) % 3 === 0) c.fillRect(x * 10, y * 10, 10, 10);
           setInterval(async () => { const r = await (await fetch('/qr/status')).json(); if (r.in) location.reload(); }, 400);`,
        ),
      );
    }

    // Código em duas telas: e-mail, depois o código recebido.
    if (path.startsWith('/codigo/')) {
      if (path === '/codigo/' && req.method === 'POST') {
        await body(req);
        return go('/codigo/confirmar');
      }
      if (path === '/codigo/confirmar' && req.method === 'POST') {
        const form = new URLSearchParams(await body(req));
        if (form.get('code') !== '123456') return go('/codigo/confirmar');
        return go('/codigo/app', { 'set-cookie': `codigo=ok${generation.codigo}; Path=/codigo; Max-Age=86400` });
      }
      if (valid(req, 'codigo')) {
        if (path !== '/codigo/app') return go('/codigo/app');
        return page(html('Bem-vindo', '<h1>Bem-vindo</h1><nav><a href="#a">Pedidos</a><a href="#b">Clientes</a></nav><button>Novo pedido</button>'));
      }
      if (path === '/codigo/confirmar') {
        return page(
          html('Digite o código', '<h1>Digite o código</h1><form method="post"><input name="code" aria-label="Código" autofocus><button>Confirmar</button></form>'),
        );
      }
      if (path !== '/codigo/') return go('/codigo/');
      return page(
        html('Entrar com e-mail', '<h1>Entrar com e-mail</h1><form method="post"><input name="email" aria-label="Seu e-mail" autofocus><button>Enviar código</button></form>'),
      );
    }

    if (path === '/igual/') return page(html('Portal', '<h1>Portal</h1><a href="#ajuda">Ajuda</a><button>Continuar</button>'));

    // Site que derruba a conexão até o teste dizer que ele voltou (o Chromium tenta de novo sozinho algumas vezes).
    if (path === '/instavel/') {
      if (broken) return req.socket.destroy();
      return page(LOGIN('/senha'));
    }

    // Página que monta a tela de login só depois de um tempo, como os sistemas feitos em uma página só.
    if (path === '/lento/') {
      return page(
        html(
          'Sistema lento',
          '<div id="app"><p>Carregando…</p></div>',
          `const turn = '${generation.lento}';
           const draw = () => { app.innerHTML = localStorage.dentro === turn
             ? '<h1>Mural</h1><nav><a href="#t">Turmas</a><a href="#n">Notas</a></nav><button>Novo recado</button><button>Encerrar</button>'
             : '<h1>Identifique-se</h1><form id="f"><input aria-label="Matrícula" autofocus><input type="password" aria-label="Senha"><button>Prosseguir</button></form>';
             const f = document.getElementById('f'); if (f) { f.querySelector('input').focus(); f.onsubmit = (e) => { e.preventDefault(); localStorage.dentro = turn; draw(); }; } };
           setTimeout(draw, 2200);`,
        ),
      );
    }

    if (path === '/abas/') {
      return page(
        html('Abas', '<h1>Abas</h1><a id="nova" href="/abas/segunda" target="_blank" style="position:absolute;left:40px;top:140px;width:220px;height:30px">Abrir relatório</a>'),
      );
    }
    if (path === '/abas/segunda') {
      return page(
        html(
          'Relatório',
          `<h1>Relatório</h1><button onclick="window.close()" style="position:absolute;left:40px;top:140px;width:220px;height:40px">Fechar relatório</button>
           <input aria-label="Filtro" autofocus style="position:absolute;left:40px;top:220px;width:300px">`,
        ),
      );
    }

    if (path === '/eco/') return page(ECO);
    if (path === '/eco/report') {
      reports.push({ site: 'eco', ...JSON.parse((await body(req)) || '{}') });
      return json({ ok: true });
    }

    if (path === '/operar/') return page(OPERAR);
    if (path === '/operar/report') {
      reports.push({ site: 'operar', ...JSON.parse((await body(req)) || '{}') });
      return json({ ok: true });
    }
    if (path === '/operar/quadro') {
      return page(
        html(
          'Quadro',
          '<input id="campo" aria-label="Campo do quadro"><button id="enviar">Enviar do quadro</button><p>Aviso do quadro: reunião na sexta</p>',
          `enviar.onclick = () => fetch('/operar/report', { method: 'POST', body: JSON.stringify({ frame: campo.value }) });`,
        ),
      );
    }
    if (path === '/operar/detalhe') return page(html('Detalhe do aluno', '<h1>Detalhe do aluno</h1><p>Aluno inventado, turma da tarde</p><a href="/operar/">Voltar ao cadastro</a>'));
    if (path === '/operar/relatorio') return page(html('Relatório da turma', '<h1>Relatório da turma</h1><p>Média 8,5</p>'));
    if (path === '/operar/boletim.csv') {
      // Nome com acento, do jeito que os sites mandam.
      res.writeHead(200, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="boletim.csv"; filename*=UTF-8''boletim%20de%20mar%C3%A7o.csv` });
      return res.end(BOLETIM);
    }
    if (path === '/operar/enorme.bin') {
      // Arquivo que não acaba tão cedo: chega aos poucos, uns 6 MB por segundo.
      res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-disposition': 'attachment; filename="enorme.bin"' });
      const piece = Buffer.alloc(256 * 1024, 1);
      let sent = 0;
      const timer = setInterval(() => {
        if (sent >= 80 * 1048576 || res.destroyed) {
          clearInterval(timer);
          return res.end();
        }
        sent += piece.length;
        res.write(piece);
      }, 40);
      res.on('close', () => clearInterval(timer));
      return;
    }

    if (path.startsWith('/quem/')) {
      const { 'user-agent': agent, 'sec-ch-ua': brands } = req.headers;
      if (path === '/quem/report') reports.push({ site: 'quem', ...JSON.parse(await body(req)) });
      else reports.push({ site: 'quem', asked: path, agent, brands });
      if (path === '/quem/') return page(QUEM);
      return page(path === '/quem/worker.js' ? QUEM_WORKER : path === '/quem/service.js' ? QUEM_SERVICE : '', { 'content-type': 'text/javascript; charset=utf-8' });
    }
    if (path === '/janelas/') return page(JANELAS, { 'set-cookie': 'janelas=ok; Path=/janelas' });
    if (path === '/janelas/report') {
      reports.push({ site: 'janelas', ...JSON.parse((await body(req)) || '{}') });
      return json({ ok: true });
    }
    if (path === '/janelas/logo.svg') {
      // A figura do recibo só vem para quem está dentro do sistema.
      reports.push({ site: 'janelas', logo: /janelas=ok/.test(req.headers.cookie || '') });
      res.writeHead(200, { 'content-type': 'image/svg+xml', 'cache-control': 'no-store' });
      return res.end('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4" fill="#2456a6"/></svg>');
    }
    if (path === '/janelas/boleto.pdf') {
      res.writeHead(200, { 'content-type': 'application/pdf' });
      return res.end(BOLETO);
    }

    if (path === '/arquivos/') {
      return page(
        html(
          'Arquivos',
          `<h1>Arquivos</h1><a href="/arquivos/planilha.csv" style="position:absolute;left:40px;top:140px;width:220px;height:30px">Baixar planilha</a>
           <input type="file" aria-label="Enviar documento" style="position:absolute;left:40px;top:200px;width:300px;height:40px">`,
        ),
      );
    }
    if (path === '/arquivos/planilha.csv') {
      res.writeHead(200, { 'content-type': 'text/csv', 'content-disposition': 'attachment; filename="planilha.csv"' });
      return res.end('nome;nota\nAluno inventado;10\n');
    }

    // Página que consome memória até onde deixarem.
    if (path === '/pesada/') {
      return page(
        html('Pesada', '<h1>Pesada</h1><p id="n">0 MB</p>', `const kept = []; const limit = ${Number(url.searchParams.get('mb')) || 3000};
          const more = () => { for (let i = 0; i < 4; i++) { const part = new Uint8Array(16 * 1048576); part.fill(7); kept.push(part); }
          n.textContent = kept.length * 16 + ' MB'; if (kept.length * 16 < limit) setTimeout(more, 30); }; setTimeout(more, 500);`),
      );
    }
    if (path === '/grande/') {
      const rows = Array.from(
        { length: 4000 },
        (_, i) => `<tr><td>Aluno ${i}</td><td><a href="#${i}">Abrir ${i}</a></td><td><button>Editar ${i}</button></td><td><input aria-label="Nota ${i}"></td></tr>`,
      ).join('');
      return page(html('Grande', `<h1>Relatório grande</h1><table>${rows}</table>`));
    }

    // A casca do sistema de duas partes. Sem a sessão dela, a tela de login fica no outro endereço.
    if (path.startsWith('/casca/')) {
      const old = `http://127.0.0.1:${annex}`;
      return valid(req, 'casca') ? page(CASCA(old)) : go(`${old}/antigo/entrar?de=${encodeURIComponent(path)}`);
    }

    res.writeHead(404, { 'content-type': 'text/plain' });
    res.end('not found');
  });
  const port = () => server.address().port;
  // As páginas antigas do sistema de duas partes: a tela de login, que confere o usuário e a senha e volta para a página
  // pedida, e as listas, que só abrem com a sessão desta parte.
  const old = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://site');
    const path = url.pathname;
    hits.push(`${req.method} ${path}`);
    const page = (text) => {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      res.end(text);
    };
    const go = (to, headers = {}) => {
      res.writeHead(303, { location: to, ...headers });
      res.end();
    };
    const asked = url.searchParams.get('de') || '';
    const back = asked.startsWith('/casca/') ? asked : '/casca/';
    if (path === '/antigo/entrar' && req.method === 'POST') {
      const form = new URLSearchParams(await body(req));
      const [user, password] = [form.get('txtLogin'), form.get('txtSenha')];
      reports.push({ site: 'casca', user, password });
      await sleep(300);
      if (user !== account.user || password !== account.password) return go('/antigo/entrar?erro=1&de=' + encodeURIComponent(back));
      const cookies = ['casca', 'antigo'].map((name) => `${name}=ok${generation[name]}; Path=/${name}; Max-Age=86400`);
      // "astray": o site manda quem entrou para outra lista, que ninguém tinha pedido.
      return go(`http://127.0.0.1:${port()}${account.astray ? '/casca/cadastros/turmas' : back}`, { 'set-cookie': cookies });
    }
    if (path === '/antigo/entrar') return page(ANTIGO.entrar(back, url.searchParams.has('erro')));
    const list = { '/antigo/alunos': 'Alunos', '/antigo/turmas': 'Turmas' }[path];
    if (list) return page(valid(req, 'antigo') ? ANTIGO.lista(list) : ANTIGO.fora);
    res.writeHead(404, { 'content-type': 'text/plain' });
    res.end('not found');
  });
  const wall = http.createServer((req, res) => {
    hits.push(`${req.method} recusado`);
    res.writeHead(403, { 'content-type': 'text/html' });
    res.end('<h1>Bloqueado</h1>');
  });
  return new Promise((resolve) => {
    wall.listen(0, '127.0.0.1', () => (gate = wall.address().port));
    old.listen(0, '127.0.0.1', () => (annex = old.address().port));
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({
        port,
        url: (path) => `http://127.0.0.1:${port}${path}`,
        reports,
        hits,
        gate: () => gate,
        annex: () => annex,
        scan: () => (scanned = true),
        account,
        // Cada teste começa sem os relatos do anterior.
        reset() {
          Object.assign(account, ACCOUNT, { busy: false, bare: false, kept: null, astray: false });
          reports.length = 0;
          hits.length = 0;
          broken = true;
        },
        heal: () => (broken = false),
        // O site esquece quem estava dentro, como quando a sessão vence.
        forget: (name) => generation[name]++,
        eco: (key) => reports.filter((r) => r.site === 'eco' && key in r).map((r) => r[key]),
        operar: (key) => reports.filter((r) => r.site === 'operar' && key in r).map((r) => r[key]),
        quem: (key) => reports.filter((r) => r.site === 'quem' && key in r).map((r) => r[key]),
        janelas: (key) => reports.filter((r) => r.site === 'janelas' && key in r).map((r) => r[key]),
        close: () => {
          wall.closeAllConnections();
          wall.close();
          old.closeAllConnections();
          old.close();
          return new Promise((done) => (server.closeAllConnections(), server.close(done)));
        },
      });
    });
  });
}

// Proxy de mentira: registra por onde o navegador saiu e leva todo endereço aos sites de mentira.
function startProxy(port) {
  const seen = [];
  const proxy = http.createServer((req, res) => {
    // Quem só quer saber se ele responde não vai a site nenhum.
    if (req.url === '*') return res.end();
    seen.push(req.url);
    const target = new URL(req.url);
    const forward = http.request(
      { host: '127.0.0.1', port, path: target.pathname + target.search, method: req.method, headers: req.headers },
      (answer) => {
        res.writeHead(answer.statusCode, answer.headers);
        answer.pipe(res);
      },
    );
    forward.on('error', () => res.destroy());
    req.pipe(forward);
  });
  // Conexão cifrada não tem destino aqui: basta saber que alguém a pediu.
  proxy.on('connect', (req, socket) => {
    seen.push(req.url);
    socket.destroy();
  });
  return new Promise((resolve) => {
    proxy.listen(0, '127.0.0.1', () => {
      resolve({
        url: `http://127.0.0.1:${proxy.address().port}`,
        seen,
        close: () => new Promise((done) => (proxy.closeAllConnections(), proxy.close(done))),
      });
    });
  });
}

// O mesmo, em SOCKS5: recebe o nome do site e a porta, e liga quem pediu aos sites de mentira.
function startSocks(port) {
  const seen = [];
  const sockets = new Set();
  const server = net.createServer((socket) => {
    sockets.add(socket);
    socket.on('error', () => {});
    socket.on('close', () => sockets.delete(socket));
    let heard = Buffer.alloc(0);
    let greeted = false;
    socket.on('data', function talk(chunk) {
      heard = Buffer.concat([heard, chunk]);
      if (!greeted) {
        if (heard.length < 2 || heard.length < 2 + heard[1]) return;
        heard = heard.subarray(2 + heard[1]);
        greeted = true;
        socket.write(Buffer.from([5, 0]));
      }
      if (heard.length < 5 || heard.length < 7 + heard[4]) return;
      socket.off('data', talk);
      const end = 5 + heard[4];
      seen.push(`${heard.toString('latin1', 5, end)}:${heard.readUInt16BE(end)}`);
      const site = net.connect(port, '127.0.0.1', () => {
        socket.write(Buffer.from([5, 0, 0, 1, 0, 0, 0, 0, 0, 0]));
        site.write(heard.subarray(end + 2));
        socket.pipe(site).pipe(socket);
      });
      site.on('error', () => socket.destroy());
      socket.on('close', () => site.destroy());
    });
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve({
        url: `socks5://127.0.0.1:${server.address().port}`,
        seen,
        close: () => new Promise((done) => (sockets.forEach((socket) => socket.destroy()), server.close(done))),
      });
    });
  });
}

module.exports = { startSites, startProxy, startSocks, ACCOUNT, BOLETIM, BOLETO };
