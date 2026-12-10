// Corsa: piano e diario di Vittoria ed Ema.
// I dati arrivano cifrati (data/dati.enc.json, AES-GCM con chiave PBKDF2 dalla password)
// e vengono decifrati solo sul telefono. Sul dispositivo restano: password, chiave
// derivata, atleta scelto e le sedute segnate a mano.
(() => {
'use strict';
const VERSION = '1.0.5';
const T = { P: 'Body Pump', R: 'Riposo', S: 'Body Step', Q: 'Qualità', F: 'Corsa facile', L: 'Lungo', G: 'Gara', N: 'Libero', X: 'Extra', C: 'Calcio', W: 'Pesi' };
const SH = { P: 'Pump', R: 'Riposo', S: 'Step', Q: 'Qualità', F: 'Facile', L: 'Lungo', G: 'Gara', N: '', X: 'Extra', C: 'Calcio', W: 'Pesi' };
const RUN = new Set(['Q', 'F', 'L', 'G']);
const GG = ['lun', 'mar', 'mer', 'gio', 'ven', 'sab', 'dom'];
const GGL = ['Lunedì', 'Martedì', 'Mercoledì', 'Giovedì', 'Venerdì', 'Sabato', 'Domenica'];
const MM = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];
const MML = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
const LS = { pw: 'corsa-pw', key: 'corsa-key', who: 'corsa-atleta', mark: 'corsa-segnati' };

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = (x, d = 1) => (x == null ? '' : Number(x).toLocaleString('it-IT', { maximumFractionDigits: d }));
const ls = {
  get(k, def) { try { const v = localStorage.getItem(k); return v == null ? def : JSON.parse(v); } catch { return def; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
  del(k) { try { localStorage.removeItem(k); } catch {} },
};

// date locali in formato AAAA-MM-GG
const pd = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const add = (s, n) => { const d = pd(s); d.setDate(d.getDate() + n); return iso(d); };
const dow = (s) => (pd(s).getDay() + 6) % 7;
const monday = (s) => add(s, -dow(s));
const today = () => iso(new Date());
const fmtShort = (s) => { const d = pd(s); return `${GG[dow(s)]} ${d.getDate()} ${MM[d.getMonth()]}`; };
const fmtLong = (s) => { const d = pd(s); return `${GGL[dow(s)]} ${d.getDate()} ${MML[d.getMonth()]}`; };
const days = (a, b) => Math.round((pd(b) - pd(a)) / 864e5);

// ---------- cifratura ----------
const b64d = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const b64e = (u8) => btoa(String.fromCharCode(...u8));
async function keyFor(env, pw) {
  const cached = ls.get(LS.key, null);
  if (cached && cached.salt === env.salt && cached.iter === env.iter) {
    return crypto.subtle.importKey('raw', b64d(cached.raw), 'AES-GCM', false, ['decrypt']);
  }
  if (!pw) return null;
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: b64d(env.salt), iterations: env.iter }, base, { name: 'AES-GCM', length: 256 }, true, ['decrypt']);
  return key;
}
async function decrypt(env, pw) {
  const key = await keyFor(env, pw);
  if (!key) throw new Error('nokey');
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64d(env.iv) }, key, b64d(env.ct));
  if (key.extractable) {
    const raw = new Uint8Array(await crypto.subtle.exportKey('raw', key));
    ls.set(LS.key, { salt: env.salt, iter: env.iter, raw: b64e(raw) });
  }
  return JSON.parse(new TextDecoder().decode(pt));
}
async function fetchEnv() {
  const r = await fetch('data/dati.enc.json', { cache: 'no-cache' });
  if (!r.ok) throw new Error('http ' + r.status);
  return r.json();
}

// ---------- stato ----------
let D = null; // dati decifrati
let who = ls.get(LS.who, 'vittoria');
let weekOff = 0;
let marks = ls.get(LS.mark, {});

