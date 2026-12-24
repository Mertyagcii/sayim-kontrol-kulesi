/* Uygulama kabuğu, roller ve saha ekranları (Sayımcı, Alan Sorumlusu, Audit). */
window.App = (function () {
  const C = Core;
  const ROLES = { counter: 'Sayımcı', lead: 'Alan Sorumlusu', audit: 'Audit / Kalite', admin: 'Yönetici' };
  const STATE_UI = { OPEN: ['Sayılmadı', 'gray'], COUNTED: ['Sayıldı', 'blue'], CLOSED_OK: ['Tamam', 'green'], RECOUNT: ['2. sayım', 'yellow'],
    AUDIT: ['Audit', 'red'], VARIANCE: ['Fark: onay bekliyor', 'red'], CLOSED_ADJ: ['Fark onaylı', 'green'] };
  const views = {}, actions = {}, changes = {};
  const ui = { role: 'counter', tab: 'dash', zone: '', q: '', page: 0, showDone: false };
  let S = { lines: [], log: [], kv: null };

  const freshKv = () => ({ sessionName: 'Yıl Sonu Sayımı', deviceId: Math.random().toString(36).slice(2, 8).toUpperCase(), blind: false, cutoffAt: null,
    settings: Object.assign({}, C.DEFAULT_SETTINGS), pins: {}, users: {}, movements: [], externalLogs: [], wizard: null });

  const $ = s => document.querySelector(s);
  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = v => v == null ? '–' : Number(v).toLocaleString('tr-TR', { maximumFractionDigits: 3 });
  const money = v => Number(v || 0).toLocaleString('tr-TR', { maximumFractionDigits: 0 }) + ' ₺';
  const time = t => t ? new Date(t).toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '–';
  const badge = st => `<span class="badge ${STATE_UI[st][1]}">${STATE_UI[st][0]}</span>`;
  const user = () => (S.kv.users[ui.role] || '').trim();
  const evaluate = l => C.evaluate(l, S.kv.movements, S.kv.settings);
  const line = id => S.lines.find(l => l.id === id);
  const zones = () => [...new Set(S.lines.map(l => l.zone))].sort();
  const uid = () => S.kv.deviceId + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const pinHash = p => C.sha256('skk:' + p);

  function toast(msg, bad) {
    const t = $('#toast');
    t.textContent = msg; t.className = 'show' + (bad ? ' bad' : '');
    clearTimeout(t._h); t._h = setTimeout(() => { t.className = ''; }, bad ? 6000 : 2500);
  }

  /* Değişiklikleri denetim iziyle birlikte tek işlemde yazar. */
  let queue = Promise.resolve();
  function commit(action, data, lines) {
    const snapshot = JSON.parse(JSON.stringify({ lines: lines || [], data: data === undefined ? null : data }));
    const role = ui.role, who = user() || ROLES[role], ts = Date.now();
    queue = queue.then(async () => {
      const entry = C.chainEntry(await Store.lastLog(), ts, who, role, action, snapshot.data);
      await Store.save({ lines: snapshot.lines, logs: [entry], kv: S.kv });
      S.log.push(entry);
    }).catch(e => { console.error(e); toast('KAYIT YAZILAMADI: ' + e.message + ' — sayfayı yenilemeden yedek alın!', true); });
    return queue;
  }

  async function reload() {
    const d = await Store.load();
    S = { lines: d.lines, log: d.log, kv: Object.assign(freshKv(), d.kv || {}) };
  }

  /* ---------- modal ---------- */
  function modal(html) { const d = $('#modal'); d.innerHTML = html; if (!d.open) d.showModal(); }
  const closeModal = () => { const d = $('#modal'); if (d.open) d.close(); };

  /* ---------- dosya ---------- */
  function download(name, content, type) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([content], { type: type || 'application/json' }));
    a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  const stamp = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60e3).toISOString().slice(0, 16).replace(/[-:T]/g, '');

  /* ---------- yedek / paket ---------- */
  function backupObject(lines, kv, log, packageType) {
    return { app: 'SayimKontrolKulesi', version: 1, packageType, exportedAt: new Date().toISOString(), kv, lines, log };
  }
  function doBackup() {
    if (!S.kv.blind && ui.role !== 'admin') return toast('Tam yedek sistem bakiyesi içerir; yalnızca Yönetici indirebilir.', true);
    const type = S.kv.blind ? 'BLIND_RESULT' : 'FULL';
    download(`sayim_${type === 'FULL' ? 'yedek' : 'tablet_sonuc'}_${S.kv.deviceId}_${stamp()}.json`, JSON.stringify(backupObject(S.lines, S.kv, S.log, type)));
  }
  async function restore(file) {
    let b;
    try { b = JSON.parse(await file.text()); } catch (e) { return toast('Dosya okunamadı: geçerli JSON değil', true); }
    if (b.app !== 'SayimKontrolKulesi' || !Array.isArray(b.lines)) return toast('Bu dosya bir Sayım Kontrol Kulesi yedeği değil', true);
    const hasData = S.lines.length > 0;
    if (hasData && !S.kv.blind && ui.role !== 'admin') return toast('Geri yükleme için Yönetici rolü gerekir', true);
    if (b.packageType === 'BLIND_RESULT' && hasData && !S.kv.blind) {
      const r = C.mergeLines(S.lines, b.lines);
      const have = new Set(S.kv.movements.map(m => m.id));
      S.kv.movements.push(...(b.kv.movements || []).filter(m => !have.has(m.id)));
      S.kv.externalLogs = S.kv.externalLogs.filter(x => x.deviceId !== b.kv.deviceId).concat({ deviceId: b.kv.deviceId, log: b.log });
      await commit('TABLET_SONUC_BIRLESTIRME', { deviceId: b.kv.deviceId, added: r.added, rejected: r.rejected, chainOk: C.verifyChain(b.log).ok }, r.changed);
      render();
      return toast(`${r.added} sayım kaydı birleştirildi` + (r.rejected ? `, ${r.rejected} kayıt eşleşmedi` : ''), !!r.rejected);
    }
    if (hasData && !confirm('Bu cihazdaki TÜM sayım verisi dosyadakiyle değiştirilecek. Devam edilsin mi?')) return;
    const kv = Object.assign(freshKv(), b.kv);
    if (b.packageType === 'BLIND') { kv.blind = true; kv.deviceId = freshKv().deviceId; }
    await Store.replaceAll({ lines: b.lines, log: b.log || [], kv });
    await reload(); ui.role = kv.blind ? 'counter' : ui.role; render();
    toast(b.packageType === 'BLIND' ? 'Kör tablet paketi yüklendi' : 'Yedek geri yüklendi');
  }

  /* ---------- kabuk ---------- */
  function render() {
    const roles = S.kv.blind ? ['counter'] : Object.keys(ROLES);
    if (!roles.includes(ui.role)) ui.role = 'counter';
    $('#top').innerHTML = `
      <div class="brand">Sayım Kontrol Kulesi<small>${esc(S.kv.sessionName)} · ${S.kv.blind ? 'Kör tablet' : S.kv.cutoffAt ? 'Cut-Off ' + time(S.kv.cutoffAt) : 'Cut-Off açık'}</small></div>
      <div class="roles">${roles.map(r => `<button data-act="role" data-role="${r}" class="${r === ui.role ? 'on' : ''}">${ROLES[r]}${S.kv.pins[r] ? ' 🔒' : ''}</button>`).join('')}</div>
      <label class="who">Ad <input data-change="who" value="${esc(S.kv.users[ui.role] || '')}" placeholder="adınız" maxlength="40" list="teamList"><datalist id="teamList">${ui.role === 'counter' ? (S.kv.team || []).map(n => `<option value="${esc(n)}">`).join('') : ''}</datalist></label>
      <div class="tools">
        ${api.demoButton ? api.demoButton() : ''}
        ${S.kv.blind || ui.role === 'admin' ? `<button data-act="backup">${S.kv.blind ? 'Sonuçları İndir' : 'JSON Yedek İndir'}</button>` : ''}
        ${S.kv.blind || ui.role === 'admin' || !S.lines.length ? '<label class="btn">Geri Yükle<input type="file" accept=".json" data-change="restore" hidden></label>' : ''}
      </div>`;
    const main = $('#main');
    if (!S.lines.length && !(ui.role === 'admin')) {
      main.innerHTML = `<div class="card empty"><h2>Henüz sayım verisi yok</h2>
        <p>Hemen denemek için örnek depoyu yükleyin ya da Yönetici rolünden Excel/CSV aktarın.</p>
        <button class="primary" data-act="sample">Örnek Veri Yükle</button> <button data-act="cosmetics">Kozmetik testi (500 adres)</button></div>`;
      return;
    }
    main.innerHTML = views[ui.role]();
  }

  async function setRole(role) {
    ui.role = role; ui.page = 0; ui.q = ''; ui.zone = ''; ui.showDone = false; render();
  }
  actions.role = el => {
    const r = el.dataset.role;
    if (r === ui.role) return;
    if (r !== 'counter' && S.kv.pins[r]) {
      modal(`<form method="dialog" data-submit="pin" data-role="${r}"><h3>${ROLES[r]} PIN</h3>
        <input type="password" name="pin" inputmode="numeric" autofocus autocomplete="off">
        <div class="row end"><button type="button" data-act="close">Vazgeç</button><button class="primary">Giriş</button></div></form>`);
    } else setRole(r);
  };
  actions.close = closeModal;
  actions.backup = doBackup;
  changes.restore = el => { if (el.files[0]) restore(el.files[0]); el.value = ''; };
  changes.who = el => { S.kv.users[ui.role] = el.value.trim(); Store.save({ kv: S.kv }); };
  changes.zone = el => { ui.zone = el.value; ui.page = 0; render(); };
  changes.q = el => { ui.q = el.value; ui.page = 0; render(); };
  changes.showDone = el => { ui.showDone = el.checked; ui.page = 0; render(); };
  actions.iam = el => { S.kv.users.counter = el.dataset.name; ui.page = 0; Store.save({ kv: S.kv }); render(); };
  actions.page = el => { ui.page += Number(el.dataset.d); render(); };

  const safeToReplace = () => !S.lines.length || (S.log[0] && S.log[0].action === 'ORNEK_VERI_YUKLEME') || confirm('Bu cihazdaki GERÇEK sayım verisi silinip yerine test verisi yüklenecek. Yedek aldınız mı?');
  actions.sample = async () => {
    if (!safeToReplace()) return;
    const r = C.preflight(window.SampleData, {});
    const kv = Object.assign(freshKv(), { cutoffAt: Date.now(), users: { counter: 'Ayşe', lead: 'Burak', audit: 'Ceren', admin: 'Yönetici' } });
    const log = [C.chainEntry(null, Date.now(), 'Sistem', 'admin', 'ORNEK_VERI_YUKLEME', r.stats)];
    await Store.replaceAll({ lines: r.lines, log, kv });
    await reload(); render(); toast(`${r.lines.length} örnek satır yüklendi, Cut-Off kilitlendi`);
  };

  actions.cosmetics = async () => {
    if (!safeToReplace()) return;
    toast('500 adreslik kozmetik deposu hazırlanıyor…');
    const r = C.preflight(window.Cosmetics(), {});
    const kv = Object.assign(freshKv(), { sessionName: 'Kozmetik Yıl Sonu Sayımı (TEST)', cutoffAt: Date.now(), users: { counter: 'Ayşe', lead: 'Burak', audit: 'Ceren', admin: 'Yönetici' } });
    kv.team = ['Ayşe', 'Mehmet', 'Zeynep', 'Can', 'Elif', 'Deniz'];
    Team.distribute(r.lines, kv.team);
    const log = [C.chainEntry(null, Date.now(), 'Sistem', 'admin', 'ORNEK_VERI_YUKLEME', r.stats)];
    await Store.replaceAll({ lines: r.lines, log, kv });
    await reload(); ui.role = 'admin';
    await actions.simulate();
    await actions.prevDemo();
  };

  /* ---------- ortak liste ---------- */
  function filtered(items) {
    const q = C.normKey(ui.q);
    return items.filter(x => (!ui.zone || x.l.zone === ui.zone) && (!q || C.normKey(x.l.location + x.l.sku + (x.l.sku_name || '') + x.l.lot).includes(q) || C.normKey(x.l.location) === q));
  }
  function paged(items, size) {
    const pages = Math.max(1, Math.ceil(items.length / size));
    ui.page = Math.min(Math.max(ui.page, 0), pages - 1);
    return { slice: items.slice(ui.page * size, (ui.page + 1) * size),
      nav: pages > 1 ? `<div class="row pager"><button data-act="page" data-d="-1">‹</button><span>${ui.page + 1} / ${pages}</span><button data-act="page" data-d="1">›</button></div>` : '' };
  }
  const zoneSelect = () => `<select data-change="zone"><option value="">Tüm bölgeler</option>${zones().map(z => `<option ${z === ui.zone ? 'selected' : ''} value="${esc(z)}">Zone ${esc(z)}</option>`).join('')}</select>`;
  const searchBox = () => `<input type="search" data-change="q" value="${esc(ui.q)}" placeholder="Lokasyon / SKU okut veya yaz, Enter">`;
  const byLocation = (a, b) => a.l.location.localeCompare(b.l.location, 'tr', { numeric: true }) || a.l.sku.localeCompare(b.l.sku);

  /* ---------- Sayımcı (kör: system_qty ve fark asla yazılmaz) ---------- */
  function counterTasks() {
    const me = user();
    return S.lines.map(l => ({ l, e: evaluate(l) })).filter(({ l, e }) => {
      if (e.level !== 1 && e.level !== 2) return false;
      if (l.assignedTo && C.trLower(l.assignedTo) !== C.trLower(me)) return false;
      if (e.level === 1 && l.counter && C.trLower(l.counter).trim() !== C.trLower(me).trim()) return false;
      if ((l.blindPrevUsers || []).some(u => C.trLower(u) === C.trLower(me))) return false;
      return C.canCount(l, me, e.level);
    }).sort((a, b) => b.e.level - a.e.level || byLocation(a, b));
  }
  views.counter = () => {
    if (!S.kv.cutoffAt) return '<div class="card empty"><h2>Sayım henüz başlamadı</h2><p>Yönetici Cut-Off kilidini kapatınca görevler burada görünür.</p></div>';
    if (!user()) return '<div class="card empty"><h2>Adınızı girin</h2><p>Üstteki “Ad” alanı dolmadan sayım kaydedilemez.</p></div>';
    const tasks = filtered(counterTasks());
    const mine = S.lines.flatMap(l => l.counts.filter(c => C.trLower(c.user) === C.trLower(user())).map(c => ({ l, c }))).sort((a, b) => b.c.ts - a.c.ts);
    const p = paged(tasks, 30);
    return `${(S.kv.team || []).length > 1 && !S.kv.blind ? `<div class="row wrap team">${S.kv.team.map(n => `<button data-act="iam" data-name="${esc(n)}" class="${C.trLower(n) === C.trLower(user()) ? 'on' : ''}">${esc(n)}</button>`).join('')}</div>` : ''}
      <div class="bar">${zoneSelect()}${searchBox()}<button class="primary" data-act="found">+ Yeni buluntu</button></div>
      <p class="muted">${tasks.length} görev · ${mine.length} kayıt girdiniz</p>
      <div class="tasks">${p.slice.map(({ l, e }) => `<button class="task ${e.level === 2 ? 'y' : ''}" data-act="count" data-id="${esc(l.id)}">
        <b>${esc(l.location)}</b><span>${l.sku ? esc(l.sku) : 'Boş raf kontrolü'}</span>${l.sku_name ? `<span class="pn">${esc(l.sku_name)}</span>` : ''}
        <small>Zone ${esc(l.zone)}${l.status !== 'EMPTY' ? ' · ' + esc(l.status) : ''}${e.level === 2 ? ' · 2. SAYIM' : ''}</small></button>`).join('') || '<div class="card empty">Bekleyen görev yok 👍</div>'}</div>${p.nav}
      ${mine.length ? `<details class="card"><summary>Son kayıtlarım (düzeltmek için dokunun)</summary>${mine.slice(0, 15).map(({ l, c }) =>
        `<button class="recent" data-act="recount" data-id="${esc(l.id)}" data-level="${c.level}">${esc(l.location)} · ${esc(l.sku || 'boş')} → <b>${num(c.qty)}</b> <small>${time(c.ts)}</small></button>`).join('')}</details>` : ''}`;
  };

  function countForm(l, level) {
    const prev = l.counts.filter(c => c.level === level && C.trLower(c.user) === C.trLower(user())).pop() || {};
    const pack = l.pack_size, sameSku = S.lines.filter(x => x.location === l.location && x.sku === l.sku).length > 1;
    const inp = (name, label, val, dis) => `<label class="qty">${label}<input name="${name}" type="number" min="0" step="any" inputmode="decimal" value="${val || ''}" ${dis ? 'disabled' : ''}></label>`;
    const others = S.lines.some(x => x.id !== l.id && x.location === l.location && x.status !== 'EMPTY');
    modal(`<form data-submit="count" data-id="${esc(l.id)}" data-level="${level}" novalidate>
      <h3>${esc(l.location)} · ${esc(l.sku || 'Boş raf kontrolü')}</h3>
      ${l.sku_name ? `<p><b>${esc(l.sku_name)}</b></p>` : ''}
      <p class="muted">Zone ${esc(l.zone)} · ${esc(l.status)} · ${level}. sayım · birim ${esc(l.uom)}${pack ? ' · koli içi ' + num(pack) : ''}${sameSku && l.lot ? ' · beklenen lot kaydı: …' + esc(l.lot.slice(-3)) : ''}</p>
      ${l.sku ? `<div class="grid3">${inp('pallets', 'Tam palet', prev.pallets, !pack)}${inp('cases', 'Tam koli', prev.cases, !pack)}${inp('loose', 'Açık adet', prev.loose)}</div>
      ${pack ? `<label>Palet içi koli <input name="cpp" type="number" min="0" inputmode="numeric" value="${prev.casesPerPallet || l.cases_per_pallet || ''}"></label>` : '<p class="warn">Koli içi adet tanımsız: yalnızca açık adet girin.</p>'}
      <div class="total">Toplam: <b data-total>0</b> ${esc(l.uom)}</div>
      <div class="grid2"><label>Raftaki lot<input name="lot" value="${esc(prev.lot || '')}" autocapitalize="characters" autocomplete="off"></label>
      <label>Raftaki SKT<input name="expiry" type="date" value="${esc(prev.expiry || '')}"></label></div>
      <label class="check"><input type="checkbox" name="noLabel"> Lot/SKT etiketi yok veya okunmuyor</label>`
      : '<p>Raf boşsa aşağıdaki kutuyu işaretleyip kaydedin. Üründe bir şey varsa <b>Yeni buluntu</b> ekleyin.</p>'}
      <label class="check zero" hidden><input type="checkbox" name="empty"> <span>${others ? 'Bu ürün bu lokasyonda fiziksel olarak yoktur' : 'Bu lokasyon fiziksel olarak tamamen boştur'}</span></label>
      <label>Not<textarea name="note" rows="2">${esc(prev.note || '')}</textarea></label>
      <div class="row end"><button type="button" data-act="close">Vazgeç</button><button class="primary">Kaydet</button></div></form>`);
    updateTotal($('#modal form'));
  }
  function readQty(f) {
    const l = line(f.dataset.id);
    if (!l.sku) return { pallets: 0, cases: 0, loose: 0, qty: 0, cpp: null, touched: true };
    const e = { pallets: f.pallets.value, cases: f.cases.value, loose: f.loose.value };
    const cpp = f.cpp ? Number(f.cpp.value) || null : null;
    return { pallets: +e.pallets || 0, cases: +e.cases || 0, loose: +e.loose || 0, cpp, qty: C.toBaseQty(e, l.pack_size, cpp), touched: [e.pallets, e.cases, e.loose].some(v => v !== '') };
  }
  function updateTotal(f) {
    if (!f || f.dataset.submit !== 'count') return;
    let q = null;
    try { q = readQty(f); } catch (e) { /* eksik çarpan: toplam gösterilmez */ }
    const t = f.querySelector('[data-total]');
    if (t) t.textContent = q ? num(q.qty) : '?';
    f.querySelector('.zero').hidden = !(q && q.touched && q.qty === 0);
  }
  actions.count = el => { const l = line(el.dataset.id); countForm(l, evaluate(l).level); };
  actions.recount = el => {
    const l = line(el.dataset.id), level = +el.dataset.level;
    if (l.counts.some(c => c.level > level) || l.approval) return toast('Bu satır sonraki aşamaya geçti; düzeltme yapılamaz.', true);
    countForm(l, level);
  };

  const submits = {
    async pin(f) {
      const r = f.dataset.role;
      if (pinHash(f.pin.value) !== S.kv.pins[r]) return toast('PIN hatalı', true);
      closeModal(); setRole(r);
    },
    async count(f) {
      const l = line(f.dataset.id), level = +f.dataset.level;
      if (!user()) return toast('Önce adınızı girin', true);
      if (!C.canCount(l, user(), level)) return toast('Bu satırın başka aşamasını siz saydınız; farklı bir kişi saymalı.', true);
      let q;
      try { q = readQty(f); } catch (e) { return toast(e.message, true); }
      if (!q.touched) return toast('Miktar girin (raf boşsa 0 yazın)', true);
      if (q.qty === 0 && !f.empty.checked) return toast('0 kaydı için boş teyit kutusunu işaretleyin', true);
      const noLabel = !!(f.noLabel && f.noLabel.checked);
      const lot = f.lot ? C.normCode(f.lot.value) : '', expiry = f.expiry ? f.expiry.value : '';
      if (q.qty > 0 && !noLabel && !l.unexpected && ((l.lot && !lot) || (l.expiry_date && !expiry)))
        return toast('Raftaki lot ve SKT bilgisini girin ya da “etiket okunmuyor” işaretleyin', true);
      const rec = { id: uid(), level, user: user(), ts: Date.now(), pallets: q.pallets, cases: q.cases, loose: q.loose, casesPerPallet: q.cpp, packSize: l.pack_size,
        qty: q.qty, lot, expiry, noLabel, emptyConfirmed: q.qty === 0, note: f.note.value.trim() };
      l.counts.push(rec);
      delete l.approval;
      closeModal();
      await commit('SAYIM_' + level, { lineId: l.id, location: l.location, sku: l.sku, count: rec }, [l]);
      render(); toast('Kaydedildi: ' + l.location);
    },
    async found(f) {
      if (!user()) return toast('Önce adınızı girin', true);
      const location = C.normCode(f.location.value), lot = C.normCode(f.lot.value), expiry = f.expiry.value;
      const sku = C.normCode(f.sku.value) || 'GECICI-' + Date.now().toString(36).toUpperCase().slice(-5);
      const qty = Number(f.qty.value);
      if (!location || !(qty > 0)) return toast('Lokasyon ve 0’dan büyük adet zorunlu', true);
      if (S.lines.some(x => x.location === location && x.sku === sku && x.lot === lot && x.expiry_date === expiry))
        return toast('Bu ürün/lot bu lokasyonda zaten görev listesinde; oradan sayın.', true);
      const near = S.lines.find(x => x.location === location), same = S.lines.find(x => x.sku === sku);
      const id = 'FND-' + uid();
      const rec = { id: uid(), level: 1, user: user(), ts: Date.now(), pallets: 0, cases: 0, loose: qty, qty, lot, expiry, emptyConfirmed: false, note: f.note.value.trim() };
      const l = { id, count_id: id, zone: near ? near.zone : C.normCode(f.zone.value) || 'GENEL', location, sku, sku_name: same ? same.sku_name : '', lot, expiry_date: expiry, uom: same ? same.uom : 'ADET',
        pack_size: same ? same.pack_size : null, cases_per_pallet: same ? same.cases_per_pallet : null, unit_cost: same ? same.unit_cost : 0,
        status: 'AVAILABLE', system_qty: S.kv.blind ? null : 0, unexpected: true, counts: [rec], note: rec.note };
      S.lines.push(l);
      closeModal();
      await commit('UNEXPECTED_FOUND', { lineId: id, location, sku, lot, expiry, count: rec }, [l]);
      render(); toast('Yeni buluntu eklendi');
    }
  };
  actions.found = () => modal(`<form data-submit="found" novalidate><h3>Yeni / kayıtsız buluntu</h3>
    <div class="grid2"><label>Lokasyon<input name="location" required value="${esc(ui.q.toUpperCase())}" autocapitalize="characters"></label>
    <label>Zone (yeni lokasyonsa)<input name="zone" autocapitalize="characters"></label></div>
    <label>SKU / barkod (etiketsizse boş bırakın)<input name="sku" autocapitalize="characters"></label>
    <div class="grid2"><label>Lot<input name="lot" autocapitalize="characters"></label><label>SKT<input name="expiry" type="date"></label></div>
    <label>Adet<input name="qty" type="number" min="0" step="any" inputmode="decimal" required></label>
    <label>Not<textarea name="note" rows="2"></textarea></label>
    <div class="row end"><button type="button" data-act="close">Vazgeç</button><button class="primary">Ekle</button></div></form>`);

  /* ---------- Alan Sorumlusu (system_qty ve fark miktarı gizli) ---------- */
  views.lead = () => {
    const sum = C.summarize(S.lines, S.kv.movements, S.kv.settings);
    const items = filtered(sum.ev).sort(byLocation);
    const shown = sum.zones.filter(z => !ui.zone || z.zone === ui.zone);
    const recounts = items.filter(x => x.e.state === 'RECOUNT');
    const empties = items.filter(x => x.l.status === 'EMPTY' || (x.e.last && x.e.last.qty === 0));
    const p = paged(items, 50);
    return `<div class="bar">${zoneSelect()}${searchBox()}<button data-act="movement">+ Cut-Off hareketi</button></div>
      <div class="zones">${shown.map(z => `<div class="card"><b>Zone ${esc(z.zone)}</b><div class="meter"><i style="width:${z.pct}%"></i></div><small>${z.done}/${z.total} satır tamam · %${Math.round(z.pct)}</small></div>`).join('')}</div>
      ${api.teamCard ? api.teamCard() : ''}
      <div class="card"><h3>2. sayım ataması (${recounts.length})</h3>${recounts.map(({ l }) => `<div class="row between">
        <span><b>${esc(l.location)}</b> ${esc(l.sku || 'boş raf')} <small>1. sayan: ${esc((l.counts[0] || {}).user)}</small></span>
        <input data-change="assign" data-id="${esc(l.id)}" value="${esc(l.assignedTo || '')}" placeholder="sayımcı adı (boş = herkes)"></div>`).join('') || '<p class="muted">Bekleyen 2. sayım yok.</p>'}</div>
      <details class="card"><summary>Boş raf teyitleri (${empties.filter(x => x.e.last).length}/${empties.length})</summary><table><tr><th>Lokasyon</th><th>SKU</th><th>Teyit</th></tr>
        ${empties.map(({ l, e }) => `<tr><td>${esc(l.location)}</td><td>${esc(l.sku || '–')}</td><td>${e.last && e.last.emptyConfirmed ? `✔ ${esc(e.last.user)} · ${time(e.last.ts)}` : e.last ? 'dolu bulundu' : 'bekliyor'}</td></tr>`).join('')}</table></details>
      <div class="card scroll"><table><tr><th>Lokasyon</th><th>SKU</th><th>Durum</th><th>Son sayan</th></tr>${p.slice.map(({ l, e }) => `<tr><td>${esc(l.location)}</td><td>${esc(l.sku || 'boş')}</td>
        <td>${badge(e.state === 'CLOSED_ADJ' || e.state === 'VARIANCE' ? 'AUDIT' : e.state)}</td><td>${e.last ? esc(e.last.user) + ' · ' + time(e.last.ts) : '–'}</td></tr>`).join('')}</table>${p.nav}</div>`;
  };
  changes.assign = async el => {
    const l = line(el.dataset.id);
    l.assignedTo = el.value.trim();
    await commit('SAYIM_ATAMA', { lineId: l.id, assignedTo: l.assignedTo }, [l]);
    toast('Atama kaydedildi');
  };

  /* ---------- Cut-Off hareketi ---------- */
  actions.movement = () => {
    if (!S.kv.cutoffAt) return toast('Cut-Off kilitlenmeden hareket girilmez', true);
    modal(`<form data-submit="movement" novalidate><h3>Cut-Off sonrası zorunlu hareket</h3>
      <label>Tür<select name="type">${C.MOVE_TYPES.map(t => `<option>${t}</option>`).join('')}</select></label>
      <label>Sayım satırı (kaynak / kabul yeri)<input name="lineId" list="lineList" placeholder="lokasyon veya SKU yazın" autocomplete="off"></label>
      <datalist id="lineList">${S.lines.filter(l => l.sku).map(l => `<option value="${esc(l.id)}">${esc(l.location)} · ${esc(l.sku)} · ${esc(l.lot)}</option>`).join('')}</datalist>
      <label>Hedef satır (yalnızca TRANSFER)<input name="toLineId" list="lineList" autocomplete="off"></label>
      <div class="grid2"><label>Miktar (ana birim)<input name="qty" type="number" min="0" step="any" inputmode="decimal"></label>
      <label>Fiziksel hareket zamanı<input name="at" type="datetime-local" value="${new Date(Date.now() - new Date().getTimezoneOffset() * 60e3).toISOString().slice(0, 16)}"></label></div>
      <label>Belge no / not<input name="note"></label>
      <p class="muted">Hareket zamanından sonra yapılan sayımlarda beklenen bakiye netleştirilir; sayım satırı değişmez.</p>
      <div class="row end"><button type="button" data-act="close">Vazgeç</button><button class="primary">Logla</button></div></form>`);
  };
  submits.movement = async f => {
    const l = line(f.lineId.value), type = f.type.value, qty = Number(f.qty.value), to = type === 'TRANSFER' ? line(f.toLineId.value) : null;
    const now = Date.now(), picked = new Date(f.at.value).getTime();
    const ts = !picked || Math.abs(now - picked) < 90e3 ? now : picked;
    if (!l || !(qty > 0)) return toast('Listeden satır seçin ve miktar girin', true);
    if (type === 'TRANSFER' && (!to || to === l || to.sku !== l.sku)) return toast('Transfer için aynı SKU’lu farklı bir hedef satır seçin', true);
    if (ts < S.kv.cutoffAt - 60e3 || ts > now) return toast('Zaman Cut-Off ile şu an arasında olmalı', true);
    const m = { id: uid(), ts, type, lineId: l.id, toLineId: to ? to.id : null, location: l.location, toLocation: to ? to.location : '', sku: l.sku, lot: l.lot, qty, user: user() || ROLES[ui.role], note: f.note.value.trim(), loggedAt: now };
    S.kv.movements.push(m);
    closeModal(); await commit('CUTOFF_MOVEMENT', m); render(); toast('Hareket loglandı');
  };

  /* ---------- Audit ---------- */
  views.audit = () => {
    const all = S.lines.map(l => ({ l, e: evaluate(l) })).filter(x => ['AUDIT', 'VARIANCE', 'RECOUNT'].includes(x.e.state) || (ui.showDone && x.e.state === 'CLOSED_ADJ'));
    const items = filtered(all).sort((a, b) => Math.abs(b.e.diffValue) - Math.abs(a.e.diffValue));
    const p = paged(items, 30);
    return `<div class="bar">${zoneSelect()}${searchBox()}<button data-act="movement">+ Cut-Off hareketi</button>
      <label class="check"><input type="checkbox" data-change="showDone" ${ui.showDone ? 'checked' : ''}> Onaylananlar</label></div>
      <p class="muted">${items.length} fark satırı (tutara göre sıralı)</p>${p.slice.map(x => varianceCard(x.l, x.e)).join('') || '<div class="card empty">Açık fark yok 👍</div>'}${p.nav}`;
  };
  function varianceCard(l, e) {
    const color = e.state === 'RECOUNT' ? 'y' : e.state === 'CLOSED_ADJ' ? 'g' : 'r';
    const history = l.counts.slice().sort((a, b) => a.ts - b.ts).map(c =>
      `<tr><td>${c.level}.</td><td>${esc(c.user)}</td><td>${time(c.ts)}</td><td class="n">${num(c.qty)}</td><td>${esc(c.lot)} ${esc(c.expiry)}${c.noLabel ? ' (etiket yok)' : ''}</td><td>${esc(c.note)}</td></tr>`).join('');
    return `<div class="card v ${color}"><div class="row between"><div><b>${esc(l.location)}</b> · ${esc(l.sku || 'boş raf')} ${badge(e.state)} ${e.flags.filter(f => f !== 'NO_PACK').map(f => `<span class="flag">${f}</span>`).join(' ')}</div>
      <div class="n">Sistem <b>${num(e.expected)}</b> · Sayım <b>${num(e.last.qty)}</b> · Fark <b>${e.diff > 0 ? '+' : ''}${num(e.diff)}</b> (${money(e.diffValue)})</div></div>
      ${l.sku_name ? `<div>${esc(l.sku_name)}</div>` : ''}
      <small>${l.unexpected ? 'Sistemde kayıt yok · bulunan lot/SKT' : 'Sistem lot/SKT'}: ${esc(l.lot || '–')} ${esc(l.expiry_date || '')} · ${esc(l.status)}${e.expected !== l.system_qty ? ` · snapshot ${num(l.system_qty)}, cut-off hareketiyle netleşti` : ''}</small>
      <div class="scroll"><table>${history}</table></div>
      <div class="row wrap"><select data-change="reason" data-id="${esc(l.id)}" ${e.state === 'CLOSED_ADJ' ? 'disabled' : ''}><option value="">Sebep kodu seçin…</option>${C.REASONS.map(r => `<option ${l.reason === r ? 'selected' : ''}>${r}</option>`).join('')}</select>
      <input class="grow" data-change="note" data-id="${esc(l.id)}" value="${esc(l.auditNote || '')}" placeholder="Audit notu">
      ${e.state !== 'CLOSED_ADJ' ? `<button data-act="audit" data-id="${esc(l.id)}">3. sayım gir</button>` : ''}
      ${e.state === 'VARIANCE' ? `<button class="primary" data-act="approve" data-id="${esc(l.id)}">Farkı onayla</button>` : ''}
      ${e.state === 'CLOSED_ADJ' ? `<small>✔ ${esc(l.approval.user)} · ${time(l.approval.ts)}</small> <button data-act="unapprove" data-id="${esc(l.id)}">Onayı geri al</button>` : ''}</div></div>`;
  }
  actions.audit = el => { if (!user()) return toast('Önce adınızı girin', true); countForm(line(el.dataset.id), 3); };
  changes.reason = async el => { const l = line(el.dataset.id); l.reason = el.value; await commit('SEBEP_KODU', { lineId: l.id, reason: l.reason }, [l]); render(); };
  changes.note = async el => { const l = line(el.dataset.id); l.auditNote = el.value.trim(); await commit('AUDIT_NOTU', { lineId: l.id, note: l.auditNote }, [l]); };
  actions.approve = async el => {
    const l = line(el.dataset.id), e = evaluate(l);
    if (!user()) return toast('Önce adınızı girin', true);
    if (!l.reason) return toast('Onaydan önce sebep kodu zorunlu', true);
    l.approval = { user: user(), ts: Date.now(), sig: C.approvalSig(e.last, e.expected) };
    await commit('FARK_ONAY', { lineId: l.id, reason: l.reason, diff: e.diff, approval: l.approval }, [l]);
    render();
  };
  actions.unapprove = async el => { const l = line(el.dataset.id); delete l.approval; await commit('FARK_ONAY_IPTAL', { lineId: l.id }, [l]); render(); };

  /* ---------- olaylar ---------- */
  document.addEventListener('click', e => { const el = e.target.closest('[data-act]'); if (el && actions[el.dataset.act]) actions[el.dataset.act](el); });
  document.addEventListener('change', e => { const el = e.target.closest('[data-change]'); if (el && changes[el.dataset.change]) changes[el.dataset.change](el); });
  document.addEventListener('input', e => updateTotal(e.target.closest('form')));
  let busy = false;
  document.addEventListener('submit', async e => {
    const f = e.target.closest('[data-submit]');
    if (!f) return;
    e.preventDefault();
    if (busy) return;
    busy = true;
    try { await submits[f.dataset.submit](f); } catch (err) { console.error(err); toast(err.message, true); }
    busy = false;
  });

  async function start() {
    try { await Store.open(); await reload(); }
    catch (e) { $('#main').innerHTML = `<div class="card empty">Tarayıcı depolaması açılamadı: ${esc(e.message)}. Gizli pencere kullanmayın.</div>`; return; }
    Store.onExternalChange(async () => { await reload(); if (!$('#modal').open) render(); });
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
    render();
    if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js');
  }

  const api = { start, render, reload, commit, views, actions, changes, submits, ui, ROLES, $, esc, num, money, time, badge, toast, modal, closeModal, download, stamp,
    backupObject, doBackup, evaluate, line, zones, user, uid, pinHash, paged, filtered, zoneSelect, searchBox, freshKv, get S() { return S; } };
  return api;
})();
