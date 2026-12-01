import {strict as assert} from 'node:assert';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {canLearn, derive} from '../planner/model.js';
import {graduation, trainingGrade} from '../planner/graduation.js';

const json = path => JSON.parse(readFileSync(new URL('../' + path,import.meta.url),'utf8'));
const indexed = rows => new Map(rows.map(r => [r.id,r]));
const data = {units:indexed(json('characters/catalog.json').units), cards:indexed(json('arcana/catalog.json').cards),
  sources:json('planner/sources.json'), cardEvents:json('arcana/events.json').cards, skills:json('planner/skills.json').skills};
const grad = json('planner/graduation.json');
const state = () => ({unit:1003,deck:[0,0,0,0,0],difficulty:3,grade:0,paths:new Map(),pool:new Map(),scenario:0,learned:new Map()});

test('changing the salon reply drops its learned crit bonus unless another selected source still offers it', () => {
  const s = state(); s.deck[0] = 7100501; s.paths.set('c710050102','1s'); s.learned.set(21005,1);
  assert.deepEqual([...derive(data,s).mods],[['NST_RATE_CRITICAL',3]]);
  s.paths.set('c710050102','2s'); s.learned.set(21006,1);
  assert.deepEqual([...derive(data,s).mods],[['NST_RATE_CRITICAL_DAMAGE',4]]);
  assert.equal(s.learned.has(21005),false);
  s.unit = 1000; s.grade = 10; s.paths.set('c710050102','1s');
  const plan = derive(data,s); // Niel's resonance still supplies the other reward.
  assert.equal(plan.points,200); assert.deepEqual([...plan.mods],[['NST_RATE_CRITICAL_DAMAGE',4]]);
});

test('resonance is gated; level two replaces level one for stats but pays both PP steps', () => {
  const s = state(); s.unit = 1000; s.grade = 3; s.paths.set('g861','off'); s.learned.set(20001,2); s.learned.set(20005,1);
  const plan = derive(data,s);
  assert.deepEqual([...plan.mods],[['NST_NV_RATE_ATK',2]]); assert.equal(plan.points,250);
  s.grade = 2; assert.equal(derive(data,s).mods.has('NST_NV_RATE_ATK'),false);
});

test('event rewards may be offered to an ineligible learner; edition and class are different gates', () => {
  const s = state(); s.deck[0] = 7100801; s.paths.set('c710080103','1f'); s.learned.set(32004,1);
  assert.equal(derive(data,s).candidates.get(32004).available,true); assert.equal(s.learned.has(32004),false);
  s.unit = 1034; s.learned.set(32004,1); assert.equal(derive(data,s).learned[0].id,32004);
  for (const uid of [1034,1060]) assert.equal(canLearn(data.skills[11060],data.units.get(uid)),true);
  assert.equal(canLearn(data.skills[11060],data.units.get(1003)),false);
  assert.deepEqual(data.skills[11060].levels[0].modifiers,[{stat:'NST_RATE_CRITICAL',value:20}]);
});

test('a merchant pool pays no stat merely for seeing it, and an unresolved ambush button grants nothing', () => {
  const s = state(); s.paths.set('g16191','4s'); s.learned.set(21007,1);
  assert.equal(derive(data,s).points,0);
  s.pool.set('g16191:4s:161914',21007); s.learned.set(21007,1); s.learned.set(21008,1);
  assert.deepEqual(derive(data,s).learned.map(r => r.id),[21007]);
  s.paths.set('g16191','1s'); s.learned.set(21001,1); const plan = derive(data,s);
  assert.deepEqual(plan.learned.map(r => r.id),[21001]); assert.equal(s.pool.size,0);
  assert.deepEqual(plan.events.get('g16191').current.pools,[]);
  const escape = plan.events.get('g15011').routes.find(r => r.unknown);
  assert.match(escape.label,/상층부/); assert.deepEqual(escape.ids,[]);
});

