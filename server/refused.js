'use strict';
// Percebe quando o site recusa um envio feito pela tela, como o pedido do código de acesso que não sai porque o site
// bloqueia o endereço de internet desta máquina. A tela do site costuma ficar parada, sem dizer nada.

// Respostas de quem barra o pedido antes do sistema: um filtro, um limite ou um bloqueio por endereço.
const BLOCKED = new Set([403, 406, 429, 451]);
// Terminações de dois nomes, como em "exemplo.com.br".
const SHARED = new Set(['ac', 'co', 'com', 'edu', 'gov', 'mil', 'net', 'org']);
const QUIET = 60000;

// O site de um endereço: "api.exemplo.com.br" e "www.exemplo.com.br" são o mesmo.
function siteOf(address) {
  let host;
  try {
    host = new URL(address).hostname;
  } catch {
    return '';
  }
  if (/^[\d.]+$/.test(host) || host.startsWith('[')) return host;
  const parts = host.split('.');
  const shared = parts.length > 2 && parts.at(-1).length === 2 && SHARED.has(parts.at(-2));
  return parts.slice(shared ? -3 : -2).join('.');
}

// home() é o endereço cadastrado, e tell({ host, status }) recebe cada recusa, uma por minuto de cada endereço.
function createRefused({ home, tell, now = Date.now }) {
  const told = new Map();

  // Só os envios do próprio site. Uma consulta recusada, um anúncio ou um medidor de acesso não impedem ninguém de trabalhar.
  function counts(request) {
    if (['GET', 'HEAD', 'OPTIONS'].includes(request.method()) || !['document', 'xhr', 'fetch'].includes(request.resourceType())) return false;
    const site = siteOf(request.url());
    return !!site && site === siteOf(home());
  }

  function report(request, status) {
    const { host } = new URL(request.url());
    if (now() - (told.get(host) ?? -Infinity) < QUIET) return;
    told.set(host, now());
    tell({ host, status });
  }

  return {
    // Um sistema que recusa explicando responde em JSON e mostra o próprio aviso, como o de senha errada.
    answered(response) {
      const status = response.status();
      if (!BLOCKED.has(status) || !counts(response.request())) return;
      if (/\bjson\b/i.test(response.headers()['content-type'] || '')) return;
      report(response.request(), status);
    },
    // O navegador não chegou a enviar: o site recusou a consulta que ele faz antes, e por isso não há código. Um pedido
    // que o próprio site cancelou, ou que caiu com a conexão, traz outro motivo.
    failed(request) {
      const { errorText } = request.failure() || {};
      if (errorText === 'net::ERR_FAILED' && counts(request)) report(request, null);
    },
  };
}

module.exports = { createRefused, siteOf };
