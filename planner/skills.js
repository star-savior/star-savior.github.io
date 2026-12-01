import {canLearn} from './model.js';
import {discountRates, pricingNote} from './pp.js';
import {esc, number} from './report.js';

function sources(c) {
  const ranked = [...c.sources].sort((a,b) => Number(b.ready)-Number(a.ready));
  const labels = ranked.map(s => {
    const text = esc(`${s.name} · ${s.hint}`);
    return s.eventKey ? `<a data-go="events" data-anchor="ev-${esc(s.eventKey)}" href="events.html">${text}</a>` : text;
  });
  return `<p class="skill-source">${labels[0]}</p>` + (labels.length > 1 ? `<details class="more-sources" id="more-${c.id}"><summary>다른 출처 ${labels.length-1}곳</summary><ul>${labels.slice(1).map(l=>`<li>${l}</li>`).join('')}</ul></details>` : '');
}

function skill(c, data, state, price) {
  const s = c.skill, eligible = canLearn(s,data.units.get(state.unit)), ready = c.available && eligible;
  const reason = !eligible ? `학습 불가 · ${s.categoryId == null ? s.role : data.familyNames.get(s.categoryId)} 전용` : !c.available ? '출처 미선택' : c.required ? '확정 · 자동 반영' : '선택 보상';
  const row = s.levels.find(r=>r.level===c.level) || s.levels[0];
  let controls = '';
  if (ready) {
    const quote = price.byId.get(c.id);
    const select = c.required ? '' : `<label class="learn-toggle"><input type="checkbox" data-enable="${c.id}" id="enable-${c.id}" ${c.level ? 'checked' : ''}>배우기</label>`;
    let learning = '';
    if (c.level) {
      const levels = s.levels.length === 1 ? `<span>Lv.${row.level}</span>` : `<label>레벨<select id="learn-${c.id}" data-level="${c.id}" aria-label="${esc(s.name)} 레벨">${s.levels.map(r=>`<option value="${r.level}" ${r.level===c.level ? 'selected' : ''}>Lv.${r.level} · ${number(quote.levels.get(r.level).total)} PP</option>`).join('')}</select></label>`;
      const observed = state.discounts.get(c.id);
      const rates = discountRates.map(r=>`<option value="${r}" ${r===observed ? 'selected' : ''}>${r}%</option>`).join('');
      learning = `${levels}<label>할인율<select data-discount="${c.id}" id="discount-${c.id}" aria-label="${esc(s.name)} PP 할인율"><option value="auto" ${observed==null ? 'selected' : ''}>자동 (${quote.automaticRate}%)</option>${rates}</select></label><strong class="skill-cost">${number(quote.total)} PP</strong>`;
    }
    controls = `<div class="skill-controls">${select}${learning}</div>`;
    if (c.level && quote.reason) controls += `<p class="discount-note">${esc(quote.reason)}${quote.uncertain ? ' · 실제 할인율을 알면 바꿔 주세요.' : ''}</p>`;
  }
  return `<article class="skill-pick${c.level ? ' learned' : ''}" data-skill="${c.id}"><small>${esc(reason)}</small><h3>${esc(s.name)}</h3>${controls}<p class="skill-desc">${esc(row.description)}</p>${sources(c)}</article>`;
}

export function renderSkills(data,state,plan,price) {
  const required=[], optional=[], locked=[];
  for (const c of [...plan.candidates.values()].sort((a,b)=>a.skill.name.localeCompare(b.skill.name,'ko') || a.id-b.id)) {
    (!c.available || !canLearn(c.skill,data.units.get(state.unit)) ? locked : c.required ? required : optional).push(skill(c,data,state,price));
  }
  const sections = [[optional,'선택 보상에서 배울 스킬'],[required,'확정 잠재스킬']].filter(([v])=>v.length).map(([v,title])=>`<section class="skill-section"><h3>${title}</h3>${v.join('')}</section>`);
  document.getElementById('skill-list').innerHTML = `<p class="guide-note">${esc(pricingNote)}</p>` + (sections.join('') || '<p>지금 배울 수 있는 스킬이 없습니다.</p>') + (locked.length ? `<details class="common-group" id="unavailable"><summary>조건을 충족하지 않은 잠재스킬 ${locked.length}개</summary>${locked.join('')}</details>` : '');
}
