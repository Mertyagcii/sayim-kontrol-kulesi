/* Sayım Kontrol Kulesi - iş kuralları (DOM'dan bağımsız, Node ile test edilir). */
(function (root) {
'use strict';

const FIELDS = ['count_id','zone','location','sku','lot','expiry_date','uom','pack_size','unit_cost','status','system_qty'];
const OPTIONAL_FIELDS = ['cases_per_pallet', 'sku_name'];
const STATUSES = ['AVAILABLE','BLOCKED_SGS','VAS_WIP','RETURN_HOLD','DOCK_STAGING','RAW_PACK','EMPTY'];
const REASONS = ['SAYIM_HATASI','YANLIS_RAF','LOT_SKT_FARKI','EKSIK_BARKOD_ETIKET','HASAR_BLOKE_SGS','BIRIM_DONUSUM_HATASI','CUTOFF_SEVK_CAKISMASI','TEDARIKCI_EKSIK_FAZLA','SISTEM_KAYIT_HATASI'];
const MOVE_TYPES = ['SEVK','KABUL','TRANSFER'];
const ALIASES = {
  count_id:['countid','sayimid','sayimno','id'],
  zone:['zone','bolge','alan','area'],
  location:['location','lokasyon','adres','raf','bin','locationcode','storagebin','lgpla'],
  sku:['sku','malzeme','malzemekodu','urunkodu','stokkodu','itemcode','item','matnr','material','productcode'],
  lot:['lot','lotno','parti','partino','batch','charg','batchno'],
  expiry_date:['expirydate','skt','sonkullanma','sonkullanmatarihi','expdate','expiry','vfdat'],
  uom:['uom','birim','olcubirimi','unit','meins'],
  pack_size:['packsize','koliici','koliiciadet','carpan','unitspercase'],
  unit_cost:['unitcost','birimmaliyet','maliyet','birimfiyat','cost','price'],
  status:['status','statu','durum','stoktipi','stockstatus'],
  system_qty:['systemqty','sistemmiktari','sistemstok','bakiye','stokmiktari','miktar','qty','quantity','onhand'],
  sku_name:['skuname','urunadi','malzemeadi','urunaciklamasi','aciklama','description','tanim'],
  cases_per_pallet:['casesperpallet','paletici','paleticikoli','kolipalet']
};
const DEFAULT_SETTINGS = { tolerancePct: 0.5, highUnitCost: 1000, highDiffValue: 5000 };
const EPS = 1e-6;

const trLower = s => String(s == null ? '' : s).replace(/İ/g,'i').replace(/I/g,'i').toLowerCase()
  .replace(/ı/g,'i').replace(/ğ/g,'g').replace(/ü/g,'u').replace(/ş/g,'s').replace(/ö/g,'o').replace(/ç/g,'c');
const normKey = s => trLower(s).replace(/[^a-z0-9]/g,'');
const normCode = s => String(s == null ? '' : s).trim().toUpperCase();
const round = n => Math.round(n * 1000) / 1000;

function guessMapping(headers, profile) {
  const map = {};
  const used = new Set();
  FIELDS.concat(OPTIONAL_FIELDS).forEach(f => {
    const wanted = [];
    if (profile && profile[f]) wanted.push(normKey(profile[f]));
    wanted.push(normKey(f), ...(ALIASES[f] || []));
    for (const w of wanted) {
      const h = headers.find(x => !used.has(x) && normKey(x) === w);
      if (h !== undefined) { map[f] = h; used.add(h); break; }
    }
  });
  return map;
}

function parseCSV(text) {
  text = text.replace(/^﻿/, '');
  const first = text.split(/\r?\n/, 1)[0];
  const delim = [';', '\t', ',', '|'].map(d => [d, first.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += c;
    } else if (c === '"' && cell === '') q = true;
    else if (c === delim) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(v => String(v).trim() !== ''));
}

/* Ondalık biçimi: 'tr' (1.234,5) veya 'en' (1,234.5) */
function detectDecimal(values) {
  let tr = 0, en = 0;
  values.forEach(v => {
    const s = String(v).trim();
    if (/,\d{1,2}$/.test(s) || /\.\d{3},/.test(s)) tr++;
    else if (/\.\d{1,2}$/.test(s) || /,\d{3}\./.test(s)) en++;
  });
  return en > tr ? 'en' : 'tr';
}
function parseNum(v, fmt) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : NaN;
  let s = String(v == null ? '' : v).replace(/[\s₺$€]/g, '');
  if (s === '') return null;
  s = fmt === 'en' ? s.replace(/,/g, '') : s.replace(/\./g, '').replace(',', '.');
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : NaN;
}

function isoDate(y, m, d) {
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return dt.toISOString().slice(0, 10);
}
/* Boş -> '', okunamayan -> null */
function parseDate(v) {
  if (v == null || v === '') return '';
  if (v instanceof Date) { const d = new Date(v.getTime() + 12 * 3600e3); return isoDate(d.getFullYear(), d.getMonth() + 1, d.getDate()); }
  if (typeof v === 'number') {
    if (v < 20000 || v > 80000) return null;
    return new Date(Math.round((v - 25569) * 86400e3)).toISOString().slice(0, 10);
  }
  const s = String(v).trim(); let m;
  if (s === '' || s === '-') return '';
  if ((m = s.match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})/))) return isoDate(+m[1], +m[2], +m[3]);
  if ((m = s.match(/^(\d{4})(\d{2})(\d{2})$/))) return isoDate(+m[1], +m[2], +m[3]);
  if ((m = s.match(/^(\d{1,2})[-./](\d{1,2})[-./](\d{2}|\d{4})$/))) return isoDate(+m[3] < 100 ? 2000 + +m[3] : +m[3], +m[2], +m[1]);
  return null;
}

