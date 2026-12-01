import {canLearn} from './model.js';
import {esc, number} from './report.js';

function describeReward(r) {
  if (r.kind === 'pool') return `보상군 후보: ${r.candidates.map(c => c.name).join(' / ')} (지급 방식 미확인)`;
  if (r.kind === 'potential') return r.name;
  return `${r.name}${Number.isFinite(r.amount) ? ' ' + (r.amount > 0 ? '+' : '') + r.amount : ''}`;
}
function poolInputs(row, state) {
  if (!row.current) return '';
  return row.current.rewards.filter(r => r.kind === 'pool').map(r => {
    const group = `${row.key}:${row.current.token}:${r.groupId}`;
    const candidates = r.candidates.filter(c => c.kind === 'potential');
    if (!candidates.length) return '';
    const options = candidates.map(c => `<option value="${c.id}" ${state.pool.get(group) === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('');
    return `<div class="pool"><label>이 보상군에서 받은 잠재력<select data-pool="${esc(group)}" id="pool-${esc(group)}"><option value="0">반영하지 않음</option>${options}</select></label><p>동시 지급 여부가 확인되지 않아 한 후보씩 비교합니다.</p></div>`;
  }).join('');
}
function eventBlock(row, state, data) {
  const {event:e, key} = row;
  const context = [row.origins.join(' / ')];
  if (e.previous) context.push(`선행: ${e.previous.title}`);
  if (e.source) context.push(e.source);
  else if (e.turn) context.push(`${e.turn}턴`);
  if (e.difficulties === null) context.push('난이도 경로 미확인 · 해당 사건을 만났을 때만');
  if (e.exclusive) context.push('동일 일정의 다른 사건과 양립 불가');
  if (e.requirements) context.push(...e.requirements);
  const radios = row.routes.map(route => {
    const pots = route.rewards.filter(r => r.kind === 'potential');
    const rewards = route.rewards.filter(r => r.kind !== 'potential').map(describeReward);
    const conditions = route.conditions.join(' · ');
    const preview = pots.map(p => {
      const level = data.skills[p.id].levels[0];
      const numeric = level.modifiers.map(m => `${data.stats[m.stat].name} ${m.value > 0 ? '+' : ''}${number(m.value)}${data.stats[m.stat].unit}`).join(' · ');
      return `<span class="offer-name">${esc(p.name)}${numeric ? ` <small>Lv.1 학습 시 ${esc(numeric)}</small>` : ''}</span>`;
    }).join('');
    return `<label class="route"><input type="radio" name="route-${key}" id="${key}-${route.token}" data-event="${key}" value="${esc(route.token)}" ${row.current === route ? 'checked' : ''}><span><strong>${esc(route.label)}</strong>${route.short ? `<small>요약 대사: ${esc(route.short)}</small>` : ''}${preview}${rewards.length ? `<small>${esc(rewards.join(' · '))}</small>` : ''}${route.unknown ? '<small>보상 자료 미확인 · 수치에 반영하지 않음</small>' : !pots.length && !rewards.length ? '<small>기재된 잠재력 보상 없음</small>' : ''}${conditions ? `<small>조건: ${esc(conditions)}</small>` : ''}</span></label>`;
  }).join('');
  return `<fieldset class="event" id="ev-${key}"><legend>${esc(e.title)}</legend><p class="event-origin">${esc(context.join(' · '))}</p><div class="route-options">${radios}</div>${poolInputs(row,state)}${row.current ? `<button type="button" class="text-button" data-forget="${key}" id="forget-${key}">이 사건 선택 해제</button>` : ''}</fieldset>`;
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
  const local = [], other = [];
  for (const row of plan.events.values()) {
    if (!row.needsDecision) continue;
    (row.group === 'shared' ? other : local).push(eventBlock(row,state,data));
  }
  const noLocal = state.deck.some(Boolean) ? '이 편성에 보상이 갈리는 다른 잠재력 이벤트는 없습니다. 자동 이벤트 후보는 아래 학습 목록에 표시합니다.' : '아르카나를 선택하면 그 카드의 잠재력 분기가 여기에 나타납니다.';
  document.getElementById('route-list').innerHTML = (local.join('') || `<p class="empty-state">${noLocal}</p>`) + (other.length ? `<details class="common-group" id="shared-events"><summary>공통 여정 이벤트 ${other.length}개</summary><p>구원자·카드 전용이 아닙니다. 실제로 만났거나 비교할 사건만 선택하세요.</p>${other.join('')}</details>` : '');
  const scenario = data.sources.scenario?.[state.difficulty];
  const selected = scenario?.options.find(o => o.id === state.scenario);
  document.getElementById('scenario-pick').innerHTML = unit && scenario ? `<details class="scenario" id="scenario-group" ${selected ? 'open' : ''}><summary>어려움 전용 여정 잠재력 · 최대 1개</summary><p>${esc(scenario.title)}에서 필요한 재료를 모았을 때만 가능합니다. 후보 하나를 정하고 학습할 레벨을 선택하세요.</p><label>재료를 모은 잠재력<select id="scenario"><option value="0">선택하지 않음</option>${scenario.options.map(o => `<option value="${o.id}" ${o.id === state.scenario ? 'selected' : ''}>${esc(data.skills[o.id].name)}</option>`).join('')}</select></label>${selected ? `<p>필요 재료: ${esc(selected.materials.join(' + '))}</p>` : ''}</details>` : '';
  const visible = [], common = [];
  const ranked = [...plan.candidates.values()].sort((a,b) => a.skill.name.localeCompare(b.skill.name,'ko') || a.id-b.id);
  for (const c of ranked) {
    (c.group === 'shared' && !c.available ? common : visible).push(skillBlock(c,unit,state,data));
  }
  document.getElementById('skill-list').innerHTML = (visible.join('') || '<p class="empty-state">구원자나 카드를 고르면 편성에서 얻을 수 있는 잠재력이 표시됩니다.</p>') + (common.length ? `<details class="common-group" id="shared-skills"><summary>다른 공통 이벤트 잠재력 ${common.length}개</summary>${common.join('')}</details>` : '');
}
