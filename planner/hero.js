import {heroBase, passiveOptions} from './base-stats.js';
import {esc, number} from './report.js';
const $ = id=>document.getElementById(id);
const fold = text=>String(text).normalize('NFC').toLocaleLowerCase('ko').replace(/\s+/g,'');

export function setupHero(data, state, changed) {
  const units = [...data.units.values()];
  $('unit-roster').innerHTML = units.map(u=>`<li data-search="${esc(fold([u.displayName,u.name,u.alias||'',u.title,u.role,u.element,u.id].join(' ')))}"><button type="button" data-hero="${u.id}" aria-pressed="false"><img src="../characters/art/portraits/${u.id}.webp" width="64" height="64" alt="" loading="lazy"><span><b>${esc(u.displayName)}</b><small>${esc(u.element)} · ${esc(u.role)}</small></span></button></li>`).join('');
  const filter = ()=>{
    const words=$('unit-search').value.trim().split(/\s+/).map(fold);let n=0;
    for (const li of $('unit-roster').children) {li.hidden=!words.every(w=>li.dataset.search.includes(w));if(!li.hidden)n++;}
    $('unit-count').textContent=n ? `${n}개 판본` : '일치하는 구원자가 없습니다.';
  };
  const render = ()=>{
    const unit=data.units.get(state.unit);
    for (const b of $('unit-roster').querySelectorAll('[data-hero]')) b.setAttribute('aria-pressed',String(+b.dataset.hero===state.unit));
    $('selected-name').textContent=unit?.displayName || '구원자를 선택하세요';
    $('hero-face').innerHTML=unit ? `<img src="../characters/art/portraits/${unit.id}.webp" width="92" height="92" alt="">` : '';
    const ranks=unit ? data.sources.heroes[unit.id].resonance : [];
    const max=Math.max(0,...ranks.map(r=>r.grade));
    $('resonance').innerHTML=Array.from({length:max+1},(_,i)=>`<option value="${i}">${i ? i+'단계' : '미반영'}</option>`).join('');
    $('resonance').value=state.grade;$('resonance').disabled=!max;
    const p=unit && passiveOptions(data.baseline,unit.id,state.blossom);
    $('intrinsic-fields').innerHTML=p ? `<label>고유 패시브 레벨<select id="passive">${p.levels.map(l=>`<option value="${l}" ${l===(state.passiveLevel ?? p.defaultLevel) ? 'selected' : ''}>Lv.${l}</option>`).join('')}</select></label>${p.canBlossom ? `<label><input type="checkbox" id="blossom" ${state.blossom ? 'checked' : ''}>개화</label>` : ''}` : '';
    const v=unit && heroBase(data.baseline,unit.id,state.grade,state.passiveLevel,state.blossom);
    $('hero-meta').textContent=unit ? `여정 전 · 치명타 확률 ${number(v.NST_RATE_CRITICAL)}% / 치명타 피해 ${number(v.NST_RATE_CRITICAL_DAMAGE)}% / 속도 ${number(v.NST_TURN_SPEED)}` : '이름이나 칭호로 찾아보세요.';
  };
  $('difficulty').innerHTML=data.grad.difficulties.map(d=>`<option value="${d.id}">${esc(d.name)}</option>`).join('');$('difficulty').value=state.difficulty;
  $('unit-roster').addEventListener('click',e=>{const b=e.target.closest('[data-hero]');if(!b || +b.dataset.hero===state.unit)return;state.unit=+b.dataset.hero;state.grade=0;state.passiveLevel=undefined;state.blossom=false;render();changed();});
  $('unit-search').addEventListener('input',filter);
  document.querySelector('.hero-settings').addEventListener('change',e=>{
    const i=e.target;
    if(i.id==='difficulty')state.difficulty=+i.value;
    else if(i.id==='resonance')state.grade=+i.value;
    else if(i.id==='passive')state.passiveLevel=+i.value;
    else if(i.id==='blossom'){state.blossom=i.checked;state.passiveLevel=undefined;}
    else return;
    render();document.getElementById(i.id)?.focus({preventScroll:true});changed();
  });
  filter();render();
}