function sedutaFor(s, chi) {
  if (!s) return null;
  if (chi !== 'vittoria' && (s.tipo === 'P' || s.tipo === 'S')) {
    return { ...s, tipo: 'N', testo: 'Libero', nota: `${T[s.tipo]} di Vittoria: giorno libero o allenamento tuo` };
  }
  return s;
}
// giorno effettivo per l'atleta: un giorno di riposo/libero con un'attività extra (calcio…) diventa
// un allenamento fatto; un giorno libero con una voce di riposo nel diario diventa riposo
function planDay(data, chi) {
  const base = D.sedute.find((x) => x.data === data);
  if (!base) return null;
  // sedute personali dell'atleta (es. il calcio di Ema, giorno variabile) al posto di quella comune
  const ov = (D.sedute_atleta?.[chi] || []).find((x) => x.data === data);
  const s = ov ? { ...base, nota: '', ...ov } : sedutaFor(base, chi);
  if (!isRest(s)) return s;
  const xs = extras(data, chi);
  if (xs.length) return { ...s, tipo: 'X', testo: xs.map((e) => e.titolo).join(' + '), nota: 'Allenamento extra', extra: true };
  if (s.tipo === 'N' && D.diario.some((e) => e.chi === chi && e.data === data && e.tipo === 'R')) return { ...s, tipo: 'R', testo: 'Riposo', nota: '' };
  return s;
}
const entries = (chi) => D.diario.filter((e) => e.chi === chi);
function entryFor(data, chi) {
  const es = D.diario.filter((e) => e.chi === chi && e.tipo !== 'X' && (e.seduta === data || (!e.seduta && e.data === data)));
  return es.find((e) => e.seduta === data) || es[0] || null;
}
// attività extra (calcio, calcetto, padel…): non contano per il piano ma si vedono nel giorno
const extras = (data, chi) => D.diario.filter((e) => e.chi === chi && e.tipo === 'X' && e.data === data && (!e.seduta || e.seduta === e.data));
function extraLine(e) {
  const bits = [e.durata, e.km ? num(e.km, 2) + ' km' : '', e.fc_media ? 'FC ' + e.fc_media + (e.fc_max ? '/' + e.fc_max : '') : ''].filter(Boolean).join(' · ');
  return `<span class="x">+ ${esc(e.titolo)}${bits ? ' · ' + esc(bits) : ''}</span>`;
}
const isRest = (s) => !s || s.tipo === 'R' || s.tipo === 'N';
const markKey = (chi, data) => `${chi}|${data}`;

// stato di una seduta: done | miss | today | fut | rest
function status(s, chi) {
  const t = today();
  const e = entryFor(s.data, chi);
  const m = !!marks[markKey(chi, s.data)];
  if (s.extra) return { st: s.data <= t ? 'done' : 'fut', e: extras(s.data, chi)[0], m };
  if (isRest(s)) return { st: 'rest', e, m };
  if (e && e.esito === 'saltato') return { st: s.data <= t ? 'miss' : 'fut', e, m };
  if (e || m) return { st: 'done', e, m };
  if (s.data < t) return { st: 'miss', e, m };
  if (s.data === t) return { st: 'today', e, m };
  return { st: 'fut', e, m };
}

function stats(chi) {
  const t = today();
  const all = D.sedute.map((s) => planDay(s.data, chi)).filter((s) => !isRest(s));
  const plan = all.filter((s) => !s.extra); // le sedute previste dal piano
  const due = all.filter((s) => s.data < t || (s.data === t && status(s, chi).st === 'done'));
  const done = due.filter((s) => status(s, chi).st === 'done'); // comprese le attività extra
  let streak = 0;
  for (let i = due.length - 1; i >= 0; i--) { if (status(due[i], chi).st === 'done') streak++; else break; }
  const start = D.settimane[0].dal;
  const es = entries(chi);
  const km = es.filter((e) => e.data >= start && e.km).reduce((a, e) => a + e.km, 0);
  const wk = monday(t);
  const kmWeek = es.filter((e) => e.data >= wk && e.data <= add(wk, 6) && e.km).reduce((a, e) => a + e.km, 0);
  const thr = D.atleti[chi]?.fc_facile;
  const easy = es.filter((e) => e.data >= start && (e.tipo === 'F' || e.tipo === 'L') && e.fc_media);
  const easyOk = easy.filter((e) => e.fc_media <= thr);
  return { plan, due, done, streak, km, kmWeek, easy, easyOk, thr, pct: due.length ? Math.min(100, Math.round((done.length / due.length) * 100)) : null };
}