const dupKey = l => [l.location, l.sku, l.lot, l.expiry_date, l.status].join('|');

/* Pre-Flight: kayıtlar (standart alan adlarıyla ham değerler) -> satırlar, hatalar, uyarılar */
function preflight(records, opts) {
  opts = opts || {};
  const fmt = opts.decimal && opts.decimal !== 'auto' ? opts.decimal
    : detectDecimal(records.flatMap(r => [r.system_qty, r.unit_cost]).filter(x => typeof x === 'string'));
  const errors = [], warnings = [], lines = [], seen = new Map(), ids = new Set(), noPack = new Set();
  let empty = 0, dups = 0;
  records.forEach((r, i) => {
    const row = i + 2;
    const err = m => errors.push(`Satır ${row}: ${m}`);
    const txt = k => String(r[k] == null ? '' : r[k]).trim();
    const location = normCode(r.location);
    let sku = normCode(r.sku);
    let status = normCode(r.status) || (sku ? 'AVAILABLE' : 'EMPTY');
    if (!location) return err('location boş');
    if (!STATUSES.includes(status)) return err(`geçersiz status "${txt('status')}"`);
    if (!sku && status !== 'EMPTY') return err('sku boş (boş raf için status=EMPTY)');
    let qty = parseNum(r.system_qty, fmt);
    if (status === 'EMPTY') {
      if (qty) return err('status EMPTY ama system_qty sıfır değil');
      qty = 0; sku = ''; empty++;
    }
    if (qty === null) return err('system_qty boş');
    if (Number.isNaN(qty)) return err(`system_qty sayı değil "${txt('system_qty')}"`);
    const cost = parseNum(r.unit_cost, fmt), pack = parseNum(r.pack_size, fmt), cpp = parseNum(r.cases_per_pallet, fmt);
    if (Number.isNaN(cost)) return err(`unit_cost sayı değil "${txt('unit_cost')}"`);
    const expiry = parseDate(r.expiry_date);
    if (expiry === null) return err(`expiry_date okunamadı "${txt('expiry_date')}"`);
    if (qty < 0) warnings.push(`Satır ${row}: negatif sistem bakiyesi (${qty})`);
    if (sku && !(pack > 0)) noPack.add(sku);
    if (sku && cost === null) warnings.push(`Satır ${row}: unit_cost boş, tutar 0 sayılacak`);
    const line = {
      count_id: txt('count_id') || 'CNT-' + String(i + 1).padStart(5, '0'),
      zone: normCode(r.zone) || 'GENEL', location, sku, sku_name: txt('sku_name'), lot: normCode(r.lot), expiry_date: expiry,
      uom: normCode(r.uom) || 'ADET', pack_size: pack > 0 ? pack : null, cases_per_pallet: cpp > 0 ? cpp : null,
      unit_cost: cost || 0, status, system_qty: qty
    };
    const key = dupKey(line);
    if (seen.has(key)) {
      dups++;
      const first = seen.get(key);
      if (opts.mergeDuplicates) { first.line.system_qty = round(first.line.system_qty + qty); return; }
      return err(`mükerrer (satır ${first.row} ile aynı location+sku+lot+expiry+status)`);
    }
    let id = line.count_id, n = 2;
    while (ids.has(id)) id = line.count_id + '-' + n++;
    ids.add(id);
    line.id = id; line.counts = []; line.unexpected = false;
    seen.set(key, { line, row });
    lines.push(line);
  });
  noPack.forEach(s => warnings.push(`pack_size eksik: ${s} (koli/palet girişi kapalı kalır)`));
  return { lines, errors, warnings, stats: { rows: records.length, lines: lines.length, empty, duplicates: dups, noPack: noPack.size, decimal: fmt } };
}

