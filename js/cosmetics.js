/* TEST VERİSİ: uydurma kozmetik deposu (500 adres, 500 farklı SKU). Aynı tohum = aynı depo. */
(function (root) {
'use strict';
// [zone, SKU ön eki, ürün sayısı, ürünler, varyantlar, hacimler, maliyet aralığı ₺, koli içi, palet içi koli, SKT ay aralığı]
const GROUPS = [
  ['A', 'CLT', 100, ['Nemlendirici Krem', 'Hyaluronik Serum', 'C Vitamini Serum', 'Göz Kremi', 'Misel Su', 'Yüz Temizleme Jeli', 'Tonik', 'Gece Kremi', 'Peeling', 'Kil Maskesi'],
    ['Kuru Cilt', 'Yağlı Cilt', 'Karma Cilt', 'Hassas Cilt', 'Yaşlanma Karşıtı', 'Aydınlatıcı'], ['30 ml', '50 ml', '150 ml', '200 ml'], [45, 280], [6, 12, 24], [20, 40], [3, 30]],
  ['M', 'MKY', 50, ['Mat Ruj', 'Likit Ruj', 'Dudak Parlatıcı', 'Oje', 'Allık'],
    ['Nude', 'Gül Kurusu', 'Mercan', 'Kiraz', 'Bordo', 'Fuşya', 'Şeftali', 'Kiremit'], ['4 g', '8 ml', '12 g'], [25, 150], [12, 24, 36], [30, 60], [6, 36]],
  ['M', 'MKY', 35, ['Fondöten', 'Kapatıcı', 'Pudra'],
    ['01 Porselen', '02 Fildişi', '03 Açık Bej', '04 Bej', '05 Bal', '06 Buğday', '07 Karamel', '08 Bronz'], ['12 g', '30 ml'], [60, 210], [12, 24], [30, 60], [6, 30]],
  ['M', 'MKY', 35, ['Maskara', 'Eyeliner', 'Kaş Kalemi', 'Far Paleti'],
    ['Siyah', 'Kahve', 'Antrasit', 'Lacivert', 'Toprak Tonları', 'Suya Dayanıklı'], ['Mini', 'Standart'], [30, 190], [12, 24, 36], [30, 60], [3, 30]],
  ['S', 'SAC', 80, ['Şampuan', 'Saç Kremi', 'Saç Maskesi', 'Saç Serumu', 'Saç Spreyi', 'Saç Köpüğü', 'Bakım Yağı', 'Saç Toniği'],
    ['Onarıcı', 'Boyalı Saç', 'Kepek Karşıtı', 'Hacim Veren', 'Argan', 'Keratin', 'Dökülme Karşıtı'], ['100 ml', '250 ml', '400 ml'], [30, 160], [6, 12, 24], [24, 40], [4, 36]],
  ['P', 'PRF', 60, ['Eau de Parfum', 'Eau de Toilette', 'Vücut Spreyi', 'Kolonya'],
    ['Amber', 'Çiçeksi', 'Odunsu', 'Narenciye', 'Vanilya', 'Okyanus', 'Misk', 'Gül'], ['30 ml', '50 ml', '100 ml'], [120, 1450], [6, 12], [20, 30], [12, 48]],
  ['G', 'VCT', 80, ['Güneş Kremi SPF30', 'Güneş Kremi SPF50', 'Güneş Sonrası Jel', 'Vücut Losyonu', 'El Kremi', 'Duş Jeli', 'Vücut Peelingi', 'Deodorant'],
    ['Aloe Vera', 'Hindistan Cevizi', 'Shea Yağı', 'Parfümsüz', 'Çocuk', 'Spor'], ['75 ml', '200 ml', '300 ml'], [28, 190], [12, 24], [24, 40], [2, 30]],
  ['H', 'AMB', 60, ['PET Şişe', 'Cam Şişe', 'Pompa Başlık', 'Sprey Başlık', 'Vidalı Kapak', 'Kavanoz', 'Ürün Kutusu', 'Etiket Rulosu', 'Shrink Film', 'Sevkiyat Kolisi'],
    ['Şeffaf', 'Beyaz', 'Amber', 'Altın', 'Gümüş', 'Mat Siyah'], ['30 ml', '50 ml', '200 ml', 'Standart'], [0.2, 18], [100, 250, 500], [20, 40], [0, 0]]
];

function build(seed, today) {
  let s = seed || 2026;
  const rnd = () => { s = (s * 48271) % 2147483647; return s / 2147483647; };
  const pick = a => a[Math.floor(rnd() * a.length)];
  const between = (a, b) => a + rnd() * (b - a);
  today = today ? new Date(today) : new Date();
  const lotNo = () => 'L' + pick(['24', '25', '26']) + pick(['A', 'B', 'C', 'K']) + String(Math.floor(between(100, 9999))).padStart(4, '0');
  const expiry = range => {
    if (!range[1]) return '';
    const roll = rnd(); // %3 tarihi geçmiş, %8 altı aydan az
    const months = roll < 0.03 ? -between(1, 8) : roll < 0.11 ? between(1, 6) : Math.max(7, between(range[0], range[1]));
    const d = new Date(today); d.setMonth(d.getMonth() + Math.round(months)); d.setDate(1 + Math.floor(rnd() * 28));
    return d.toISOString().slice(0, 10);
  };

  const skus = [], names = new Set(), serial = {};
  GROUPS.forEach(([zone, prefix, count, products, variants, sizes, cost, packs, cpp, shelf]) => {
    for (let i = 1; i <= count; i++) {
      let name;
      do name = `${pick(products)} ${pick(variants)} ${pick(sizes)}`; while (names.has(name));
      names.add(name);
      serial[prefix] = (serial[prefix] || 1000) + 1;
      skus.push({ sku: `${prefix}-${serial[prefix]}`, sku_name: name, zone, unit_cost: Math.round(between(cost[0], cost[1]) * 100) / 100, pack_size: pick(packs), cpp: Math.round(between(cpp[0], cpp[1])), shelf });
    }
  });

  const rows = [], used = {};
  const address = zone => {
    const n = used[zone] = (used[zone] || 0) + 1;
    return `${zone}-${String(Math.ceil(n / 20)).padStart(2, '0')}-${String((n - 1) % 20 + 1).padStart(2, '0')}`;
  };
  const stock = (p, location, zone, status) => {
    const cases = Math.floor(between(1, p.zone === 'H' ? 30 : 45));
    rows.push({ count_id: 'K' + String(rows.length + 1).padStart(4, '0'), zone, location, sku: p.sku, sku_name: p.sku_name, lot: lotNo(), expiry_date: expiry(p.shelf), uom: 'ADET',
      pack_size: p.pack_size, unit_cost: p.unit_cost, status: status || (p.zone === 'H' ? 'RAW_PACK' : 'AVAILABLE'), system_qty: cases * p.pack_size + (rnd() < 0.4 ? Math.floor(rnd() * p.pack_size) : 0), cases_per_pallet: p.cpp });
  };

  // 440 ürün tek başına bir adreste, 60 ürün 30 karışık adreste (toplam 470 adres)
  const special = { 3: 'BLOCKED_SGS', 11: 'RETURN_HOLD', 17: 'DOCK_STAGING', 23: 'VAS_WIP' };
  const zoneOf = { RETURN_HOLD: 'R', DOCK_STAGING: 'D', VAS_WIP: 'V', BLOCKED_SGS: 'Q' };
  let mixed = null, mixedLeft = 60;
  skus.forEach((p, i) => {
    const status = p.zone !== 'H' ? special[i % 40] : undefined;
    const zone = status ? zoneOf[status] : p.zone;
    if (!status && mixedLeft && i % 7 < 2) {
      if (mixed && mixed.zone === zone) { stock(p, mixed.location, zone); mixed = null; mixedLeft--; return; }
      if (mixedLeft > 1 && !mixed) { mixed = { zone, location: address(zone) }; stock(p, mixed.location, zone); mixedLeft--; return; }
    }
    stock(p, address(zone), zone, status);
  });
  // kalan adresler: 2/3'ü ikinci lot (yedek raf), kalanı boş raf
  const total = () => new Set(rows.map(r => r.location)).size;
  const rest = 500 - total(), reserve = Math.round(rest * 2 / 3);
  for (let i = 0; i < reserve; i++) { const p = skus[(i * 13 + 5) % 440]; stock(p, address(p.zone), p.zone); }
  for (let i = 0; total() < 500; i++) {
    const zone = GROUPS[i % GROUPS.length][0], location = address(zone);
    rows.push({ count_id: 'K' + String(rows.length + 1).padStart(4, '0'), zone, location, sku: '', sku_name: '', lot: '', expiry_date: '', uom: 'ADET', pack_size: '', unit_cost: '', status: 'EMPTY', system_qty: 0, cases_per_pallet: '' });
  }
  return rows;
}

if (typeof module !== 'undefined') module.exports = build; else root.Cosmetics = build;
})(this);
