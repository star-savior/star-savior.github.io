// An event reward offers a potential. Only a compatible, explicitly learned level contributes stats.
export function canLearn(skill, unit) {
  return Boolean(unit) && (skill.categoryId != null ? skill.categoryId === unit.categoryId : skill.role === '공용' || skill.role === unit.role);
}

function potentialOutcome(rewards, unknown) {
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
  // Compare the selectable memberships, not table IDs, row order, quantities or other rewards.
  // Matching order also lets an old URL carry its pick to the corresponding canonical pool.
  const membership = p => p.candidates.map(c => c.id).join(',');
  pools.sort((a,b) => membership(a).localeCompare(membership(b)) || a.groupId-b.groupId);
  const offered = [...ids].sort((a,b) => a-b);
  return {direct, ids:offered, pools, unknown, signature:JSON.stringify([unknown, offered, pools.map(membership)])};
}

const alternatives = (values, separator = ' / ') => [...new Set(values)].join(separator);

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
    const parts = sides.map(side => {
      const unknown = side === 'unknown' || Boolean(outcome.unresolved);
      return potentialOutcome(unknown ? [] : outcome[side], unknown);
    });
    const split = parts.length === 2 && parts[0].signature !== parts[1].signature;
    parts.forEach((part, i) => {
      const side = sides[i], suffix = split ? (side === 'success' ? ' · 성공' : ' · 실패') : '';
      physical.push({...part, token:`${anchor}${side[0]}`, label:label + suffix,
        short:alternate && alternate !== label ? alternate + suffix : '', conditions:outcome?.conditions || []});
    });
  }
  return physical;
}

function potentialChoices(event) {
  const physical = physicalOutcomes(event);
  if (!physical.some(p => p.ids.length || p.pools.length)) return;
  const fixed = physical.some(p => p.unknown) ? [] : [...physical[0].direct].filter(id => physical.every(p => p.direct.has(id)));
  const groups = new Map(), routes = [];
  for (const p of physical) {
    if (!groups.has(p.signature)) groups.set(p.signature, []);
    groups.get(p.signature).push(p);
  }
  for (const parts of groups.values()) {
    const first = parts[0], ids = first.ids.filter(id => !fixed.includes(id));
    if (groups.size === 1 && !ids.length && !first.pools.length) continue; // fixed only
    const sameConditions = parts.every(p => p.conditions.join(' · ') === first.conditions.join(' · '));
    const conditions = sameConditions ? first.conditions : [alternatives(parts.map(p =>
      `${p.label}: ${p.conditions.join(' · ') || '표기된 조건 없음'}`), ' 또는 ')];
    const route = {token:first.token, label:alternatives(parts.map(p => p.label)),
      short:parts.some(p => p.short) ? alternatives(parts.map(p => p.short || p.label)) : '',
      conditions, unknown:first.unknown, ids, pools:first.pools};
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
  for (const id of row.fixed) offer(id, name, group, row.included, when, key);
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
  for (const [id, {ready, hints}] of offers) offer(id, name, group, ready, [...hints].join(' 또는 '), key);
}

function normalize(saved, valid) {
  for (const key of saved.keys()) if (!valid.has(key)) saved.delete(key);
  for (const [key, value] of valid) saved.set(key, value);
}

export function derive(data, state) {
  const unit = data.units.get(state.unit), hero = data.sources.heroes[state.unit];
  const events = new Map(), candidates = new Map(), paths = new Map(), pool = new Map(), exclusive = new Set();
  function offer(id, source, group, ready, hint, eventKey = null) {
    let item = candidates.get(id);
    if (!item) {
      item = {id, skill: data.skills[id], sources: [], group, available: false};
      candidates.set(id, item);
    }
    item.available ||= ready;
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
    const choices = potentialChoices(event);
    if (!choices) return;
    const {physical, fixed, routes} = choices;
    const defaultIncluded = fixed.length > 0 && (group === 'card' || event.turn != null);
    let included = defaultIncluded, current, selected, oldKey;
    // Prefer an explicit canonical override, then try the old tier/variant IDs.
    for (const id of ids) {
      oldKey = `${prefix}${id}`;
      const token = state.paths.get(oldKey);
      if (fixed.length && (token === 'on' || token === 'off')) { included = token === 'on'; break; }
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
      selected.pools.forEach((p, i) => {
        const id = state.pool.get(`${oldKey}:${selected.token}:${p.groupId}`);
        if (p.candidates.some(c => c.id === id)) pool.set(`${key}:${current.token}:${current.pools[i].groupId}`, id);
      });
    } else if (included !== defaultIncluded) paths.set(key, included ? 'on' : 'off');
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
    for (const source of hero.resonance) offer(source.id, `${unit.displayName} 공명 ${source.grade}`, 'hero', state.grade >= source.grade, `구원자 Lv.${source.level} · 공명 ${source.grade} 개방`);
    for (const id of data.sources.basic) offer(id, '기본 제공', 'basic', true, '여정 기본 후보');
  }
  const scenario = data.sources.scenario?.[state.difficulty];
  const otherScenarioRoute = scenario?.exclusive && exclusive.has(scenario.exclusive);
  const option = unit && !otherScenarioRoute && scenario?.options.find(o => o.id === state.scenario);
  if (option) offer(option.id, scenario.title, 'scenario', true, `필요 재료: ${option.materials.join(' + ')}`);
  else state.scenario = 0;
  let points = 0;
  const mods = new Map(), learned = [];
  for (const [id, level] of state.learned) {
    const c = candidates.get(id);
    const row = c?.skill.levels.find(r => r.level === level);
    if (!c?.available || !row || !canLearn(c.skill, unit)) { state.learned.delete(id); continue; }
    points += c.skill.levels.filter(r => r.level <= level).reduce((sum,r) => sum + r.points, 0);
    for (const {stat, value} of row.modifiers) mods.set(stat, (mods.get(stat) || 0) + value);
    learned.push({id, name:c.skill.name, row});
  }
  return {events, candidates, points, mods, learned};
}
