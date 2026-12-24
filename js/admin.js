/* Yönetici: Kontrol Kulesi, veri yükleme (Pre-Flight), ayarlar ve kapanış paketi. */
(function () {
  const C = Core, A = App;
  const { esc, num, money, time, badge, toast, $ } = A;
  let imp = null; // { name, headers, rows, map, decimal, merge, result }

  const TABS = { dash: 'Kontrol Kulesi', summary: 'Yönetici Özeti', diff: 'Farklar & Karşılaştırma', prev: 'Geçen Yıl', skt: 'SKT Raporu', team: 'Ekip', import: 'Veri Yükleme', wizard: 'Entegrasyon Sihirbazı', close: 'Kapanış Paketi', settings: 'Ayarlar' };
  A.tabs = {};
  A.views.admin = () => {
    const tab = A.S.lines.length || ['import', 'wizard', 'settings', 'prev', 'team'].includes(A.ui.tab) ? A.ui.tab : 'import';
    return `<nav class="tabs">${Object.entries(TABS).map(([k, v]) => `<button data-act="tab" data-tab="${k}" class="${k === tab ? 'on' : ''}">${v}</button>`).join('')}</nav>${A.tabs[tab]()}`;
  };
  A.actions.tab = el => { A.ui.tab = el.dataset.tab; A.ui.page = 0; A.ui.q = ''; A.render(); };

  /* ---------- Kontrol Kulesi ---------- */
  const kpi = (title, value, sub, cls) => `<div class="kpi ${cls || ''}"><span>${title}</span><b>${value}</b><small>${sub}</small></div>`;
  A.tabs.dash = () => {
    const S = A.S, s = C.summarize(S.lines, S.kv.movements, S.kv.settings);
    const items = A.filtered(s.ev).filter(x => !A.ui.state || x.e.state === A.ui.state);
    const rank = { AUDIT: 0, VARIANCE: 0, RECOUNT: 1, OPEN: 2, CLOSED_ADJ: 3, CLOSED_OK: 3 };
    items.sort((a, b) => rank[a.e.state] - rank[b.e.state] || a.l.location.localeCompare(b.l.location, 'tr', { numeric: true }));
    const p = A.paged(items, 50);
    const chain = C.verifyChain(S.log);
    return `
    <div class="bar">${S.kv.cutoffAt
      ? `<span class="badge blue">Cut-Off kilitli · ${time(S.kv.cutoffAt)}</span><button data-act="unlock">Kilidi kaldır</button>`
      : '<button class="primary" data-act="cutoff">Cut-Off kilitle ve sayımı başlat</button>'}
      <button data-act="movement">+ Cut-Off hareketi</button>
      <span class="badge ${chain.ok ? 'green' : 'red'}">Denetim izi ${chain.ok ? 'bütün (' + chain.count + ')' : 'BOZUK: kayıt ' + chain.at}</span></div>
    <div class="kpis">
      ${kpi('Tamamlanan lokasyon', '%' + Math.round(s.locPct), `${s.locDone}/${s.locTotal} lokasyon · ${s.skuCounted} SKU sayıldı`, s.locPct === 100 ? 'g' : '')}
      ${kpi('Bekleyen 2. sayım / Audit', `${s.pendingRecount} / ${s.pendingAudit}`, s.slowest ? `En yavaş: Zone ${esc(s.slowest.zone)} (%${Math.round(s.slowest.pct)})` : 'Tüm bölgeler tamam', s.pendingAudit ? 'r' : s.pendingRecount ? 'y' : 'g')}
      ${kpi('Net fark', `${s.netQty > 0 ? '+' : ''}${num(s.netQty)} · ${money(s.netVal)}`, `Brüt: ${num(s.grossQty)} · ${money(s.grossVal)}`)}
      ${kpi('Hız', `${num(Math.round(s.speed))} sayım/sa`, s.remaining ? `Kalan ${s.remaining} · Tahmini bitiş ${s.eta ? time(s.eta) : '–'}` : 'Sayım tamamlandı')}
      ${kpi('Kapanış engeli', s.blockers, `sebep kodsuz fark · ${s.unapproved} onaysız`, s.blockers ? 'r' : s.exportReady ? 'g' : 'y')}
    </div>
    <div class="zones">${s.zones.map(z => `<div class="card"><b>Zone ${esc(z.zone)}</b><div class="meter"><i style="width:${z.pct}%"></i></div>
      <small>%${Math.round(z.pct)} tamam · doğruluk ${z.accuracy == null ? '–' : '%' + Math.round(z.accuracy)}</small></div>`).join('')}</div>
    <div class="bar">${A.zoneSelect()}${A.searchBox()}<select data-change="stateFilter"><option value="">Tüm durumlar</option>
      ${['OPEN', 'RECOUNT', 'AUDIT', 'VARIANCE', 'CLOSED_OK', 'CLOSED_ADJ'].map(k => `<option value="${k}" ${A.ui.state === k ? 'selected' : ''}>${k}</option>`).join('')}</select></div>
    <div class="card scroll"><table><tr><th>Lokasyon</th><th>SKU</th><th>Lot</th><th>Stok durumu</th><th class="n">Sistem</th><th class="n">Sayım</th><th class="n">Fark</th><th>Sonuç</th></tr>
      ${p.slice.map(({ l, e }) => `<tr><td>${esc(l.location)}</td><td>${esc(l.sku || 'boş')}<small class="pn">${esc(l.sku_name)}</small>${e.flags.includes('UNEXPECTED_FOUND') ? ' <span class="flag">YENİ</span>' : ''}${e.flags.includes('CUTOFF_MOVEMENT') ? ' <span class="flag">CUT-OFF</span>' : ''}</td>
      <td>${esc(l.lot)}${e.mismatch ? ' <span class="flag">LOT_MISMATCH</span>' : ''}</td><td>${esc(l.status)}</td><td class="n">${num(e.expected)}</td><td class="n">${e.last ? num(e.last.qty) : '–'}</td>
      <td class="n">${e.diff == null ? '–' : num(e.diff)}</td><td>${badge(e.state)}</td></tr>`).join('')}</table>${p.nav}</div>
    ${S.kv.movements.length ? `<details class="card"><summary>Cut-Off hareket logu (${S.kv.movements.length})</summary><div class="scroll"><table><tr><th>Zaman</th><th>Tür</th><th>Kaynak</th><th>Hedef</th><th>SKU</th><th class="n">Miktar</th><th>Kullanıcı</th><th>Not</th></tr>
      ${S.kv.movements.map(m => `<tr><td>${time(m.ts)}</td><td>${m.type}</td><td>${esc(m.location)}</td><td>${esc(m.toLocation)}</td><td>${esc(m.sku)}</td><td class="n">${num(m.qty)}</td><td>${esc(m.user)}</td><td>${esc(m.note)}</td></tr>`).join('')}</table></div></details>` : ''}`;
  };
  A.changes.stateFilter = el => { A.ui.state = el.value; A.ui.page = 0; A.render(); };
  A.actions.cutoff = async () => {
    if (!A.S.lines.length) return toast('Önce veri yükleyin', true);
    if (!confirm('Cut-Off kilitlenecek: stok görüntüsü donar, sayım başlar.')) return;
    A.S.kv.cutoffAt = Date.now(); await A.commit('CUTOFF_KILIT', { at: A.S.kv.cutoffAt }); A.render();
  };
  A.actions.unlock = async () => {
    if (A.S.lines.some(l => l.counts.length) || A.S.kv.movements.length) return toast('Sayım veya hareket kaydı varken Cut-Off kaldırılamaz', true);
    A.S.kv.cutoffAt = null; await A.commit('CUTOFF_KILIT_KALDIR'); A.render();
  };

  /* ---------- Veri yükleme ---------- */
  A.tabs.import = () => {
    const locked = A.S.lines.some(l => l.counts.length);
    return `<div class="bar"><button data-act="sample">Örnek Veri Yükle</button><button data-act="cosmetics">Kozmetik testi (500 adres)</button><button data-act="template">Boş CSV şablonu indir</button>
      ${A.S.lines.length ? '<button class="danger" data-act="reset">Tüm sayımı sil</button>' : ''}</div>
    ${locked ? '<div class="card v y">Sayım kaydı var. Yeni snapshot yüklemek için önce yedek alıp “Tüm sayımı sil” kullanın.</div>' : `
    <label class="drop" id="drop">Excel / CSV dosyasını buraya sürükleyin veya seçmek için dokunun<input type="file" accept=".xlsx,.xls,.csv,.txt" data-change="file" hidden></label>`}
    ${imp && !locked ? mappingUI() : ''}`;
  };
  function mappingUI() {
    const opt = f => `<option value="">— boş —</option>` + imp.headers.map(h => `<option ${imp.map[f] === h ? 'selected' : ''} value="${esc(h)}">${esc(h)}</option>`).join('');
    const r = imp.result;
    return `<div class="card"><h3>Kolon eşleştirme · ${esc(imp.name)} (${imp.rows.length} satır)</h3>
      <div class="map">${C.FIELDS.concat(C.OPTIONAL_FIELDS).map(f => `<label>${f}${C.FIELDS.includes(f) ? ' *' : ' (opsiyonel)'}<select data-change="map" data-field="${f}">${opt(f)}</select></label>`).join('')}</div>
      <div class="bar"><label>Sayı biçimi <select data-change="decimal">${[['auto', 'Otomatik'], ['tr', '1.234,5'], ['en', '1,234.5']].map(([v, t]) => `<option value="${v}" ${imp.decimal === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      <label class="check"><input type="checkbox" data-change="merge" ${imp.merge ? 'checked' : ''}> Mükerrer satırları toplayarak birleştir</label>
      <button class="primary" data-act="preflight">Pre-Flight kontrolü</button></div></div>
    ${r ? `<div class="card v ${r.errors.length ? 'r' : r.warnings.length ? 'y' : 'g'}"><h3>Pre-Flight: ${r.errors.length} hata · ${r.warnings.length} uyarı</h3>
      <p>${r.stats.lines} satır · ${r.stats.empty} boş lokasyon · ${r.stats.duplicates} mükerrer · pack_size eksik ${r.stats.noPack} SKU · sayı biçimi ${r.stats.decimal === 'tr' ? '1.234,5' : '1,234.5'}</p>
      ${[['Hatalar', r.errors], ['Uyarılar', r.warnings]].filter(x => x[1].length).map(([t, l]) => `<details ${t === 'Hatalar' ? 'open' : ''}><summary>${t}</summary><ul>${l.slice(0, 100).map(m => `<li>${esc(m)}</li>`).join('')}${l.length > 100 ? `<li>… ${l.length - 100} tane daha</li>` : ''}</ul></details>`).join('')}
      ${r.errors.length ? '<p>Hatalar düzeltilmeden yükleme yapılmaz.</p>' : `<p>İlk satır kontrolü: <code>${esc(C.FIELDS.map(f => r.lines[0][f]).join(' | '))}</code></p><button class="primary" data-act="doImport">${r.stats.lines} satırı yükle</button>`}</div>` : ''}`;
  }
  A.readTable = async file => {
    const buf = await file.arrayBuffer();
    let table;
    if (/\.(xlsx|xls)$/i.test(file.name)) {
      const wb = XLSX.read(buf, { type: 'array' });
      table = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: '', blankrows: false });
    } else {
      let text;
      try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf); }
      catch (e) { text = new TextDecoder('windows-1254').decode(buf); }
      table = C.parseCSV(text);
    }
    return table;
  };
  async function readFile(file) {
    const table = await A.readTable(file);
    if (table.length < 2) throw new Error('Dosyada başlık ve en az bir veri satırı olmalı');
    const headers = table[0].map(h => String(h).trim());
    const rows = table.slice(1).map(r => Object.fromEntries(headers.map((h, i) => [h, r[i] === undefined ? '' : r[i]])));
    const profile = A.S.kv.wizard && A.S.kv.wizard.mapping;
    imp = { name: file.name, headers, rows, map: C.guessMapping(headers, profile), decimal: 'auto', merge: false, result: null };
    A.render();
  }
  const openFile = f => readFile(f).catch(e => toast('Dosya okunamadı: ' + e.message, true));
  A.changes.file = el => { if (el.files[0]) openFile(el.files[0]); el.value = ''; };
  ['dragover', 'drop'].forEach(type => document.addEventListener(type, e => {
    e.preventDefault();
    const zone = e.target.closest && e.target.closest('#drop');
    if (type === 'drop' && zone && e.dataTransfer.files[0]) openFile(e.dataTransfer.files[0]);
  }));
  A.changes.map = el => { imp.map[el.dataset.field] = el.value; imp.result = null; A.render(); };
  A.changes.decimal = el => { imp.decimal = el.value; imp.result = null; A.render(); };
  A.changes.merge = el => { imp.merge = el.checked; imp.result = null; A.render(); };
  A.actions.preflight = () => {
    const missing = C.FIELDS.filter(f => !imp.map[f] && f !== 'count_id');
    if (missing.length) return toast('Eşleştirilmemiş zorunlu alan: ' + missing.join(', '), true);
    const records = imp.rows.map(r => Object.fromEntries(Object.entries(imp.map).filter(x => x[1]).map(([f, h]) => [f, r[h]])));
    imp.result = C.preflight(records, { decimal: imp.decimal, mergeDuplicates: imp.merge });
    if (!imp.result.lines.length && !imp.result.errors.length) imp.result.errors.push('Yüklenecek satır yok');
    A.render();
  };
  A.actions.doImport = async () => {
    if (A.S.lines.length && !confirm('Mevcut snapshot silinip yenisi yüklenecek. Devam?')) return;
    const kv = Object.assign(A.freshKv(), { pins: A.S.kv.pins, users: A.S.kv.users, settings: A.S.kv.settings, wizard: A.S.kv.wizard, previous: A.S.kv.previous, team: A.S.kv.team });
    const log = [C.chainEntry(null, Date.now(), A.user() || 'Yönetici', 'admin', 'SNAPSHOT_YUKLEME', { file: imp.name, stats: imp.result.stats })];
    await Store.replaceAll({ lines: imp.result.lines, log, kv });
    imp = null; await A.reload(); A.ui.tab = 'dash'; A.render(); toast('Snapshot yüklendi. Sayımı başlatmak için Cut-Off kilitleyin.');
  };
  A.actions.template = () => {
    const head = C.FIELDS.concat(C.OPTIONAL_FIELDS);
    A.download('sayim_sablonu.csv', C.toCSV([head, ['CNT-1', 'A', 'A-01-01', 'SKU-1', 'LOT1', '31.12.2027', 'ADET', 24, 12.5, 'AVAILABLE', 240, 20]]), 'text/csv');
  };
  A.actions.reset = async () => {
    if (!confirm('Bu cihazdaki tüm sayım verisi silinecek. Yedek aldınız mı?')) return;
    const kv = Object.assign(A.freshKv(), { pins: A.S.kv.pins, users: A.S.kv.users, settings: A.S.kv.settings, wizard: A.S.kv.wizard, previous: A.S.kv.previous, team: A.S.kv.team });
    await Store.replaceAll({ lines: [], log: [], kv }); await A.reload(); A.ui.tab = 'import'; A.render();
  };

  /* ---------- Kapanış paketi ---------- */
  const profileName = f => (A.S.kv.wizard && A.S.kv.wizard.mapping && A.S.kv.wizard.mapping[f]) || f;
  A.adjustmentCSV = () => {
    const rows = C.adjustmentRows(A.S.lines, A.S.kv.movements, A.S.kv.settings);
    return C.toCSV([C.ADJ_FIELDS.map(profileName), ...rows.map(r => C.ADJ_FIELDS.map(f => r[f]))]);
  };
  function auditCSV() {
    const S = A.S, s = C.summarize(S.lines, S.kv.movements, S.kv.settings);
    const skus = new Map(), reasons = {};
    s.ev.forEach(({ l, e }) => {
      if (e.diff === null || (e.state === 'CLOSED_OK')) return;
      const x = skus.get(l.sku) || { sku: l.sku, net: 0, gross: 0, val: 0 };
      x.net += e.diff; x.gross += Math.abs(e.diff); x.val += Math.abs(e.diffValue); skus.set(l.sku, x);
      const r = l.reason || 'SEBEP_GIRILMEDI';
      reasons[r] = (reasons[r] || 0) + 1;
    });
    const pct = v => v == null ? '' : C.round(Math.round(v * 10) / 10);
    return C.toCSV([
      ['AUDIT RAPORU', S.kv.sessionName], ['Üretim', new Date().toLocaleString('tr-TR')], ['Durum', s.exportReady ? 'KAPANABİLİR' : 'TAMAMLANMADI'], [],
      ['BÖLGE DOĞRULUK'], ['Zone', 'Satır', 'Sayılan', 'Farksız', 'Doğruluk %', 'Tamamlanma %'],
      ...s.zones.map(z => [z.zone, z.total, z.counted, z.ok, pct(z.accuracy), pct(z.pct)]), [],
      ['EN ÇOK FARK ÇIKAN İLK 20 SKU (tutara göre)'], ['SKU', 'Net adet', 'Brüt adet', 'Brüt tutar'],
      ...[...skus.values()].filter(x => x.gross || x.val).sort((a, b) => b.val - a.val || b.gross - a.gross).slice(0, 20).map(x => [x.sku, C.round(x.net), C.round(x.gross), C.round(x.val)]), [],
      ['SEBEP KODU DAĞILIMI'], ['Sebep', 'Satır'], ...Object.entries(reasons).sort((a, b) => b[1] - a[1]), [],
      ['UNEXPECTED_FOUND'], ['Zone', 'Lokasyon', 'SKU', 'Lot', 'SKT', 'Adet', 'Bulan', 'Zaman', 'Not'],
      ...s.ev.filter(x => x.l.unexpected).map(({ l, e }) => [l.zone, l.location, l.sku, l.lot, l.expiry_date, e.last.qty, l.counts[0].user, new Date(l.counts[0].ts).toLocaleString('tr-TR'), l.counts[0].note])
    ]);
  }
  const trailJSON = () => JSON.stringify({ app: 'SayimKontrolKulesi', session: A.S.kv.sessionName, cutoffAt: A.S.kv.cutoffAt, deviceId: A.S.kv.deviceId, chain: C.verifyChain(A.S.log),
    log: A.S.log, tabletLogs: A.S.kv.externalLogs, movements: A.S.kv.movements, lines: A.S.lines }, null, 1);

  A.tabs.close = () => {
    const s = C.summarize(A.S.lines, A.S.kv.movements, A.S.kv.settings);
    const n = C.adjustmentRows(A.S.lines, A.S.kv.movements, A.S.kv.settings).length;
    const gate = [['Sayılmamış satır', s.open], ['Bekleyen 2. sayım', s.pendingRecount], ['Bekleyen Audit sayımı', s.pendingAudit], ['Sebep kodsuz fark', s.blockers], ['Onaysız fark', s.unapproved]];
    return `<div class="card v ${s.exportReady ? 'g' : 'r'}"><h3>${s.exportReady ? 'Kapanışa hazır' : 'WMS export kilitli'}</h3>
      <table>${gate.map(([t, v]) => `<tr><td>${v ? '✖' : '✔'} ${t}</td><td class="n">${v}</td></tr>`).join('')}</table>
      <div class="bar"><button class="primary" data-act="package" ${s.exportReady ? '' : 'disabled'}>Kapanış paketini indir (3 dosya) · ${n} düzeltme</button></div></div>
    <div class="card"><h3>Ara raporlar (her zaman alınabilir)</h3><div class="bar"><button data-act="report">Audit raporu (CSV)</button><button data-act="trail">Denetim izi (JSON)</button></div></div>
    <div class="card"><h3>Kör tablet paketi</h3><p class="muted">Sistem bakiyesi ve maliyet içermez. Tablette “Geri Yükle” ile açılır; tabletten dönen sonuç dosyasını bu cihazda “Geri Yükle” ile birleştirin.</p>
      <div class="bar">${A.zoneSelect()}<button data-act="blind">Tablet paketi indir</button></div></div>`;
  };
  A.actions.report = () => A.download('Audit_Raporu_Ozet.csv', auditCSV(), 'text/csv');
  A.actions.trail = () => A.download('Tam_Denetim_Izi.json', trailJSON());
  A.actions.package = async () => {
    if (!C.summarize(A.S.lines, A.S.kv.movements, A.S.kv.settings).exportReady) return toast('Kapanış engelleri var', true);
    await A.commit('KAPANIS_PAKETI', { adjustments: C.adjustmentRows(A.S.lines, A.S.kv.movements, A.S.kv.settings).length });
    A.download('WMS_Duzeltme_Fisi.csv', A.adjustmentCSV(), 'text/csv');
    setTimeout(A.actions.report, 400);
    setTimeout(A.actions.trail, 800);
    A.render();
  };
  A.actions.blind = () => {
    if (!A.S.kv.cutoffAt) return toast('Önce Cut-Off kilitleyin', true);
    const lines = C.blindLines(A.S.lines, A.S.kv.movements, A.S.kv.settings, A.ui.zone);
    if (!lines.length) return toast('Bu bölgede bekleyen sayım görevi yok', true);
    const kv = Object.assign(A.freshKv(), { sessionName: A.S.kv.sessionName, cutoffAt: A.S.kv.cutoffAt, blind: true });
    A.download(`tablet_paketi_${A.ui.zone || 'tum'}_${A.stamp()}.json`, JSON.stringify(A.backupObject(lines, kv, [], 'BLIND')));
  };

  /* ---------- Ayarlar ---------- */
  A.tabs.settings = () => {
    const s = A.S.kv.settings;
    return `<form class="card" data-submit="settings" novalidate><h3>Sayım kuralları</h3>
      <label>Oturum adı<input name="session" value="${esc(A.S.kv.sessionName)}"></label>
      <div class="grid3"><label>2. sayım toleransı (%)<input name="tolerancePct" type="number" step="any" min="0" value="${s.tolerancePct}"></label>
      <label>Yüksek tutarlı SKU: birim maliyet ≥<input name="highUnitCost" type="number" step="any" min="0" value="${s.highUnitCost}"></label>
      <label>Yüksek fark tutarı ≥<input name="highDiffValue" type="number" step="any" min="0" value="${s.highDiffValue}"></label></div>
      <p class="muted">Tolerans içi fark → farklı sayımcıya kör 2. sayım. Eşik üstü, yüksek tutarlı veya lot/SKT çelişkisi → Audit sayımı.</p>
      <h3>Rol PIN’leri</h3><div class="grid3">${['lead', 'audit', 'admin'].map(r => `<label>${A.ROLES[r]} ${A.S.kv.pins[r] ? '(ayarlı)' : ''}<input name="pin_${r}" type="password" inputmode="numeric" autocomplete="new-password" placeholder="${A.S.kv.pins[r] ? 'değiştirmek için yazın, silmek için -' : 'PIN yok'}"></label>`).join('')}</div>
      <p class="muted">PIN ekran kilididir; tarayıcı verisine erişen kişiye karşı şifreleme değildir. Sayımcılara tam veri değil “kör tablet paketi” verin.</p>
      <div class="row end"><button class="primary">Kaydet</button></div></form>`;
  };
  A.submits.settings = async f => {
    const kv = A.S.kv;
    ['tolerancePct', 'highUnitCost', 'highDiffValue'].forEach(k => { const v = Number(f[k].value); if (f[k].value !== '' && v >= 0) kv.settings[k] = v; });
    kv.sessionName = f.session.value.trim() || kv.sessionName;
    ['lead', 'audit', 'admin'].forEach(r => { const v = f['pin_' + r].value.trim(); if (v === '-') delete kv.pins[r]; else if (v) kv.pins[r] = A.pinHash(v); });
    await A.commit('AYAR_DEGISIKLIGI', { settings: kv.settings, pinRoles: Object.keys(kv.pins) });
    A.render(); toast('Ayarlar kaydedildi');
  };
})();
