import {strict as assert} from 'node:assert';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {derive} from '../planner/model.js';
import {graduation, trainingGrade} from '../planner/graduation.js';
import {pricePlan} from '../planner/pp.js';

const json = path => JSON.parse(readFileSync(new URL('../' + path,import.meta.url),'utf8'));
const indexed = rows => new Map(rows.map(r => [r.id,r]));
const data = {units:indexed(json('characters/catalog.json').units), cards:indexed(json('arcana/catalog.json').cards),
  sources:json('planner/sources.json'), cardEvents:json('arcana/events.json').cards, skills:json('planner/skills.json').skills};
const grad = json('planner/graduation.json');
const state = () => ({unit:1003,deck:[0,0,0,0,0],difficulty:3,grade:0,paths:new Map(),pool:new Map(),scenario:0,learned:new Map()});
const level = (plan,id) => plan.candidates.get(id).level;
const beforeDiscount = (plan,s) => pricePlan(data,s,plan).base;

test('a salon reply applies immediately; the optional skill can be declined without forgetting the reply', () => {
  const s = state(), key = 'c710050102'; s.deck[0] = 7100501;
  let plan = derive(data,s);
  assert.equal(plan.events.get(key).current,undefined);
  assert.deepEqual([level(plan,21005),level(plan,21006)],[0,0]);
  assert.equal(level(plan,23012),1); // the separate guaranteed card event supplies +18% crit
  s.paths.set(key,'1s'); plan = derive(data,s);
  assert.equal(level(plan,21005),1); assert.equal(plan.candidates.get(21005).required,false);
  assert.equal(plan.mods.get('NST_RATE_CRITICAL'),22.5); assert.equal(beforeDiscount(plan,s),700);
  s.learned.set(21005,0); plan = derive(data,s);
  assert.equal(plan.events.get(key).current.token,'1s'); assert.equal(plan.candidates.get(21005).available,true);
  assert.equal(level(plan,21005),0); assert.equal(plan.learned.some(r => r.id === 21005),false);
  assert.deepEqual([...s.learned],[[21005,0]]); assert.equal(plan.mods.get('NST_RATE_CRITICAL'),19.5);
  assert.equal(beforeDiscount(plan,s),500);
  s.learned.set(21005,1); assert.equal(level(derive(data,s),21005),1); assert.equal(s.learned.size,0);
  s.paths.set(key,'2s'); plan = derive(data,s);
  assert.deepEqual([level(plan,21005),level(plan,21006)],[0,1]);
  assert.equal(plan.mods.get('NST_RATE_CRITICAL'),19.5); assert.equal(plan.mods.get('NST_RATE_CRITICAL_DAMAGE'),6);
});

test('a second ready source forces inclusion, preserves a valid level and never charges or stacks twice', () => {
  const s = state(), key = 'c710050101'; s.deck[0] = 7100501; s.difficulty = 1; s.paths.set(key,'2s');
  s.learned.set(20006,0); let plan = derive(data,s);
  assert.equal(plan.candidates.get(20006).required,false); assert.equal(level(plan,20006),0);
  s.difficulty = 3; plan = derive(data,s); // the hard 28-turn victory guarantees the same potential
  assert.equal(plan.candidates.get(20006).sources.filter(r => r.ready).length,2);
  assert.equal(plan.candidates.get(20006).required,true); assert.equal(level(plan,20006),1);
  assert.equal(s.learned.size,0); assert.equal(plan.learned.filter(r => r.id === 20006).length,1);
  s.learned.set(20006,3); plan = derive(data,s);
  assert.equal(plan.mods.get('NST_RATE_CRITICAL_DAMAGE'),6); assert.equal(beforeDiscount(plan,s),850);
  s.paths.set(key,'1s'); plan = derive(data,s);
  assert.equal(plan.candidates.get(20006).sources.filter(r => r.ready).length,1);
  assert.equal(level(plan,20006),3); assert.equal(beforeDiscount(plan,s),850); assert.deepEqual([...s.learned],[[20006,3]]);
  s.difficulty = 1; plan = derive(data,s);
  assert.equal(level(plan,20006),0); assert.equal(plan.mods.has('NST_RATE_CRITICAL_DAMAGE'),false);
  assert.equal(s.learned.size,0);
  s.paths.set(key,'2s'); assert.equal(level(derive(data,s),20006),1);
});

