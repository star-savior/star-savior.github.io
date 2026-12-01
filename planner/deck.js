import {esc} from './report.js';

const PAGE_SIZE = 8;
const fold = text => String(text).normalize('NFC').toLocaleLowerCase('ko').replace(/\s+/g, '');

function indexCards(data) {
  const index = new Map();
  for (const card of data.cards.values()) {
    const names = new Set();
    function include(reward) {
      if (reward.kind === 'potential') names.add(data.skills[reward.id]?.name ?? reward.name);
      else if (reward.kind === 'pool') reward.candidates.forEach(include);
    }
    for (const event of data.cardEvents[card.id]) for (const outcome of event.outcomes) {
      outcome.success?.forEach(include);
      outcome.failure?.forEach(include);
    }
    const words = [card.name, card.owner, card.grade, card.stat, card.id, ...names];
    index.set(card.id, {card, names: [...names], terms: words.map(fold).join('|')});
  }
  return index;
}

function illustration(card) {
  return `<img class="deck-illustration" src="../arcana/art/cards/${card.id}.webp" width="288" height="544" loading="lazy" decoding="async" alt="${esc(card.name)} 전체 일러스트"><span class="deck-caption"><strong>${esc(card.name)}</strong><small>${esc(card.owner)} · ${esc(card.grade)} · ${esc(card.stat)} 훈련</small></span>`;
}

function potentials(names) {
  const list = names.length ? `<ul>${names.map(name => `<li>${esc(name)}</li>`).join('')}</ul>` : '<p>없음</p>';
  return `<div class="deck-potentials"><b>잠재력 후보</b>${list}</div>`;
}

const pager = '<div class="deck-pager" role="group" aria-label="카드 목록 쪽 이동"><button type="button" data-page="-1">이전 묶음</button><button type="button" data-page="1">다음 묶음</button></div>';

