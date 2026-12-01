// A confirmed source contributes one potential at the learner's effective level.
export function canLearn(skill, unit) {
  return Boolean(unit) && (skill.categoryId != null ? skill.categoryId === unit.categoryId : skill.role === '공용' || skill.role === unit.role);
}

function potentialOutcome(rewards) {
  const direct = new Set(), ids = new Set(), pools = [];
  for (const reward of rewards) {
    if (reward.kind === 'potential') {
      direct.add(reward.id);
      ids.add(reward.id);
    } else if (reward.kind === 'pool') {
      const members = new Map();
      for (const c of reward.candidates) if (c.kind === 'potential') members.set(c.id, {id:c.id, name:c.name});
      if (!members.size) continue;
      if (members.size === 1 && reward.candidates.every(c => c.kind === 'potential')) {
        // The quantity can vary, but receiving this reward identifies the potential.
        ids.add(members.keys().next().value);
      } else {
        pools.push({groupId:reward.groupId, candidates:[...members.values()].sort((a,b) => a.id-b.id)});
      }
    }
  }
  return {direct, ids:[...ids].sort((a,b) => a-b), pools};
}

const alternatives = values => [...new Set(values)].join(' / ');

function physicalOutcomes(event) {
  const normal = event.menus?.find(m => m.form !== 'short')?.buttons || [];
  const short = event.menus?.find(m => m.form === 'short')?.buttons || [];
  // A physical button can have no reward-table row; it is unknown, not a known empty result.
  const anchors = new Set([...normal, ...short, ...event.outcomes].map(b => b.anchor));
  const physical = [];
  for (const anchor of anchors) {
    const outcome = event.outcomes.find(o => o.anchor === anchor);
    const speech = buttons => alternatives(buttons.filter(b => b.anchor === anchor).map(b => b.label));
    const alternate = speech(short);
    const label = speech(normal) || alternate || (event.mode === 'automatic' && anchors.size === 1 ? '이벤트 진행' : `결과 ${anchor}`);
    const sides = ['success', 'failure'].filter(side => Array.isArray(outcome?.[side]));
    if (!sides.length) sides.push('unknown');
    // A shared potential does not make the PP, training stats or other prizes identical.
    const split = sides.length === 2 && JSON.stringify(outcome.success) !== JSON.stringify(outcome.failure);
    for (const side of sides) {
      const unknown = side === 'unknown' || Boolean(outcome.unresolved);
      const rewards = outcome?.[side] || [], token = `${anchor}${side[0]}`;
      const suffix = split ? (side === 'success' ? ' · 성공' : ' · 실패') : '';
      physical.push({...potentialOutcome(unknown ? [] : rewards), rewards, unknown, token,
        result:split ? token : anchor, label:label + suffix,
        short:alternate && alternate !== label ? alternate + suffix : '', conditions:outcome?.conditions || []});
    }
  }
  return physical;
}

function eventChoices(event) {
  const physical = physicalOutcomes(event);
  const fixed = physical.length && !physical.some(p => p.unknown)
    ? [...physical[0].direct].filter(id => physical.every(p => p.direct.has(id))) : [];
  const groups = new Map(), routes = [];
  for (const p of physical) {
    if (!groups.has(p.result)) groups.set(p.result, []);
    groups.get(p.result).push(p);
  }
  for (const parts of groups.values()) {
    const first = parts[0], ids = first.ids.filter(id => !fixed.includes(id));
    if (event.mode === 'automatic' && groups.size === 1 && !ids.length && !first.pools.length) continue;
    const {token, label, short, conditions, rewards, unknown, pools} = first;
    const route = {token, label, short, conditions, rewards, unknown, ids, pools};
    routes.push(route);
    for (const p of parts) p.route = route;
  }
  return {physical, fixed, routes};
}

const eventIds = event => [event.id, ...(event.variantIds || []).filter(id => id !== event.id)];

function eventOffers(row, pool, offer) {
  const {event, group, key} = row;
  const name = group === 'shared' ? event.title : `${row.origins.join(' / ')} · ${event.title}`;
  const when = event.turn != null ? `${event.turn}턴 ${event.request} 승리 시` : '이벤트 발생 시';
  for (const id of row.fixed) offer(id, name, group, row.included, when, row.defaultIncluded, key);
  if (!row.routes.length) return;

  // One source per event and potential. Prefer the observed route; otherwise list the alternatives.
  const offers = new Map();
  function record(id, ready, hint) {
    const previous = offers.get(id);
    if (!previous || (ready && !previous.ready)) offers.set(id, {ready, hints:new Set([hint])});
    else if (ready === previous.ready) previous.hints.add(hint);
  }
  for (const route of row.routes) {
    const active = row.current === route;
    for (const id of route.ids) record(id, active, route.label);
    for (const p of route.pools) {
      const selected = active && pool.get(`${key}:${route.token}:${p.groupId}`);
      for (const {id} of p.candidates) if (!row.fixed.includes(id) && !route.ids.includes(id))
        record(id, selected === id, `${route.label} · 보상군에서 획득 시`);
    }
  }
  for (const [id, {ready, hints}] of offers) offer(id, name, group, ready, [...hints].join(' 또는 '), false, key);
}

