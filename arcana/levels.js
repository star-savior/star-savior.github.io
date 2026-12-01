(() => {
  'use strict';
  const control = document.getElementById('level-control');
  const select = document.getElementById('card-level');
  const status = document.getElementById('level-status');
  const rows = [...document.querySelectorAll('.card-effect')].map(row => ({
    row, unlock: Number(row.dataset.unlock), value: row.querySelector('.current-value'),
    steps: [...row.querySelectorAll('[data-at]')].map(el => [Number(el.dataset.at), el.querySelector('dd').textContent]),
  }));
  function render() {
    const level = Number(select.value);
    let active = 0;
    for (const effect of rows) {
      const locked = level < effect.unlock;
      effect.row.classList.toggle('locked', locked);
      if (locked) {
        effect.value.textContent = `Lv.${effect.unlock}에 개방`;
        continue;
      }
      let amount;
      for (const [at, value] of effect.steps) {
        if (at > level) break;
        amount = value;
      }
      effect.value.textContent = `Lv.${level} · ${amount}`;
      active++;
    }
    status.textContent = `레벨 조건 충족 ${active} / ${rows.length}개`;
  }
  select.addEventListener('change', render);
  render();
  control.hidden = false;
})();
