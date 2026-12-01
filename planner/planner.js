import {derive} from './model.js';
import {renderChoices} from './choices.js';
import {esc, renderReport, setupAxes} from './report.js';

const $ = id => document.getElementById(id);
const indexed = rows => new Map(rows.map(row => [row.id,row]));
const fold = text => String(text).normalize('NFC').toLocaleLowerCase('ko').replace(/\s+/g,'');
const statAliases = {NST_RATE_CRITICAL:'치확', NST_RATE_CRITICAL_DAMAGE:'치피 치명', NST_NV_RATE_ATK:'공증', NST_RATE_EFFECT_HIT:'효적 적중'};
async function load(path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`${response.status} ${path}`);
  return response.json();
}
function readState(data) {
  const p = new URL(location.href).searchParams;
  const split = k => (p.get(k) || '').split(',').filter(Boolean);
  const pairs = k => split(k).map(s => s.split('~')).filter(a => a.length === 2);
  const used = new Set(), ids = (p.get('cards') || '').split(',');
  const deck = Array.from({length:5},(_,i) => {
    const card = data.cards.get(Number(ids[i]));
    if (!card || used.has(card.categoryId)) return 0;
    used.add(card.categoryId); return card.id;
  });
  const unit = data.units.get(Number(p.get('unit')))?.id || 0;
  const raw = (p.get('axes') || '').split(',');
  const grade = Number(p.get('res')), max = Math.max(0,...(data.sources.heroes[unit]?.resonance || []).map(r => r.grade));
  return {unit, deck, grade:Number.isInteger(grade) && grade >= 0 && grade <= max ? grade : 0,
    difficulty:data.grad.difficulties.find(d => d.id === Number(p.get('difficulty')))?.id || 3,
    paths:new Map(pairs('events')), pool:new Map(pairs('pool').map(([key,id]) => [key,+id])), learned:new Map(pairs('learn').map(([id,l]) => [+id,+l])),
    scenario:Number(p.get('scenario')) || 0, axes:data.grad.attributes.map((a,i) => /^\d+$/.test(raw[i] || '') ? raw[i] : '')};
}
function saveState(s) {
  const url = new URL(location.href), p = url.searchParams;
  const set = (k,v) => { if (v) p.set(k,v); else p.delete(k); };
  const csv = v => v.join(',').replace(/,+$/,'');
  set('unit',s.unit); set('cards',csv(s.deck.map(i => i || ''))); set('res',s.grade);
  set('difficulty',s.difficulty === 3 ? 0 : s.difficulty); set('axes',csv(s.axes));
  set('events',[...s.paths].map(([id,v]) => `${id}~${v}`).join(',')); set('pool',[...s.pool].map(([key,id]) => `${key}~${id}`).join(','));
  set('learn',[...s.learned].map(([id,l]) => `${id}~${l}`).join(',')); set('scenario',s.scenario);
  if (url.href !== location.href) history.replaceState(null,'',url);
}
function art(isUnit, id) { return isUnit ? `../characters/art/portraits/${id}.webp` : `../arcana/art/thumbs/${id}.webp`; }
function slotFace(button,row,isUnit,index) {
  const label = isUnit ? '구원자' : `아르카나 ${index+1}`;
  const title = row ? (isUnit ? row.displayName : row.name) : (isUnit ? '구원자 선택' : '카드 선택');
  const sub = row ? (isUnit ? `${row.element} · ${row.role}` : `${row.grade} · ${row.owner} · ${row.stat}`) : '';
  button.classList.toggle('filled',Boolean(row));
  button.setAttribute('aria-label',`${label}: ${row ? title + ' 교체' : '선택'}`);
  button.innerHTML = `<span class="slot-label">${label}</span><span class="slot-art">${row ? `<img src="${art(isUnit,row.id)}" alt="" width="${isUnit ? 112 : 240}" height="${isUnit ? 112 : 132}">` : '<span aria-hidden="true">＋</span>'}</span><strong>${esc(title)}</strong>${sub ? `<small>${esc(sub)}</small>` : ''}`;
}
function describeCard(card, data) {
  const ids = new Set();
  for (const e of data.cardEvents[card.id]) for (const r of e.outcomes) for (const item of [...r.success,...(r.failure || [])]) if (item.kind === 'potential') ids.add(item.id);
  const skills = [...ids].map(id => data.skills[id]);
  const extra = skills.flatMap(s => [s.name,s.levels[0].description,...s.levels[0].modifiers.map(m => statAliases[m.stat] || '')]);
  return {terms:fold([card.name,card.owner,card.stat,card.grade,card.id,...extra].join(' ')),
    sub:`${card.grade} · ${card.owner} · ${card.stat} 훈련`, note:skills.map(s => s.name).join(' / ')};
}

