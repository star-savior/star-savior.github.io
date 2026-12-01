import {esc} from './report.js';

const fold = text => String(text).normalize('NFC').toLocaleLowerCase('ko').replace(/\s+/g, '');
const effectAliases = new Map([
  ['치명타 확률','치확'], ['치명타 피해','치피'], ['속도','속도'], ['효과 적중','효적'], ['효과 저항','효저'],
]);

function effectLabel(tag) {
  const short = effectAliases.get(tag);
  return short && short !== tag ? `${tag} (${short})` : tag;
}

function indexCards(data) {
  const index = new Map();
  for (const card of data.cards.values()) {
    const ids = new Set();
    function include(reward) {
      if (reward.kind === 'potential') ids.add(reward.id);
      else if (reward.kind === 'pool') reward.candidates.forEach(include);
    }
    for (const event of data.cardEvents[card.id]) for (const outcome of event.outcomes) {
      outcome.success?.forEach(include);
      outcome.failure?.forEach(include);
    }
    const skills = [...ids].map(id => data.skills[id]);
    const tags = new Set(skills.flatMap(s => s.effectTags));
    const words = [card.name, card.owner, card.grade, card.stat, card.id,
      ...[...tags].map(effectLabel), ...skills.flatMap(s => [s.name, ...s.levels.map(l => l.description)])];
    index.set(card.id, {card, ids, tags, effects: potentials(ids, data.skills), terms: words.map(fold).join('|')});
  }
  return index;
}

function illustration(card) {
  return `<img class="deck-illustration" src="../arcana/art/cards/${card.id}.webp" width="288" height="544" loading="lazy" decoding="async" alt="${esc(card.name)} 전체 일러스트"><span class="deck-caption"><strong>${esc(card.name)}</strong><small>${esc(card.owner)} · ${esc(card.grade)} · ${esc(card.stat)} 훈련</small></span>`;
}

function potentials(ids, skills) {
  const items = Array.from(ids, (id, order) => {
    const skill = skills[id];
    const levels = skill.levels.map(l => `<div><dt>Lv.${l.level}</dt><dd>${esc(l.description)}</dd></div>`).join('');
    const amounts = skill.effectTags.map(tag => `<small class="deck-provider" data-effect="${esc(tag)}">${esc(effectAliases.get(tag) || tag)} ${esc(skill.cardAmounts[tag])}</small>`).join(' ');
    return `<li data-skill="${id}" data-order="${order}"><details><summary><span class="deck-skill-line"><b>${esc(skill.name)}</b> ${amounts}</span></summary><dl>${levels}</dl></details></li>`;
  }).join('');
  return `<div class="deck-potentials"><b>잠재력 후보</b>${items ? `<ul>${items}</ul>` : '<p>없음</p>'}</div>`;
}

// Match whole effect names or aliases in a free-text query. Prefer the longest
// name: "치명타 피해 저항" is not the outgoing "치명타 피해" effect.
function effectsInQuery(words, names, maxWords) {
  const tags = new Set();
  for (let i = 0; i < words.length; i++) {
    for (let end = Math.min(words.length, i + maxWords); end > i; end--) {
      const tag = names.get(words.slice(i, end).join(''));
      if (tag) { tags.add(tag); i = end - 1; break; }
    }
  }
  return [...tags];
}

function markProviders(scope, tags) {
  for (const list of scope.querySelectorAll('.deck-potentials ul')) {
    const rows = Array.from(list.children, row => {
      let matched = false;
      for (const amount of row.querySelectorAll('[data-effect]')) {
        const match = tags.includes(amount.dataset.effect);
        amount.toggleAttribute('data-match', match);
        matched ||= match;
      }
      return {row, rank: Number(row.dataset.order) + (matched ? 0 : list.childElementCount)};
    });
    // Move the existing disclosures: an open level description stays open.
    rows.sort((a,b) => a.rank - b.rank).forEach(({row}, i) => {
      if (row !== list.children[i]) list.insertBefore(row, list.children[i]);
    });
  }
}