/* Palet + koli + açık adet -> ana birim */
function toBaseQty(e, packSize, casesPerPallet) {
  const pallets = +e.pallets || 0, cases = +e.cases || 0, loose = +e.loose || 0;
  if (pallets < 0 || cases < 0 || loose < 0) throw new Error('Negatif miktar girilemez');
  if (cases && !(packSize > 0)) throw new Error('Koli içi adet (pack_size) tanımsız');
  if (pallets && !(packSize > 0 && casesPerPallet > 0)) throw new Error('Palet içi koli sayısı ve koli içi adet gerekli');
  return round(pallets * (casesPerPallet || 0) * (packSize || 0) + cases * (packSize || 0) + loose);
}

/* Sayım anına kadar gerçekleşen cut-off hareketleri (beklenen bakiyeyi netleştirir) */
function movementDelta(line, movements, ts) {
  let d = 0;
  (movements || []).forEach(m => {
    if (ts && m.ts > ts) return;
    if (m.lineId === line.id) d += m.type === 'KABUL' ? m.qty : -m.qty;
    if (m.type === 'TRANSFER' && m.toLineId === line.id) d += m.qty;
  });
  return round(d);
}

function lotMismatch(line, c) {
  if (!c || c.qty <= 0 || line.unexpected) return false;
  return (!!line.lot && normCode(c.lot) !== line.lot) || (!!line.expiry_date && c.expiry !== line.expiry_date);
}

const lastAt = (line, level) => {
  let r = null;
  line.counts.forEach(c => { if (c.level === level && (!r || c.ts >= r.ts)) r = c; });
  return r;
};

