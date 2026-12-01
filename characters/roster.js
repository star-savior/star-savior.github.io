(() => {
  'use strict';
  const form = document.getElementById('filters');
  const query = document.getElementById('query');
  const role = document.getElementById('role');
  const element = document.getElementById('element');
  const count = document.getElementById('count');
  const empty = document.getElementById('empty');
  const fold = value => value.normalize('NFC').toLocaleLowerCase('ko').replace(/\s+/gu, '');
  const cards = Array.from(document.querySelectorAll('#roster > li'), node => ({
    node, terms: fold(node.dataset.terms), role: node.dataset.role, element: node.dataset.element,
  }));
  const fields = [['q', query], ['role', role], ['element', element]];

  function apply(save) {
    const terms = query.value.trim().split(/\s+/u).filter(Boolean).map(fold);
    let visible = 0;
    for (const card of cards) {
      const show = (!role.value || card.role === role.value) && (!element.value || card.element === element.value)
        && terms.every(term => card.terms.includes(term));
      card.node.hidden = !show;
      if (show) visible++;
    }
    count.textContent = terms.length || role.value || element.value ? `${visible}종 / 전체 ${cards.length}종` : `전체 ${cards.length}종`;
    empty.hidden = visible !== 0;
    if (save && location.protocol !== 'file:') {
      const url = new URL(location.href);
      for (const [key, field] of fields) {
        if (field.value.trim()) url.searchParams.set(key, field.value.trim());
        else url.searchParams.delete(key);
      }
      history.replaceState(null, '', url);
    }
  }
  function restore() {
    const search = new URLSearchParams(location.search);
    for (const [key, field] of fields) field.value = search.get(key) || '';
    for (const select of [role, element]) if (select.selectedIndex < 0) select.selectedIndex = 0;
    apply(false);
  }
  form.addEventListener('submit', event => event.preventDefault());
  query.addEventListener('input', () => apply(true));
  for (const select of [role, element]) select.addEventListener('change', () => apply(true));
  form.addEventListener('reset', event => {
    event.preventDefault();
    for (const [, field] of fields) field.value = '';
    apply(true);
    query.focus();
  });
  window.addEventListener('pageshow', restore);
  restore();
  form.hidden = false;
})();