function normalize(saved, valid) {
  for (const key of saved.keys()) if (!valid.has(key)) saved.delete(key);
  for (const [key, value] of valid) saved.set(key, value);
}

export function derive(data, state) {
  const unit = data.units.get(state.unit), hero = data.sources.heroes[state.unit];
  const events = new Map(), candidates = new Map(), paths = new Map(), pool = new Map(), exclusive = new Set();
  function offer(id, source, group, ready, hint, required = false, eventKey = null) {
    let item = candidates.get(id);
    if (!item) {
      item = {id, skill: data.skills[id], sources: [], group, available: false, required: false, level: 0};
      candidates.set(id, item);
    }
    item.available ||= ready;
    item.required ||= ready && required;
    if (item.group === 'shared' && group !== 'shared') item.group = group;
    item.sources.push({name:source, ready, hint, eventKey});
  }
  function addEvent(event, prefix, origin, group, ids = eventIds(event)) {
    if (event.hero && event.hero.id !== state.unit) return;
    if (event.difficulties && !event.difficulties.includes(state.difficulty)) return;
    const key = `${prefix}${event.id}`, existing = events.get(key);
    if (existing) {
      if (!existing.origins.includes(origin)) existing.origins.push(origin);
      return;
    }
    const {physical, fixed, routes} = eventChoices(event);
    const defaultIncluded = fixed.length > 0 && (group === 'card' || event.turn != null);
    let included = defaultIncluded, current, selected, oldKey;
    // Prefer an explicit canonical override, then try the old tier/variant IDs.
    for (const id of ids) {
      oldKey = `${prefix}${id}`;
      const token = state.paths.get(oldKey);
      // Older links could turn off even guaranteed rewards. Only optional occurrences can be toggled.
      if (!defaultIncluded && fixed.length && (token === 'on' || token === 'off')) { included = token === 'on'; break; }
      selected = physical.find(p => p.token === token);
      if (selected) {
        included = fixed.length > 0;
        current = selected.route; // a previously selected fixed-only reply is an occurrence
        break;
      }
    }
    if (event.exclusive && (included || current)) {
      if (exclusive.has(event.exclusive)) { included = false; current = undefined; }
      else exclusive.add(event.exclusive);
    }
    if (current) {
      paths.set(key, current.token);
      for (const p of current.pools) {
        const id = state.pool.get(`${oldKey}:${selected.token}:${p.groupId}`);
        if (p.candidates.some(c => c.id === id)) pool.set(`${key}:${current.token}:${p.groupId}`, id);
      }
    } else if (included && !defaultIncluded) paths.set(key, 'on');
    events.set(key, {key, event, group, origins:[origin], fixed, defaultIncluded, included, routes, current});
  }
  for (const cid of state.deck) {
    const card = data.cards.get(cid);
    if (card) for (const e of data.cardEvents[cid]) addEvent(e, 'c', card.name, 'card');
  }
  if (hero) {
    const overrides = new Set(hero.events.flatMap(eventIds));
    for (const e of hero.events) addEvent(e, `u${state.unit}.`, unit.displayName, 'hero');
    // Bound and fallback scripts can award exactly the same prize. Never offer it twice.
    const bound = new Set(hero.boundEventIds);
    for (const e of data.sources.sharedEvents) {
      const ids = eventIds(e);
      if (ids.some(id => overrides.has(id))) continue;
      const origin = ids.some(id => bound.has(id)) ? `공통 여정 · ${unit.displayName} 대사도 같은 보상` : '공통 여정';
      addEvent(e, 'g', origin, 'shared', ids);
    }
  }
  normalize(state.paths, paths);
  normalize(state.pool, pool);
  for (const row of events.values()) eventOffers(row, pool, offer);
  if (hero) {
    for (const source of hero.resonance) offer(source.id, `${unit.displayName} 공명 ${source.grade}`, 'hero', state.grade >= source.grade, `구원자 Lv.${source.level} · 공명 ${source.grade} 개방`, true);
    for (const id of data.sources.basic) offer(id, '기본 제공', 'basic', true, '여정 기본 후보', true);
  }
  const scenario = data.sources.scenario?.[state.difficulty];
  const otherScenarioRoute = scenario?.exclusive && exclusive.has(scenario.exclusive);
  const option = unit && !otherScenarioRoute && scenario?.options.find(o => o.id === state.scenario);
  if (option) offer(option.id, scenario.title, 'scenario', true, `필요 재료: ${option.materials.join(' + ')}`);
  else state.scenario = 0;
  const mods = new Map(), learned = [], overrides = new Map();
  for (const [id, c] of candidates) {
    if (!c.available || !canLearn(c.skill, unit)) continue;
    const levels = c.skill.levels, minimum = levels[0], requested = state.learned.get(id);
    if (!c.required && requested === 0) {
      overrides.set(id, 0); // the source was observed, but the optional skill was not taken
      continue;
    }
    const upgrade = requested > minimum.level && levels.find(r => r.level === requested);
    const row = upgrade || minimum;
    c.level = row.level;
    if (upgrade) overrides.set(id, row.level);
    for (const {stat, value} of row.modifiers) mods.set(stat, (mods.get(stat) || 0) + value);
    learned.push({id, name:c.skill.name, row});
  }
  normalize(state.learned, overrides);
  return {events, candidates, mods, learned};
}