export function setupDeck(root, data, state, onChange) {
  const cards = indexCards(data);
  const editor = document.createElement('div');
  editor.className = 'deck-editor';
  // Bind to this mount's children, not to the persistent page root.
  root.replaceChildren(editor);
  const offered = new Set();
  for (const {ids} of cards.values()) for (const id of ids) offered.add(id);
  const skillOptions = [...offered].sort((a,b) => data.skills[a].name.localeCompare(data.skills[b].name,'ko'))
    .map(id => `<option value="${id}">${esc(data.skills[id].name)}</option>`).join('');
  const available = new Set([...offered].flatMap(id => data.skills[id].effectTags));
  const queryNames = new Map([...available].map(tag => [fold(tag), tag]));
  for (const [tag, short] of effectAliases) if (available.has(tag)) queryNames.set(fold(short), tag);
  const maxEffectWords = Math.max(1, ...[...available].map(tag => tag.split(' ').length));
  const common = [...effectAliases.keys()].filter(tag => available.has(tag));
  const others = [...available].filter(tag => !effectAliases.has(tag)).sort((a,b) => a.localeCompare(b,'ko'));
  const effectOptions = [...common, ...others].map(tag =>
    `<label><input type="checkbox" value="${esc(tag)}">${esc(effectLabel(tag))}</label>`).join('');
  editor.innerHTML = `<section aria-label="편성 카드"><header class="deck-heading"><h2>편성 카드</h2><strong data-count></strong></header>
    <p class="deck-note">서로 다른 인물의 카드 다섯 장을 고르세요. 빈 칸은 차례로 채워지고, 칸 번호나 편성한 일러스트를 누르면 그 칸을 바꿀 수 있습니다.</p>
    <ol class="deck-rail" aria-label="편성 칸 선택"></ol><ul class="deck-held" aria-label="편성한 카드와 잠재력"></ul>
    <p class="deck-status" role="status" aria-atomic="true" tabindex="-1"></p></section>
    <section class="deck-library" aria-label="편성할 카드 찾기"><header class="deck-heading"><h2 class="deck-target" tabindex="-1"></h2><button type="button" data-cancel>교체 취소</button></header>
    <p class="deck-note">카드 그림을 누르면 편성됩니다. 잠재력 이름 옆에서 상승량을 비교하고, 이름을 눌러 레벨별 설명을 보세요.</p>
    <div class="deck-filters"><label>카드·인물·잠재력·효과 검색<input type="search" placeholder="예: 카넬리아, 치확, 치피" autocomplete="off"></label>
    <label>등급<select data-grade><option value="">모든 등급</option><option>SSR</option><option>SR</option><option>R</option></select></label>
    <label>훈련<select data-training><option value="">모든 훈련</option>${['힘','체력','인내','집중','보호'].map(s => `<option>${s}</option>`).join('')}</select></label>
    <label>잠재력 이름<select data-potential><option value="">모든 잠재력</option><option value="0">잠재력 없음</option>${skillOptions}</select></label></div>
    <details class="deck-effect-filter"><summary>잠재력 효과 <span data-effect-summary></span></summary>
    <fieldset><legend>고른 효과가 모두 후보에 있는 카드만 표시합니다. 카드 아래에는 해당 효과를 주는 잠재력이 먼저 나옵니다. 조건부 효과도 포함합니다.</legend>
    <div class="deck-effect-options">${effectOptions}</div></fieldset></details>
    <div class="deck-results"><p role="status" data-results></p><button type="button" data-reset-filters>필터 초기화</button></div>
    <ul class="deck-catalog" aria-label="검색된 카드와 잠재력"></ul></section>`;

  const find = selector => editor.querySelector(selector);
  const rail = find('.deck-rail'), held = find('.deck-held'), status = find('.deck-status');
  const target = find('.deck-target'), catalog = find('.deck-catalog');
  const search = find('input[type=search]'), grade = find('[data-grade]'), training = find('[data-training]'), potential = find('[data-potential]');
  const reset = find('[data-reset-filters]');
  const effectFilter = find('.deck-effect-filter'), effectSummary = find('[data-effect-summary]');
  let active = state.deck.indexOf(0);
  let providerTags = [];
  // Keep the gallery mounted: filtering or choosing a slot must not close effect previews.
  catalog.innerHTML = [...cards.values()].map(({card,effects}) =>
    `<li class="deck-card" tabindex="-1"><button type="button" class="deck-face" data-pick="${card.id}"><span class="deck-strip"></span>${illustration(card)}</button>${effects}</li>`).join('');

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
      const {card, effects} = cards.get(id);
      return `<li class="deck-card" data-active="${active === i}"><button type="button" class="deck-face" data-replace="${i}" aria-label="${i + 1}번 칸: ${esc(card.name)} (${esc(card.owner)}) 교체"><span class="deck-strip"><b>${i + 1}번 칸</b><span>교체</span></span>${illustration(card)}</button>${effects}<button type="button" class="deck-remove" data-remove="${i}" aria-label="${i + 1}번 칸의 ${esc(card.name)} 빼기">이 칸 비우기</button></li>`;
    }).join('');
    if (providerTags.length) markProviders(held, providerTags);
  }

  function occupiedElsewhere(card) {
    return state.deck.findIndex((id, i) => i !== active && id && cards.get(id).card.categoryId === card.categoryId);
  }

  function renderCatalog() {
    const full = active < 0;
    const current = cards.get(state.deck[active])?.card;
    target.textContent = full ? '카드 전체 목록 · 교체할 칸을 선택하세요' : current ? `${active + 1}번 칸 ‘${current.name}’ 교체` : `${active + 1}번 칸에 넣을 카드`;
    find('[data-cancel]').hidden = !current;
    for (const li of catalog.children) {
      const button = li.firstElementChild, {card} = cards.get(Number(button.dataset.pick));
      const other = occupiedElsewhere(card), same = card.id === current?.id;
      const action = same ? '현재 편성' : other !== -1 ? `${other + 1}번 칸에 같은 인물 편성됨` : full ? '교체할 칸 선택 필요' : `${active + 1}번 칸에 ${current ? '교체' : '편성'}`;
      button.disabled = full || same || other !== -1;
      button.firstElementChild.textContent = action;
      button.setAttribute('aria-label', `${card.name} (${card.owner}): ${action}`);
    }
  }

  function changeDeck(id, slot) {
    const before = cards.get(state.deck[slot])?.card, after = cards.get(id)?.card;
    state.deck[slot] = id;
    active = id ? state.deck.indexOf(0) : slot;
    const focus = id ? catalog.querySelector(`[data-pick="${id}"]`).parentElement : null;
    renderDeck(); renderCatalog();
    const change = after ? `${slot + 1}번 칸에 ‘${after.name}’ 편성.` : `${slot + 1}번 칸의 ‘${before.name}’ 해제.`;
    status.textContent = `${change} ${active < 0 ? '다섯 장을 모두 편성했습니다.' : `이제 ${active + 1}번 칸에 넣을 카드를 고르세요.`}`;
    (focus || rail.querySelector(`[data-slot="${slot}"]`)).focus({preventScroll:true});
    onChange();
  }

  function filter() {
    const words = search.value.trim().split(/\s+/).filter(Boolean).map(fold);
    const rarity = grade.value, stat = training.value, skill = potential.value === '' ? null : Number(potential.value);
    const selected = [...effectFilter.querySelectorAll('input:checked')].map(input => input.value);
    const explain = selected.length ? selected : effectsInQuery(words, queryNames, maxEffectWords);
    if (explain.length !== providerTags.length || explain.some((tag, i) => tag !== providerTags[i])) {
      providerTags = explain;
      markProviders(catalog, explain);
      markProviders(held, explain);
    }
    let count = 0;
    for (const li of catalog.children) {
      const {card, ids, tags, terms} = cards.get(Number(li.firstElementChild.dataset.pick));
      const visible = (!rarity || card.grade === rarity) && (!stat || card.stat === stat)
        && (skill === null || (skill === 0 ? !ids.size : ids.has(skill)))
        && selected.every(tag => tags.has(tag)) && words.every(w => terms.includes(w));
      li.hidden = !visible;
      if (visible) count++;
    }
    find('[data-results]').textContent = !count ? '조건에 맞는 카드가 없습니다. 검색어나 필터를 바꿔 보세요.'
      : count === cards.size ? `전체 ${count}장` : `전체 ${cards.size}장 중 ${count}장`;
    effectSummary.textContent = selected.length ? selected.map(tag => effectAliases.get(tag) || tag).join(' · ') : '전체 (치확·치피·속도 등)';
    reset.disabled = !search.value && !rarity && !stat && skill === null && !selected.length;
  }
  search.addEventListener('input', filter);
  for (const select of [grade,training,potential]) select.addEventListener('change',filter);
  effectFilter.addEventListener('change', filter);
  reset.addEventListener('click',() => {
    search.value = grade.value = training.value = potential.value = '';
    for (const input of effectFilter.querySelectorAll('input:checked')) input.checked = false;
    filter(); search.focus();
  });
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
    } else if ('cancel' in d) {
      const previous = active;
      active = state.deck.indexOf(0);
      renderDeck(); renderCatalog();
      rail.querySelector(`[data-slot="${previous}"]`).focus();
    }
  });
  renderDeck(); renderCatalog(); filter();
  if (active < 0) status.textContent = '다섯 장을 모두 편성했습니다. 교체하려면 칸 번호나 카드를 누르세요.';
}
