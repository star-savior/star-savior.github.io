import {graduation, trainingGrade} from './graduation.js';

export function esc(value) {
  return String(value).replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));
}
const numbers = new Intl.NumberFormat('ko-KR', {maximumFractionDigits:4});
export const number = v => numbers.format(v);
function delta(v, unit) { return (v > 0 ? '+' : '') + number(v) + unit; }
const order = ['NST_RATE_CRITICAL','NST_RATE_CRITICAL_DAMAGE','NST_NV_RATE_ATK','NST_TURN_SPEED','NST_RATE_EFFECT_HIT','NST_RATE_HIT','NST_ATK','NST_HP','NST_DEF','NST_RATE_EFFECT_EVADE'];

export function setupAxes(data, state) {
  document.querySelector('#axis-fields').innerHTML = data.grad.attributes.map(({key,name}, i) => `<label>${esc(name)}<input type="number" id="axis-${key}" data-axis="${i}" inputmode="numeric" min="0" step="1" aria-describedby="training-hint" value="${esc(state.axes[i])}"><span class="grade" id="grade-${key}"></span></label>`).join('');
}

export function renderReport(data, state, plan) {
  const {max} = data.grad.difficulties.find(d => d.id === state.difficulty);
  const values = {};
  const bad = [], missing = [];
  for (const {key,name} of data.grad.attributes) {
    const input = document.getElementById(`axis-${key}`);
    input.max = max;
    const value = input.valueAsNumber;
    const invalid = input.validity.badInput || (input.value !== '' && (!Number.isInteger(value) || value < 0 || value > max));
    if (invalid) bad.push(name);
    else if (input.value === '') missing.push(name);
    else values[key] = value;
    if (invalid) input.setAttribute('aria-invalid','true');
    else input.removeAttribute('aria-invalid');
    document.getElementById(`grade-${key}`).textContent = values[key] != null ? trainingGrade(data.grad,value) || '' : '';
  }
  document.getElementById('training-hint').textContent = bad.length ? `${bad.join('·')}: 0부터 ${number(max)}까지의 정수를 입력하세요.` : `능력치별 상한 ${number(max)}${missing.length ? ` · 미입력: ${missing.join('·')}` : ' · 다섯 값 입력 완료'}`;
  // Each native conversion has exactly one input and one destination. Expose a
  // known column as soon as its own value is entered, never present a missing input as zero.
  const axes = new Map(data.grad.attributes.map(a => [a.stat,a]));
  const training = new Map();
  if (state.unit) {
    const complete = Object.fromEntries(data.grad.attributes.map(a => [a.key,values[a.key] ?? 0]));
    for (const row of graduation(data.grad,state.unit,complete))
      if (values[axes.get(row.stat).key] != null) training.set(row.stat,row.value);
  }
  const keys = new Set([...order.filter(k => data.stats[k] || axes.has(k)), ...axes.keys(), ...plan.mods.keys()]);
  const rows = [];
  for (const key of keys) {
    const axis = axes.get(key);
    const info = data.stats[key] || {name:axis.statName,unit:axis.unit};
    if (axis && axis.unit !== info.unit) throw new Error(`Incompatible stat units for ${key}`);
    const m = plan.mods.get(key) || 0, val = training.get(key) || 0;
    const known = Boolean(state.unit && (!axis || training.has(key)));
    rows.push(`<tr data-stat="${esc(key)}"><th scope="row">${esc(info.name)}</th><td>${state.unit ? delta(m,info.unit) : '—'}</td><td>${known ? delta(val,info.unit) : '—'}</td><td>${known ? delta(m+val,info.unit) : '—'}</td></tr>`);
  }
  const status = state.unit ? `학습 ${plan.learned.length}개 · 할인 전 기본 ${number(plan.points)} PP` : '구원자를 먼저 선택하세요.';
  const notice = '— 는 미계산입니다. 입력하지 않은 훈련값은 0으로 보지 않습니다. 고정 수치와 증가율도 따로 표시합니다.';
  document.getElementById('stat-sheet').innerHTML = `<p class="pp-total">${esc(status)}</p><table class="stat-table"><caption class="sr-only">졸업 전투 능력치 변화량</caption><thead><tr><th scope="col">능력치</th><th scope="col">잠재력</th><th scope="col">훈련</th><th scope="col">합계</th></tr></thead><tbody>${rows.join('')}</tbody></table><p class="table-note">${notice}</p>`;
  const effects = document.getElementById('learned-effects');
  effects.innerHTML = plan.learned.length ? `<h3>학습한 효과</h3><p>발동 조건이 있는 효과는 항상 켜진 능력치로 합산하지 않습니다.</p><ul>${plan.learned.map(({name,row}) => `<li><b>${esc(name)} · Lv.${row.level}</b><span>${esc(row.description)}</span></li>`).join('')}</ul>` : '';
}
