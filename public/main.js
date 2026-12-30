import { $, $$, el, api, attempt, onForm, animate, fitCanvas, num, toast } from './core.js';

// Order and steps checked for colour-blind readers on this background; every use also carries its name
const COLOURS = { edu: '#338ced', health: '#e76624', roads: '#00a888', water: '#d28e05', power: '#e24d8b', green: '#0aac23', culture: '#9887ef' };
const canvas = $('canvas'), list = $('.sectors');
let data, chosen, votes = {};
const billions = n => `${num(Math.round(n / 100) / 10)} مليار`;

// ---- Money leaves the treasury as coins; each stream is as wide as its share ----
const coins = [];
function streams(w, h) {
  const box = canvas.getBoundingClientRect(), mouth = h * .5, from = { x: w - Math.min(90, w * .4) };
  let y = h / 2 - mouth / 2;
  return data.sectors.map((s, i) => {
    const r = list.children[i].getBoundingClientRect(), share = s.amount / data.total, size = mouth * share;
    const flow = { s, x0: from.x, a: y, b: y + size, x1: 0, c: r.top - box.top, d: r.bottom - box.top };
    y += size;
    return flow;
  });
}
const curve = (f, p, t) => {
  const e = t * t * (3 - 2 * t), start = f.a + (f.b - f.a) * p, end = f.c + (f.d - f.c) * p;
  return [f.x0 + (f.x1 - f.x0) * t, start + (end - start) * e];
};
animate(canvas, t => {
  if (!data) return;
  const { ctx, w, h } = fitCanvas(canvas), flows = streams(w, h);
  for (const f of flows) {
    const off = chosen && chosen !== f.s.id, middle = (f.x0 + f.x1) / 2;
    ctx.globalAlpha = off ? .13 : .42; ctx.fillStyle = COLOURS[f.s.id];
    ctx.beginPath(); ctx.moveTo(f.x0, f.a + .5); ctx.bezierCurveTo(middle, f.a, middle, f.c, f.x1, f.c); ctx.lineTo(f.x1, f.d); ctx.bezierCurveTo(middle, f.d, middle, f.b, f.x0, f.b - .5); ctx.fill();
  }
  if (!coins.length) for (let i = 0; i < 260; i++) {
    let pick = Math.random() * data.total, k = 0;
    while ((pick -= data.sectors[k].amount) > 0) k++;
    coins.push({ k, p: .06 + Math.random() * .88, o: Math.random(), v: .07 + Math.random() * .06 });
  }
  for (const c of coins) {
    const f = flows[c.k], at = (c.o + t * c.v) % 1, [x, y] = curve(f, c.p, at);
    ctx.globalAlpha = (chosen && chosen !== f.s.id ? .15 : .95) * Math.min(1, at * 12, (1 - at) * 12);
    ctx.fillStyle = '#F5B83D'; ctx.beginPath(); ctx.ellipse(x, y, 3.6 * Math.abs(Math.cos(t * 2 + c.o * 9)) + .7, 3.6, 0, 0, 7); ctx.fill();
  }
  ctx.globalAlpha = 1;
  const x = flows[0].x0, top = flows[0].a - 12, height = flows.at(-1).b - flows[0].a + 24; // the chest
  ctx.fillStyle = '#F5B83D'; ctx.beginPath(); ctx.roundRect(x, top, w - x, height, [0, 14, 14, 0]); ctx.fill();
  ctx.fillStyle = '#24102F'; ctx.textAlign = 'center'; ctx.direction = 'rtl'; ctx.font = `800 ${w < 200 ? 11 : 17}px Almarai, sans-serif`;
  ctx.fillText('الخزينة', x + (w - x) / 2, h / 2 + 5);
});

function projects(id) {
  chosen = id;
  $$('button', list).forEach((b, i) => b.setAttribute('aria-pressed', String(data.sectors[i].id === id)));
  const bar = (label, value, colour) => el('div', { class: 'bar' }, label, el('i', { style: { '--p': value + '%', '--k': colour } }), `${value}%`);
  $('.projects h2').textContent = 'مشاريع ' + data.sectors.find(s => s.id === id).name;
  $('.list').replaceChildren(...data.projects.filter(p => p.sector === id).map(p => el('article', { class: 'project ' + p.risk },
    el('header', {}, el('b', {}, p.name), el('span', {}, billions(p.cost))), bar('المصروف', Math.round((p.spent / p.cost) * 100), '#F5B83D'), bar('الإنجاز', p.progress, '#F7ECF5'), el('p', { class: 'flag' }, p.riskLabel))));
}

const spent = () => Object.values(votes).reduce((sum, n) => sum + n * n, 0);
function ballot() {
  const left = data.credits - spent();
  $('.credits').textContent = `بقي لك ${left} نقطة`;
  $('.rows').replaceChildren(...data.sectors.map(s => {
    const n = votes[s.id] ?? 0, next = (n + 1) ** 2 - n ** 2;
    const change = by => { votes[s.id] = n + by; ballot(); $(`[data-key="${s.id}${by}"]`)?.focus(); };
    return el('div', { class: 'row' }, el('span', {}, s.name), el('div', { class: 'pick' },
      el('div', { class: 'square', style: { '--n': Math.max(n, 1), '--c': COLOURS[s.id] }, title: `${n * n} نقطة` }, Array.from({ length: n * n }, () => el('i'))),
      el('button', { type: 'button', 'data-key': s.id + 1, 'aria-label': `زد صوتاً: ${s.name}`, disabled: next > left, onclick: () => change(1) }, '+'), el('output', {}, n),
      el('button', { type: 'button', 'data-key': s.id + -1, 'aria-label': `أنقص صوتاً: ${s.name}`, disabled: !n, onclick: () => change(-1) }, '−')));
  }));
}
function result(tally) {
  $('.result').replaceChildren(el('h2', {}, `رأي ${num(tally.ballots)} مشارك`), el('p', {}, 'الأبيض ما خُصّص فعلاً، والملوّن ما يريده الناس.'),
    ...data.sectors.map(s => {
      const real = (s.amount / data.total) * 100, want = tally.sectors.find(t => t.id === s.id).share * 100;
      const line = (p, k) => el('div', {}, el('i', { style: { '--p': p.toFixed(1) + '%', '--k': k } }), el('small', {}, Math.round(p) + '%'));
      return el('div', { class: 'cmp' }, el('span', {}, s.name), el('div', { style: { display: 'grid', gap: '0' } }, line(real, '#F7ECF5'), line(want, COLOURS[s.id])));
    }));
}
onForm($('#ballot'), async () => { result(await api('/ballot', { votes: Object.fromEntries(Object.entries(votes).filter(([, n]) => n)) }, 'PUT')); toast('سُجّل تصويتك، وتستطيع تغييره متى أردت'); });

attempt(async () => {
  data = await api('/budget');
  votes = data.mine ?? { edu: 5, health: 4 };
  $('.lead').textContent = `${num(data.total / 1000)} مليار دينار في موازنة محافظة افتراضية. اضغط على أي قطاع لترى أين صُرفت.`;
  list.append(...data.sectors.map(s => el('button', { style: { '--n': s.amount, '--c': COLOURS[s.id] }, onclick: () => projects(s.id) }, el('b', {}, s.name), billions(s.amount))));
  projects('edu'); ballot(); result(data.tally);
});