test('unlocked resonance pays every PP step but only the current stat row; stale URL levels are pruned', () => {
  const s = state(); s.unit = 1000; s.grade = 2; s.learned.set(20001,2);
  let plan = derive(data,s);
  assert.equal(plan.candidates.get(20001).required,false); assert.equal(level(plan,20001),0); assert.equal(s.learned.size,0);
  s.grade = 3; plan = derive(data,s);
  assert.equal(plan.candidates.get(20001).required,true); assert.equal(level(plan,20001),1);
  assert.equal(plan.mods.get('NST_NV_RATE_ATK'),1); assert.equal(beforeDiscount(plan,s),400);
  s.learned.set(20001,2); s.learned.set(20008,1); s.learned.set(99999,2); plan = derive(data,s);
  assert.deepEqual([...s.learned],[[20001,2]]); assert.equal(level(plan,20001),2);
  assert.equal(plan.mods.get('NST_NV_RATE_ATK'),2); assert.equal(beforeDiscount(plan,s),550);
  for (const invalidOrDefault of [0,1,-1,1.5,6,NaN]) {
    s.learned.set(20001,invalidOrDefault); assert.equal(level(derive(data,s),20001),1); assert.equal(s.learned.size,0);
  }
  s.learned.set(20001,2); s.grade = 2; plan = derive(data,s);
  assert.equal(plan.mods.has('NST_NV_RATE_ATK'),false); assert.equal(s.learned.size,0);
});

test('an observed reward still needs the correct class, and triggered crit is not an always-on stat', () => {
  const s = state(), key = 'c710080103'; s.deck[0] = 7100801; s.paths.set(key,'1f'); s.learned.set(32004,0);
  const blocked = derive(data,s);
  assert.equal(blocked.events.get(key).current.token,'1f');
  assert.equal(blocked.candidates.get(32004).available,true); assert.equal(level(blocked,32004),0);
  assert.equal(s.learned.size,0);
  s.unit = 1034; const allowed = derive(data,s);
  assert.equal(level(allowed,32004),1); assert.ok(allowed.learned.find(r => r.id === 32004).row.hasTriggeredEffect);
  assert.deepEqual(allowed.mods,blocked.mods); assert.equal(beforeDiscount(allowed,s),beforeDiscount(blocked,s) + 200);
});

test('a guaranteed category reward needs a Savior and works for both compatible editions, regardless of class', () => {
  const s = state(); s.deck[0] = 7106001; s.unit = 0;
  const empty = derive(data,s);
  assert.equal(empty.candidates.get(11060).required,true); assert.equal(level(empty,11060),0);
  assert.deepEqual(empty.learned,[]); assert.equal(beforeDiscount(empty,s),0);
  for (const [unit,expected] of [[1003,0],[1034,1],[1060,1]]) {
    s.unit = unit; const plan = derive(data,s);
    assert.equal(level(plan,11060),expected); assert.equal(plan.mods.get('NST_RATE_CRITICAL'),1.5 + 20 * expected);
    assert.equal(plan.mods.get('NST_NV_RATE_ATK'),2); // only 21001, never 11060's on-crit attack stacks
  }
});

test('only an observed merchant pool member applies, independently of the optional final skill choice', () => {
  const s = state(), key = 'g16191', group = key + ':4s:161914'; s.paths.set(key,'4s');
  let plan = derive(data,s);
  assert.deepEqual([level(plan,21007),level(plan,21008)],[0,0]); assert.equal(beforeDiscount(plan,s),300);
  s.pool.set(group,21007); plan = derive(data,s);
  assert.deepEqual([level(plan,21007),level(plan,21008)],[1,0]); assert.equal(plan.candidates.get(21007).required,false);
  assert.equal(plan.mods.get('NST_RATE_EFFECT_HIT'),4);
  s.learned.set(21007,0); assert.equal(level(derive(data,s),21007),0); assert.equal(s.pool.get(group),21007);
  s.pool.set(group,21008); plan = derive(data,s);
  assert.deepEqual([level(plan,21007),level(plan,21008)],[0,1]); assert.equal(s.learned.size,0);
  assert.equal(plan.mods.has('NST_RATE_EFFECT_HIT'),false); assert.equal(plan.mods.get('NST_RATE_EFFECT_EVADE'),6);
  s.paths.set(key,'1s'); plan = derive(data,s);
  assert.equal(level(plan,21001),1); assert.equal(level(plan,21008),0); assert.equal(s.pool.size,0);
  assert.deepEqual(plan.events.get(key).current.pools,[]); // either quantity identifies one skill
});

