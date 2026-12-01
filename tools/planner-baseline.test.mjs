import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {heroBase,passiveOptions} from '../planner/base-stats.js';
const db=JSON.parse(readFileSync(new URL('../planner/baseline.json',import.meta.url),'utf8'));
const values=(...args)=>{const s=heroBase(db,...args);return [s.NST_RATE_CRITICAL,s.NST_RATE_CRITICAL_DAMAGE,s.NST_TURN_SPEED]};

test('the two Luna editions keep separate innate speed and resonance effects without gear',()=>{
  assert.deepEqual(values(1003,0),[5,50,93]);
  assert.deepEqual(values(1003,10),[14,68,93]);
  assert.deepEqual(values(1045,10),[5,50,95]);
});
test('native passive level one is not zero and blossom replaces rather than stacks its old row',()=>{
  assert.deepEqual(values(1015,0),[5,65,90]);
  assert.deepEqual(values(1015,0,4),[5,75,90]);
  assert.deepEqual(values(1506,10,4,false),[29,50,94]);
  assert.deepEqual(values(1506,10,4,true),[32,50,94]);
  assert.deepEqual(passiveOptions(db,1506,true).levels,[4]);
});
