/* Son kullanma tarihi (SKT) raporu. Sayılan satırda raftaki SKT ve miktar, sayılmayanda sistem kaydı esas alınır. */
(function (root) {
'use strict';
const C = typeof module !== 'undefined' ? require('./core.js') : root.Core;
const BUCKETS = [['expired', 'Tarihi geçmiş'], ['m3', '0-3 ay'], ['m6', '3-6 ay'], ['m12', '6-12 ay'], ['later', '12 aydan uzun']];

const addMonths = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 10); };
function bucketOf(expiry, today) {
  if (expiry < today) return 'expired';
  if (expiry <= addMonths(today, 3)) return 'm3';
  if (expiry <= addMonths(today, 6)) return 'm6';
  if (expiry <= addMonths(today, 12)) return 'm12';
  return 'later';
}

function expiryReport(lines, movements, settings, today) {
  const buckets = Object.fromEntries(BUCKETS.map(([k]) => [k, { lines: 0, qty: 0, value: 0 }]));
  const items = [], zones = {};
  let uncounted = 0, noDate = 0;
  lines.forEach(l => {
    if (!l.sku) return;
    const e = C.evaluate(l, movements, settings);
    const counted = !!e.last;
    const qty = counted ? e.last.qty : e.expected;
    if (!(qty > 0)) return;
    const expiry = (counted && e.last.expiry) || l.expiry_date;
    if (!expiry) { noDate++; return; }
    const bucket = bucketOf(expiry, today), value = C.round(qty * l.unit_cost);
    const b = buckets[bucket];
    b.lines++; b.qty = C.round(b.qty + qty); b.value = C.round(b.value + value);
    if (!counted) uncounted++;
    if (bucket === 'expired' || bucket === 'm3' || bucket === 'm6') {
      const z = zones[l.zone] || (zones[l.zone] = { expired: 0, soon: 0 });
      if (bucket === 'expired') z.expired = C.round(z.expired + value); else z.soon = C.round(z.soon + value);
      items.push({ l, qty, expiry, bucket, value, counted, days: Math.round((Date.parse(expiry) - Date.parse(today)) / 86400e3), lot: (counted && e.last.lot) || l.lot, by: counted ? e.last.user : '' });
    }
  });
  items.sort((a, b) => a.expiry.localeCompare(b.expiry) || b.value - a.value);
  return { buckets, items, zones, uncounted, noDate };
}

const api = { BUCKETS, bucketOf, expiryReport };
if (typeof module !== 'undefined') { module.exports = api; return; }
root.Expiry = api;

const A = root.App, { esc, num, money, badge } = A;
const local = t => new Date(t - new Date(t).getTimezoneOffset() * 60e3).toISOString().slice(0, 10);
const refDay = () => local(A.S.kv.cutoffAt || Date.now());
const build = () => expiryReport(A.S.lines, A.S.kv.movements, A.S.kv.settings, refDay());
const day = iso => iso.split('-').reverse().join('.');
const NAMES = Object.fromEntries(BUCKETS);
const CLS = { expired: 'red', m3: 'red', m6: 'yellow' };

A.expiryNote = () => {
  const r = build(), x = r.buckets.expired;
  return x.lines ? `${x.lines} satır tarihi geçmiş (${money(x.value)}): satıştan ayrılmalı (SKT Raporu)` : null;
};

A.tabs.skt = () => {
  const r = build(), f = A.ui.bucket || '';
  const items = A.filtered(r.items).filter(x => !f || x.bucket === f), p = A.paged(items, 50);
  const tile = k => `<button class="kpi pick ${f === k ? 'on' : ''} ${k === 'expired' || k === 'm3' ? 'r' : k === 'm6' ? 'y' : ''}" data-act="bucket" data-b="${k}" ${k === 'm12' || k === 'later' ? 'disabled' : ''}>
    <span>${NAMES[k]}</span><b>${money(r.buckets[k].value)}</b><small>${r.buckets[k].lines} satır · ${num(r.buckets[k].qty)} adet</small></button>`;
  return `<p class="muted">${day(refDay())} tarihine göre. ${r.uncounted ? r.uncounted + ' satır henüz sayılmadığı için sistem miktarıyla hesaplandı.' : 'Tüm miktarlar sayım sonucudur.'} SKT’si olmayan ${r.noDate} satır (ambalaj vb.) dışarıda.</p>
    <div class="kpis">${BUCKETS.map(([k]) => tile(k)).join('')}</div>
    <div class="bar">${A.zoneSelect()}${A.searchBox()}<button data-act="sktCsv">Excel’e aktar (CSV)</button></div>
    <div class="card scroll"><h3>${f ? NAMES[f] : 'Tarihi geçmiş ve 6 aydan az kalanlar'} (${items.length} satır)</h3>
      <table><tr><th>Lokasyon</th><th>Ürün</th><th>Lot</th><th>SKT</th><th class="n">Kalan gün</th><th class="n">Adet</th><th class="n">Tutar</th><th>Stok durumu</th><th>Sayan</th></tr>
      ${p.slice.map(x => `<tr><td>${esc(x.l.location)}</td><td>${esc(x.l.sku)}<small class="pn">${esc(x.l.sku_name)}</small></td><td>${esc(x.lot)}</td>
        <td><span class="badge ${CLS[x.bucket]}">${day(x.expiry)}</span></td><td class="n">${x.days}</td><td class="n">${num(x.qty)}</td><td class="n">${money(x.value)}</td><td>${esc(x.l.status)}</td><td>${x.counted ? esc(x.by) : '<small>sayılmadı</small>'}</td></tr>`).join('')}</table>${p.nav}</div>`;
};
A.actions.bucket = el => { A.ui.bucket = A.ui.bucket === el.dataset.b ? '' : el.dataset.b; A.ui.page = 0; A.render(); };
A.actions.sktCsv = () => A.download('SKT_Raporu.csv', C.toCSV([['Zone', 'Lokasyon', 'SKU', 'Ürün', 'Lot', 'SKT', 'Kalan gün', 'Dilim', 'Adet', 'Tutar', 'Stok durumu', 'Sayan'],
  ...build().items.map(x => [x.l.zone, x.l.location, x.l.sku, x.l.sku_name || '', x.lot, day(x.expiry), x.days, NAMES[x.bucket], x.qty, x.value, x.l.status, x.by])]), 'text/csv');
})(this);
