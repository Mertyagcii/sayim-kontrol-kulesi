const test = require('node:test');
const assert = require('node:assert');
const C = require('../js/core.js');
global.window = {};
require('../js/sample.js');
const SAMPLE = global.window.SampleData;

const mk = (o) => Object.assign({ id: 'L1', location: 'A-1', sku: 'S', lot: 'L', expiry_date: '2027-01-01', unit_cost: 10, system_qty: 1000, pack_size: 10, unexpected: false, counts: [] }, o);
let n = 0;
const cnt = (level, qty, o) => Object.assign({ id: 'c' + ++n, level, qty, lot: 'L', expiry: '2027-01-01', user: 'u' + level, ts: n * 1000 }, o);
const state = (l, m) => C.evaluate(l, m || []).state;

test('örnek veri pre-flight temiz', () => {
  const r = C.preflight(SAMPLE, {});
  assert.deepStrictEqual(r.errors, []);
  assert.strictEqual(r.lines.length, 28);
  assert.strictEqual(r.stats.empty, 4);
  assert.ok(r.stats.noPack >= 2);
});

test('mükerrer, geçersiz status ve sayı hatası', () => {
  const row = { location: 'a', sku: 'x', status: 'AVAILABLE', system_qty: '5' };
  assert.strictEqual(C.preflight([row, row]).errors.length, 1);
  assert.strictEqual(C.preflight([row, row], { mergeDuplicates: true }).lines[0].system_qty, 10);
  assert.strictEqual(C.preflight([Object.assign({}, row, { status: 'XYZ' })]).errors.length, 1);
  assert.strictEqual(C.preflight([Object.assign({}, row, { system_qty: 'beş' })]).errors.length, 1);
});

test('sayı, tarih ve CSV okuma', () => {
  assert.strictEqual(C.parseNum('1.250', 'tr'), 1250);
  assert.strictEqual(C.parseNum('1.234,5', 'tr'), 1234.5);
  assert.strictEqual(C.parseNum('1,234.5', 'en'), 1234.5);
  assert.strictEqual(C.parseDate('31.12.2027'), '2027-12-31');
  assert.strictEqual(C.parseDate(46752), '2027-12-31');
  assert.strictEqual(C.parseDate('31.02.2027'), null);
  assert.deepStrictEqual(C.parseCSV('a;b\r\n1;"x;""y"""\r\n'), [['a', 'b'], ['1', 'x;"y"']]);
});

test('palet/koli/adet çevrimi', () => {
  assert.strictEqual(C.toBaseQty({ pallets: 2, cases: 3, loose: 5 }, 12, 40), 1001);
  assert.throws(() => C.toBaseQty({ cases: 1 }, null, null));
  assert.throws(() => C.toBaseQty({ pallets: 1 }, 12, null));
});

test('seviye 0/1/2 kararları', () => {
  assert.strictEqual(state(mk({ counts: [cnt(1, 1000)] })), 'CLOSED_OK');
  assert.strictEqual(state(mk({ counts: [cnt(1, 997)] })), 'RECOUNT');
  assert.strictEqual(state(mk({ counts: [cnt(1, 900)] })), 'AUDIT');
  assert.strictEqual(state(mk({ unit_cost: 5000, counts: [cnt(1, 999)] })), 'AUDIT');
  assert.strictEqual(state(mk({ counts: [cnt(1, 1000, { lot: 'BASKA' })] })), 'AUDIT');
});

test('2. ve 3. sayım, onay', () => {
  assert.strictEqual(state(mk({ counts: [cnt(1, 997), cnt(2, 1000)] })), 'CLOSED_OK');
  assert.strictEqual(state(mk({ counts: [cnt(1, 997), cnt(2, 997)] })), 'VARIANCE');
  assert.strictEqual(state(mk({ counts: [cnt(1, 997), cnt(2, 996)] })), 'AUDIT');
  const l = mk({ counts: [cnt(1, 900), cnt(3, 950)], reason: 'SAYIM_HATASI' });
  const e = C.evaluate(l, []);
  assert.strictEqual(e.state, 'VARIANCE');
  l.approval = { user: 'a', ts: 1, sig: C.approvalSig(e.last, e.expected) };
  assert.strictEqual(state(l), 'CLOSED_ADJ');
  assert.strictEqual(C.adjustmentRows([l], [])[0].adjust_qty, -50);
  l.counts.push(cnt(3, 940));
  assert.strictEqual(state(l), 'VARIANCE', 'yeni sayım onayı düşürür');
});

