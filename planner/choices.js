import {esc, number} from './report.js';

const kindNames = {stat:'훈련',resource:'자원',condition:'상태',buff:'여정 효과',item:'아이템',potential:'잠재스킬',statPotential:'능력치 잠재력'};
const signed = n => (n > 0 ? '+' : '') + number(n);

function rewardText(r, data) {
  const name = `<span class="reward-kind">${esc(kindNames[r.kind] || r.kind)}</span> ${esc(r.name)}`;
  const amount = r.kind === 'potential'
    ? Number.isFinite(r.amount) ? ` <small>할인 단계 ${signed(r.amount)}</small>` : ''
    : Number.isFinite(r.amount) ? ` <b>${signed(r.amount)}</b>` : ' <small>수량 미표기</small>';
  const note = r.kind === 'potential' ? `Lv.1: ${data.skills[r.id].levels[0].description}` : data.sources.rewardNotes[r.kind]?.[r.name];
  return name + amount + (note ? `<small class="effect-note">${esc(note)}</small>` : '');
}

function rewardList(rewards, data) {
  // A pool is one reward group, not a promise that every listed member is granted.
  return `<ul class="effect-listing">${rewards.map(r => r.kind === 'pool'
    ? `<li>보상 후보 <small>(지급 방식 미확인)</small><ul>${r.candidates.map(c => `<li>${rewardText(c,data)}</li>`).join('')}</ul></li>`
    : `<li>${rewardText(r,data)}</li>`).join('')}</ul>`;
}