/* Satırın durumunu sayım kayıtlarından türetir (saklanan "durum" yoktur). */
function evaluate(line, movements, settings) {
  const s = Object.assign({}, DEFAULT_SETTINGS, settings);
  const c1 = lastAt(line, 1), c2 = lastAt(line, 2), c3 = lastAt(line, 3);
  const last = c3 || c2 || c1;
  const blind = line.system_qty === null || line.system_qty === undefined;
  const flags = [];
  if (line.unexpected) flags.push('UNEXPECTED_FOUND');
  if (line.sku && !line.pack_size) flags.push('NO_PACK');
  if (last && last.qty === 0 && last.emptyConfirmed) flags.push('EMPTY_CONFIRMED');
  if ((movements || []).some(m => m.lineId === line.id || m.toLineId === line.id)) flags.push('CUTOFF_MOVEMENT');

  if (blind) {
    const need = line.blindLevel || 1;
    const done = !!lastAt(line, need);
    return { state: done ? 'COUNTED' : 'OPEN', level: done ? null : need, flags, last, expected: null, diff: null, diffValue: null, mismatch: false };
  }

  const expected = c => round(line.system_qty + movementDelta(line, movements, c && c.ts));
  const diffOf = c => round(c.qty - expected(c));
  const ok = c => Math.abs(diffOf(c)) < EPS && !lotMismatch(line, c);
  if (!last) return { state: 'OPEN', level: 1, flags, last: null, expected: expected(null), diff: null, diffValue: null, mismatch: false };

  const exp = expected(last), diff = diffOf(last), mismatch = lotMismatch(line, last);
  if (mismatch) flags.push('LOT_MISMATCH');
  let state;
  if (ok(last)) state = 'CLOSED_OK';
  else if (c3) state = 'VARIANCE';
  else if (c2) state = (!mismatch && !lotMismatch(line, c1) && c1 && Math.abs(diffOf(c2) - diffOf(c1)) < EPS) ? 'VARIANCE' : 'AUDIT';
  else {
    const pct = exp ? Math.abs(diff / exp) * 100 : Infinity;
    const high = line.unit_cost >= s.highUnitCost || Math.abs(diff) * line.unit_cost >= s.highDiffValue;
    state = (line.unexpected || mismatch || high || pct > s.tolerancePct + EPS) ? 'AUDIT' : 'RECOUNT';
  }
  if (state === 'VARIANCE' && line.approval && line.approval.sig === approvalSig(last, exp)) state = 'CLOSED_ADJ';
  const level = state === 'RECOUNT' ? 2 : state === 'AUDIT' ? 3 : null;
  return { state, level, flags, last, expected: exp, diff, diffValue: round(diff * line.unit_cost), mismatch };
}
const approvalSig = (last, expected) => `${last.id}|${expected}`;

/* Aynı kişi aynı satırda iki farklı seviyede sayamaz */
function canCount(line, user, level) {
  const u = trLower(user).trim();
  return !line.counts.some(c => c.level !== level && trLower(c.user).trim() === u);
}

function emptyConfirmNeeded(qty) { return qty === 0; }

function summarize(lines, movements, settings, now) {
  now = now || Date.now();
  const ev = lines.map(l => ({ l, e: evaluate(l, movements, settings) }));
  const locs = new Map(), zones = new Map(), skus = new Set();
  let pendingRecount = 0, pendingAudit = 0, netQty = 0, grossQty = 0, netVal = 0, grossVal = 0, blockers = 0, unapproved = 0, open = 0;
  const times = [];
  ev.forEach(({ l, e }) => {
    const done = e.level === null;
    const k = l.zone + '|' + l.location;
    locs.set(k, locs.has(k) ? locs.get(k) && done : done);
    const z = zones.get(l.zone) || { zone: l.zone, total: 0, done: 0, counted: 0, ok: 0 };
    z.total++; if (done) z.done++;
    if (e.last) { z.counted++; if (e.state === 'CLOSED_OK') z.ok++; if (l.sku) skus.add(l.sku); }
    zones.set(l.zone, z);
    if (e.state === 'OPEN') open++;
    if (e.state === 'RECOUNT') pendingRecount++;
    if (e.state === 'AUDIT') pendingAudit++;
    if (e.state === 'VARIANCE') { unapproved++; if (!l.reason) blockers++; }
    if (e.diff !== null) {
      netQty += e.diff; grossQty += Math.abs(e.diff);
      netVal += e.diffValue; grossVal += Math.abs(e.diffValue);
    }
    l.counts.forEach(c => times.push(c.ts));
  });
  const zoneList = [...zones.values()].map(z => Object.assign(z, { pct: z.total ? z.done / z.total * 100 : 0, accuracy: z.counted ? z.ok / z.counted * 100 : null }))
    .sort((a, b) => a.zone.localeCompare(b.zone));
  const locTotal = locs.size, locDone = [...locs.values()].filter(Boolean).length;
  const windowStart = now - 3600e3;
  const recent = times.filter(t => t >= windowStart);
  let speed = 0;
  if (recent.length > 1) speed = recent.length / (Math.max(now - recent.reduce((a, t) => Math.min(a, t), now), 5 * 60e3) / 3600e3);
  const remaining = open + pendingRecount + pendingAudit;
  return {
    ev, zones: zoneList, locTotal, locDone, locPct: locTotal ? locDone / locTotal * 100 : 0, skuCounted: skus.size,
    open, pendingRecount, pendingAudit, netQty: round(netQty), grossQty: round(grossQty), netVal: round(netVal), grossVal: round(grossVal),
    slowest: zoneList.filter(z => z.pct < 100).sort((a, b) => a.pct - b.pct)[0] || null,
    speed, eta: speed && remaining ? now + remaining / speed * 3600e3 : null, remaining, blockers, unapproved,
    exportReady: lines.length > 0 && !blockers && !unapproved && !remaining
  };
}