test('request tiers are one required Lv.1 per victory and old tier or off tokens cannot suppress them', () => {
  const s = state(); s.unit = 1010;
  for (const difficulty of [1,2,3]) {
    s.difficulty = difficulty; const plan = derive(data,s);
    const hunts = [...plan.events.values()].filter(r => r.event.turn).sort((a,b) => a.event.turn-b.event.turn);
    assert.deepEqual(hunts.map(r => r.event.turn),[6,13,28]);
    assert.deepEqual(hunts.map(r => r.fixed[0]),difficulty === 3 ? [20008,20005,20006] : [20003,20008,20005]);
    assert.ok(hunts.every(r => r.included && !r.routes.length && plan.candidates.get(r.fixed[0]).required));
    assert.deepEqual(hunts.map(r => level(plan,r.fixed[0])),[1,1,1]); assert.equal(beforeDiscount(plan,s),300);
  }
  s.difficulty = 1; s.paths.set('g832','1s'); s.paths.set('g821','off'); s.learned.set(20005,3);
  const oldLink = derive(data,s); assert.equal(oldLink.mods.get('NST_RATE_CRITICAL'),4.5); assert.equal(beforeDiscount(oldLink,s),650);
  assert.equal(oldLink.candidates.get(20005).sources.filter(v => v.ready).length,1); assert.equal(s.paths.size,0);
  s.paths.set('g831','off'); assert.equal(level(derive(data,s),20005),3); assert.equal(s.paths.size,0);
});

test('material and alternate witch endings exclude each other; unknown fixed endings need an observation', () => {
  const s = state(); let plan = derive(data,s);
  for (const key of ['g110','g20068']) assert.equal(plan.events.get(key).included,false);
  assert.equal(level(plan,24001),0);
  s.scenario = 40004; plan = derive(data,s);
  assert.equal(plan.candidates.get(40004).required,false); assert.equal(level(plan,40004),1);
  assert.equal(plan.mods.get('NST_NV_RATE_ATK'),8); assert.equal(plan.mods.get('NST_TURN_SPEED'),4);
  assert.equal(beforeDiscount(plan,s),500);
  s.learned.set(40004,0); assert.equal(level(derive(data,s),40004),0); assert.equal(s.scenario,40004);
  s.paths.set('g20068','1s'); plan = derive(data,s);
  assert.equal(s.scenario,0); assert.equal(plan.candidates.has(40004),false); assert.equal(s.learned.size,0);
  assert.equal(s.paths.get('g20068'),'on'); assert.equal(level(plan,24001),1); assert.equal(plan.candidates.get(24001).required,false);
  assert.equal(plan.mods.has('NST_TURN_SPEED'),false); assert.equal(plan.mods.get('NST_RATE_EFFECT_EVADE'),6);
  s.paths.set('g20068','off'); assert.equal(level(derive(data,s),24001),0); assert.equal(s.paths.size,0);
  s.paths.set('g110','on'); assert.equal(level(derive(data,s),24001),1); assert.equal(s.paths.get('g110'),'on');
});

test('two buttons with one fixed skill keep their distinct full rewards, without granting it twice', () => {
  const s = state(), key = 'c710080102'; s.deck[0] = 7100801;
  let plan = derive(data,s); const fixed = plan.events.get(key);
  assert.deepEqual(fixed.fixed,[21007]); assert.equal(fixed.included,true); assert.equal(fixed.current,undefined);
  assert.deepEqual(fixed.routes.map(r => [r.token,r.ids,r.rewards[0].name]),[['1s',[],'집중'],['2s',[],'힘']]);
  assert.deepEqual(fixed.routes.map(r => r.rewards),fixed.event.outcomes.map(o => o.success));
  assert.equal(level(plan,21007),1); assert.equal(beforeDiscount(plan,s),500);
  s.paths.set(key,'off'); s.learned.set(21007,0); plan = derive(data,s);
  assert.equal(level(plan,21007),1); assert.equal(s.paths.size,0); assert.equal(s.learned.size,0);
  s.paths.set(key,'2s'); plan = derive(data,s);
  assert.equal(plan.events.get(key).current.token,'2s'); assert.equal(plan.mods.get('NST_RATE_EFFECT_HIT'),4);
  const fork = plan.events.get('c710080103');
  assert.deepEqual(fork.routes.map(r => [r.token,r.ids]),[['1s',[32004]],['1f',[32004]],['2s',[]]]);
  const auto = plan.events.get('c710080101');
  assert.equal(auto.event,data.cardEvents[7100801][0]); assert.deepEqual(auto.routes,[]);
  assert.deepEqual(auto.event.outcomes[0].success.map(r => r.name),['집중','스태미나']);
});