function poolInputs(row, state) {
  if (!row.current) return '';
  return row.current.pools.map(pool => {
    const group = `${row.key}:${row.current.token}:${pool.groupId}`;
    const options = pool.candidates.map(c => `<option value="${c.id}" ${state.pool.get(group) === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('');
    return `<div class="pool"><label>받은 잠재력<select data-pool="${esc(group)}" id="pool-${esc(group)}"><option value="0">아직 모름</option>${options}</select></label></div>`;
  }).join('');
}

function automatic(row, state, data) {
  const e = row.event, outcome = e.outcomes[0];
  const name = e.request ? `${e.turn}턴 ${e.request} 승리` : e.title;
  const note = [row.group === 'card' && row.origins.join(' / '), e.source, e.previous && `선행: ${e.previous.title}`].filter(Boolean).join(' · ');
  const optional = !row.defaultIncluded && row.fixed.length > 0;
  const tier = e.tiers?.find(t=>t.tier===state.hunts.get(e.id));
  const rank = e.tiers ? `<label>토벌 단계<select data-hunt="${e.id}" id="hunt-${e.id}"><option value="">미지정 · 공통 보상</option>${e.tiers.map(t=>`<option value="${t.tier}" ${t===tier ? 'selected' : ''}>${t.tier}단계</option>`).join('')}</select></label>` : '';
  return `<article class="auto-event" id="ev-${row.key}">${optional ? `<label><input type="checkbox" data-seen="${row.key}" id="seen-${row.key}" ${row.included ? 'checked' : ''}>${esc(name)} 발생</label>` : `<h3>${esc(name)}</h3>`}${note ? `<p class="event-origin">${esc(note)}</p>` : ''}${rank}${outcome.unresolved ? '<p>보상 미확인</p>' : rewardList(tier?.rewards || outcome.success,data)}</article>`;
}
function eventBlock(row, state, data) {
  const {event:e, key} = row;
  const context = [];
  const cards = row.group === 'card' ? state.deck.filter(id => data.cardEvents[id]?.some(cardEvent => cardEvent.id === e.id)) : [];
  if (cards.length) context.push(cards.map(id => `<a href="../arcana/${id}.html#event-${e.id}">${esc(data.cards.get(id).name)} 보상표</a>`).join(' / '));
  else if (row.group !== 'shared') context.push(esc(row.origins.join(' / ')));
  if (e.previous) context.push(`선행: ${esc(e.previous.title)}`);
  if (e.source && e.difficulties !== null) context.push(esc(e.source));
  if (e.difficulties === null) context.push('난이도 경로 미확인 · 해당 사건을 만났을 때만');
  if (e.requirements) context.push(...e.requirements.map(esc));
  const radios = row.routes.map(route => {
    const id = `${key}-${route.token}`;
    return `<div class="route"><input type="radio" name="route-${key}" id="${id}" aria-describedby="effects-${id}" data-event="${key}" value="${esc(route.token)}" ${row.current === route ? 'checked' : ''}><div class="route-body"><label for="${id}">${esc(route.label)}</label>${route.short ? `<small>요약 대사: ${esc(route.short)}</small>` : ''}<div id="effects-${id}">${route.conditions.length ? `<small>조건: ${esc(route.conditions.join(' · '))}</small>` : ''}${route.unknown ? '<small>보상 미확인 · 계산하지 않음</small>' : route.rewards.length ? rewardList(route.rewards,data) : '<small>기재된 보상 없음</small>'}</div></div></div>`;
  }).join('');
  return `<fieldset class="event" id="ev-${key}"><legend>${esc(e.title)}</legend>${context.length ? `<p class="event-origin">${context.join(' · ')}</p>` : ''}<div class="route-options">${radios}</div>${poolInputs(row,state)}${row.current ? `<button type="button" class="text-button" data-forget="${key}" id="forget-${key}">선택 해제</button>` : ''}</fieldset>`;
}
export function renderEvents(data, state, plan) {
  const unit = data.units.get(state.unit);
  const local = [], commonForks = [], fixed = [], optional = [];
  const scenario = data.sources.scenario?.[state.difficulty];
  let ending;
  for (const row of plan.events.values()) {
    if (scenario && row.event.exclusive === scenario.exclusive) { ending = row; continue; }
    if (row.routes.length) (row.group === 'shared' ? commonForks : local).push(row);
    else if (row.group !== 'card' && !row.defaultIncluded && row.fixed.length) optional.push(row);
    else fixed.push(row);
  }
  const block = row => eventBlock(row,state,data);
  const empty = local.length ? '' : '<p class="empty-state">이 다섯 장에는 따로 고를 카드 이벤트가 없습니다.</p>';
  const autoBlock = r=>automatic(r,state,data);
  const shared = commonForks.length || optional.length ? `<section class="common-forks"><h2>공통 여정 이벤트</h2><p class="intro-note">실제로 만난 사건만 고르세요.</p>${commonForks.map(block).join('')}${optional.map(autoBlock).join('')}</section>` : '';
  const auto = fixed.length ? `<details id="automatic-events" class="common-group"><summary>선택 없이 정해지는 이벤트 효과 ${fixed.length}개</summary>${fixed.map(autoBlock).join('')}</details>` : '';
  document.getElementById('route-list').innerHTML = `<section><h2>카드 이벤트</h2>${empty}${local.map(block).join('')}</section>${shared}${auto}`;
  const selected = scenario?.options.find(o => o.id === state.scenario);
  const alternate = ending ? `<optgroup label="재료 조합 밖의 결말"><option value="${ending.key}" ${ending.included ? 'selected' : ''}>${esc(ending.fixed.map(id => data.skills[id].name).join(' · '))}</option></optgroup>` : '';
  const scenarioRewards = selected ? [{kind:'potential',id:selected.id,name:data.skills[selected.id].name},...scenario.otherRewards] : ending?.included ? ending.event.outcomes[0].success : [];
  document.getElementById('scenario-pick').innerHTML = unit && scenario ? `<section class="scenario" id="scenario-group"><h2>${esc(scenario.title)}</h2><div${ending ? ` id="ev-${ending.key}"` : ''}><label>이 사건에서 받은 잠재스킬<select id="scenario"><option value="0">반영하지 않음</option><optgroup label="재료 조합 · 여정 잠재력 1개">${scenario.options.map(o => `<option value="${o.id}" ${o.id === state.scenario ? 'selected' : ''}>${esc(data.skills[o.id].name)}</option>`).join('')}</optgroup>${alternate}</select></label>${selected ? `<p>필요 재료: ${esc(selected.materials.join(' + '))}</p>` : ending?.included ? '<p>재료 조합과 다른 결말입니다. 발생 조건은 확인되지 않았습니다.</p>' : ''}${scenarioRewards.length ? rewardList(scenarioRewards,data) : ''}</div></section>` : '';
}