// ---------- pezzi di interfaccia ----------
const color = (k) => (k === 'R' || k === 'N' ? 'var(--R)' : `var(--${k})`);
const pill = (k) => `<span class="pill ${k}" style="${k === 'R' || k === 'N' ? '' : `background:${color(k)}`}">${T[k]}</span>`;

function entryHtml(e, { titolo = true } = {}) {
  if (!e) return '';
  const kv = [];
  if (e.km) kv.push(`<span><b>${num(e.km, 2)}</b> km</span>`);
  if (e.durata) kv.push(`<span><b>${esc(e.durata)}</b></span>`);
  if (e.ritmo_lavoro) kv.push(`<span>lavoro <b>${esc(e.ritmo_lavoro)}</b></span>`);
  else if (e.ritmo) kv.push(`<span><b>${esc(e.ritmo)}</b> /km</span>`);
  if (e.ritmo_lavoro && e.ritmo) kv.push(`<span>media ${esc(e.ritmo)}</span>`);
  if (e.fc_media || e.fc_max) kv.push(`<span>FC <b>${e.fc_media ?? '–'}</b> / ${e.fc_max ?? '–'}</span>`);
  return `${titolo ? `<div><b>${esc(e.titolo)}</b></div>` : ''}${kv.length ? `<div class="kv">${kv.join('')}</div>` : ''}${e.dettagli ? `<div class="c mute" style="font-size:14px">${esc(e.dettagli)}</div>` : ''}${e.commento ? `<div class="cm">${esc(e.commento)}</div>` : ''}`;
}

function verdict(s, e, chi) {
  if (!e || !RUN.has(s.tipo)) return '';
  const thr = D.atleti[chi]?.fc_facile;
  if ((s.tipo === 'F' || s.tipo === 'L') && e.fc_media && thr) {
    return e.fc_media <= thr ? `<span class="ok">Facile rispettato (FC ${e.fc_media} ≤ ${thr})</span>` : `<span class="ko">Troppo forte per un facile (FC ${e.fc_media} > ${thr})</span>`;
  }
  if (e.rispettato === true) return '<span class="ok">Obiettivo della seduta rispettato</span>';
  if (e.rispettato === false) return '<span class="ko">Fuori dall\'obiettivo della seduta</span>';
  return '';
}

function targetFor(s) {
  if (!s || !D.ritmi) return '';
  const k = s.tipo === 'L' ? 'F' : s.tipo;
  const r = D.ritmi.find((x) => x.tipo === k);
  if (!r) return '';
  return `<div class="target">Ritmo: <b>${esc(r.valore)}</b> /km <span class="mute">· ${esc(r.nota)}</span></div>`;
}

function markBtn(s, chi) {
  const st = status(s, chi);
  if (st.st === 'rest' || st.e || s.data > today()) return '';
  const on = st.m;
  return `<button class="btn${on ? ' on' : ''}" data-mark="${s.data}">${on ? '✓ Segnato su questo telefono' : 'Segna come fatto'}</button>`;
}

