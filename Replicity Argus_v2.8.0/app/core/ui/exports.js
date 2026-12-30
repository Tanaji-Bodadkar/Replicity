'use strict';
/* The one Export button of the title bar. Each module adds what can be exported from it:
   A.exports.section({ place, icon, title, view, items }). Sections stand in the order of `place`; those of the open screen
   (view) come first. items(anchor) returns the entries for A.menu, or a promise of them. */
(function () {
  const { toast } = A;
  const S = A.S, list = [];
  function menu(anchor) {
    if (!S.project) { toast('Open or create a project first.', 'err'); return; }
    const on = list.filter(s => !s.owner || A.parts.ok(s.owner)), entry = s => ({ label: s.title, icon: s.icon, onClick: () => open(anchor, s) });
    const here = on.filter(s => s.view === S.view), rest = on.filter(s => s.view !== S.view);
    A.menu(anchor, [...here.map(entry), here.length ? '-' : null, ...rest.map(entry)].filter(Boolean));
  }
  async function open(anchor, s) {
    const id = S.project.id;
    let items;
    try { items = await s.items(anchor); } catch (e) { A.parts.fault(s.owner, 'export', e); return; }
    if (S.project && S.project.id === id) A.menu(anchor, [{ label: 'All sections', icon: 'prev', onClick: () => menu(anchor) }, '-', ...items]);
  }
  A.exports = { section(s) { list.push(Object.assign({ owner: A.loader.owner() }, s)); list.sort((a, b) => a.place - b.place); }, menu };
})();
