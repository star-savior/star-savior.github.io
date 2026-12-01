import {canLearn, derive} from './model.js';
import {passiveOptions} from './base-stats.js';
import {navigation} from './navigation.js';

const $ = id => document.getElementById(id);
const indexed = rows => new Map(rows.map(row => [row.id,row]));
async function load(path) {
  const response = await fetch(import.meta.resolve(path.startsWith('.') ? path : './'+path));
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
  const passive = unit && passiveOptions(data.baseline,unit);
  const blossom = Boolean(passive?.canBlossom && p.get('bloom') === '1');
  const levels = unit && passiveOptions(data.baseline,unit,blossom);
  const choice = Number(p.get('passive'));
  return {unit, deck, grade:Number.isInteger(grade) && grade >= 0 && grade <= max ? grade : 0,
    difficulty:data.grad.difficulties.find(d => d.id === Number(p.get('difficulty')))?.id || 3,
    passiveLevel:levels?.levels?.includes(choice) && choice !== levels.defaultLevel ? choice : undefined, blossom,
    paths:new Map(pairs('events')), pool:new Map(pairs('pool').map(([key,id]) => [key,+id])), learned:new Map(pairs('learn').map(([id,l]) => [+id,+l])),
    discounts:new Map(pairs('discounts').filter(([id,r]) => /^\d+$/.test(id) && /^\d+$/.test(r)).map(([id,r])=>[+id,+r])),
    hunts:new Map(pairs('hunts').map(([id,tier])=>[+id,+tier])),
    scenario:Number(p.get('scenario')) || 0, axes:data.grad.attributes.map((a,i) => /^\d+$/.test(raw[i] || '') ? raw[i] : '')};
}
function address(s) {
  const url = new URL(location.href), p = url.searchParams;
  const set = (k,v) => { if (v) p.set(k,v); else p.delete(k); };
  const csv = v => v.join(',').replace(/,+$/,'');
  set('unit',s.unit); set('cards',csv(s.deck.map(i => i || ''))); set('res',s.grade);
  set('difficulty',s.difficulty === 3 ? 0 : s.difficulty); set('axes',csv(s.axes));
  set('events',[...s.paths].map(([id,v]) => `${id}~${v}`).join(',')); set('pool',[...s.pool].map(([key,id]) => `${key}~${id}`).join(','));
  set('learn',[...s.learned].map(([id,l]) => `${id}~${l}`).join(',')); set('scenario',s.scenario);
  set('passive',s.passiveLevel); set('bloom',s.blossom ? '1' : '');
  set('discounts',[...s.discounts].map(([id,r])=>`${id}~${r}`).join(','));
  set('hunts',[...s.hunts].map(([id,tier])=>`${id}~${tier}`).join(','));
  return url;
}

