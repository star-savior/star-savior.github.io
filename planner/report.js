import {graduation, trainingGrade} from './graduation.js';
import {heroBase} from './base-stats.js';

export function esc(value) {
  return String(value).replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));
}
const numbers = new Intl.NumberFormat('ko-KR', {maximumFractionDigits:4});
export const number = v => numbers.format(v);
function delta(v, unit) { return (v > 0 ? '+' : '') + number(v) + unit; }
const headline = ['NST_RATE_CRITICAL','NST_RATE_CRITICAL_DAMAGE','NST_TURN_SPEED'];
const order = ['NST_NV_RATE_ATK','NST_RATE_EFFECT_HIT','NST_RATE_HIT','NST_ATK','NST_HP','NST_DEF','NST_RATE_EFFECT_EVADE'];

function mainStats(data, state, mods) {
  const base = heroBase(data.baseline,state.unit,state.grade,state.passiveLevel,state.blossom);
  let critDamage;
  const rows = headline.map(key => {
    const {name,unit} = data.stats[key], start = base[key], bonus = mods.get(key) || 0;
    const total = Math.min(start + bonus, data.baseline.caps[key] ?? Infinity);
    if (key === 'NST_RATE_CRITICAL_DAMAGE') critDamage = total;
    const capped = total < start + bonus ? '<small>상한 적용</small>' : '';
    return `<tr data-stat="${key}"><th scope="row">${esc(name)}</th><td>${number(start)}${unit}</td><td>${delta(bonus,unit ? '%p' : '')}</td><td>${number(total)}${unit}${capped}</td></tr>`;
  }).join('');
  return `<table class="stat-table graduate-core"><caption>${esc(data.units.get(state.unit).displayName)} · 장비 없는 졸업</caption><thead><tr><th scope="col">능력치</th><th scope="col">구원자 기본</th><th scope="col">여정</th><th scope="col">합계</th></tr></thead><tbody>${rows}</tbody></table><p class="table-note">치명타 피해는 게임 능력치 창과 같은 <b>추가 피해</b>입니다. 적의 피해 감소가 없다면 치명타는 일반 피해의 ${number(100+critDamage)}%입니다. 기본값에는 선택한 공명·고유 패시브만 포함합니다. 장비, 리더 보너스, 전투 중 발동 효과는 제외합니다.</p>`;
}

export function setupAxes(data, state) {
  document.querySelector('#axis-fields').innerHTML = data.grad.attributes.map(({key,name}, i) => `<label>${esc(name)}<input type="number" id="axis-${key}" data-axis="${i}" inputmode="numeric" min="0" step="1" aria-describedby="training-hint" value="${esc(state.axes[i])}"><span class="grade" id="grade-${key}"></span></label>`).join('');
}

export function renderReport(data, state, plan, price) {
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
  const keys = new Set([...order,...axes.keys(),...plan.mods.keys()]);
  for (const key of headline) keys.delete(key);
  const rows = [];
  for (const key of keys) {
    const axis = axes.get(key);
    const info = data.stats[key] || {name:axis.statName,unit:axis.unit};
    if (axis && axis.unit !== info.unit) throw new Error(`Incompatible stat units for ${key}`);
    const m = plan.mods.get(key) || 0, val = training.get(key) || 0;
    const known = Boolean(state.unit && (!axis || training.has(key)));
    rows.push(`<tr data-stat="${esc(key)}"><th scope="row">${esc(info.name)}</th><td>${state.unit ? delta(m,info.unit) : '—'}</td><td>${known ? delta(val,info.unit) : '—'}</td><td>${known ? delta(m+val,info.unit) : '—'}</td></tr>`);
  }
  const spend = `<div class="spend"><span>예상 PP 소모 총합</span><strong id="pp-total">${number(price.total)} PP</strong><small>${plan.learned.length}개 반영 · 할인 전 ${number(price.base)} PP · 절약 ${number(price.saved)} PP</small></div>`;
  const rest = `<table class="stat-table extra-stats"><caption>그 밖의 여정 증가분</caption><thead><tr><th scope="col">능력치</th><th scope="col">잠재스킬</th><th scope="col">훈련</th><th scope="col">증가분</th></tr></thead><tbody>${rows.join('')}</tbody></table><p class="table-note">— 는 훈련값 미입력입니다. 이 표는 구원자 기본값을 제외한 증가분만 표시합니다.</p>`;
  document.getElementById('stat-sheet').innerHTML = spend + mainStats(data,state,plan.mods) + rest;
}
