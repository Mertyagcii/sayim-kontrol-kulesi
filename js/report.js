/* Yönetici: Özet, Farklar & Karşılaştırma ve örnek veride rastgele sayım testi. */
(function () {
  const C = Core, A = App;
  const { esc, num, money, badge, toast } = A;
  const KINDS = { short: 'Eksik', over: 'Fazla', lot: 'Lot/SKT farkı', new: 'Yeni buluntu' };
  const build = () => C.report(A.S.lines, A.S.kv.movements, A.S.kv.settings);
  const pct = v => v == null ? '–' : '%' + v.toLocaleString('tr-TR', { maximumFractionDigits: 1 });
  const signed = (v, f) => (v > 0 ? '+' : '') + (f || num)(v);
  const REASON_NAMES = { SEBEP_GIRILMEDI: 'Sebep girilmedi', SAYIM_HATASI: 'Sayım hatası', YANLIS_RAF: 'Yanlış raf', LOT_SKT_FARKI: 'Lot / SKT farkı', EKSIK_BARKOD_ETIKET: 'Eksik barkod / etiket',
    HASAR_BLOKE_SGS: 'Hasar / bloke (SGS)', BIRIM_DONUSUM_HATASI: 'Birim dönüşüm hatası', CUTOFF_SEVK_CAKISMASI: 'Cut-off sevk çakışması', TEDARIKCI_EKSIK_FAZLA: 'Tedarikçi eksik / fazla', SISTEM_KAYIT_HATASI: 'Sistem kayıt hatası' };
  const reasonName = r => REASON_NAMES[r] || r;
  const empty = '<div class="card empty">Henüz sayım yok. Sayım girildikçe burası dolar.</div>';

  /* Sıfırdan iki yöne ayrılan çubuk: sol eksik, sağ fazla */
  const diverge = (v, max) => `<span class="dv" title="${esc(signed(v, money))}"><i class="${v < 0 ? 'neg' : 'pos'}" style="width:${max ? Math.abs(v) / max * 50 : 0}%"></i></span>`;
  const bar = (v, max) => `<span class="hb"><i style="width:${max ? v / max * 100 : 0}%"></i></span>`;
  const tile = (title, value, sub) => `<div class="kpi"><span>${title}</span><b>${value}</b><small>${sub}</small></div>`;

  A.tabs.summary = () => {
    const r = build(), s = C.summarize(A.S.lines, A.S.kv.movements, A.S.kv.settings);
    if (!r.counted) return empty;
    const top = r.skus.filter(x => x.netVal).sort((a, b) => Math.abs(b.netVal) - Math.abs(a.netVal)).slice(0, 5);
    const max = Math.max(1, ...top.map(x => Math.abs(x.netVal))), rmax = Math.max(1, ...r.reasons.map(x => x.lines));
    const misplaced = r.skus.filter(x => x.misplaced).map(x => x.sku), found = r.items.filter(x => x.kind === 'new').length;
    const todo = [
      A.expiryNote(),
      A.previousNote(),
      s.open && `${s.open} satır henüz sayılmadı`,
      s.pendingRecount && `${s.pendingRecount} satır 2. sayım bekliyor`,
      s.pendingAudit && `${s.pendingAudit} satır Audit sayımı bekliyor`,
      s.unapproved && `${s.unapproved} fark onay bekliyor`,
      misplaced.length && `Yanlış raf olabilir: ${misplaced.slice(0, 8).join(', ')}${misplaced.length > 8 ? ` +${misplaced.length - 8}` : ''}`,
      found && `${found} kayıtsız ürün bulundu; sisteme giriş gerekli`
    ].filter(Boolean);
    return `<div class="card v ${s.exportReady ? 'g' : 'y'}"><h3>${esc(A.S.kv.sessionName)} · ${s.exportReady ? 'Kesin sonuç' : 'Geçici sonuç'}</h3>
      <p>${r.counted}/${r.total} satır sayıldı, ${r.diffLines} satırda fark var. Net etki <b>${signed(r.netVal, money)}</b> (eksik ${money(Math.abs(r.shortVal))}, fazla ${money(r.overVal)}).</p>
      <button class="noprint" data-act="print">Yazdır / PDF</button></div>
    <div class="kpis">
      ${tile('Satır doğruluğu', pct(r.lineAccuracy), 'ilk sayımda ' + pct(r.firstAccuracy))}
      ${tile('Lokasyon doğruluğu', pct(r.locationAccuracy), 'farksız raf oranı')}
      ${tile('SKU doğruluğu', pct(r.skuAccuracy), 'farksız malzeme oranı')}
      ${tile('Değer doğruluğu', pct(r.valueAccuracy), 'sayılan stok ' + money(r.sysVal))}
    </div>
    <div class="two">
      <div class="card"><h3>En büyük 5 fark (net tutar)</h3><p class="legend"><i class="neg"></i>Eksik <i class="pos"></i>Fazla</p>
        <table>${top.map(x => `<tr><td>${esc(x.sku)}</td><td class="w">${diverge(x.netVal, max)}</td><td class="n">${signed(x.netVal, money)}</td></tr>`).join('') || '<tr><td>Tutar farkı yok</td></tr>'}</table></div>
      <div class="card"><h3>Bölge doğruluğu</h3><table>${r.zones.map(z => `<tr><td>Zone ${esc(z.zone)}</td><td class="w">${bar(z.ok, z.counted)}</td><td class="n">${pct(z.ok / z.counted * 100)}</td><td class="n">${signed(z.netVal, money)}</td></tr>`).join('')}</table></div>
      <div class="card"><h3>Fark sebepleri (satır)</h3><table>${r.reasons.map(x => `<tr><td>${esc(reasonName(x.reason))}</td><td class="w">${bar(x.lines, rmax)}</td><td class="n">${x.lines}</td></tr>`).join('') || '<tr><td>Fark yok</td></tr>'}</table></div>
      <div class="card"><h3>Yapılacaklar</h3>${todo.length ? `<ul>${todo.map(t => `<li>${esc(t)}</li>`).join('')}</ul>` : '<p>Açık iş yok.</p>'}</div>
    </div>`;
  };

  A.tabs.diff = () => {
    const r = build();
    if (!r.counted) return empty;
    const kind = A.ui.kind || '';
    const items = A.filtered(r.items).filter(x => kind ? x.kind === kind : x.kind !== 'ok')
      .sort((a, b) => Math.abs(b.e.diffValue) - Math.abs(a.e.diffValue));
    const p = A.paged(items, 50), q = v => v == null ? '–' : num(v);
    const skus = r.skus.filter(x => x.short || x.over || x.lot);
    return `<div class="bar">${A.zoneSelect()}${A.searchBox()}<select data-change="kind"><option value="">Tüm farklar</option>${Object.entries(KINDS).map(([k, v]) => `<option value="${k}" ${kind === k ? 'selected' : ''}>${v}</option>`).join('')}</select>
      <button data-act="diffCsv">Excel’e aktar (CSV)</button></div>
    <div class="card scroll"><h3>Sistem ↔ Sayım karşılaştırması (${items.length} satır)</h3>
      <table><tr><th>Lokasyon</th><th>SKU</th><th>Tür</th><th class="n">Sistem</th><th class="n">1. sayım</th><th class="n">2.</th><th class="n">3.</th><th class="n">Fark</th><th class="n">Tutar</th><th>Sebep</th><th>Durum</th></tr>
      ${p.slice.map(x => `<tr><td>${esc(x.l.location)}</td><td>${esc(x.l.sku || 'boş')}<small class="pn">${esc(x.l.sku_name)}</small></td><td>${KINDS[x.kind] || ''}${x.kind === 'lot' ? ` <small>${esc(x.l.lot)} → ${esc(x.e.last.lot)}</small>` : ''}</td>
        <td class="n">${q(x.e.expected)}</td><td class="n">${q(x.c1)}</td><td class="n">${q(x.c2)}</td><td class="n">${q(x.c3)}</td>
        <td class="n ${x.e.diff < 0 ? 'minus' : x.e.diff > 0 ? 'plus' : ''}">${signed(x.e.diff)}</td><td class="n">${signed(x.e.diffValue, money)}</td><td>${x.l.reason ? esc(reasonName(x.l.reason)) : '–'}</td><td>${badge(x.e.state)}</td></tr>`).join('')}</table>${p.nav}</div>
    <div class="card scroll"><h3>Malzeme bazında (tüm raflar toplamı)${skus.length > 100 ? ` · en yüksek 100 / ${skus.length}` : ''}</h3>
      <table><tr><th>SKU</th><th class="n">Sistem</th><th class="n">Sayım</th><th class="n">Net fark</th><th class="n">Net tutar</th><th class="n">Brüt tutar</th><th>Not</th></tr>
      ${skus.slice(0, 100).map(x => `<tr><td>${esc(x.sku)}</td><td class="n">${num(x.system)}</td><td class="n">${num(x.counted)}</td><td class="n ${x.net < 0 ? 'minus' : x.net > 0 ? 'plus' : ''}">${signed(x.net)}</td>
        <td class="n">${signed(x.netVal, money)}</td><td class="n">${money(x.grossVal)}</td><td>${[x.misplaced && 'yanlış raf olabilir', x.lot && 'lot/SKT farkı'].filter(Boolean).join(' · ')}</td></tr>`).join('')}</table></div>`;
  };
  A.changes.kind = el => { A.ui.kind = el.value; A.ui.page = 0; A.render(); };
  A.actions.print = () => window.print();
  A.actions.diffCsv = () => {
    const rows = build().items.filter(x => x.kind !== 'ok');
    A.download('Sayim_Farklari.csv', C.toCSV([['Zone', 'Lokasyon', 'SKU', 'Ürün', 'Lot', 'Tür', 'Sistem', '1. sayım', '2. sayım', '3. sayım', 'Fark', 'Tutar', 'Sebep'],
      ...rows.map(x => [x.l.zone, x.l.location, x.l.sku, x.l.sku_name || '', x.l.lot, KINDS[x.kind], x.e.expected, x.c1, x.c2, x.c3, x.e.diff, x.e.diffValue, x.l.reason || ''])]), 'text/csv');
  };

  /* ---------- Test: yalnızca örnek veride ---------- */
  const isDemo = () => A.S.log.length > 0 && A.S.log[0].action === 'ORNEK_VERI_YUKLEME';
  A.demoButton = () => {
    if (!isDemo() || (A.S.kv.pins.admin && A.ui.role !== 'admin')) return '';
    const s = C.summarize(A.S.lines, A.S.kv.movements, A.S.kv.settings);
    if (s.exportReady) return '<button data-act="sample">Testi sıfırla</button>';
    return `<button data-act="simulate">${s.open ? 'Test: rastgele sayım gir' : 'Test: kalanları sonuçlandır'}</button>`;
  };
  A.actions.simulate = async () => {
    if (!isDemo()) return toast('Rastgele sayım yalnızca örnek veride çalışır', true);
    const kv = A.S.kv, finish = !A.S.lines.some(l => !l.counts.length);
    if (!kv.cutoffAt) kv.cutoffAt = Date.now();
    const me = kv.users.counter || 'Ayşe';
    const changed = C.simulate(A.S.lines, kv.movements, kv.settings, { finish, team: kv.team, users: { 1: me, 2: me === 'Deniz' ? 'Ece' : 'Deniz', 3: kv.users.audit || 'Ceren' } });
    await A.commit('TEST_RASTGELE_SAYIM', { lines: changed.length, finish }, changed);
    A.ui.role = 'admin'; A.ui.tab = 'summary'; A.ui.page = 0; A.ui.zone = ''; A.ui.q = ''; A.render(); window.scrollTo(0, 0);
    toast(finish ? 'Kalan sayım ve onaylar tamamlandı' : 'Rastgele sayım girildi; birkaç satır size bırakıldı');
  };
})();