test('non-potential forks and automatic success/failure splits retain the observed resources', () => {
  const s = state(); s.deck[0] = 7040101; s.deck[1] = 7101401;
  s.paths.set('c704010101','2s'); s.paths.set('c710140102','1f');
  const plan = derive(data,s), fork = plan.events.get('c704010101'), split = plan.events.get('c710140102');
  assert.deepEqual(fork.fixed,[]); assert.deepEqual(fork.routes.map(r => r.ids),[[],[]]);
  assert.match(fork.current.short,/스태미나/);
  assert.deepEqual(fork.current.rewards,[{kind:'resource',name:'스태미나',amount:5},{kind:'resource',name:'잠재력 포인트',amount:5}]);
  assert.deepEqual(split.fixed,[20006]); assert.equal(level(plan,20006),1); assert.equal(split.current.token,'1f');
  assert.deepEqual(split.routes.map(r => r.token),['1s','1f']);
  assert.deepEqual(split.routes.map(r => r.rewards),[split.event.outcomes[0].success,split.event.outcomes[0].failure]);
  assert.ok(split.routes[0].rewards.some(r => r.name === '잠재력 포인트' && r.amount === 10));
  assert.ok(!split.current.rewards.some(r => r.name === '잠재력 포인트'));
});

test('a mixed event always applies the common skill; only its extra skill follows the reply', () => {
  const s = state(), key = 'c710160203'; s.deck[0] = 7101602;
  let plan = derive(data,s);
  assert.deepEqual(plan.events.get(key).fixed,[23011]); assert.equal(plan.events.get(key).current,undefined);
  assert.deepEqual(plan.events.get(key).routes.map(r => r.ids),[[22001],[22002]]);
  assert.equal(plan.candidates.get(23011).required,true); assert.equal(plan.mods.get('NST_TURN_SPEED'),8);
  assert.deepEqual([level(plan,22001),level(plan,22002)],[0,0]);
  s.paths.set(key,'1s'); plan = derive(data,s);
  assert.equal(plan.mods.get('NST_NV_RATE_ATK'),3); assert.equal(plan.candidates.get(22001).required,false);
  s.paths.set(key,'2s'); plan = derive(data,s);
  assert.equal(plan.mods.has('NST_NV_RATE_ATK'),false); assert.equal(plan.mods.get('NST_NV_RATE_HP'),3);
  assert.equal(plan.mods.get('NST_TURN_SPEED'),8); assert.equal(beforeDiscount(plan,s),800);
});

test('an old ambush token restores its level; known-empty and unresolved replies remove the lost override', () => {
  const s = state(); s.paths.set('g35011','1s'); s.learned.set(20004,3);
  let plan = derive(data,s); const rows = [...plan.events.values()].filter(r => r.event.title === '습격');
  assert.equal(rows.length,1); assert.deepEqual(rows[0].current.ids,[20004]); assert.deepEqual([...s.paths],[['g15011','1s']]);
  assert.equal(level(plan,20004),3); assert.equal(plan.mods.get('NST_TURN_SPEED'),3); assert.equal(beforeDiscount(plan,s),750);
  s.paths.set(rows[0].key,'2s'); plan = derive(data,s); const defense = plan.events.get(rows[0].key).current;
  assert.equal(defense.unknown,false); assert.deepEqual(defense.ids,[]);
  for (const threshold of [125,150,175]) assert.ok(defense.conditions.join(' ').includes(String(threshold)));
  assert.equal(level(plan,20004),0); assert.equal(s.learned.size,0);
  s.paths.set(rows[0].key,'3s'); plan = derive(data,s); const escape = plan.events.get(rows[0].key).current;
  assert.equal(escape.unknown,true); assert.match(escape.label,/상층부/); assert.deepEqual(escape.rewards,[]);
  assert.equal(plan.mods.has('NST_TURN_SPEED'),false); assert.equal(beforeDiscount(plan,s),300);
  s.paths.set(rows[0].key,'1s'); assert.equal(level(derive(data,s),20004),1);
});

test('native graduation truncates per role before formatting rates; grade cutoffs are inclusive', () => {
  const values = {JST_POWER:15,JST_HEALTH:6,JST_ENDURANCE:6,JST_FOCUS:25,JST_PROTECT:50};
  assert.deepEqual(graduation(grad,1000,values).map(r => r.value),[12,39,3,1,2]);
  assert.deepEqual(graduation(grad,1001,values).map(r => r.value),[16,36,2,1,2]);
  assert.deepEqual([24,25,500,750,1250,1251].map(v => trainingGrade(grad,v)),['G','G+','SG','SB','SSG+',null]);
});
