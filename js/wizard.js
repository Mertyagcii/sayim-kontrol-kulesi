/* WMS Entegrasyon Sihirbazı: mod, alan eşleştirme, bağlantı testi, senkron kuralları. */
(function () {
  const C = Core, A = App;
  const { esc, toast } = A;
  const MODES = {
    file: ['Bağımsız (CSV/Excel)', 'Dosya yükle, sayım bitince düzeltme fişini indir. Kurulum gerekmez. Bugün tam çalışır.'],
    sftp: ['Dosya / SFTP köprüsü', 'WMS klasöre stok dosyası bırakır, sonuç dosyasını alır. Tarayıcı SFTP konuşamaz: küçük bir aktarım görevi gerekir.'],
    rest: ['REST API / Webhook', 'Stok GET ile çekilir, düzeltme POST ile gönderilir. WMS tarafında CORS izni veya ara servis gerekir.'],
    staging: ['Staging DB', 'WMS ara tablolara yazar/okur. Tarayıcı veritabanına bağlanamaz: ara servis gerekir.']
  };
  const EXPORT_FIELDS = ['counted_qty', 'adjust_qty', 'reason_code', 'approved_by', 'approved_at'];
  const ALL = C.FIELDS.concat(C.OPTIONAL_FIELDS, EXPORT_FIELDS);
  let step = 1, secret = '', sample = '', result = null; // yetki başlığı yalnızca bellekte tutulur

  const cfg = () => A.S.kv.wizard || (A.S.kv.wizard = { mode: 'file', mapping: {}, url: '', postUrl: '', header: 'Authorization', arrayPath: '', delimiter: ';', cutoffPriority: true, tested: false });
  const name = f => cfg().mapping[f] || f;
  const save = () => Store.save({ kv: A.S.kv });

  function flatten(obj, prefix, out) {
    Object.entries(obj).forEach(([k, v]) => {
      const key = prefix ? prefix + '.' + k : k;
      if (v && typeof v === 'object' && !Array.isArray(v)) flatten(v, key, out); else out[key] = v;
    });
    return out;
  }
  function recordsFrom(text) {
    const t = text.trim();
    if (!t) throw new Error('Örnek veri boş');
    if (t[0] === '[' || t[0] === '{') {
      let j = JSON.parse(t);
      if (cfg().arrayPath) j = cfg().arrayPath.split('.').reduce((o, k) => o && o[k], j);
      else if (!Array.isArray(j)) j = Object.values(j).find(Array.isArray) || [j];
      if (!Array.isArray(j) || !j.length) throw new Error('Yanıtta kayıt dizisi bulunamadı (dizi yolunu kontrol edin)');
      return j.map(r => flatten(r, '', {}));
    }
    const rows = C.parseCSV(t), head = rows.shift();
    return rows.map(r => Object.fromEntries(head.map((h, i) => [h, r[i]])));
  }
  function mockPayload() {
    const src = window.SampleData.slice(0, 5).map(r => {
      const o = {};
      C.FIELDS.concat(C.OPTIONAL_FIELDS).forEach(f => {
        const path = name(f).split('.'); let t = o;
        path.slice(0, -1).forEach(k => { t = t[k] = t[k] || {}; });
        t[path[path.length - 1]] = r[f];
      });
      return o;
    });
    if (cfg().mode === 'sftp' || cfg().mode === 'file') {
      const flat = src.map(r => flatten(r, '', {})), head = Object.keys(flat[0]), d = cfg().delimiter;
      return [head.join(d), ...flat.map(r => head.map(h => r[h]).join(d))].join('\n');
    }
    const root = cfg().arrayPath ? cfg().arrayPath.split('.').reduceRight((acc, k) => ({ [k]: acc }), src) : src;
    return JSON.stringify(root, null, 1);
  }
  function runTest(text, source) {
    const recs = recordsFrom(text), headers = Object.keys(recs[0]);
    const map = C.guessMapping(headers, cfg().mapping);
    const missing = C.FIELDS.filter(f => !map[f] && f !== 'count_id');
    const records = recs.map(r => Object.fromEntries(Object.entries(map).map(([f, h]) => [f, r[h]])));
    const pf = missing.length ? null : C.preflight(records, {});
    const ok = !!pf && !pf.errors.length;
    cfg().tested = ok ? source : false; save();
    return { ok, source, count: recs.length, missing, errors: pf ? pf.errors : [], warnings: pf ? pf.warnings : [], preview: records.slice(0, 3) };
  }
  const adjustmentPayload = () => C.adjustmentRows(A.S.lines, A.S.kv.movements, A.S.kv.settings)
    .map(r => Object.fromEntries(C.ADJ_FIELDS.map(f => [name(f), r[f]])));

  function stagingSQL() {
    const col = f => `  ${name(f).replace(/[^A-Za-z0-9_]/g, '_')} ${/qty|size|cost|pallet/.test(f) ? 'DECIMAL(18,3)' : /date|_at/.test(f) ? 'VARCHAR(30)' : 'VARCHAR(100)'}`;
    return `CREATE TABLE stg_count_snapshot (\n  batch_id VARCHAR(40) NOT NULL,\n${C.FIELDS.concat(C.OPTIONAL_FIELDS).map(col).join(',\n')}\n);\n\nCREATE TABLE stg_count_adjustment (\n  batch_id VARCHAR(40) NOT NULL,\n  processed_flag CHAR(1) DEFAULT 'N',\n${C.ADJ_FIELDS.map(col).join(',\n')}\n);\n`;
  }

  const STEPS = ['Mod', 'Alan eşleştirme', 'Bağlantı & test', 'Senkron kuralları'];
  const pages = {
    1: () => `<div class="modes">${Object.entries(MODES).map(([k, [t, d]]) => `<button class="mode ${cfg().mode === k ? 'on' : ''}" data-act="wMode" data-mode="${k}"><b>${t}</b><span>${d}</span></button>`).join('')}</div>`,
    2: () => `<div class="card"><p class="muted">Sağa WMS’inizdeki kolon / JSON alan adını yazın (iç içe alan: stock.qty). Boş bırakılan standart adıyla kullanılır. Bu adlar içe aktarma ve düzeltme fişinde de geçerlidir.</p>
      <label>Örnek başlık satırı veya JSON yapıştırın (alan adları önerilsin)<textarea rows="4" data-change="wSample">${esc(sample)}</textarea></label>
      <datalist id="wKeys">${sampleKeys().map(k => `<option value="${esc(k)}">`).join('')}</datalist>
      <table><tr><th>Standart alan</th><th>WMS alan adı</th></tr>${ALL.map(f => `<tr><td>${f}${EXPORT_FIELDS.includes(f) ? ' <small>(çıktı)</small>' : ''}</td><td><input list="wKeys" data-change="wMap" data-field="${f}" value="${esc(cfg().mapping[f] || '')}" placeholder="${f}"></td></tr>`).join('')}</table>
      <div class="bar"><button data-act="wAuto">Örnekten otomatik eşleştir</button><button data-act="wSave">mapping_profile.json kaydet</button><label class="btn">Profil yükle<input type="file" accept=".json" data-change="wLoad" hidden></label></div></div>`,
    3: () => {
      const c = cfg();
      const fields = c.mode === 'rest' ? `<label>Stok çekme URL (GET)<input data-change="wCfg" data-key="url" value="${esc(c.url)}" placeholder="https://wms.example.com/api/stock"></label>
        <label>Düzeltme gönderme URL (POST)<input data-change="wCfg" data-key="postUrl" value="${esc(c.postUrl)}"></label>
        <div class="grid3"><label>Yetki başlığı<input data-change="wCfg" data-key="header" value="${esc(c.header)}"></label><label>Değer (kaydedilmez)<input type="password" data-change="wSecret" value="${esc(secret)}" autocomplete="off" placeholder="Bearer …"></label>
        <label>Yanıttaki dizi yolu<input data-change="wCfg" data-key="arrayPath" value="${esc(c.arrayPath)}" placeholder="data.items"></label></div>`
        : c.mode === 'staging' ? `<p>Ara servis bu tabloları doldurur/okur.</p><pre>${esc(stagingSQL())}</pre><button data-act="wSql">SQL dosyasını indir</button>`
        : `<label>Dosya ayırıcı<select data-change="wCfg" data-key="delimiter">${[[';', 'Noktalı virgül'], [',', 'Virgül'], ['|', 'Dikey çizgi']].map(([v, t]) => `<option value="${esc(v)}" ${c.delimiter === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
        <div class="bar"><button data-act="wTemplate">İçe aktarma şablonu</button><button data-act="wOutTemplate">Düzeltme fişi şablonu</button></div>`;
      return `<div class="card">${fields}<div class="bar"><button class="primary" data-act="wMock">Bağlantıyı Test Et (Mock Payload)</button>${c.mode === 'rest' ? '<button data-act="wReal">Gerçek uç noktayı dene (GET)</button>' : ''}</div></div>
      ${result ? `<div class="card v ${result.ok ? 'g' : 'r'}"><h3>${result.ok ? '✔ Test başarılı' : '✖ Test başarısız'} · ${esc(result.source)}</h3>
        ${result.error ? `<p>${esc(result.error)}</p>` : `<p>${result.count} kayıt okundu · ${result.errors.length} hata · ${result.warnings.length} uyarı${result.missing.length ? ' · eksik alan: ' + esc(result.missing.join(', ')) : ''}</p>
        <ul>${result.errors.slice(0, 10).map(e => `<li>${esc(e)}</li>`).join('')}</ul><pre>${esc(JSON.stringify(result.preview, null, 1))}</pre>`}</div>` : ''}`;
    },
    4: () => {
      const c = cfg(), payload = adjustmentPayload(), s = C.summarize(A.S.lines, A.S.kv.movements, A.S.kv.settings);
      return `<div class="card"><label class="check"><input type="checkbox" checked disabled> Kör sayım kilidi: API’den system_qty gelse de sayımcı ekranına yansıtılmaz <b>(kapatılamaz)</b></label>
        <label class="check"><input type="checkbox" checked disabled> Çakışma kuralı: CUTOFF_MOVEMENT önceliklidir; beklenen bakiye hareketle netleştirilir <b>(kapatılamaz)</b></label>
        <label class="check"><input type="checkbox" checked disabled> Düzeltme fişi yalnızca onaylı farklar ve tüm engeller sıfırken gönderilir <b>(kapatılamaz)</b></label></div>
      <div class="card"><h3>Gönderilecek düzeltme (önizleme): ${payload.length} satır</h3><pre>${esc(JSON.stringify(payload.slice(0, 3), null, 1))}</pre>
        <div class="bar"><button data-act="wSend" data-real="0" ${s.exportReady ? '' : 'disabled'}>Sandbox’a gönder (mock)</button>
        ${c.mode === 'rest' && c.postUrl ? `<button class="primary" data-act="wSend" data-real="1" ${s.exportReady ? '' : 'disabled'}>Gerçek WMS’e gönder</button>` : ''}</div>
        ${s.exportReady ? '' : '<p class="warn">Kilitli: bekleyen sayım, sebep kodsuz veya onaysız fark var.</p>'}</div>`;
    }
  };
  function sampleKeys() { try { return sample.trim() ? Object.keys(recordsFrom(sample)[0]) : []; } catch (e) { return []; } }

  A.tabs.wizard = () => `<div class="steps">${STEPS.map((t, i) => `<button data-act="wStep" data-step="${i + 1}" class="${step === i + 1 ? 'on' : ''}"><i>${i + 1}</i>${t}</button>`).join('')}</div>${pages[step]()}
    <div class="row between"><button data-act="wStep" data-step="${Math.max(1, step - 1)}">‹ Geri</button><button class="primary" data-act="wStep" data-step="${Math.min(4, step + 1)}">İleri ›</button></div>`;

  A.actions.wStep = el => { step = +el.dataset.step; A.render(); };
  A.actions.wMode = async el => { Object.assign(cfg(), { mode: el.dataset.mode, tested: false }); result = null; await A.commit('ENTEGRASYON_MODU', { mode: cfg().mode }); A.render(); };
  A.changes.wCfg = el => { cfg()[el.dataset.key] = el.value.trim() || (el.dataset.key === 'delimiter' ? ';' : ''); cfg().tested = false; save(); };
  A.changes.wSecret = el => { secret = el.value; };
  A.changes.wSample = el => { sample = el.value; A.render(); };
  A.changes.wMap = el => { const v = el.value.trim(); if (v) cfg().mapping[el.dataset.field] = v; else delete cfg().mapping[el.dataset.field]; cfg().tested = false; save(); };
  A.actions.wAuto = () => {
    const keys = sampleKeys();
    if (!keys.length) return toast('Önce örnek başlık veya JSON yapıştırın', true);
    const map = C.guessMapping(keys, cfg().mapping);
    Object.assign(cfg().mapping, map); save(); A.render(); toast(`${Object.keys(map).length} alan eşleşti, kontrol edin`);
  };
  A.actions.wSave = () => A.download('mapping_profile.json', JSON.stringify({ app: 'SayimKontrolKulesi', type: 'mapping_profile', mode: cfg().mode, delimiter: cfg().delimiter, arrayPath: cfg().arrayPath, mapping: cfg().mapping }, null, 2));
  A.changes.wLoad = async el => {
    try {
      const p = JSON.parse(await el.files[0].text());
      if (p.type !== 'mapping_profile') throw new Error('mapping_profile dosyası değil');
      const mapping = Object.fromEntries(Object.entries(p.mapping || {}).filter(([k, v]) => ALL.includes(k) && typeof v === 'string'));
      Object.assign(cfg(), { mapping, mode: MODES[p.mode] ? p.mode : cfg().mode, delimiter: p.delimiter || ';', arrayPath: p.arrayPath || '', tested: false });
      await A.commit('MAPPING_PROFILI_YUKLEME', mapping); A.render(); toast('Profil yüklendi');
    } catch (e) { toast('Profil okunamadı: ' + e.message, true); }
  };
  const test = (fn, source) => {
    try { result = runTest(fn(), source); } catch (e) { result = { ok: false, source, error: e.message }; }
    A.render();
  };
  A.actions.wMock = () => test(mockPayload, 'mock');
  A.actions.wReal = async () => {
    const c = cfg();
    if (!c.url) return toast('URL girin', true);
    try {
      const res = await fetch(c.url, { headers: secret ? { [c.header]: secret } : {} });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const text = await res.text();
      test(() => text, 'gerçek uç nokta');
    } catch (e) { result = { ok: false, source: 'gerçek uç nokta', error: e.message + ' (URL, yetki veya CORS iznini kontrol edin)' }; A.render(); }
  };
  A.actions.wSql = () => A.download('staging_tablolari.sql', stagingSQL(), 'text/plain');
  A.actions.wTemplate = () => A.download('wms_import_sablonu.csv', '﻿' + C.FIELDS.concat(C.OPTIONAL_FIELDS).map(name).join(cfg().delimiter) + '\r\n', 'text/csv');
  A.actions.wOutTemplate = () => A.download('wms_duzeltme_sablonu.csv', '﻿' + C.ADJ_FIELDS.map(name).join(cfg().delimiter) + '\r\n', 'text/csv');
  A.actions.wSend = async el => {
    const real = el.dataset.real === '1', c = cfg(), rows = adjustmentPayload();
    if (!C.summarize(A.S.lines, A.S.kv.movements, A.S.kv.settings).exportReady) return toast('Gönderim kilitli', true);
    const batch = 'SKK-' + C.sha256(JSON.stringify(rows)).slice(0, 16); // aynı içerik = aynı kimlik (çift işlemeyi önler)
    if (!real) { await A.commit('SANDBOX_GONDERIM', { batch, rows: rows.length }); return toast(`Sandbox: 200 OK · ${rows.length} satır · ${batch}`); }
    if (c.tested !== 'gerçek uç nokta') return toast('Önce Adım 3’te gerçek uç nokta testi başarılı olmalı', true);
    if (A.S.kv.sentBatch === batch && !confirm('Bu fiş daha önce gönderildi. Tekrar gönderilsin mi?')) return;
    if (!confirm(`${rows.length} düzeltme satırı GERÇEK WMS’e gönderilecek: ${c.postUrl}`)) return;
    try {
      const res = await fetch(c.postUrl, { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json', 'Idempotency-Key': batch }, secret ? { [c.header]: secret } : {}), body: JSON.stringify({ batch_id: batch, lines: rows }) });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      A.S.kv.sentBatch = batch; await A.commit('WMS_GONDERIM', { batch, rows: rows.length, status: res.status }); toast('Gönderildi: ' + batch);
    } catch (e) { await A.commit('WMS_GONDERIM_HATASI', { batch, error: e.message }); toast('Gönderilemedi: ' + e.message, true); }
    A.render();
  };
})();