test('request tiers are one checked offer per victory, not three grants or three decisions', () => {
  const s = state(); s.unit = 1010;
  for (const difficulty of [1,2,3]) {
    s.difficulty = difficulty;
    const hunts = [...derive(data,s).events.values()].filter(r => r.event.turn).sort((a,b) => a.event.turn-b.event.turn);
    assert.deepEqual(hunts.map(r => r.event.turn),[6,13,28]);
    assert.deepEqual(hunts.map(r => r.fixed[0]),difficulty === 3 ? [20008,20005,20006] : [20003,20008,20005]);
    assert.ok(hunts.every(r => r.included && !r.routes.length));
  }
  s.difficulty = 1; s.paths.set('g832','1s'); s.learned.set(20005,1);
  const oldLink = derive(data,s); assert.deepEqual([...oldLink.mods],[['NST_RATE_CRITICAL',1.5]]);
  assert.equal(oldLink.candidates.get(20005).sources.filter(v => v.ready).length,1);
  s.paths.set('g831','off'); assert.equal(derive(data,s).mods.has('NST_RATE_CRITICAL'),false);
});

test('material choices and the alternate witch ending never stack; an unobserved ending gives no offer', () => {
  const s = state(); s.scenario = 40004; s.learned.set(40004,1);
  const hard = derive(data,s); assert.deepEqual([...hard.mods],[['NST_NV_RATE_ATK',8],['NST_TURN_SPEED',4]]);
  assert.equal(hard.points,200); assert.equal(hard.candidates.get(24001).available,false);
  s.paths.set('g20068','1s'); s.learned.set(24001,1);
  assert.deepEqual(derive(data,s).learned.map(r => r.id),[24001]); assert.equal(s.scenario,0);
});

test('a card with the same reward behind two buttons is checked without choosing either button', () => {
  const s = state(); s.deck[0] = 7100801;
  let plan = derive(data,s), fixed = plan.events.get('c710080102');
  assert.deepEqual(fixed.fixed,[21007]); assert.equal(fixed.included,true); assert.deepEqual(fixed.routes,[]);
  assert.equal(plan.candidates.get(21007).available,true); assert.equal(plan.points,0);
  s.paths.set(fixed.key,'off'); s.learned.set(21007,1); assert.equal(derive(data,s).points,0);
  s.paths.set(fixed.key,'2s'); s.learned.set(21007,1); plan = derive(data,s);
  assert.deepEqual([...plan.mods],[['NST_RATE_EFFECT_HIT',4]]);
  const fork = plan.events.get('c710080103');
  assert.deepEqual(fork.routes.map(r => r.ids),[[32004],[]]);
});

test('a mixed event offers its common skill before either reply; only the extra skill changes', () => {
  const s = state(); s.deck[0] = 7101602; const key = 'c710160203';
  s.learned.set(23011,1); let plan = derive(data,s);
  assert.deepEqual(plan.events.get(key).fixed,[23011]);
  assert.deepEqual(plan.events.get(key).routes.map(r => r.ids),[[22001],[22002]]);
  assert.deepEqual([...plan.mods],[['NST_TURN_SPEED',8]]);
  s.paths.set(key,'1s'); s.learned.set(22001,1); assert.equal(derive(data,s).mods.get('NST_NV_RATE_ATK'),3);
  s.paths.set(key,'2s'); s.learned.set(22002,1); plan = derive(data,s);
  assert.deepEqual([...plan.mods],[['NST_TURN_SPEED',8],['NST_NV_RATE_HP',3]]); assert.equal(plan.points,500);
});

test('a saved alternate ambush maps to one encounter and preserves unknown versus known-empty outcomes', () => {
  const s = state(); s.paths.set('g35011','1s'); s.learned.set(20004,1);
  const plan = derive(data,s), rows = [...plan.events.values()].filter(r => r.event.title === '습격');
  assert.equal(rows.length,1); assert.deepEqual(rows[0].current.ids,[20004]);
  const defense = rows[0].routes.find(r => !r.unknown && !r.ids.length);
  for (const threshold of [125,150,175]) assert.ok(defense.conditions.join(' ').includes(String(threshold)));
  assert.deepEqual([...plan.mods],[['NST_TURN_SPEED',1]]);
  s.paths.set(rows[0].key,'3s'); assert.equal(derive(data,s).points,0);
});

test('native graduation truncates per role before formatting rates; grade cutoffs are inclusive', () => {
  const values = {JST_POWER:15,JST_HEALTH:6,JST_ENDURANCE:6,JST_FOCUS:25,JST_PROTECT:50};
  assert.deepEqual(graduation(grad,1000,values).map(r => r.value),[12,39,3,1,2]);
  assert.deepEqual(graduation(grad,1001,values).map(r => r.value),[16,36,2,1,2]);
  assert.deepEqual([24,25,500,750,1250,1251].map(v => trainingGrade(grad,v)),['G','G+','SG','SB','SSG+',null]);
});