async function start() {
  const roster = JSON.parse($('roster-data').textContent);
  const [eventDb,sources,effects,grad] = await Promise.all(['../arcana/events.json','sources.json','skills.json','graduation.json'].map(load));
  if (![eventDb,sources,effects,grad].every(db => db.build === roster.build)) throw new Error('세팅 자료의 빌드가 일치하지 않습니다.');
  const data = {units:indexed(roster.units),cards:indexed(roster.cards),familyNames:new Map(roster.units.map(u => [u.categoryId,u.name])),cardEvents:eventDb.cards,sources,skills:effects.skills,stats:effects.stats,grad};
  const state = readState(data), decks = new Map(roster.cards.map(c => [c.id,describeCard(c,data)]));
  let plan, editing;
  const dialog = $('picker');
  function paintBoard() {
    const unit = data.units.get(state.unit);
    slotFace($('hero-slot'),unit,true,0);
    state.deck.forEach((id,i) => slotFace($('slot-'+i),data.cards.get(id),false,i));
    const ranks = data.sources.heroes[state.unit]?.resonance || [];
    const max = Math.max(0,...ranks.map(r => r.grade));
    $('resonance').innerHTML = '<option value="0">미반영</option>' + Array.from({length:max},(_,i) => `<option value="${i+1}">${i+1}단계</option>`).join('');
    $('resonance').value = state.grade;
    $('resonance').disabled = !max;
    $('deck-count').textContent = `아르카나 ${state.deck.filter(Boolean).length} / 5`;
    $('example-plan').hidden = Boolean(unit || state.deck.some(Boolean));
  }
  function update(repaint = false) {
    const focus = document.activeElement?.id;
    const opened = [...document.querySelectorAll('#planning details[open][id]')].map(n => n.id);
    plan = derive(data,state);
    if (repaint) paintBoard();
    renderChoices(data,state,plan);
    renderReport(data,state,plan);
    for (const id of opened) if ($(id)) $(id).open = true;
    if (focus && document.activeElement === document.body) $(focus)?.focus({preventScroll:true});
    saveState(state);
  }
  function filterPicker() {
    const words = $('pick-search').value.trim().split(/\s+/).map(fold);
    let count = 0;
    for (const li of $('pick-list').children) { li.hidden = !words.every(w => li.dataset.terms.includes(w)); if (!li.hidden) count++; }
    $('pick-count').textContent = !count ? '일치하는 항목이 없습니다. 다른 이름으로 찾아보세요.' : editing === 'hero' ? `구원자 ${count}종` : `${count}종 · 같은 인물의 카드는 한 칸만 편성할 수 있습니다.`;
  }
  function openPicker(target) {
    editing = target.dataset.slot;
    const isUnit = editing === 'hero', index = isUnit ? -1 : Number(editing);
    const blocked = new Set(state.deck.filter((id,i) => i !== index && id).map(id => data.cards.get(id).categoryId));
    const current = isUnit ? state.unit : state.deck[index];
    $('pick-title').textContent = isUnit ? '구원자 선택' : `아르카나 ${index+1} 선택`;
    document.querySelector('.pick-search').textContent = isUnit ? '이름·칭호·직업으로 찾기' : '카드·인물·잠재력으로 찾기';
    $('pick-search').placeholder = isUnit ? '예: 루나, 캐스터' : '예: 카넬리아, 치확';
    $('pick-search').value = ''; $('pick-clear').disabled = !current;
    $('pick-list').innerHTML = (isUnit ? roster.units : roster.cards).map(row => {
      const card = !isUnit && decks.get(row.id), disabled = !isUnit && blocked.has(row.categoryId);
      const title = isUnit ? row.displayName : row.name;
      const sub = isUnit ? `${row.title} · ${row.element} · ${row.role}` : card.sub;
      const note = disabled ? '같은 인물의 카드가 이미 편성됨' : row.id === current ? '현재 편성' : card?.note || '';
      const terms = isUnit ? fold([title,row.name,row.alias || '',sub,row.id].join(' ')) : card.terms;
      return `<li data-terms="${esc(terms)}"><button type="button" data-pick="${row.id}" ${disabled ? 'disabled' : ''}><img src="${art(isUnit,row.id)}" alt="" width="${isUnit ? 54 : 80}" height="${isUnit ? 54 : 44}" loading="lazy"><span><b>${esc(title)}</b><small>${esc(sub)}</small>${note ? `<small>${esc(note)}</small>` : ''}</span></button></li>`;
    }).join('');
    filterPicker(); dialog.showModal(); $('pick-search').focus();
  }
  function choose(id) {
    if (editing === 'hero') {
      if (id !== state.unit) { state.unit = id; state.grade = 0; }
    } else state.deck[Number(editing)] = id;
    dialog.close(); update(true);
  }
  $('difficulty').innerHTML = grad.difficulties.map(d => `<option value="${d.id}">${esc(d.name)}</option>`).join('');
  $('difficulty').value = state.difficulty;
  setupAxes(data,state); update(true);
  $('formation').addEventListener('click',e => {
    const target = e.target.closest('button[data-slot]');
    if (target) openPicker(target);
  });
  $('pick-list').addEventListener('click',e => { const b = e.target.closest('button[data-pick]'); if (b && !b.disabled) choose(+b.dataset.pick); });
  $('pick-search').addEventListener('input',filterPicker);
  $('pick-close').addEventListener('click',() => dialog.close());
  // Chromium's search field otherwise consumes the first Escape to clear the query.
  dialog.addEventListener('keydown',e => {
    if (e.key === 'Escape' && !e.isComposing) { e.preventDefault(); dialog.close(); }
  });
  $('pick-clear').addEventListener('click',() => choose(0));
  $('difficulty').addEventListener('change',e => {state.difficulty = +e.target.value; update();});
  $('resonance').addEventListener('change',e => {state.grade = +e.target.value; update();});
  $('example-plan').addEventListener('click',() => {
    state.unit = 1003; state.deck[0] = 7100501; state.paths.set('c710050101','1s'); state.paths.set('c710050102','1s'); state.learned.set(21005,1);
    update(true); $('c710050102-1s')?.focus();
  });
  $('planning').addEventListener('change',e => {
    const input = e.target, d = input.dataset;
    if (d.fixed) {
      const row = plan.events.get(d.fixed);
      if (input.checked === row.defaultIncluded) state.paths.delete(row.key);
      else state.paths.set(row.key,input.checked ? 'on' : 'off');
    } else if (d.event) {
      const ex = plan.events.get(d.event).event.exclusive;
      if (ex) for (const row of plan.events.values()) if (row.event.exclusive === ex) state.paths.delete(row.key);
      state.paths.set(d.event,input.value);
    } else if (d.pool) { if (+input.value) state.pool.set(d.pool,+input.value); else state.pool.delete(d.pool); }
    else if (d.learn) { if (+input.value) state.learned.set(+d.learn,+input.value); else state.learned.delete(+d.learn); }
    else if (input.id === 'scenario') {
      state.scenario = Number(input.value) || 0;
      const ex = data.sources.scenario[state.difficulty].exclusive;
      for (const row of plan.events.values()) if (row.event.exclusive === ex) {
        if (input.value === row.key) state.paths.set(row.key,'on');
        else state.paths.delete(row.key);
      }
    } else return;
    update();
  });
  $('planning').addEventListener('click',e => {
    const clear = e.target.closest('[data-forget]');
    if (clear) { const key = clear.dataset.forget; state.paths.delete(key); update(); document.getElementById(`ev-${key}`)?.querySelector('input[type=radio]')?.focus({preventScroll:true}); }
    const a = e.target.closest('a[href^="#ev-"]');
    if (a) { let n = $(a.hash.slice(1)); while (n) { if (n.tagName === 'DETAILS') n.open = true; n = n.parentElement; } }
  });
  $('axis-fields').addEventListener('input',e => { if (e.target.dataset.axis == null) return; state.axes[+e.target.dataset.axis] = e.target.value; renderReport(data,state,plan); saveState(state); });
  $('boot').hidden = true; $('formation').hidden = false; $('planning').hidden = false;
}
start().catch(error => {
  console.error(error);
  $('boot').textContent = '세팅 자료를 불러오지 못했습니다. 페이지를 새로 고쳐 주세요. 구원자·아르카나 도감은 위 메뉴에서 볼 수 있습니다.';
});