// ---------- viste ----------
function vOggi() {
  const t = today(), chi = who, a = stats(chi);
  const s = planDay(t, chi);
  const g = D.gara, dd = days(t, g.data);
  const st = s ? status(s, chi) : null;
  let card;
  if (!s) {
    const first = D.settimane[0].dal;
    card = `<div class="today"><div class="lab">Oggi</div><div class="big">${t < first ? 'Il piano parte ' + fmtShort(first) : 'Piano concluso'}</div></div>`;
  } else {
    const e = st.e;
    let res = '';
    if (st.st === 'done' && e) res = `<div class="res">${verdict(s, e, chi) ? `<div>${verdict(s, e, chi)}</div>` : '<div class="ok" style="color:var(--F);font-weight:700">Fatto ✓</div>'}${entryHtml(e, { titolo: false })}</div>`;
    else if (st.st === 'done') res = '<div class="res"><span class="ok">Fatto ✓ (segnato su questo telefono)</span></div>';
    card = `<div class="today" style="--c:${color(s.tipo)}"><div class="lab">Oggi · ${fmtShort(t)}</div><div class="big">${esc(s.testo)}</div>${pill(s.tipo)}${s.nota ? `<div class="n" style="margin-top:6px">${esc(s.nota)}</div>` : ''}${RUN.has(s.tipo) ? targetFor(s) : ''}${res}${(s.extra ? [] : extras(t, chi)).map((x) => `<div class="xs">${extraLine(x)}${x.dettagli ? `<span class="n">${esc(x.dettagli)}</span>` : ''}</div>`).join('')}${st.st !== 'done' ? markBtn(s, chi) : (st.m && !st.e ? markBtn(s, chi) : '')}</div>`;
  }
  // prossime sedute
  const nexts = [];
  for (let i = 1; i <= 7 && nexts.length < 2; i++) {
    const n = planDay(add(t, i), chi);
    if (n && !isRest(n)) nexts.push(n);
  }
  const nextHtml = nexts.map((n) => `<div class="day"><div class="d">${GG[dow(n.data)]} ${pd(n.data).getDate()}<small>${MM[pd(n.data).getMonth()]}</small></div><div class="p">${pill(n.tipo)}</div><div class="t">${esc(n.testo)}${n.nota ? `<span class="n">${esc(n.nota)}</span>` : ''}</div><div class="st"></div></div>`).join('');
  const last = entries(chi).filter((e) => e.tipo !== 'R' && e.data <= t).sort((x, y) => y.data.localeCompare(x.data))[0];
  const tip = D.consiglio?.[chi];
  return `
  <section class="band hero"><div class="eyebrow">${fmtLong(t)}</div><h1>${esc(g.titolo)}</h1>
    <div class="stats">
      <div><b>${dd > 0 ? dd : dd === 0 ? 'Oggi!' : 'Fatta'}</b><span>${dd >= 0 ? 'giorni alla gara' : 'gara corsa'}</span></div>
      <div><b>${a.pct == null ? '–' : a.pct + '%'}</b><span>piano rispettato</span></div>
      <div><b>${a.done.length}/${a.plan.length}</b><span>sedute fatte</span></div>
      <div><b>${num(a.kmWeek)}</b><span>km questa settimana</span></div>
    </div></section>
  <section class="band">${card}
    ${tip ? `<div class="today next" style="--c:var(--red)"><div class="lab">Consiglio del coach</div><div>${esc(tip)}</div></div>` : ''}
  </section>
  ${nextHtml ? `<section class="band" style="padding-top:0"><h2>Prossime sedute</h2>${nextHtml}</section>` : ''}
  ${last ? `<section class="band" style="padding-top:0"><h2>Ultimo allenamento</h2><div class="log" style="border-top:0;padding-top:0"><div class="h"><b>${esc(last.titolo)}</b><span>${fmtShort(last.data)}</span></div>${entryHtml(last, { titolo: false })}</div></section>` : ''}`;
}