export function setupDeck(root, data, state, onChange) {
  const cards = indexCards(data);
  const editor = document.createElement('div');
  editor.className = 'deck-editor';
  // Bind to this mount's children, not to the persistent page root.
  root.replaceChildren(editor);
  const hero = data.units.get(state.unit);
  const learner = hero ? `${esc(hero.displayName || hero.name)}의` : '구원자의';
  editor.innerHTML = `<section aria-label="편성 카드"><header class="deck-heading"><h2>편성 카드</h2><strong data-count></strong></header>
    <p class="deck-note">서로 다른 인물의 카드 다섯 장을 고르세요. 빈 칸은 차례로 채워지고, 칸 번호나 편성한 일러스트를 누르면 그 칸을 바꿀 수 있습니다.</p>
    <ol class="deck-rail" aria-label="편성 칸 선택"></ol><ul class="deck-held" aria-label="편성한 카드와 잠재력"></ul>
    <p class="deck-status" role="status" aria-atomic="true" tabindex="-1"></p></section>
    <section class="deck-library" aria-label="편성할 카드 찾기"><header class="deck-heading"><h2 class="deck-target" tabindex="-1"></h2><button type="button" data-cancel>교체 취소</button></header>
    <p class="deck-note">일러스트를 누르면 그 카드가 편성됩니다. 잠재력 목록은 성공·실패·보상군의 모든 후보를 포함하며, ${learner} 실제 획득 경로와 학습 여부는 뒤 단계에서 정합니다.</p>
    <div class="deck-filters"><label>카드·인물·잠재력 검색<input type="search" placeholder="예: 카넬리아, 통찰의 솜씨" autocomplete="off"></label>
    <label>등급<select><option value="">전체 등급</option><option>SSR</option><option>SR</option><option>R</option></select></label></div>
    <div class="deck-results"><p role="status" data-results></p>${pager}</div>
    <ul class="deck-catalog" aria-label="검색된 카드와 잠재력"></ul>${pager}</section>`;

  const find = selector => editor.querySelector(selector);
  const rail = find('.deck-rail'), held = find('.deck-held'), status = find('.deck-status');
  const library = find('.deck-library'), target = find('.deck-target'), catalog = find('.deck-catalog');
  const search = find('input[type=search]'), grade = find('select');
  let active = state.deck.indexOf(0), page = 0;

  function renderDeck() {
    const count = state.deck.filter(Boolean).length;
    find('[data-count]').textContent = `${count} / ${state.deck.length}장`;
    rail.innerHTML = state.deck.map((id, i) => {
      const card = cards.get(id)?.card;
      const label = card ? `${card.name} (${card.owner}) 교체` : '빈 칸에 카드 선택';
      return `<li><button type="button" data-slot="${i}" aria-pressed="${active === i}" aria-label="${i + 1}번 칸: ${esc(label)}"><b>${i + 1}번 칸</b><span>${active === i ? '선택 중' : card ? '편성됨' : '빈 칸'}</span></button></li>`;
    }).join('');
    held.hidden = count === 0;
    held.innerHTML = state.deck.map((id, i) => {
      if (!id) return '';
      const {card, names} = cards.get(id);
      return `<li class="deck-card" data-active="${active === i}"><button type="button" class="deck-face" data-replace="${i}" aria-label="${i + 1}번 칸: ${esc(card.name)} (${esc(card.owner)}) 교체"><span class="deck-strip"><b>${i + 1}번 칸</b><span>교체</span></span>${illustration(card)}</button>${potentials(names)}<button type="button" class="deck-remove" data-remove="${i}" aria-label="${i + 1}번 칸의 ${esc(card.name)} 빼기">이 칸 비우기</button></li>`;
    }).join('');
  }

  function occupiedElsewhere(card) {
    return state.deck.findIndex((id, i) => i !== active && id && cards.get(id).card.categoryId === card.categoryId);
  }

  function renderCatalog() {
    library.hidden = active < 0;
    if (library.hidden) { catalog.replaceChildren(); return; }
    const current = cards.get(state.deck[active])?.card;
    target.textContent = current ? `${active + 1}번 칸 ‘${current.name}’ 교체` : `${active + 1}번 칸에 넣을 카드`;
    find('[data-cancel]').hidden = !current;
    const words = search.value.trim().split(/\s+/).filter(Boolean).map(fold);
    const matches = [];
    for (const row of cards.values()) {
      if ((!grade.value || grade.value === row.card.grade) && words.every(w => row.terms.includes(w))) matches.push(row);
    }
    const pages = Math.ceil(matches.length / PAGE_SIZE);
    page = Math.min(Math.max(0, page), Math.max(0, pages - 1));
    const start = page * PAGE_SIZE, visible = matches.slice(start, start + PAGE_SIZE);
    find('[data-results]').textContent = matches.length ? `${matches.length}장 중 ${start + 1}–${start + visible.length}번째` : '조건에 맞는 카드가 없습니다. 다른 이름이나 등급으로 찾아보세요.';
    for (const controls of editor.querySelectorAll('.deck-pager')) {
      controls.hidden = pages < 2;
      controls.firstElementChild.disabled = page === 0;
      controls.lastElementChild.disabled = page + 1 >= pages;
    }
    catalog.innerHTML = visible.map(({card, names}) => {
      const other = occupiedElsewhere(card), same = card.id === current?.id;
      const action = same ? '현재 편성' : other !== -1 ? `${other + 1}번 칸에 같은 인물 편성됨` : `${active + 1}번 칸에 ${current ? '교체' : '편성'}`;
      return `<li class="deck-card"><button type="button" class="deck-face" data-pick="${card.id}" aria-label="${esc(card.name)} (${esc(card.owner)}): ${action}" ${same || other !== -1 ? 'disabled' : ''}><span class="deck-strip">${action}</span>${illustration(card)}</button>${potentials(names)}</li>`;
    }).join('');
  }

  function changeDeck(id, slot) {
    const before = cards.get(state.deck[slot])?.card, after = cards.get(id)?.card;
    state.deck[slot] = id;
    active = id ? state.deck.indexOf(0) : slot;
    if (search.value) { search.value = ''; page = 0; }
    renderDeck(); renderCatalog();
    const change = after ? `${slot + 1}번 칸에 ‘${after.name}’ 편성.` : `${slot + 1}번 칸의 ‘${before.name}’ 해제.`;
    status.textContent = `${change} ${active < 0 ? '다섯 장을 모두 편성했습니다.' : `이제 ${active + 1}번 칸에 넣을 카드를 고르세요.`}`;
    (active < 0 ? status : target).focus();
    onChange();
  }

  function filter() { page = 0; renderCatalog(); }
  search.addEventListener('input', filter);
  grade.addEventListener('change', filter);
  editor.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button || button.disabled) return;
    const d = button.dataset;
    if ('slot' in d || 'replace' in d) {
      active = Number(d.slot ?? d.replace);
      status.textContent = '';
      renderDeck(); renderCatalog(); target.focus();
    } else if ('remove' in d) {
      changeDeck(0, Number(d.remove));
    } else if ('pick' in d && active >= 0) {
      const {card} = cards.get(Number(d.pick));
      if (card.id !== state.deck[active] && occupiedElsewhere(card) === -1) changeDeck(card.id, active);
    } else if ('page' in d) {
      page += Number(d.page); renderCatalog(); target.focus();
    } else if ('cancel' in d) {
      const previous = active;
      active = state.deck.indexOf(0);
      renderDeck(); renderCatalog();
      rail.querySelector(`[data-slot="${previous}"]`).focus();
    }
  });
  renderDeck(); renderCatalog();
  if (active < 0) status.textContent = '다섯 장을 모두 편성했습니다. 교체하려면 칸 번호나 카드를 누르세요.';
}