async function start() {
  const root = $('workspace'), step = root.dataset.step, nav = navigation();
  const [roster,sources,grad,baseline] = await Promise.all(['roster.json','sources.json','graduation.json','baseline.json'].map(load));
  const data = {units:indexed(roster.units),cards:indexed(roster.cards),familyNames:new Map(roster.units.map(u=>[u.categoryId,u.name])),sources,grad,baseline};
  if (![sources,grad,baseline].every(db=>db.build===roster.build)) throw new Error('세팅 자료 빌드 불일치');
  const state = readState(data);
  if (step !== 'hero' && !state.unit) { nav.redirect('hero'); return; }
  if ((step === 'events' || step === 'skills') && !state.deck.every(Boolean)) { nav.redirect('deck'); return; }
  if (step !== 'hero') {
    const [events,effects] = await Promise.all(['../arcana/events.json','skills.json'].map(load));
    if (events.build!==roster.build || effects.build!==roster.build) throw new Error('이벤트 및 스킬 자료 빌드 불일치');
    Object.assign(data,{cardEvents:events.cards,skills:effects.skills,stats:effects.stats});
  }
  let plan, price, paint = ()=>{};
  function update() {
    const focus=document.activeElement?.id, opened=[...root.querySelectorAll('details[open][id]')].map(n=>n.id);
    if (data.cardEvents) {
      plan=derive(data,state);
      for (const [id,tier] of state.hunts) if (!plan.events.get(`g${id}`)?.event.tiers?.some(t=>t.tier===tier)) state.hunts.delete(id);
      for (const id of state.discounts.keys()) {
        const c=plan.candidates.get(id);
        if (!c?.available || !canLearn(c.skill,data.units.get(state.unit))) state.discounts.delete(id);
      }
    }
    paint();
    const count=state.deck.filter(Boolean).length, unit=data.units.get(state.unit);
    $('lineup-note').textContent=!unit ? '먼저 구원자를 고르세요.' : `${unit.displayName} · ${grad.difficulties.find(d=>d.id===state.difficulty).name} · 아르카나 ${count}/5${step==='deck' && count<5 ? ` · ${5-count}장 더 고르세요` : ''}`;
    nav.save(address(state),state);
    for(const id of opened) if($(id)) $(id).open=true;
    if (focus && document.activeElement===document.body) $(focus)?.focus({preventScroll:true});
  }
  if(step==='hero') {
    const {setupHero}=await import('./hero.js'); setupHero(data,state,update);
  } else if(step==='deck') {
    const {setupDeck}=await import('./deck.js'); setupDeck($('deck-editor'),data,state,update);
  } else if(step==='events') {
    const {renderEvents}=await import('./choices.js'); paint=()=>renderEvents(data,state,plan);
  } else {
    const [{renderSkills},{renderReport,setupAxes},{pricePlan,discountRates}]=await Promise.all([import('./skills.js'),import('./report.js'),import('./pp.js')]);
    for(const [id,rate] of state.discounts) if(!discountRates.includes(rate)) state.discounts.delete(id);
    setupAxes(data,state);
    paint=()=>{price=pricePlan(data,state,plan); renderSkills(data,state,plan,price); renderReport(data,state,plan,price);};
    $('axis-fields').addEventListener('input',e=>{
      if (e.target.dataset.axis==null) return;
      state.axes[+e.target.dataset.axis]=e.target.value; renderReport(data,state,plan,price); nav.save(address(state),state);
    });
  }
  root.addEventListener('change',e => {
    const input = e.target, d = input.dataset;
    if (d.seen) {
      if (input.checked) state.paths.set(d.seen,'on');
      else state.paths.delete(d.seen);
    } else if (d.event) {
      const ex = plan.events.get(d.event).event.exclusive;
      if (ex) for (const row of plan.events.values()) if (row.event.exclusive === ex) state.paths.delete(row.key);
      state.paths.set(d.event,input.value);
    } else if (d.pool) { if (+input.value) state.pool.set(d.pool,+input.value); else state.pool.delete(d.pool); }
    else if (d.level) state.learned.set(+d.level,+input.value);
    else if (d.hunt) {
      if (input.value) state.hunts.set(+d.hunt,+input.value);
      else state.hunts.delete(+d.hunt);
    }
    else if (d.enable) {
      if (input.checked) state.learned.delete(+d.enable);
      else state.learned.set(+d.enable,0);
    } else if (d.discount) {
      if (input.value==='auto') state.discounts.delete(+d.discount);
      else state.discounts.set(+d.discount,+input.value);
    }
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
  root.addEventListener('click',e=>{
    const clear=e.target.closest('[data-forget]');
    if (!clear) return;
    const key=clear.dataset.forget; state.paths.delete(key); update(); $('ev-'+key)?.querySelector('input[type=radio]')?.focus({preventScroll:true});
  });
  update(); $('boot').hidden=true; root.hidden=false;
  const dest=location.hash && $(location.hash.slice(1));
  if(dest) {for(let n=dest;n;n=n.parentElement) if(n.tagName==='DETAILS') n.open=true; dest.scrollIntoView();}
}
start().catch(error => {
  console.error(error);
  $('boot').textContent = '세팅 자료를 불러오지 못했습니다. 페이지를 새로 고쳐 주세요. 구원자·아르카나 도감은 위 메뉴에서 볼 수 있습니다.';
});