function vSettimana() {
  const t = today(), chi = who;
  const first = D.settimane[0].dal, lastW = D.settimane[D.settimane.length - 1].dal;
  let base = monday(t);
  if (base < first) base = first;
  if (base > lastW) base = lastW;
  const wk = add(base, weekOff * 7);
  const w = D.settimane.find((x) => x.dal === wk);
  const rows = [];
  for (let i = 0; i < 7; i++) {
    const d = add(wk, i);
    const s = planDay(d, chi);
    if (!s) continue;
    const st = status(s, chi);
    const icon = { done: '✅', miss: '✗', today: '◉', fut: '○', rest: '–' }[st.st];
    const e = st.e;
    let r = '';
    if (e && RUN.has(s.tipo)) {
      const bits = [e.km ? num(e.km, 2) + ' km' : '', e.ritmo_lavoro ? 'lavoro ' + e.ritmo_lavoro : e.ritmo ? e.ritmo + '/km' : '', e.fc_media ? 'FC ' + e.fc_media : ''].filter(Boolean).join(' · ');
      const v = verdict(s, e, chi);
      r = `<span class="r${v.includes('ko') ? ' warn' : ''}">${esc(bits)}</span>${v ? `<span class="n">${v.replace(/<[^>]+>/g, '')}</span>` : ''}`;
    } else if (e && s.tipo === 'C') {
      r = `<span class="r">${esc([e.durata, e.km ? num(e.km, 2) + ' km' : '', e.fc_media ? 'FC ' + e.fc_media + (e.fc_max ? '/' + e.fc_max : '') : ''].filter(Boolean).join(' · '))}</span>`;
    } else if (s.extra) {
      r = extras(d, chi).map((x) => `<span class="r">${esc([x.durata, x.km ? num(x.km, 2) + ' km' : '', x.fc_media ? 'FC ' + x.fc_media + (x.fc_max ? '/' + x.fc_max : '') : ''].filter(Boolean).join(' · '))}</span>`).join('');
    } else if (st.st === 'done' && st.m) r = '<span class="r">Segnato su questo telefono</span>';
    else if (st.st === 'done' && e) r = `<span class="r">Fatto</span>`;
    else if (st.st === 'miss') r = '<span class="n">Non registrato</span>';
    rows.push(`<div class="day${d === t ? ' is-today' : ''}${st.st === 'miss' ? ' past miss' : ''}"><div class="d">${GG[i]} ${pd(d).getDate()}<small>${MM[pd(d).getMonth()]}</small></div><div class="p">${pill(s.tipo)}</div><div class="t">${esc(s.testo)}${s.nota ? `<span class="n">${esc(s.nota)}</span>` : ''}${r}${s.extra ? '' : extras(d, chi).map(extraLine).join('')}${st.st === 'miss' || (st.st === 'today') || (st.m && !e) ? markBtn(s, chi) : ''}</div><div class="st">${icon}</div></div>`);
  }
  const canPrev = wk > first, canNext = wk < lastW;
  return `<section class="band">
    <div class="wnav"><button data-wk="-1" ${canPrev ? '' : 'disabled style="opacity:.3"'} aria-label="Settimana prima">‹</button>
    <div class="wt"><b>${w ? 'Settimana ' + w.n : 'Settimana'}</b><span>${fmtShort(wk)} – ${fmtShort(add(wk, 6))}${w?.tag ? ' · ' + esc(w.tag) : ''}</span></div>
    <button data-wk="1" ${canNext ? '' : 'disabled style="opacity:.3"'} aria-label="Settimana dopo">›</button></div>
    ${rows.join('')}</section>`;
}

function vAndamento() {
  const t = today(), chi = who, a = stats(chi);
  const weeks = D.settimane.map((w) => {
    let dots = '', pl = 0, dn = 0;
    for (let i = 0; i < 7; i++) {
      const d = add(w.dal, i);
      const s = planDay(d, chi);
      if (!s) { dots += '<div></div>'; continue; }
      const st = status(s, chi);
      const cls = st.st === 'rest' ? (s.tipo === 'N' ? 'free' : 'rest') : st.st === 'done' ? 'done' : st.st === 'miss' ? 'miss' : 'fut';
      if (st.st !== 'rest' && (d < t || st.st === 'done')) { pl++; if (st.st === 'done') dn++; }
      const hx = extras(d, chi).length > 0;
      dots += `<div class="dot ${cls}${hx ? ' hx' : ''}${d === t ? ' today' : ''}" style="--c:${color(s.tipo)}" title="${fmtShort(d)}">${st.st === 'done' ? '✓' : hx ? '+' : ''}</div>`;
    }
    return `<div class="wk"><div class="l">Sett. ${w.n}<small>${pd(w.dal).getDate()} ${MM[pd(w.dal).getMonth()]}</small></div><div class="dots">${dots}</div><div class="p">${pl ? Math.round((dn / pl) * 100) + '%' : ''}</div></div>`;
  }).join('');
  const log = entries(chi).filter((e) => e.tipo !== 'R').sort((x, y) => y.data.localeCompare(x.data)).map((e) => `<div class="log"><div class="h"><b>${esc(e.titolo)}</b><span>${fmtShort(e.data)}</span></div>${entryHtml(e, { titolo: false })}</div>`).join('');
  return `<section class="band">
    <h2>Quanto rispetti il piano</h2>
    <div class="stats light">
      <div><b>${a.pct == null ? '–' : a.pct + '%'}</b><span>sedute fatte su quelle previste</span></div>
      <div><b>${a.done.length}/${a.due.length}</b><span>fatte finora</span></div>
      <div><b>${a.streak}</b><span>di fila senza saltarne</span></div>
      <div><b>${num(a.km)}</b><span>km dall'inizio del piano</span></div>
    </div>
    ${a.easy.length ? `<p style="margin-top:14px"><b>Facili davvero facili:</b> ${a.easyOk.length} su ${a.easy.length} sotto ${a.thr} bpm</p><div class="bar"><i style="width:${Math.round((a.easyOk.length / a.easy.length) * 100)}%"></i></div>` : ''}
  </section>
  <section class="band" style="padding-top:0"><h2>Settimana per settimana</h2>
    <div class="dots" style="margin-left:72px;margin-right:52px">${GG.map((g) => `<div class="mute" style="font-size:11px;text-align:center">${g}</div>`).join('')}</div>
    ${weeks}
    <p class="mute" style="font-size:13px;margin-top:10px">Pieno con ✓: fatto. Tratteggiato: saltato o non ancora registrato. Chiaro: da fare.</p>
  </section>
  <section class="band" style="padding-top:0"><h2>Diario</h2>${log || '<p class="mute">Ancora nessun allenamento.</p>'}</section>`;
}