/* Yalnızca onaylı farklar. Lot/SKT uyuşmazlığı: eski lottan düş, bulunan lota ekle. */
function adjustmentRows(lines, movements, settings) {
  const rows = [];
  lines.forEach(l => {
    const e = evaluate(l, movements, settings);
    if (e.state !== 'CLOSED_ADJ') return;
    const base = { count_id: l.count_id, zone: l.zone, location: l.location, sku: l.sku, uom: l.uom, pack_size: l.pack_size, unit_cost: l.unit_cost, status: l.status,
      reason_code: l.reason, approved_by: l.approval.user, approved_at: new Date(l.approval.ts).toISOString() };
    const row = (lot, expiry, sys, counted) => rows.push(Object.assign({}, base, { lot, expiry_date: expiry, system_qty: sys, counted_qty: counted, adjust_qty: round(counted - sys) }));
    if (e.mismatch) {
      if (e.expected !== 0) row(l.lot, l.expiry_date, e.expected, 0);
      row(normCode(e.last.lot), e.last.expiry, 0, e.last.qty);
    } else if (e.diff !== 0) row(l.lot, l.expiry_date, e.expected, e.last.qty);
  });
  return rows;
}
const ADJ_FIELDS = ['count_id','zone','location','sku','lot','expiry_date','uom','status','system_qty','counted_qty','adjust_qty','reason_code','approved_by','approved_at'];

