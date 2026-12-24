/* Sayım ekibi: herkese kendi payı, kişi bazında ilerleme ve tablet paketi. */
(function (root) {
'use strict';
const C = typeof module !== 'undefined' ? require('./core.js') : root.Core;
const same = (a, b) => C.trLower(a).trim() === C.trLower(b).trim();

/* Sayılmamış satırları lokasyon sırasıyla eşit parçalara böler (yürüme rotası bozulmaz; aynı raf tek kişide) */
function distribute(lines, names) {
  const open = lines.filter(l => !l.counts.length).sort((a, b) => a.location.localeCompare(b.location, 'tr', { numeric: true }));
  const changed = [];
  let person = 0, given = 0;
  open.forEach((l, i) => {
    const target = open.length * (person + 1) / names.length;
    if (given >= target && person < names.length - 1 && l.location !== open[i - 1].location) person++;
    l.counter = names[person]; given++; changed.push(l);
  });
  return changed;
}

/* Bekleyen 2. sayımları, ilk sayan dışındaki kişilere sırayla verir */
function distributeRecounts(lines, movements, settings, names) {
  const load = Object.fromEntries(names.map(n => [n, 0])), changed = [];
  lines.forEach(l => {
    if (C.evaluate(l, movements, settings).level !== 2) return;
    const free = names.filter(n => C.canCount(l, n, 2)).sort((a, b) => load[a] - load[b]);
    if (!free.length) return;
    l.assignedTo = free[0]; load[free[0]]++; changed.push(l);
  });
  return changed;
}

/* Sayım hatası: kişinin ilk sayımı, sonraki sayımda kabul edilen sonuçtan farklı çıktıysa */
function stats(lines, movements, settings, names) {
  const rows = new Map();
  const row = n => {
    const k = C.trLower(n).trim();
    if (!rows.has(k)) rows.set(k, { name: n, assigned: 0, done: 0, first: 0, second: 0, rechecked: 0, wrong: 0, zones: new Set() });
    return rows.get(k);
  };
  names.forEach(row);
  lines.forEach(l => {
    const e = C.evaluate(l, movements, settings);
    const c1 = l.counts.filter(c => c.level === 1).pop();
    if (l.counter) { const r = row(l.counter); r.assigned++; r.zones.add(l.zone); if (c1) r.done++; }
    l.counts.forEach(c => { if (c.level === 2) row(c.user).second++; });
    if (!c1) return;
    const r = row(c1.user);
    r.first++;
    if (e.last !== c1) { r.rechecked++; if (e.last.qty !== c1.qty || C.normCode(e.last.lot) !== C.normCode(c1.lot)) r.wrong++; }
  });
  return [...rows.values()].map(r => Object.assign(r, { zones: [...r.zones].sort(), accuracy: r.first ? (r.first - r.wrong) / r.first * 100 : null }));
}

const api = { distribute, distributeRecounts, stats, same };
if (typeof module !== 'undefined') { module.exports = api; return; }
root.Team = api;

const A = root.App, { esc, toast } = A;
const team = () => A.S.kv.team || [];
const build = () => stats(A.S.lines, A.S.kv.movements, A.S.kv.settings, team());
const bar = (v, max) => `<span class="hb"><i style="width:${max ? v / max * 100 : 0}%"></i></span>`;

A.teamCard = () => {
  const rows = build().filter(r => r.assigned);
  return rows.length ? `<div class="card scroll"><h3>Ekip ilerlemesi</h3><table>${rows.map(r => `<tr><td>${esc(r.name)}</td><td>${esc(r.zones.join(', '))}</td><td class="w">${bar(r.done, r.assigned)}</td><td class="n">${r.done}/${r.assigned}</td></tr>`).join('')}</table></div>` : '';
};

A.tabs.team = () => {
  const rows = build(), max = Math.max(0, ...rows.map(r => r.assigned));
  return `<form class="card" data-submit="teamAdd" novalidate><h3>Sayım ekibi (${team().length})</h3>
      <div class="row wrap">${team().map(n => `<span class="chip">${esc(n)} <button type="button" data-act="teamRemove" data-name="${esc(n)}" aria-label="${esc(n)} çıkar">×</button></span>`).join('') || '<span class="muted">Henüz kimse yok.</span>'}</div>
      <div class="bar"><input name="name" class="grow" placeholder="Personel adı (virgülle birden fazla)" maxlength="200"><button class="primary">Ekle</button></div>
      <div class="bar"><button type="button" data-act="teamSplit">Sayılmamış satırları eşit dağıt</button><button type="button" data-act="teamRecount">2. sayımları dağıt</button></div></form>
    <div class="card scroll"><h3>Kişi bazında</h3><table><tr><th>Personel</th><th>Bölge</th><th>İlerleme</th><th class="n">Atanan</th><th class="n">1. sayım</th><th class="n">2. sayım</th><th class="n">Hatalı</th><th class="n">Doğruluk</th><th></th></tr>
      ${rows.map(r => `<tr><td><b>${esc(r.name)}</b></td><td>${esc(r.zones.join(', ')) || '–'}</td><td class="w">${bar(r.done, max)}<small>${r.done}/${r.assigned}</small></td><td class="n">${r.assigned}</td><td class="n">${r.first}</td><td class="n">${r.second}</td>
        <td class="n">${r.wrong}</td><td class="n">${r.accuracy == null ? '–' : '%' + r.accuracy.toLocaleString('tr-TR', { maximumFractionDigits: 1 })}</td><td><button data-act="teamPackage" data-name="${esc(r.name)}">Tablet paketi</button></td></tr>`).join('')}</table>
      <p class="muted">Hatalı: ilk sayımı, sonraki sayımda değişen satır. Yeniden sayılmayan satırdaki hata görülemez.</p></div>`;
};

A.submits.teamAdd = async f => {
  const names = f.elements.name.value.split(',').map(s => s.trim().slice(0, 40)).filter(Boolean);
  const all = team().slice();
  names.forEach(n => { if (!all.some(x => same(x, n))) all.push(n); });
  if (all.length === team().length) return toast('Yeni bir ad yazın', true);
  A.S.kv.team = all; await A.commit('EKIP_DEGISIKLIGI', { team: all }); A.render();
};
A.actions.teamRemove = async el => {
  const name = el.dataset.name;
  A.S.kv.team = team().filter(n => n !== name);
  const freed = A.S.lines.filter(l => l.counter === name || l.assignedTo === name);
  freed.forEach(l => { if (l.counter === name && !l.counts.length) delete l.counter; if (l.assignedTo === name) l.assignedTo = ''; });
  await A.commit('EKIP_DEGISIKLIGI', { team: A.S.kv.team, removed: name }, freed); A.render();
  toast(`${name} çıkarıldı. Sayılmamış satırlarını yeniden dağıtın.`);
};
A.actions.teamSplit = async () => {
  if (!team().length) return toast('Önce ekibe personel ekleyin', true);
  const changed = distribute(A.S.lines, team());
  await A.commit('GOREV_DAGITIMI', { team: team(), lines: changed.length }, changed); A.render();
  toast(`${changed.length} satır ${team().length} kişiye dağıtıldı`);
};
A.actions.teamRecount = async () => {
  if (!team().length) return toast('Önce ekibe personel ekleyin', true);
  const changed = distributeRecounts(A.S.lines, A.S.kv.movements, A.S.kv.settings, team());
  if (!changed.length) return toast('Dağıtılacak 2. sayım yok');
  await A.commit('IKINCI_SAYIM_DAGITIMI', { lines: changed.length }, changed); A.render();
  toast(`${changed.length} adet 2. sayım dağıtıldı`);
};
A.actions.teamPackage = el => {
  const name = el.dataset.name, kv = A.S.kv;
  if (!kv.cutoffAt) return toast('Önce Cut-Off kilitleyin', true);
  const mine = A.S.lines.filter(l => {
    const level = A.evaluate(l).level;
    return (level === 1 && l.counter && same(l.counter, name)) || (level === 2 && l.assignedTo && same(l.assignedTo, name));
  });
  if (!mine.length) return toast(`${name} için bekleyen görev yok`, true);
  const pkg = Object.assign(A.freshKv(), { sessionName: kv.sessionName, cutoffAt: kv.cutoffAt, blind: true, users: { counter: name }, team: [name] });
  A.download(`tablet_paketi_${C.normKey(name)}_${A.stamp()}.json`, JSON.stringify(A.backupObject(C.blindLines(mine, kv.movements, kv.settings), pkg, [], 'BLIND')));
};
})(this);