function vPiano() {
  const t = today(), chi = who, g = D.gara;
  let grid = '<div></div>' + GG.map((x) => `<div class="h">${x}</div>`).join('');
  D.settimane.forEach((w) => {
    grid += `<div class="wl">S${w.n}</div>`;
    for (let i = 0; i < 7; i++) {
      const d = add(w.dal, i), s = planDay(d, chi);
      if (!s) { grid += '<div></div>'; continue; }
      const st = status(s, chi);
      const bg = s.tipo === 'R' || s.tipo === 'N' ? '' : `background:${color(s.tipo)}`;
      grid += `<div class="cell ${s.tipo === 'N' ? 'R' : s.tipo}${d === t ? ' today' : ''}${st.st === 'done' ? ' done' : ''}" style="${bg}">${pd(d).getDate()}<small>${s.km ? s.km + ' km' : SH[s.tipo]}</small></div>`;
    }
  });
  const used = [...new Set(D.sedute.map((s) => planDay(s.data, chi).tipo))];
  const legend = used.map((k) => `<span><i style="background:${color(k)}"></i>${T[k]}</span>`).join('');
  const paces = (D.ritmi || []).map((r) => `<div class="pace" style="--c:${color(r.tipo)}"><div>${esc(r.nome)}</div><div class="big">${esc(r.valore)}</div><p>${esc(r.nota)}</p></div>`).join('');
  const rules = (D.regole || []).map((r) => `<div><h3>${esc(r.titolo)}</h3><p>${esc(r.testo)}</p></div>`).join('');
  const pg = D.prossima_gara;
  return `<section class="band hero"><div class="eyebrow">${esc(g.nome)} · ${fmtLong(g.data)}</div><h1>${num(g.distanza_km)} km</h1>
    <div class="stats">${(g.obiettivi || []).map((o) => `<div><b>${esc(o.valore)}</b><span>${esc(o.nota)}</span></div>`).join('')}</div></section>
  <section class="band"><h2>Le settimane</h2><div class="grid">${grid}</div><div class="legend">${legend}</div></section>
  <section class="band" style="padding-top:0"><h2>I ritmi</h2><div class="paces">${paces}</div></section>
  <section class="band" style="padding-top:0"><h2>Regole</h2><div class="rules">${rules}<div><h3>Il giorno della gara</h3><p>${esc(g.strategia)}</p></div></div></section>
  ${pg ? `<section class="band" style="padding-top:0"><h2>Dopo</h2><p><b>${esc(pg.nome)}</b> · ${num(pg.distanza_km, 2)} km · ${fmtLong(pg.data)}</p><p class="mute">${esc(pg.nota)}</p></section>` : ''}`;
}

