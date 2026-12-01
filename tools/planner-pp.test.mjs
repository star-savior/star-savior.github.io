import {strict as assert} from 'node:assert';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {discountRates, pricePlan} from '../planner/pp.js';

const json = path => JSON.parse(readFileSync(new URL('../' + path, import.meta.url), 'utf8'));
const data = {skills:json('planner/skills.json').skills};
const cards = new Map(Object.values(json('arcana/events.json').cards).flat().map(e => [e.id, e]));
const shared = new Map(json('planner/sources.json').sharedEvents.map(e => [e.id, e]));
const fixed = (event, id) => ({key:`c${event.id}`, event, fixed:[id], included:true});
const reply = (event, token, prefix = 'c') => ({key:`${prefix}${event.id}`, event, fixed:[], included:false, current:{token}});

// Only the pricing contract is under test. Candidate eligibility and which
// levels are actually learned have already been resolved by the plan model.
function quote(events, goals, candidateIds, state = {}) {
  return pricePlan(data, state, {events:new Map(events.map(e => [e.key, e])),
    candidates:new Map(candidateIds.map(id => [id, {skill:data.skills[id]}])),
    learned:goals.map(([id, level]) => ({id, row:data.skills[id].levels.find(r => r.level === level)}))});
}

test('grade increments add per skill, cap at five, and round each paid level rather than the cumulative price', () => {
  assert.deepEqual(discountRates, [0, 10, 20, 30, 35, 40]);
  const ids = [20002, 21002]; // 생명의 감각 / 생명의 솜씨
  const offers = [610010102, 610140102, 710090102].map(eid => fixed(cards.get(eid), 20002)); // +1, +2, +1
  const shrimp = cards.get(710550102);
  const plan = quote([...offers, reply(shrimp, '1f')], [[20002, 5]], ids);
  const health = plan.byId.get(20002), optional = plan.byId.get(21002);
  assert.deepEqual([plan.base, plan.total, plan.saved], [1000, 649, 351]); // floor(1000 × .65) would be 650
  assert.equal(health.rate, 35);
  assert.match(health.reason, /요리 교실: \+1단계/);
  assert.deepEqual([...health.levels.values()].map(l => l.total), [0, 65, 162, 292, 454, 649]);
  assert.deepEqual(health.levels.get(2), {base:250, total:162, stepBase:150, stepTotal:97});
  assert.deepEqual([optional.rate, optional.level, optional.total, optional.levels.get(1).total], [20, 0, 0, 160]);
  const capped = quote([...offers, reply(shrimp, '2s'), reply(cards.get(610070101), '2s')], [[20002, 5]], ids);
  assert.deepEqual([capped.byId.get(20002).rate, capped.total, capped.byId.get(21002).rate], [40, 600, 0]);
});

test('a common grade counts once; a real success/failure can change the grade even for the same offered ID', () => {
  const sharedReply = fixed(cards.get(710140102), 20006); // 성공·실패 모두 파괴의 감각 +1
  const grade = row => quote([row], [[20006, 1]], [20006]).byId.get(20006).rate;
  assert.equal(grade(sharedReply), 10);
  assert.equal(grade({...sharedReply, current:{token:'1f'}}), 10);
  const skill = cards.get(710170102); // 에데여 아빠란다!: same ID, +2 on success, raw bounds absent on failure
  const actual = token => quote([reply(skill, token)], [[21007, 1]], [21007]).byId.get(21007);
  assert.equal(actual('1s').total, 160);
  assert.deepEqual([actual('1f').total, actual('1f').uncertain], [200, false]);
});

test('ambiguous merchant quantities do not stack or erase a known grade; the observed badge is absolute, including zero', () => {
  const event = shared.get(16191), skill = 21001;
  const rows = [fixed(cards.get(710030102), skill), reply(event, '1s', 'g')]; // merchant lists this ID at both +1 and +2
  const q = percent => quote(rows, [[skill, 1]], [skill], {discounts:new Map([[skill, percent]])}).byId.get(skill);
  const auto = q(undefined);
  assert.deepEqual([auto.automaticRate, auto.rate, auto.uncertain, auto.total], [10, 10, true, 180]);
  assert.match(auto.reason, /보상군/);
  const zero = q(0), observed = q(35);
  assert.deepEqual([zero.method, zero.automaticRate, zero.rate, zero.total, zero.uncertain], ['observed', 10, 0, 200, false]);
  assert.deepEqual([observed.rate, observed.total], [35, 130]);
  assert.equal(q(15).rate, 10); // not one of the game's badge values
});

test('a mixed reward pool prices only the physically selected member; a stale pool pick never leaks across replies', () => {
  const event = shared.get(16191), ids = [21007, 21008];
  const state = {pool:new Map([['g16191:4s:161914', 21008]])};
  const chosen = quote([reply(event, '4s', 'g')], [[21008, 1]], ids, state);
  assert.deepEqual(ids.map(id => chosen.byId.get(id).rate), [0, 10]);
  assert.equal(chosen.total, 180);
  const changed = quote([reply(event, '3s', 'g')], [], ids, state);
  assert.deepEqual(ids.map(id => changed.byId.get(id).rate), [0, 0]);
  assert.equal(changed.total, 0);
});

test('a hunt rank replaces its combined projection; an original omitted amount differs from an unknown merged amount', () => {
  const id = 20008, common = shared.get(825), grant = common.outcomes[0].success.find(r => r.kind === 'potential' && r.id === id);
  // 825/826/827, separate physical victories on one hard slime request: the
  // raw first row omits both bounds; the other rows explicitly specify 1, 2.
  const event = {...common, tiers:[{tier:1, rewards:[grant]}, {tier:2, rewards:[{...grant, amount:1}]},
    {tier:3, rewards:[{...grant, amount:2}]}]};
  const row = {...fixed(event, id), key:'g825'};
  const byRank = tier => quote([row], [[id, 2]], [id], {hunts:new Map([[825, tier]])}).byId.get(id);
  const pending = byRank(undefined);
  assert.deepEqual([pending.rate, pending.uncertain, pending.total], [0, true, 250]);
  for (const [tier, rate, total] of [[1, 0, 250], [2, 10, 225], [3, 20, 200]]) {
    const q = byRank(tier);
    assert.deepEqual([q.rate, q.uncertain, q.total], [rate, false, total]);
  }
  const notSeen = quote([{...row, included:false}], [], [id], {hunts:new Map([[825, 3]])});
  assert.deepEqual([notSeen.byId.get(id).rate, notSeen.total], [0, 0]);
});
