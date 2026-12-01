// Build 279579: NKM.Templets' six sale grades, used by both the reward badge
// and NKMSePotenLevelGroupTemplet's price for ONE target level. A fixed
// RT_SE_POTEN QuantityMin/Max is a grade increment, not a percent or PP:
// NKCJourneyRewardTemplet reads the bounds; the potential reward preview uses
// the min, and NKCJourneyItemTemplet indexes this same array with the max.
// NKCRewardSlot adds the actual bonus; the result message shows the difference
// between the capped new and previous grade rates, not the skill's final badge.
// Reviewed DLL SHA-256 prefixes: NKM.Templets b585b77730a6 (grades),
// Star.Templets 883d4e6f5198 (bounds/PP) and NKC 646af73bc200 (badge delta).
export const discountRates = Object.freeze([0, 10, 20, 30, 35, 40]);
export const pricingNote = '선택한 보상을 모두 받은 뒤 미습득 상태에서 배우는 비용입니다. 스킬마다 확인된 할인 단계만 더하며, 할인액은 레벨별로 1 PP 단위로 올립니다. 먼저 배운 단계에는 나중에 얻은 할인이 소급되지 않습니다. 축복이나 미확인 보상이 있다면 잠재력 관리에 표시된 최종 할인율을 입력하세요.';

const maxGrade = discountRates.length - 1;
const knownGrade = amount => Number.isInteger(amount) && amount >= 0 && amount <= maxGrade;
const unpaid = Object.freeze({base:0, total:0, stepBase:0, stepTotal:0});

function addGrade(grants, id, amount, uncertainty) {
  let grant = grants.get(id);
  if (!grant) grants.set(id, grant = {steps:0, unknown:''});
  if (knownGrade(amount)) grant.steps += amount;
  else grant.unknown = uncertainty;
}

function rewardGrade(row, original) {
  // The native reader defaults omitted bounds to zero on an ORIGINAL row.
  // In a combined hunt projection, omission can instead mean unequal bounds
  // across ranks. Neither case is evidence of an extra duplicate bonus.
  return original && row.amount === undefined ? 0 : row.amount;
}

function outcomeGrants(rewards, original, pool, poolKey) {
  const grants = new Map();
  for (const r of rewards) {
    if (r.kind === 'potential') {
      addGrade(grants, r.id, rewardGrade(r, original), '할인 단계 미확인');
    } else if (r.kind === 'pool') {
      const first = r.candidates[0];
      const picked = poolKey && pool?.get(`${poolKey}:${r.groupId}`);
      const singleId = first?.kind === 'potential' && r.candidates.every(c => c.kind === 'potential' && c.id === first.id);
      const id = picked || (singleId && first.id);
      if (!id) continue;
      const matches = r.candidates.filter(c => c.kind === 'potential' && c.id === id);
      if (!matches.length) continue;
      // An observed ID identifies one row only if it occurs once. In particular
      // the merchant's +1 / +2 entries are NOT two received discounts.
      addGrade(grants, id, matches.length === 1 ? rewardGrade(matches[0], original) : undefined, '보상군의 할인 단계 미확인');
    }
  }
  return grants;
}

function eventGrades(events, state) {
  const byId = new Map();
  function record(id, grant, label) {
    let evidence = byId.get(id);
    if (!evidence) byId.set(id, evidence = {steps:0, uncertain:false, notes:[]});
    evidence.steps += grant.steps;
    evidence.uncertain ||= Boolean(grant.unknown);
    let note = grant.steps ? `+${grant.steps}단계` : '';
    if (grant.unknown) note += (note ? ', ' : '') + grant.unknown;
    evidence.notes.push(`${label}: ${note || '표에 정해진 추가 할인 없음'}`);
  }
  // A row is one physical occurrence, even if several cards or IDs link to it.
  for (const row of events.values()) {
    const {event, current} = row;
    if (!current && !row.included) continue;
    const original = !event.tiers?.length && !(event.request && event.variantIds?.length);
    const rank = state.hunts?.get(event.id);
    const tier = rank && event.tiers?.find(t => t.tier === rank);
    if (tier) {
      const label = `${event.title} · 의뢰 ${['Ⅰ','Ⅱ','Ⅲ'][rank - 1]}`;
      for (const [id, grant] of outcomeGrants(tier.rewards, true)) record(id, grant, label);
      continue;
    }
    if (current) {
      const token = current.token;
      const outcome = event.outcomes.find(o => `${o.anchor}s` === token || `${o.anchor}f` === token);
      const rewards = outcome?.[token.endsWith('s') ? 'success' : 'failure'];
      if (!outcome || outcome.unresolved || current.unknown || !rewards) continue;
      for (const [id, grant] of outcomeGrants(rewards, original, state.pool, `${row.key}:${token}`)) record(id, grant, event.title);
      continue; // never price the fixed portion of this same outcome a second time
    }
    if (!row.fixed.length) continue;
    // No reply selected: use ONLY fixed IDs and require agreement on quantity
    // across every physical result. Never pick a convenient anchor or side.
    const sides = event.outcomes.flatMap(o => o.unresolved ? [[]] : [o.success, o.failure].filter(Array.isArray));
    const alternatives = sides.map(rewards => outcomeGrants(rewards, original));
    for (const id of row.fixed) {
      const first = alternatives[0]?.get(id);
      if (first && alternatives.every(alt => {
        const grant = alt.get(id);
        return grant && grant.steps === first.steps && grant.unknown === first.unknown;
      })) {
        record(id, first, event.title);
      } else {
        record(id, {steps:0, unknown:'결과별 할인 단계 미확인'}, event.title);
      }
    }
  }
  return byId;
}

// All candidate levels get a quote (including 0 = not learned). Only the
// model's actual learned targets, never every available source/upgrade, pay PP.
export function pricePlan(data, state, plan) {
  const evidence = eventGrades(plan.events, state), selected = new Map();
  for (const {id, row} of plan.learned) selected.set(id, row.level);
  const byId = new Map();
  let base = 0, total = 0;
  for (const id of plan.candidates.keys()) {
    const proof = evidence.get(id), grade = Math.min(maxGrade, proof?.steps || 0);
    const automaticRate = discountRates[grade], observed = state.discounts?.get(id);
    const manual = discountRates.includes(observed), rate = manual ? observed : automaticRate;
    const uncertain = Boolean(proof?.uncertain && grade < maxGrade);
    const summary = uncertain ? '단계가 확인된 보상만 반영' : grade === maxGrade ? '최대 할인' : '누적 할인';
    const basis = proof ? `${proof.notes.join(' / ')}. ${summary} ${automaticRate}%.` : '선택한 출처에 확인된 할인 단계가 없어 기본가로 계산합니다.';
    const levels = new Map([[0, unpaid]]);
    let full = 0, cost = 0;
    for (const {level, points:stepBase} of data.skills[id].levels) {
      const stepTotal = stepBase - Math.ceil(stepBase * rate / 100);
      full += stepBase; cost += stepTotal;
      levels.set(level, {base:full, total:cost, stepBase, stepTotal});
    }
    const level = selected.get(id) ?? 0, target = levels.get(level);
    byId.set(id, {level, rate, automaticRate, method:manual ? 'observed' : proof ? 'sources' : 'base',
      reason:manual ? `화면에서 확인한 최종 할인율 ${rate}%를 적용합니다. 자동 계산: ${basis}` : basis,
      uncertain:!manual && uncertain, base:target.base, total:target.total, saved:target.base - target.total, levels});
    base += target.base; total += target.total;
  }
  return {base, total, saved:base - total, byId};
}