const VIEWS = { oggi: vOggi, settimana: vSettimana, andamento: vAndamento, piano: vPiano };
function route() { const v = (location.hash.match(/^#\/(\w+)/) || [])[1]; return VIEWS[v] ? v : 'oggi'; }

function render() {
  if (!D) return;
  if (!D.atleti[who]) who = Object.keys(D.atleti)[0];
  $('#who').innerHTML = Object.entries(D.atleti).map(([k, a]) => `<button data-who="${k}" class="${k === who ? 'on' : ''}">${esc(a.nome)}</button>`).join('');
  const v = route();
  document.querySelectorAll('#tabs a').forEach((a) => a.classList.toggle('on', a.dataset.v === v));
  $('#view').innerHTML = VIEWS[v]() + `<div class="foot">Dati aggiornati a ${fmtLong(D.aggiornato).toLowerCase()} · v${VERSION}<br><button id="update" class="upd">Aggiorna l'app</button><br><button id="logout">Dimentica la password su questo telefono</button></div>`;
}

// ---------- eventi ----------
document.addEventListener('click', (ev) => {
  const b = ev.target.closest('button');
  if (!b) return;
  if (b.dataset.who) { who = b.dataset.who; ls.set(LS.who, who); weekOff = 0; render(); }
  else if (b.dataset.wk) { weekOff += Number(b.dataset.wk); render(); }
  else if (b.dataset.mark) {
    const k = markKey(who, b.dataset.mark);
    if (marks[k]) delete marks[k]; else marks[k] = 1;
    ls.set(LS.mark, marks); render();
  } else if (b.id === 'update') {
    b.disabled = true; b.textContent = 'Aggiorno…';
    hardUpdate();
  } else if (b.id === 'logout') {
    ls.del(LS.pw); ls.del(LS.key); location.reload();
  }
});
window.addEventListener('hashchange', () => { if (keyFromHash()) return; if (!location.hash.startsWith('#/settimana')) weekOff = 0; render(); window.scrollTo(0, 0); });

// ---------- avvio ----------
function showLock(msg) {
  $('#app').hidden = true; $('#lock').hidden = false;
  $('#lockmsg').textContent = msg || '';
}
async function open(pw) {
  let env;
  try { env = await fetchEnv(); } catch { showLock('Non riesco a scaricare i dati. Controlla la connessione.'); return false; }
  try {
    D = await decrypt(env, pw);
  } catch {
    ls.del(LS.key);
    if (pw) { try { D = await decrypt(env, pw); } catch { D = null; } }
    if (!D) { showLock(pw ? 'Password sbagliata.' : ''); return false; }
  }
  if (pw) ls.set(LS.pw, pw);
  $('#lock').hidden = true; $('#app').hidden = false;
  render();
  return true;
}
$('#lockf').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  $('#lockmsg').textContent = 'Apro…';
  await open($('#pw').value.trim());
});

// link di configurazione: ...#k=PASSWORD (la parte dopo # non arriva mai al server)
function keyFromHash() {
  const m = location.hash.match(/^#k=(.+)$/);
  if (!m) return false;
  const k = decodeURIComponent(m[1]);
  history.replaceState(null, '', location.pathname + location.search + '#/oggi');
  ls.del(LS.key);
  open(k);
  return true;
}
if (!keyFromHash()) open(ls.get(LS.pw, null));

// Aggiornamento forzato: toglie il service worker e le cache, riscarica i file dalla rete
// e ricarica la pagina. Password e sedute segnate (localStorage) restano.
const SHELL_FILES = ['index.html', 'css/app.css', 'js/app.js', 'sw.js', 'manifest.webmanifest'];
async function hardUpdate() {
  try {
    if ('serviceWorker' in navigator) for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister();
    if (window.caches) for (const k of await caches.keys()) await caches.delete(k);
    await Promise.all(SHELL_FILES.map((f) => fetch(f, { cache: 'reload' }).catch(() => {})));
  } catch { /* si ricarica comunque */ }
  location.replace(location.pathname + '?v=' + Date.now() + location.hash);
}
let swReg = null;
if ('serviceWorker' in navigator) {
  // updateViaCache 'none': il browser controlla sempre sw.js in rete, senza la cache HTTP
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((r) => { swReg = r; r.update().catch(() => {}); }).catch(() => {});
  const had = !!navigator.serviceWorker.controller;
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had && !reloaded) { reloaded = true; location.reload(); } });
}
// riapertura dal multitasking il giorno dopo: ridisegna con la nuova data
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && swReg) swReg.update().catch(() => {}); if (document.visibilityState === 'visible' && D) { fetchEnv().then((env) => decrypt(env, ls.get(LS.pw, null))).then((d) => { D = d; render(); }).catch(() => render()); } });
})();