test('lot uyuşmazlığı iki düzeltme satırı üretir', () => {
  const l = mk({ system_qty: 10, counts: [cnt(1, 10, { lot: 'Z' }), cnt(3, 10, { lot: 'Z' })], reason: 'LOT_SKT_FARKI' });
  const e = C.evaluate(l, []);
  l.approval = { user: 'a', ts: 1, sig: C.approvalSig(e.last, e.expected) };
  assert.deepStrictEqual(C.adjustmentRows([l], []).map(r => [r.lot, r.adjust_qty]), [['L', -10], ['Z', 10]]);
});

test('cut-off hareketi yalnızca sayımdan önceyse netleştirir', () => {
  const l = mk({ system_qty: 100, counts: [cnt(1, 80, { ts: 5000 })] });
  assert.strictEqual(state(l, [{ lineId: 'L1', type: 'SEVK', qty: 20, ts: 4000 }]), 'CLOSED_OK');
  assert.strictEqual(state(l, [{ lineId: 'L1', type: 'SEVK', qty: 20, ts: 6000 }]), 'AUDIT');
});

test('aynı kişi iki seviyeyi sayamaz', () => {
  const l = mk({ counts: [cnt(1, 5, { user: 'Ayşe' })] });
  assert.ok(!C.canCount(l, 'ayşe', 2));
  assert.ok(C.canCount(l, 'Ali', 2));
});

test('kör paket bakiye taşımaz ve birleşir', () => {
  const master = C.preflight(SAMPLE, {}).lines;
  const blind = C.blindLines(master, [], {}, 'A');
  assert.ok(blind.length && blind.every(l => l.system_qty === null && l.unit_cost === 0));
  blind[0].counts.push(cnt(1, 960, { lot: 'L2401', expiry: '2027-03-15' }));
  assert.strictEqual(state(blind[0]), 'COUNTED');
  assert.strictEqual(C.mergeLines(master, blind).added, 1);
  assert.strictEqual(C.mergeLines(master, blind).added, 0);
  assert.strictEqual(state(master[0]), 'CLOSED_OK');
});

test('kapanış kilidi', () => {
  const l = mk({ system_qty: 1, counts: [cnt(1, 1)] });
  assert.ok(C.summarize([l], [], {}).exportReady);
  assert.ok(!C.summarize([mk()], [], {}).exportReady);
});

test('denetim izi kurcalamayı yakalar; SHA-256 doğru', () => {
  assert.strictEqual(C.sha256('abc'), require('crypto').createHash('sha256').update('abc').digest('hex'));
  const a = C.chainEntry(null, 1, 'u', 'r', 'A', { q: 1 }), b = C.chainEntry(a, 2, 'u', 'r', 'B', null);
  assert.ok(C.verifyChain([a, b]).ok);
  a.data.q = 2;
  assert.ok(!C.verifyChain([a, b]).ok);
});

test('CSV formül enjeksiyonu etkisizleşir', () => {
  assert.strictEqual(C.csvCell('=1+1'), "'=1+1");
  assert.strictEqual(C.csvCell(-5), '-5');
});

test('rastgele sayım: farklar oluşur, ikinci tur her şeyi kapatır', () => {
  for (let run = 0; run < 200; run++) {
    const lines = C.preflight(SAMPLE, {}).lines, users = { 1: 'A', 2: 'B', 3: 'C' };
    C.simulate(lines, [], {}, { users });
    const first = C.summarize(lines, [], {}), r = C.report(lines, [], {});
    assert.strictEqual(first.open, 0);
    assert.ok(r.diffLines > 3 && r.lineAccuracy < 100);
    assert.strictEqual(Math.round((r.shortVal + r.overVal) * 1000), Math.round(r.netVal * 1000));
    C.simulate(lines, [], {}, { users, finish: true });
    assert.ok(C.summarize(lines, [], {}).exportReady, 'tur ' + run);
  }
});

test('yanlış raf uyarısı yalnızca eksik ve fazla birbirini karşılıyorsa', () => {
  const pair = (a, b) => C.report([mk({ system_qty: 100, counts: [cnt(1, a)] }), mk({ id: 'L2', location: 'A-2', system_qty: 100, counts: [cnt(1, b)] })], [], {}).skus[0].misplaced;
  assert.ok(pair(88, 112));
  assert.ok(!pair(99, 114));
  assert.ok(!pair(90, 100));
});

