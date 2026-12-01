// An event reward offers a potential. Only a compatible, explicitly learned level contributes stats.
export function canLearn(skill, unit) {
  return Boolean(unit) && (skill.categoryId != null ? skill.categoryId === unit.categoryId : skill.role === '공용' || skill.role === unit.role);
}

export function branches(event) {
  const menus = event.menus || [];
  const labels = (menus.find(m => m.form !== 'short') || menus[0])?.buttons || [];
  const short = menus.find(m => m.form === 'short')?.buttons || [];
  const routes = event.outcomes.flatMap(outcome => {
    const label = labels.find(b => b.anchor === outcome.anchor)?.label || (event.mode === 'automatic' ? '이벤트 진행' : `결과 ${outcome.anchor}`);
    const alternate = short.find(b => b.anchor === outcome.anchor)?.label;
    return ['success', 'failure'].filter(side => Array.isArray(outcome[side])).map(side => ({
      token: `${outcome.anchor}${side === 'success' ? 's' : 'f'}`,
      label: label + (outcome.failure ? ` · ${side === 'success' ? '성공' : '실패'}` : ''),
      unknown: Boolean(outcome.unresolved),
      short: alternate && alternate !== label ? alternate : '', conditions: outcome.conditions || [], rewards: outcome[side],
    }));
  });
  for (const button of labels) {
    if (!event.outcomes.some(o => o.anchor === button.anchor))
      routes.push({token:`${button.anchor}u`, label:button.label, short:'', conditions:[], rewards:[], unknown:true});
  }
  if (labels.length) {
    const positions = new Map(labels.map((b,i) => [b.anchor,i]));
    routes.sort((a,b) => (positions.get(parseInt(a.token,10)) ?? Infinity) - (positions.get(parseInt(b.token,10)) ?? Infinity));
  }
  return routes;
}

function hasPotential(rewards) {
  return rewards.some(r => r.kind === 'potential' || (r.kind === 'pool' && r.candidates.some(c => c.kind === 'potential')));
}

export function derive(data, state) {
  const unit = data.units.get(state.unit), hero = data.sources.heroes[state.unit];
  const events = new Map(), candidates = new Map(), poolKeys = new Set(), exclusive = new Set();
  function offer(id, source, group, ready, hint, eventKey = null) {
    let item = candidates.get(id);
    if (!item) {
      item = {id, skill: data.skills[id], sources: [], group, available: false};
      candidates.set(id, item);
    }
    item.available ||= ready;
    if (item.group === 'shared' && group !== 'shared') item.group = group;
    if (!item.sources.some(s => s.name === source && s.hint === hint && s.ready === ready)) item.sources.push({name: source, ready, hint, eventKey});
  }
  function addEvent(event, key, origin, group) {
    if (event.hero && event.hero.id !== state.unit) return;
    if (event.difficulties && !event.difficulties.includes(state.difficulty)) return;
    if (events.has(key)) { events.get(key).origins.push(origin); return; }
    const routes = branches(event);
    if (!routes.some(r => hasPotential(r.rewards))) return;
    let chosen = routes.find(r => r.token === state.paths.get(key));
    if (chosen && event.exclusive) {
      if (exclusive.has(event.exclusive)) { state.paths.delete(key); chosen = undefined; }
      else exclusive.add(event.exclusive);
    }
    const needsDecision = group !== 'card' || event.mode !== 'automatic' || routes.length !== 1;
    events.set(key, {key, event, group, origins:[origin], routes, needsDecision, current: needsDecision ? chosen : routes[0]});
  }
  for (const cid of state.deck) {
    const card = data.cards.get(cid);
    if (card) for (const e of data.cardEvents[cid]) addEvent(e, `c${e.id}`, card.name, 'card');
  }
  if (hero) {
    const overrides = new Set(hero.events.map(e => e.id));
    for (const e of hero.events) addEvent(e, `u${state.unit}.${e.id}`, unit.displayName, 'hero');
    // Bound and fallback scripts can award exactly the same prize. Never offer it twice.
    const bound = new Set(hero.boundEventIds);
    for (const e of data.sources.sharedEvents) if (!overrides.has(e.id)) {
      const origin = bound.has(e.id) ? `공통 여정 · ${unit.displayName} 대사도 같은 보상` : '공통 여정';
      addEvent(e, `g${e.id}`, origin, 'shared');
    }
  }
  for (const row of events.values()) {
    const origin = row.origins.join(' / ');
    for (const route of row.routes) {
      const active = row.current === route;
      for (const reward of route.rewards) {
        if (reward.kind === 'potential') {
          offer(reward.id, `${origin} · ${row.event.title}`, row.group, active,
            row.needsDecision ? route.label : '이벤트 발생 시', row.key);
        } else if (reward.kind === 'pool') {
          const poolKey = `${row.key}:${route.token}:${reward.groupId}`;
          const selected = state.pool.get(poolKey);
          for (const c of reward.candidates) {
            if (c.kind !== 'potential') continue;
            const observed = active && c.id === selected;
            if (observed) poolKeys.add(poolKey);
            offer(c.id, `${origin} · ${row.event.title}`, row.group, observed, '보상군에서 획득한 경우', row.key);
          }
        }
      }
    }
  }
  if (hero) {
    for (const source of hero.resonance) offer(source.id, `${unit.displayName} 공명 ${source.grade}`, 'hero', state.grade >= source.grade, `구원자 Lv.${source.level} · 공명 ${source.grade} 개방`);
    for (const id of data.sources.basic) offer(id, '기본 제공', 'basic', true, '여정 기본 후보');
  }
  for (const [key, token] of state.paths) if (!events.get(key)?.routes.some(r => r.token === token)) state.paths.delete(key);
  for (const key of state.pool.keys()) if (!poolKeys.has(key)) state.pool.delete(key);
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
