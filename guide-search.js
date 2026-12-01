(() => {
  'use strict';
  const form = document.getElementById('filters');
  const query = document.getElementById('query');
  const facets = Array.from(form.querySelectorAll('select'));
  const count = document.getElementById('count');
  const empty = document.getElementById('empty');
  const fold = value => value.normalize('NFC').toLocaleLowerCase('ko').replace(/\s+/gu, '');
  const cards = Array.from(document.querySelectorAll('#roster > li'), node => ({
    node, terms: fold(node.dataset.terms),
  }));
  const fields = [['q', query], ...facets.map(field => [field.id, field])];

  function apply(save) {
    const terms = query.value.trim().split(/\s+/u).filter(Boolean).map(fold);
    const active = facets.filter(f => f.value !== '');
    let visible = 0;
    for (const card of cards) {
      const show = active.every(f => card.node.dataset[f.id] === f.value)
        && terms.every(term => card.terms.includes(term));
      card.node.hidden = !show;
      if (show) visible++;
    }
    count.textContent = terms.length || active.length ? `${visible}종 / 전체 ${cards.length}종` : `전체 ${cards.length}종`;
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
    for (const select of facets) if (select.selectedIndex < 0) select.selectedIndex = 0;
    apply(false);
  }
  form.addEventListener('submit', event => event.preventDefault());
  query.addEventListener('input', () => apply(true));
  for (const select of facets) select.addEventListener('change', () => apply(true));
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
