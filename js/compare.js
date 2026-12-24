/* Geçen yılın sayımıyla karşılaştırma. Geçen yıl yalnızca özet olarak saklanır. */
(function (root) {
'use strict';
const C = typeof module !== 'undefined' ? require('./core.js') : root.Core;
const EPS = 1e-6;
const COUNTED = ['countedqty', 'sayim', 'sayilan', 'sayimmiktari', 'sayilanmiktar', 'fiziksel'];

/* rows: {zone, location, sku, system, counted, cost, bad(lot farkı)} */
function metrics(rows) {
  const zones = {}, skus = {}, locs = {};
  let ok = 0, shortVal = 0, overVal = 0, sysVal = 0;
  rows.forEach(r => {
    const diff = C.round(r.counted - r.system), val = diff * r.cost, good = Math.abs(diff) < EPS && !r.bad;
    if (good) ok++;
    if (val < 0) shortVal += val; else overVal += val;
    sysVal += Math.abs(r.system * r.cost);
    locs[r.location] = (locs[r.location] === undefined || locs[r.location]) && good;
    const z = zones[r.zone] || (zones[r.zone] = { lines: 0, ok: 0, netVal: 0 });
    z.lines++; if (good) z.ok++; z.netVal = C.round(z.netVal + val);
    if (r.sku) {
      const s = skus[r.sku] || (skus[r.sku] = { net: 0, netVal: 0, bad: false });
      s.net = C.round(s.net + diff); s.netVal = C.round(s.netVal + val); if (!good) s.bad = true;
    }
  });
  const pct = (a, b) => b ? a / b * 100 : null, share = o => { const v = Object.values(o); return pct(v.filter(x => x === true || x.bad === false).length, v.length); };
  return { lines: rows.length, diffLines: rows.length - ok, lineAccuracy: pct(ok, rows.length), locationAccuracy: share(locs), skuAccuracy: share(skus),
    valueAccuracy: sysVal ? Math.max(0, 100 - (overVal - shortVal) / sysVal * 100) : null,
    shortVal: C.round(shortVal), overVal: C.round(overVal), netVal: C.round(shortVal + overVal), zones, skus,
    badLocations: Object.keys(locs).filter(k => !locs[k]) };
}

const fromReport = rep => rep.items.map(x => ({ zone: x.l.zone, location: x.l.location, sku: x.l.sku, system: x.e.expected, counted: x.e.last.qty, cost: x.l.unit_cost, bad: x.e.mismatch }));

/* Tablo (başlık + satırlar) -> karşılaştırma satırları. costOf: maliyet kolonu yoksa bu yılın maliyeti */
function fromTable(table, costOf) {
  const headers = table[0].map(h => String(h).trim());
  const counted = headers.find(h => COUNTED.includes(C.normKey(h)));
  const map = C.guessMapping(headers.filter(h => h !== counted));
  const missing = ['location', 'sku', 'system_qty'].filter(f => !map[f]).concat(counted ? [] : ['counted_qty']);
  if (missing.length) return { rows: [], errors: ['Eksik kolon: ' + missing.join(', ')] };
  const at = (r, h) => { const i = headers.indexOf(h); return i < 0 || r[i] === undefined ? '' : r[i]; };
  const body = table.slice(1);
  const fmt = C.detectDecimal(body.flatMap(r => [at(r, map.system_qty), at(r, counted), at(r, map.unit_cost)]).filter(x => typeof x === 'string'));
  const rows = [], errors = [];
  body.forEach((r, i) => {
    const location = C.normCode(at(r, map.location)), sku = C.normCode(at(r, map.sku));
    const system = C.parseNum(at(r, map.system_qty), fmt), qty = C.parseNum(at(r, counted), fmt), cost = C.parseNum(at(r, map.unit_cost), fmt);
    if (!location || !Number.isFinite(system) || !Number.isFinite(qty) || Number.isNaN(cost)) return errors.push(`Satır ${i + 2}: lokasyon, miktar veya maliyet okunamadı`);
    rows.push({ zone: C.normCode(at(r, map.zone)) || 'GENEL', location, sku, system, counted: qty, cost: cost === null ? (costOf(sku) || 0) : cost, bad: false });
  });
  return { rows, errors };
}

/* İki yılda da farklı çıkan malzeme ve raflar */
function repeats(prev, cur) {
  return {
    skus: Object.keys(cur.skus).filter(k => cur.skus[k].bad && prev.skus[k] && prev.skus[k].bad)
      .sort((a, b) => Math.abs(cur.skus[b].netVal) - Math.abs(cur.skus[a].netVal)),
    locations: cur.badLocations.filter(l => prev.badLocations.includes(l)).sort()
  };
}

const api = { metrics, fromReport, fromTable, repeats };
if (typeof module !== 'undefined') { module.exports = api; return; }
root.Compare = api;

/* ---------- ekran ---------- */
const A = root.App, { esc, num, money, toast } = A;
const pctText = v => v == null ? '–' : '%' + v.toLocaleString('tr-TR', { maximumFractionDigits: 1 });
const current = () => metrics(fromReport(C.report(A.S.lines, A.S.kv.movements, A.S.kv.settings)));
const MEASURES = [['Satır doğruluğu', 'lineAccuracy', pctText, 1], ['Lokasyon doğruluğu', 'locationAccuracy', pctText, 1], ['SKU doğruluğu', 'skuAccuracy', pctText, 1],
  ['Değer doğruluğu', 'valueAccuracy', pctText, 1], ['Farklı satır', 'diffLines', num, -1], ['Eksik tutar', 'shortVal', v => money(Math.abs(v)), -1],
  ['Fazla tutar', 'overVal', money, -1], ['Net fark', 'netVal', money, 0]];

/* better: 1 artış iyi, -1 azalış iyi, 0 sıfıra yakınlık iyi */
function change(was, now, better, isPct, unit) {
  if (was == null || now == null) return '–';
  const size = better === 1 ? now - was : Math.abs(was) - Math.abs(now);
  const raw = better === 1 ? now - was : Math.abs(now) - Math.abs(was);
  if (Math.abs(raw) < 0.05) return 'aynı';
  const amount = Math.abs(raw).toLocaleString('tr-TR', { maximumFractionDigits: isPct ? 1 : 0 });
  return `<span class="${size > 0 ? 'good' : 'minus'}">${raw > 0 ? '▲' : '▼'} ${amount}${isPct ? ' puan' : unit} · ${size > 0 ? 'iyi' : 'kötü'}</span>`;
}

A.previousNote = () => {
  const prev = A.S.kv.previous;
  if (!prev) return null;
  const n = repeats(prev.m, current()).skus.length;
  return n ? `${n} malzeme iki yıl üst üste farklı çıktı (Geçen Yıl sekmesi)` : null;
};

A.tabs.prev = () => {
  const prev = A.S.kv.previous;
  const demo = A.S.log.length && A.S.log[0].action === 'ORNEK_VERI_YUKLEME';
  if (!prev) return `<label class="drop">Geçen yılın sayım dosyasını seçin (Excel, CSV veya bu uygulamanın JSON dosyası)<input type="file" accept=".xlsx,.xls,.csv,.json" data-change="prevFile" hidden></label>
    <div class="bar"><button data-act="prevTemplate">Boş şablon indir</button>${demo ? '<button class="primary" data-act="prevDemo">Test: rastgele geçen yıl oluştur</button>' : ''}</div>
    <p class="muted">Excel/CSV’de yalnızca farklar değil, sayılan tüm satırlar olmalı: location, sku, system_qty, counted_qty (isteğe bağlı: zone, unit_cost).</p>`;
  const cur = current(), head = `<div class="bar"><b>${esc(prev.name)}</b><span class="muted">${prev.m.lines} satır</span><button class="noprint" data-act="prevRemove">Kaldır</button>
    <button class="noprint" data-act="prevCsv">Excel’e aktar (CSV)</button></div>`;
  if (!cur.lines) return head + '<div class="card empty">Bu yıl henüz sayım yok.</div>';
  const rep = repeats(prev.m, cur), zones = [...new Set([...Object.keys(prev.m.zones), ...Object.keys(cur.zones)])].sort();
  const acc = z => z ? z.ok / z.lines * 100 : null;
  return `${head}
    <div class="card scroll"><h3>Geçen yıl ↔ Bu yıl</h3><table><tr><th>Ölçü</th><th class="n">Geçen yıl</th><th class="n">Bu yıl</th><th>Değişim</th></tr>
      ${MEASURES.map(([t, k, f, b]) => `<tr><td>${t}</td><td class="n">${f(prev.m[k])}</td><td class="n"><b>${f(cur[k])}</b></td><td>${change(prev.m[k], cur[k], b, f === pctText, k.endsWith('Val') ? ' ₺' : '')}</td></tr>`).join('')}</table></div>
    <div class="card scroll"><h3>Bölge doğruluğu</h3><table><tr><th>Zone</th><th class="n">Geçen yıl</th><th class="n">Bu yıl</th><th>Değişim</th></tr>
      ${zones.map(z => `<tr><td>${esc(z)}</td><td class="n">${pctText(acc(prev.m.zones[z]))}</td><td class="n"><b>${pctText(acc(cur.zones[z]))}</b></td><td>${change(acc(prev.m.zones[z]), acc(cur.zones[z]), 1, true, '')}</td></tr>`).join('')}</table></div>
    <div class="card scroll v ${rep.skus.length ? 'r' : 'g'}"><h3>İki yıl üst üste farklı çıkan malzemeler (${rep.skus.length})</h3>
      ${rep.skus.length ? `<table><tr><th>SKU</th><th class="n">Geçen yıl adet</th><th class="n">Geçen yıl tutar</th><th class="n">Bu yıl adet</th><th class="n">Bu yıl tutar</th></tr>
      ${rep.skus.slice(0, 30).map(k => `<tr><td>${esc(k)}</td><td class="n">${prev.m.skus[k].net ? num(prev.m.skus[k].net) : 'lot/SKT'}</td><td class="n">${money(prev.m.skus[k].netVal)}</td><td class="n">${cur.skus[k].net ? num(cur.skus[k].net) : 'lot/SKT'}</td><td class="n">${money(cur.skus[k].netVal)}</td></tr>`).join('')}</table>` : '<p>Tekrar eden fark yok.</p>'}
      ${rep.locations.length ? `<p>İki yılda da farklı çıkan raflar: ${esc(rep.locations.slice(0, 40).join(', '))}</p>` : ''}</div>`;
};

async function setPrevious(name, rows) {
  A.S.kv.previous = { name, loadedAt: Date.now(), m: metrics(rows) };
  await A.commit('GECEN_YIL_YUKLEME', { name, lines: rows.length });
  A.render();
}
A.changes.prevFile = async el => {
  const file = el.files[0];
  el.value = '';
  if (!file) return;
  try {
    if (/\.json$/i.test(file.name)) {
      const j = JSON.parse(await file.text());
      if (j.app !== 'SayimKontrolKulesi' || !Array.isArray(j.lines)) throw new Error('Bu uygulamanın yedeği değil');
      const rows = fromReport(C.report(j.lines, j.movements || (j.kv && j.kv.movements) || [], A.S.kv.settings));
      if (!rows.length) throw new Error('Dosyada sayım sonucu yok');
      return await setPrevious(file.name, rows);
    }
    const costs = new Map(A.S.lines.map(l => [l.sku, l.unit_cost]));
    const r = fromTable(await A.readTable(file), sku => costs.get(sku));
    if (r.errors.length) throw new Error(r.errors.slice(0, 3).join(' · ') + (r.errors.length > 3 ? ` (+${r.errors.length - 3})` : ''));
    await setPrevious(file.name, r.rows);
  } catch (e) { toast('Yüklenemedi: ' + e.message, true); }
};
A.actions.prevDemo = async () => {
  const rows = A.S.lines.filter(l => !l.unexpected).map(l => {
    const system = l.system_qty ? Math.max(1, Math.round(l.system_qty * (0.7 + Math.random() * 0.6))) : 0;
    const off = system && Math.random() < 0.35 ? (Math.random() < 0.7 ? -1 : 1) * Math.max(1, Math.round(system * Math.random() * 0.1)) : 0;
    return { zone: l.zone, location: l.location, sku: l.sku, system, counted: Math.max(0, system + off), cost: l.unit_cost, bad: false };
  });
  await setPrevious('Örnek geçen yıl (rastgele)', rows);
};
A.actions.prevRemove = async () => {
  if (!confirm('Geçen yıl verisi kaldırılsın mı?')) return;
  delete A.S.kv.previous; await A.commit('GECEN_YIL_KALDIRMA'); A.render();
};
A.actions.prevTemplate = () => A.download('gecen_yil_sablonu.csv', C.toCSV([['zone', 'location', 'sku', 'system_qty', 'counted_qty', 'unit_cost'], ['A', 'A-01-01', 'SKU-1', 240, 236, 12.5]]), 'text/csv');
A.actions.prevCsv = () => {
  const prev = A.S.kv.previous.m, cur = current();
  const skus = [...new Set([...Object.keys(prev.skus), ...Object.keys(cur.skus)])].sort();
  A.download('Yil_Karsilastirma.csv', C.toCSV([['Ölçü', 'Geçen yıl', 'Bu yıl'], ...MEASURES.map(([t, k]) => [t, prev[k] == null ? '' : C.round(prev[k]), cur[k] == null ? '' : C.round(cur[k])]), [],
    ['SKU', 'Geçen yıl net adet', 'Geçen yıl net tutar', 'Bu yıl net adet', 'Bu yıl net tutar'],
    ...skus.map(k => [k, prev.skus[k] ? prev.skus[k].net : '', prev.skus[k] ? prev.skus[k].netVal : '', cur.skus[k] ? cur.skus[k].net : '', cur.skus[k] ? cur.skus[k].netVal : ''])]), 'text/csv');
};
})(this);
