'use strict';
// Reconhece a tela de fora (pedindo login) e a tela de dentro de um sistema, sem saber nada do site.

// Roda dentro da página, em cada quadro. Precisa ser autossuficiente.
// Devolve só rótulos de campos, botões, links e títulos. Nunca o que foi digitado.
function collect() {
  const limit = { field: 40, button: 80, link: 80, title: 30 };
  const count = { field: 0, button: 0, link: 0, title: 0 };
  const items = [];
  let password = false;
  let seen = 0;
  const shown = (el) => {
    const box = el.getBoundingClientRect();
    if (box.width < 2 || box.height < 2) return false;
    const style = getComputedStyle(el);
    return style.visibility !== 'hidden' && style.display !== 'none';
  };
  const hint = (el) =>
    el.getAttribute('aria-label') ||
    el.getAttribute('placeholder') ||
    el.getAttribute('title') ||
    el.getAttribute('name') ||
    el.id ||
    '';
  const say = (kind, label) => {
    const text = String(label || '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80);
    if (!text) return;
    count[kind]++;
    items.push(kind + ':' + text);
  };
  const visit = (root) => {
    for (const el of root.querySelectorAll('*')) {
      if (++seen > 20000) return;
      if (el.shadowRoot) visit(el.shadowRoot);
      const tag = el.localName;
      const role = el.getAttribute('role');
      if (tag === 'input') {
        const type = (el.getAttribute('type') || 'text').toLowerCase();
        if (type === 'hidden' || !shown(el)) continue;
        if (type === 'password') password = true;
        if (['submit', 'button', 'image', 'reset'].includes(type)) {
          if (count.button < limit.button) say('button', el.value || hint(el));
        } else if (count.field < limit.field) say('field', type + ' ' + hint(el));
        continue;
      }
      let kind = null;
      if (tag === 'textarea' || tag === 'select' || role === 'textbox' || role === 'combobox') kind = 'field';
      else if (tag === 'button' || role === 'button' || role === 'tab' || role === 'menuitem') kind = 'button';
      else if ((tag === 'a' && el.hasAttribute('href')) || role === 'link') kind = 'link';
      else if (tag === 'h1' || tag === 'h2' || tag === 'h3' || role === 'heading') kind = 'title';
      if (!kind || count[kind] >= limit[kind] || !shown(el)) continue;
      if (kind === 'field') say(kind, tag + ' ' + hint(el));
      else {
        const image = el.querySelector('img[alt]');
        say(kind, el.getAttribute('aria-label') || el.innerText || el.getAttribute('title') || (image && image.alt));
      }
    }
  };
  visit(document);
  return { password, items };
}

// Números mudam a cada visita ("3 mensagens", datas, contadores). Viram um marcador.
function label(text) {
  return String(text)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\d+([.,:/-]\d+)*/g, '#')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60);
}

// Endereço sem a parte que muda a cada visita. A rota depois de "#/" entra, porque muitos sistemas navegam por ela.
function place(address) {
  try {
    const url = new URL(address);
    const route = /^#!?\//.test(url.hash) ? url.hash.replace(/[?&=].*$/, '').replace(/\/+$/, '') : '';
    return url.origin + url.pathname.replace(/\/+$/, '') + route;
  } catch {
    return '';
  }
}

function shape(raw) {
  const features = [];
  for (const item of raw.items || []) {
    const at = item.indexOf(':');
    const text = item.slice(0, at + 1) + label(item.slice(at + 1));
    if (text.length > at + 1 && !features.includes(text)) features.push(text);
    if (features.length >= 220) break;
  }
  return {
    where: place(raw.url),
    title: label(raw.title || ''),
    password: !!raw.password,
    features,
    at: Date.now(),
  };
}

function alike(a, b) {
  const one = new Set(a.features);
  const two = new Set(b.features);
  if (!one.size && !two.size) return a.where === b.where ? 1 : 0;
  let both = 0;
  for (const f of one) if (two.has(f)) both++;
  return both / (one.size + two.size - both);
}

// Quanto de uma tela está em outra: a parte dos rótulos da primeira que a segunda também tem. Serve para achar uma tela de
// login dentro de uma página maior, em que "alike" daria pouco.
function within(a, b) {
  if (!a.features.length) return 0;
  const other = new Set(b.features);
  return a.features.filter((f) => other.has(f)).length / a.features.length;
}

// Pontos a favor de "fora" e de "dentro", comparando com um par de telas guardadas.
function evidence(now, outside, inside) {
  const current = new Set(now.features);
  if (!inside) {
    const same = now.where === outside.where;
    const close = alike(now, outside);
    if (same && outside.features.length >= 3 && close >= 0.7) return { out: 3, in: 0 };
    if (same && now.password && outside.password && close >= 0.4) return { out: 3, in: 0 };
    return { out: 0, in: 0 };
  }
  const insideSet = new Set(inside.features);
  const outsideSet = new Set(outside.features);
  const onlyOutside = outside.features.filter((f) => !insideSet.has(f));
  const onlyInside = inside.features.filter((f) => !outsideSet.has(f));
  const present = (list) => (list.length >= 2 ? list.filter((f) => current.has(f)).length / list.length : null);
  const fromOutside = present(onlyOutside);
  const fromInside = present(onlyInside);
  let out = 0;
  let within = 0;
  if (fromOutside !== null) out += fromOutside >= 0.6 ? 2 : fromOutside >= 0.35 ? 1 : 0;
  if (fromInside !== null) within += fromInside >= 0.5 ? 2 : fromInside >= 0.2 ? 1 : 0;
  if (outside.where !== inside.where) {
    if (now.where === outside.where) out += 2;
    else if (now.where === inside.where) within += 2;
  }
  // Um campo de senha na tela, quando o exemplo de dentro não tem nenhum, vale mesmo se a tela de fora guardada for outra:
  // há sites que pedem o usuário em uma tela e a senha em outra.
  if (!inside.password) {
    if (now.password) out += 2;
    else if (outside.password) within += 1;
  }
  return { out, in: within };
}

// Compara a tela atual com as telas guardadas. Na dúvida, diz que está em dúvida.
function judge(now, outside = [], inside = []) {
  let best = { out: 0, in: 0 };
  // Com um aviso do site na frente só se conhece o endereço, e ele sozinho não prova nada.
  if (now && !now.blocked && outside.length) {
    for (const o of outside) {
      for (const i of inside.length ? inside : [null]) {
        const found = evidence(now, o, i);
        if (Math.abs(found.out - found.in) > Math.abs(best.out - best.in)) best = found;
      }
    }
  }
  let verdict = 'unsure';
  if (best.out >= 2 && best.out - best.in >= 2) verdict = 'outside';
  else if (best.in >= 2 && best.in - best.out >= 2) verdict = 'inside';
  return { verdict, outside: best.out, inside: best.in };
}

// Guarda até três exemplos de cada tela. Um exemplo quase igual a outro o substitui.
function remember(list, shot, max = 3) {
  const kept = (list || []).filter((old) => !(old.where === shot.where && alike(old, shot) >= 0.85));
  return [shot, ...kept].slice(0, max);
}

module.exports = { collect, shape, place, label, alike, within, judge, remember };
