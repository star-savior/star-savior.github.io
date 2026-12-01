import {canLearn} from './model.js';
import {esc, number} from './report.js';

function poolInputs(row, state) {
  if (!row.current) return '';
  return row.current.pools.map(pool => {
    const group = `${row.key}:${row.current.token}:${pool.groupId}`;
    const options = pool.candidates.map(c => `<option value="${c.id}" ${state.pool.get(group) === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('');
    return `<div class="pool"><label>받은 잠재력<select data-pool="${esc(group)}" id="pool-${esc(group)}"><option value="0">아직 모름</option>${options}</select></label></div>`;
  }).join('');
}

function fixedCheck(row, data, mixed = false) {
  const e = row.event;
  const title = mixed ? '어느 쪽이든' : e.request ? `${e.turn}턴 ${e.request} 승리` : e.title;
  const note = !mixed && row.group !== 'shared' ? row.origins.join(' / ') : !row.defaultIncluded ? e.source : '';
  const names = row.fixed.map(id => data.skills[id].name).join(' · ');
  return `<label class="fixed-check"${mixed ? '' : ` id="ev-${row.key}"`}><input id="fixed-${row.key}" type="checkbox" data-fixed="${row.key}" ${row.included ? 'checked' : ''}><span><b>${esc(title)}</b> <span class="fixed-name">${esc(names)}</span>${note ? `<small>${esc(note)}</small>` : ''}</span></label>`;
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
    const preview = route.ids.map(id => {
      const skill = data.skills[id], level = skill.levels[0];
      const numeric = level.modifiers.map(m => `${data.stats[m.stat].name} ${m.value > 0 ? '+' : ''}${number(m.value)}${data.stats[m.stat].unit}`).join(' · ');
      return `<span class="offer-name">${esc(skill.name)}${numeric ? ` <small>Lv.1 학습 시 ${esc(numeric)}</small>` : ''}</span>`;
    }).join('');
    const pool = route.pools.map(p => `<small>보상 후보: ${esc(p.candidates.map(c => c.name).join(' / '))}</small>`).join('');
    const none = route.unknown ? '보상 미확인 · 미반영' : row.fixed.length ? '추가 잠재력 없음' : '잠재력 없음';
    return `<label class="route"><input type="radio" name="route-${key}" id="${key}-${route.token}" data-event="${key}" value="${esc(route.token)}" ${row.current === route ? 'checked' : ''}><span><strong>${esc(route.label)}</strong>${route.short ? `<small>요약 대사: ${esc(route.short)}</small>` : ''}${preview}${pool}${!preview && !pool ? `<small>${none}</small>` : ''}${route.conditions.length ? `<small>${esc(route.conditions.join(' · '))}</small>` : ''}</span></label>`;
  }).join('');
  return `<fieldset class="event" id="ev-${key}"><legend>${esc(e.title)}</legend>${context.length ? `<p class="event-origin">${context.join(' · ')}</p>` : ''}${row.fixed.length ? fixedCheck(row,data,true) : ''}<div class="route-options">${radios}</div>${poolInputs(row,state)}${row.current ? `<button type="button" class="text-button" data-forget="${key}" id="forget-${key}">선택 해제</button>` : ''}</fieldset>`;
}
function sourceText(source) { return `${source.name} · ${source.hint}`; }
function skillBlock(c, unit, state, data) {
  const s = c.skill, level = state.learned.get(c.id) || 0;
  const eligible = canLearn(s,unit), ready = eligible && c.available;
  const audience = s.categoryId == null ? s.role : (data.familyNames.get(s.categoryId) + ' 전용');
  const reason = !unit ? '구원자 선택 필요' : !eligible ? `학습 불가 · ${audience}` : !c.available ? '출처 조건 미선택' : '조건 충족 시 학습 가능';
  const ranked = [...c.sources].sort((a,b) => Number(b.ready) - Number(a.ready));
  const links = ranked.map(r => r.eventKey && document.getElementById('ev-' + r.eventKey)
    ? `<a href="#ev-${esc(r.eventKey)}">${esc(sourceText(r))}</a>` : esc(sourceText(r)));
  const more = links.length > 1 ? `<details class="more-sources" id="more-${c.id}"><summary>다른 출처 ${links.length - 1}곳</summary><ul>${links.slice(1).map(t => `<li>${t}</li>`).join('')}</ul></details>` : '';
  let cost = 0;
  const options = s.levels.map(r => { cost += r.points; return `<option value="${r.level}" ${level === r.level ? 'selected' : ''}>Lv.${r.level} · ${number(cost)} PP</option>`; }).join('');
  const row = s.levels.find(r => r.level === level) || s.levels[0];
  return `<article class="skill-pick${level ? ' learned' : ''}" data-skill="${c.id}"><div class="skill-control"><div><small>${esc(reason)}</small><h3>${esc(s.name)}</h3></div><label>학습 단계<select id="learn-${c.id}" data-learn="${c.id}" aria-label="${esc(s.name)} 학습 단계" ${ready ? '' : 'disabled'}><option value="0">미학습</option>${options}</select></label></div><p class="skill-desc">${esc(row.description)}</p><p class="skill-source">${links[0]}</p>${more}</article>`;
}
export function renderChoices(data, state, plan) {
  const unit = data.units.get(state.unit);
  const local = [], commonForks = [], fixed = [], optional = [];
  const scenario = data.sources.scenario?.[state.difficulty];
  let ending;
  for (const row of plan.events.values()) {
    if (scenario && row.event.exclusive === scenario.exclusive) { ending = row; continue; }
    if (row.routes.length) (row.group === 'shared' ? commonForks : local).push(row);
    else if (row.fixed.length) (row.defaultIncluded ? fixed : optional).push(row);
  }
  const block = row => eventBlock(row,state,data);
  const empty = plan.events.size ? '' : `<p class="empty-state">${state.deck.some(Boolean) ? '이 카드에는 잠재력 보상이 없습니다. 구원자를 고르면 공통 이벤트도 볼 수 있습니다.' : '구원자나 아르카나를 고르면 편성에 맞는 잠재력이 표시됩니다.'}</p>`;
  fixed.sort((a,b) => (a.event.turn || 0) - (b.event.turn || 0));
  const checked = fixed.filter(r => r.included).length;
  const checks = fixed.length ? `<details class="fixed-group" id="fixed-events"><summary>고정 보상 <span>${checked}/${fixed.length} 체크</span></summary><p>카드 이벤트 완료·토벌 승리 기준입니다. 건너뛸 보상은 체크를 풀어 주세요.</p>${fixed.map(r => fixedCheck(r,data)).join('')}</details>` : '';
  const shared = commonForks.length || optional.length ? `<details class="common-group" id="shared-events"><summary>공통 이벤트 · 갈림길 ${commonForks.length}개</summary><p>카드 편성과 무관한 여정 이벤트입니다. 만났을 때의 결과만 고르세요.</p>${commonForks.map(block).join('')}${optional.map(r => fixedCheck(r,data)).join('')}</details>` : '';
  document.getElementById('route-list').innerHTML = empty + local.map(block).join('') + shared + checks;
  const selected = scenario?.options.find(o => o.id === state.scenario);
  const alternate = ending ? `<optgroup label="재료 조합 밖의 결말"><option value="${ending.key}" ${ending.included ? 'selected' : ''}>${esc(ending.fixed.map(id => data.skills[id].name).join(' · '))}</option></optgroup>` : '';
  document.getElementById('scenario-pick').innerHTML = unit && scenario ? `<details class="scenario" id="scenario-group" ${selected || ending?.included ? 'open' : ''}><summary>어려움 · ${esc(scenario.title)}</summary><div${ending ? ` id="ev-${ending.key}"` : ''}><label>이 사건에서 받은 잠재력<select id="scenario"><option value="0">반영하지 않음</option><optgroup label="재료 조합 · 여정 잠재력 1개">${scenario.options.map(o => `<option value="${o.id}" ${o.id === state.scenario ? 'selected' : ''}>${esc(data.skills[o.id].name)}</option>`).join('')}</optgroup>${alternate}</select></label>${selected ? `<p>필요 재료: ${esc(selected.materials.join(' + '))}</p>` : ending?.included ? '<p>재료 조합과 다른 결말입니다. 발생 조건은 확인되지 않았습니다.</p>' : ''}</div></details>` : '';
  const visible = [], common = [];
  const ranked = [...plan.candidates.values()].sort((a,b) => a.skill.name.localeCompare(b.skill.name,'ko') || a.id-b.id);
  for (const c of ranked) {
    (c.group === 'shared' && !c.available ? common : visible).push(skillBlock(c,unit,state,data));
  }
  document.getElementById('skill-list').innerHTML = (visible.join('') || '<p class="empty-state">구원자나 카드를 고르면 편성에서 얻을 수 있는 잠재력이 표시됩니다.</p>') + (common.length ? `<details class="common-group" id="shared-skills"><summary>다른 공통 이벤트 잠재력 ${common.length}개</summary>${common.join('')}</details>` : '');
}