test('yıl karşılaştırması: özet rapordakiyle aynı, tablo okuma ve tekrar eden fark', () => {
  const Cmp = require('../js/compare.js');
  const lines = C.preflight(SAMPLE, {}).lines;
  C.simulate(lines, [], {}, { users: { 1: 'A', 2: 'B', 3: 'C' } });
  const rep = C.report(lines, [], {}), m = Cmp.metrics(Cmp.fromReport(rep));
  for (const k of ['lineAccuracy', 'locationAccuracy', 'skuAccuracy', 'valueAccuracy', 'netVal', 'shortVal', 'diffLines'])
    assert.ok(Math.abs(m[k] - rep[k]) < 1e-6, k + ' ' + m[k] + ' ' + rep[k]);
  const r = Cmp.fromTable([['Lokasyon', 'Malzeme Kodu', 'Sistem Stok', 'Sayım'], ['a-1', 'x', '1.250', '1.240']], () => 2);
  assert.deepStrictEqual(r.errors, []);
  assert.strictEqual(Cmp.metrics(r.rows).netVal, -20);
  assert.strictEqual(Cmp.fromTable([['Lokasyon', 'SKU', 'Miktar']], () => 0).errors.length, 1);
  assert.deepStrictEqual(Cmp.repeats(Cmp.metrics(r.rows), Cmp.metrics(r.rows)), { skus: ['X'], locations: ['A-1'] });
});

test('kozmetik test deposu: 500 adres, 500 SKU, pre-flight temiz, sayım kapanır', () => {
  const rows = require('../js/cosmetics.js')(2026, '2026-12-24');
  const r = C.preflight(rows, {});
  assert.deepStrictEqual(r.errors, []);
  assert.strictEqual(new Set(r.lines.map(l => l.location)).size, 500);
  assert.strictEqual(new Set(r.lines.filter(l => l.sku).map(l => l.sku)).size, 500);
  assert.ok(r.lines.every(l => !l.sku || (l.sku_name && l.lot && l.pack_size)));
  const users = { 1: 'A', 2: 'B', 3: 'C' };
  C.simulate(r.lines, [], {}, { users });
  const rep = C.report(r.lines, [], {});
  assert.ok(rep.lineAccuracy > 80 && rep.lineAccuracy < 97, String(rep.lineAccuracy));
  C.simulate(r.lines, [], {}, { users, finish: true });
  assert.ok(C.summarize(r.lines, [], {}).exportReady);
});

test('SKT dilimleri ve raftaki tarih önceliği', () => {
  const E = require('../js/expiry.js'), t = '2026-12-24';
  assert.deepStrictEqual(['2026-12-23', '2026-12-24', '2027-03-24', '2027-03-25', '2027-07-01', '2028-01-01'].map(d => E.bucketOf(d, t)), ['expired', 'm3', 'm3', 'm6', 'm12', 'later']);
  const l = mk({ system_qty: 10, expiry_date: '2028-01-01', counts: [cnt(1, 8, { expiry: '2026-01-01' })] });
  const r = E.expiryReport([l, mk({ id: 'L2', expiry_date: '' })], [], {}, t);
  assert.deepStrictEqual([r.buckets.expired.qty, r.buckets.expired.value, r.noDate, r.items.length], [8, 80, 1, 1]);
});

test('ekip: eşit dağıtım, aynı raf tek kişide, 2. sayım başkasına, kişi doğruluğu', () => {
  const T = require('../js/team.js'), names = ['A', 'B', 'C', 'D', 'E', 'F'];
  const lines = C.preflight(require('../js/cosmetics.js')(2026, '2026-12-24'), {}).lines;
  T.distribute(lines, names);
  const load = names.map(n => lines.filter(l => l.counter === n).length);
  assert.ok(Math.max(...load) - Math.min(...load) <= 3, load.join());
  const owner = {};
  lines.forEach(l => { assert.ok(!owner[l.location] || owner[l.location] === l.counter); owner[l.location] = l.counter; });
  C.simulate(lines, [], {}, { team: names, users: { 1: 'X', 2: 'Y', 3: 'Z' }, finish: true });
  assert.ok(lines.every(l => l.counts.filter(c => c.level === 2).every(c => c.user !== l.counter && names.includes(c.user))));
  const s = T.stats(lines, [], {}, names).filter(r => names.includes(r.name));
  assert.ok(s.every(r => r.first > 0 && r.done === r.assigned && r.accuracy <= 100));
  const two = mk({ counts: [cnt(1, 997, { user: 'A' })] });
  T.distributeRecounts([two], [], {}, ['A', 'B']);
  assert.strictEqual(two.assignedTo, 'B');
  two.counts.push(cnt(2, 1000, { user: 'B' }));
  assert.strictEqual(T.stats([two], [], {}, ['A'])[0].wrong, 1);
});