/* Excel formül enjeksiyonuna karşı korumalı CSV (TR Excel için ; ve BOM) */
function csvCell(v) {
  let s = v == null ? '' : String(v);
  if (typeof v === 'number') s = s.replace('.', ',');
  else if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[";\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
const toCSV = rows => '﻿' + rows.map(r => r.map(csvCell).join(';')).join('\r\n') + '\r\n';

function sha256(str) {
  const bytes = new TextEncoder().encode(str);
  const K = [], H = [];
  for (let n = 2; K.length < 64; n++) {
    let p = true;
    for (let d = 2; d * d <= n; d++) if (n % d === 0) { p = false; break; }
    if (!p) continue;
    if (H.length < 8) H.push((Math.sqrt(n) % 1 * 2 ** 32) >>> 0);
    K.push((Math.cbrt(n) % 1 * 2 ** 32) >>> 0);
  }
  const len = ((bytes.length + 9 + 63) >> 6) << 6;
  const buf = new Uint8Array(len); buf.set(bytes); buf[bytes.length] = 0x80;
  const dv = new DataView(buf.buffer);
  dv.setUint32(len - 4, (bytes.length * 8) >>> 0);
  dv.setUint32(len - 8, Math.floor(bytes.length / 0x20000000));
  const w = new Uint32Array(64);
  const rot = (x, n) => (x >>> n) | (x << (32 - n));
  for (let o = 0; o < len; o += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(o + i * 4);
    for (let i = 16; i < 64; i++) {
      const s0 = rot(w[i - 15], 7) ^ rot(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rot(w[i - 2], 17) ^ rot(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = w[i - 16] + s0 + w[i - 7] + s1;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const t1 = (h + (rot(e, 6) ^ rot(e, 11) ^ rot(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0;
      const t2 = ((rot(a, 2) ^ rot(a, 13) ^ rot(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    [a, b, c, d, e, f, g, h].forEach((v, i) => { H[i] = (H[i] + v) >>> 0; });
  }
  return H.map(x => x.toString(16).padStart(8, '0')).join('');
}

/* Zincirli denetim izi: her kayıt bir öncekinin özetini taşır */
const logHash = e => sha256(JSON.stringify([e.seq, e.ts, e.user, e.role, e.action, e.data, e.prev]));
function chainEntry(prevEntry, ts, user, role, action, data) {
  const e = { seq: prevEntry ? prevEntry.seq + 1 : 1, ts, user, role, action, data: JSON.parse(JSON.stringify(data === undefined ? null : data)), prev: prevEntry ? prevEntry.hash : '' };
  e.hash = logHash(e);
  return e;
}
function verifyChain(log) {
  let prev = '';
  for (let i = 0; i < log.length; i++) {
    if (log[i].seq !== i + 1 || log[i].prev !== prev || log[i].hash !== logHash(log[i])) return { ok: false, at: i + 1 };
    prev = log[i].hash;
  }
  return { ok: true, count: log.length };
}

/* Kör tablet paketi: system_qty ve maliyet hiç taşınmaz */
function blindLines(lines, movements, settings, zone) {
  return lines.filter(l => !zone || l.zone === zone).map(l => {
    const e = evaluate(l, movements, settings);
    const o = Object.assign({}, l, { system_qty: null, unit_cost: 0, counts: [], blindLevel: e.level, blindPrevUsers: l.counts.map(c => c.user) });
    delete o.approval; delete o.reason; delete o.note;
    return { o, level: e.level };
  }).filter(x => x.level === 1 || x.level === 2).map(x => x.o);
}

/* Tablet sonuçlarını ana dosyaya ekler (sayım id'sine göre tekrarsız) */
function mergeLines(master, incoming) {
  const byId = new Map(master.map(l => [l.id, l]));
  const changed = []; let added = 0, rejected = 0;
  incoming.forEach(inc => {
    let t = byId.get(inc.id);
    if (!t) {
      if (!inc.unexpected) { rejected += inc.counts.length; return; }
      t = Object.assign({}, inc, { system_qty: 0, counts: [] });
      delete t.blindLevel; delete t.blindPrevUsers;
      master.push(t); byId.set(t.id, t);
    } else if (t.location !== inc.location || t.sku !== inc.sku) { rejected += inc.counts.length; return; }
    const have = new Set(t.counts.map(c => c.id));
    const fresh = inc.counts.filter(c => !have.has(c.id));
    if (fresh.length) { t.counts.push(...fresh); added += fresh.length; changed.push(t); }
  });
  return { changed, added, rejected };
}

/* Karşılaştırma ve yönetici özeti (yalnızca sayılan satırlar; son sayım esas) */
function report(lines, movements, settings) {
  const items = [], skus = new Map(), zones = new Map(), reasons = new Map(), locs = new Map();
  let ok = 0, firstOk = 0, shortVal = 0, overVal = 0, sysVal = 0;
  lines.forEach(l => {
    const e = evaluate(l, movements, settings);
    if (!e.last || e.expected === null) return;
    const matched = Math.abs(e.diff) < EPS && !e.mismatch;
    const kind = l.unexpected ? 'new' : e.mismatch ? 'lot' : e.diff < -EPS ? 'short' : e.diff > EPS ? 'over' : 'ok';
    const c1 = lastAt(l, 1);
    const by = lv => { const c = lastAt(l, lv); return c ? c.qty : null; };
    items.push({ l, e, kind, c1: by(1), c2: by(2), c3: by(3) });
    if (matched) ok++;
    if (c1 && Math.abs(c1.qty - (l.system_qty + movementDelta(l, movements, c1.ts))) < EPS && !lotMismatch(l, c1)) firstOk++;
    if (e.diffValue < 0) shortVal += e.diffValue; else overVal += e.diffValue;
    sysVal += Math.abs(e.expected * l.unit_cost);
    locs.set(l.location, (locs.has(l.location) ? locs.get(l.location) : true) && matched);
    const z = zones.get(l.zone) || { zone: l.zone, counted: 0, ok: 0, net: 0, netVal: 0, grossVal: 0 };
    z.counted++; if (matched) z.ok++;
    z.net = round(z.net + e.diff); z.netVal = round(z.netVal + e.diffValue); z.grossVal = round(z.grossVal + Math.abs(e.diffValue));
    zones.set(l.zone, z);
    if (l.sku) {
      const s = skus.get(l.sku) || { sku: l.sku, system: 0, counted: 0, net: 0, netVal: 0, grossVal: 0, short: 0, over: 0, shortQty: 0, overQty: 0, lot: false };
      s.system = round(s.system + e.expected); s.counted = round(s.counted + e.last.qty);
      s.net = round(s.net + e.diff); s.netVal = round(s.netVal + e.diffValue); s.grossVal = round(s.grossVal + Math.abs(e.diffValue));
      if (e.diff < -EPS) { s.short++; s.shortQty -= e.diff; } if (e.diff > EPS) { s.over++; s.overQty += e.diff; } if (e.mismatch) s.lot = true;
      skus.set(l.sku, s);
    }
    if (!matched) {
      const key = l.reason || 'SEBEP_GIRILMEDI', r = reasons.get(key) || { reason: key, lines: 0, grossVal: 0 };
      r.lines++; r.grossVal = round(r.grossVal + Math.abs(e.diffValue)); reasons.set(key, r);
    }
  });
  const pct = (a, b) => b ? a / b * 100 : null;
  const skuList = [...skus.values()].map(s => Object.assign(s, { misplaced: Math.min(s.shortQty, s.overQty) > 0 && Math.min(s.shortQty, s.overQty) >= Math.max(s.shortQty, s.overQty) / 2 }))
    .sort((a, b) => b.grossVal - a.grossVal || Math.abs(b.net) - Math.abs(a.net));
  return {
    items, skus: skuList, zones: [...zones.values()].sort((a, b) => a.zone.localeCompare(b.zone)),
    reasons: [...reasons.values()].sort((a, b) => b.lines - a.lines || b.grossVal - a.grossVal),
    total: lines.length, counted: items.length, diffLines: items.length - ok,
    lineAccuracy: pct(ok, items.length), firstAccuracy: pct(firstOk, items.length),
    locationAccuracy: pct([...locs.values()].filter(Boolean).length, locs.size),
    skuAccuracy: pct(skuList.filter(s => !s.grossVal && !s.short && !s.over && !s.lot).length, skuList.length),
    valueAccuracy: sysVal ? Math.max(0, 100 - (overVal - shortVal) / sysVal * 100) : null,
    shortVal: round(shortVal), overVal: round(overVal), netVal: round(shortVal + overVal), sysVal: round(sysVal)
  };
}

/* TEST: örnek veride sayım ekibini taklit eder. finish=true kalan her şeyi sonuçlandırır. */
function simulate(lines, movements, settings, opts) {
  const rnd = opts.random || Math.random, users = opts.users, changed = new Set();
  let ts = opts.now || Date.now(), seq = 0;
  const pick = n => Math.floor(rnd() * n);
  const team = opts.team || [];
  const whoCounts = (l, level) => {
    if (level === 1) return l.counter || users[1];
    if (level !== 2) return users[level];
    const free = team.filter(n => canCount(l, n, 2));
    return free.length ? free[pick(free.length)] : users[2];
  };
  const add = (l, level, qty, lot, expiry) => {
    l.counts.push({ id: `T-${ts}-${++seq}`, level, user: whoCounts(l, level), ts: ts + seq, pallets: 0, cases: 0, loose: qty, casesPerPallet: null, packSize: l.pack_size,
      qty, lot: qty ? lot : '', expiry: qty ? expiry : '', noLabel: false, emptyConfirmed: qty === 0, note: 'TEST' });
    delete l.approval; changed.add(l);
  };
  const open = lines.filter(l => !l.counts.length);
  if (open.length) {
    const deck = open.filter(l => l.status !== 'EMPTY');
    for (let i = deck.length - 1; i > 0; i--) { const j = pick(i + 1); [deck[i], deck[j]] = [deck[j], deck[i]]; }
    const plan = new Map();
    let at = 0;
    const take = (kind, n) => { for (let i = 0; i < n && at < deck.length; i++) plan.set(deck[at++], kind); };
    const share = (min, f) => Math.max(min, Math.round(deck.length * f));
    take('lot', share(2, 0.015)); take('short', share(3, 0.04)); take('over', share(2, 0.02)); take('small', share(3, 0.03)); take('missing', share(1, 0.005));
    // aynı SKU iki rafta: birinden eksik, diğerinde fazla (yanlış raf senaryosu)
    const free = deck.slice(at), a = free.find(x => free.some(y => y !== x && y.sku === x.sku)), b = a && free.find(y => y !== a && y.sku === a.sku);
    if (b) { const n = Math.min(Math.floor(a.system_qty / 2), 12 + pick(36)); plan.set(a, -n); plan.set(b, n); }
    open.forEach(l => {
      const kind = plan.get(l), s = l.system_qty;
      let qty = s, lot = l.lot;
      if (typeof kind === 'number') qty = s + kind;
      else if (kind === 'short') qty = Math.max(0, s - Math.max(1, Math.round(s * (0.02 + rnd() * 0.12))));
      else if (kind === 'over') qty = s + Math.max(1, Math.round(s * (0.02 + rnd() * 0.08)));
      else if (kind === 'small') qty = Math.max(0, s - Math.max(1, Math.floor(s * 0.004)));
      else if (kind === 'missing') qty = 0;
      else if (kind === 'lot') lot = (l.lot || 'LOT') + 'X';
      add(l, 1, qty, lot, l.expiry_date);
    });
    const stocked = lines.filter(l => l.sku && !l.unexpected);
    open.filter(l => l.status === 'EMPTY').slice(0, share(1, 0.006)).forEach((empty, i) => {
      const src = stocked[pick(stocked.length)], id = `FND-TEST-${ts}-${i}`;
      const l = { id, count_id: id, zone: empty.zone, location: empty.location, sku: src.sku, sku_name: src.sku_name, lot: 'BULUNTU', expiry_date: '', uom: src.uom, pack_size: src.pack_size,
        cases_per_pallet: src.cases_per_pallet, unit_cost: src.unit_cost, status: 'AVAILABLE', system_qty: 0, unexpected: true, counter: empty.counter, counts: [] };
      lines.push(l); add(l, 1, 1 + pick(20), l.lot, '');
    });
  }
  const redo = (l, level) => {
    const prev = lastAt(l, level - 1) || l.counts[l.counts.length - 1];
    if (rnd() < 0.75) add(l, level, prev.qty, prev.lot, prev.expiry);
    else add(l, level, round(l.system_qty + movementDelta(l, movements)), l.lot, l.expiry_date);
  };
  const where = state => lines.filter(l => evaluate(l, movements, settings).state === state);
  where('RECOUNT').forEach(l => redo(l, 2));
  const audit = where('AUDIT');
  (opts.finish ? audit : audit.slice(0, Math.max(0, audit.length - 2))).forEach(l => redo(l, 3));
  const variance = where('VARIANCE');
  (opts.finish ? variance : variance.slice(0, Math.max(0, variance.length - 2))).forEach(l => {
    const e = evaluate(l, movements, settings);
    l.reason = l.reason || (l.unexpected ? 'SISTEM_KAYIT_HATASI' : e.mismatch ? 'LOT_SKT_FARKI'
      : ['SAYIM_HATASI', 'YANLIS_RAF', 'HASAR_BLOKE_SGS', 'BIRIM_DONUSUM_HATASI', 'TEDARIKCI_EKSIK_FAZLA'][pick(5)]);
    l.approval = { user: users[3], ts: ts + ++seq, sig: approvalSig(e.last, e.expected) };
    changed.add(l);
  });
  return [...changed];
}

const api = { report, simulate, FIELDS, OPTIONAL_FIELDS, STATUSES, REASONS, MOVE_TYPES, ADJ_FIELDS, DEFAULT_SETTINGS,
  trLower, normKey, normCode, round, guessMapping, parseCSV, detectDecimal, parseNum, parseDate, dupKey, preflight, toBaseQty,
  movementDelta, lotMismatch, evaluate, approvalSig, canCount, emptyConfirmNeeded, summarize, adjustmentRows, toCSV, csvCell,
  sha256, chainEntry, verifyChain, blindLines, mergeLines };
if (typeof module !== 'undefined') module.exports = api; else root.Core = api;
})(this);
