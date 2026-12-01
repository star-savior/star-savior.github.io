"""Publish three equipment-free Savior sheet stats from offline build 279579.

    python tools/build_planner_baseline.py --tables decoded

Inputs are the private UTF-8 CLIENT_* JSON tables below; for CLIENT_CONST_TEMPLET
only Data.Battle.StatDataCap is needed. No client, network or account is used.
units is the edition's m_StatStrID template, not an estimate from its role. Rates
are in percentage points: 5000 is a sheet bonus of 50%, i.e. 150% of normal
critical-hit damage before target/skill effects. Add the ordinary 100% only when
showing the *full multiplier*, never to either the sheet or a Journey modifier.

Archived offline rule references (current numbers come only from pinned tables):
* NKM 18235–18259 loads the base and per-level/synchro factors; 18171–18196
  separates resonance, star grade, favor, gear, potential and passive factors.
  Growth, synchro, star grade and favor do not change these three released stats.
* NKM.Templets 28321–28326,28443–28459 sums resonance StatData through the
  acquired grade, stopping at UnlockLevel. An effective grade here means its
  unit-level requirement is met; it does not auto-add training or potential.
* NKM 18219–18231 and Star.Templets 29219–29226,29515–29529 use the equipped
  skill slot's ONE level row for passive stats, not all preceding levels or any
  SkillLevelSE trigger. NKC 277705–277731 previews unique passive as limit+1;
  SI_GUIDE_DESC_11101 explains the three breaks. The blossom template switches
  the stat/skill references (Star.Templets 32807–32812). All eight native stat
  row swaps preserve this trio; two change a passive. Blossom requires all
  breaks (SI_UNIT_LIMIT_BREAK_ENFORCE_BLOSSOM_INFORM), so publish only its Lv4.
* NKC 268054–268065,268103–268109,329621–329627 shows native rates /100;
  NKM.Templets 32534–32554 maps speed rate to speed and rates /10000 in math.
  NKM 16776–16794 uses 1 + critical bonus; 17955–17981,18080–18095 floors
  and caps the final sum. In this projection Journey's NV speed rate would
  scale the base plus resonance speed, not a flat potential in the same layer.
  No released planner potential currently grants unconditional NV speed rate.
* Team leader (+10 speed, SI_GUIDE_DESC_110301), equipment, account facilities,
  other units, combat-only effects, and mode-specific overrides are not innate.
"""
import argparse
from collections import defaultdict
import json
from pathlib import Path

from build_skill_catalog import BUILD, CATALOG_SHA256, RELEASED, indexed, load_rows, snapshot_digest, write_catalog

UNITS = 'CLIENT_UNIT_TEMPLET_BASE1'
BASE = 'CLIENT_UNIT_STAT_TEMPLET1'
GROWTH = 'CLIENT_STAT_ADD_PER_LEVEL1'
SYNCHRO = 'CLIENT_SYNCHRO_LEVEL_TEMPLET'
STAR = 'CLIENT_STAR_GRADE_TEMPLET'
FAVOR = 'CLIENT_FAVOR_TEMPLET'
BLOSSOM = 'CLIENT_BLOSSOM_TEMPLET'
RESONANCE = 'CLIENT_RESONANCE_TEMPLET'
LIMIT = 'CLIENT_LIMIT_BREAK_TEMPLET'
SKILLS = 'CLIENT_SKILL_TEMPLET_1'
LEVELS = 'CLIENT_SKILL_LEVEL_GROUP_TEMPLET_1'
CONST = 'CLIENT_CONST_TEMPLET'
TABLES = (UNITS, BASE, GROWTH, SYNCHRO, STAR, FAVOR, BLOSSOM, RESONANCE, LIMIT, SKILLS, LEVELS)
ROWS_SHA256 = '4f41ac47014e42a198ff61895c3ad291b001597514b9f675e67306919f9dd34d'
CHANCE, DAMAGE, SPEED = 'NST_RATE_CRITICAL', 'NST_RATE_CRITICAL_DAMAGE', 'NST_TURN_SPEED'
SPEED_RATE = 'NST_NV_RATE_TURN_SPEED'
METRICS = (CHANCE, DAMAGE, SPEED)


def grouped(rows, field):
    groups = defaultdict(list)
    for row in rows:
        groups[row[field]].append(row)
    return groups


def displayed(stat, native):
    if stat == SPEED:
        return native
    return native // 100 if native % 100 == 0 else native / 100


def selected(data):
    if data.get(SPEED_RATE):
        raise ValueError('A reviewed pre-Journey factor now contributes a speed rate')
    return {k: displayed(k, data[k]) for k in METRICS if data.get(k)}


def stat_list(rows, key='StatType', value='StatValue'):
    totals = defaultdict(int)
    for row in rows:
        totals[row[key]] += row[value]
    return selected(totals)


def passive_levels(names, skills, groups, expected):
    # The dedicated unique slot is the only native stat passive on these rosters.
    passive, = (skills[n] for n in names if skills[n]['m_NKM_SKILL_TYPE'] in ('NST_PASSIVE', 'NST_UNIQUE_PASSIVE'))
    rows = sorted(groups[passive['SkillLevelGroup']], key=lambda r: r['SkillLevelValue'])
    if [r['SkillLevelValue'] for r in rows] != list(range(1, expected + 1)):
        raise ValueError(f'Review passive levels for {passive["m_SkillStrID"]}')
    return [stat_list(r.get('SkillLevelStat', []), 'SkillLevelStatType', 'SkillLevelStatRate') for r in rows]


def build(tables):
    actual = snapshot_digest(tables)
    if actual != ROWS_SHA256:
        raise ValueError(f'Baseline inputs do not match reviewed build {BUILD}: {actual}')
    editions = indexed((r for r in tables[UNITS] if r['m_NKM_UNIT_TYPE'] == 'NUT_SAVIOR'), 'm_UnitID')
    if tuple(sorted(editions)) != RELEASED:
        raise ValueError('Review the released edition IDs before publishing')
    templates = indexed(tables[BASE], 'm_StatStrID')
    growth = indexed(tables[GROWTH], 'StatAddPerLevelStrID')
    blossoms = indexed(tables[BLOSSOM], 'UnitId')
    resonance = grouped(tables[RESONANCE], 'UnitId')
    limits = grouped(tables[LIMIT], 'UnitId')
    skills = indexed(tables[SKILLS], 'm_SkillStrID')
    levels = grouped(tables[LEVELS], 'SkillLevelGroupID')

    if (any(selected(r.get('StatAddPerLevelData', {})) for r in tables[SYNCHRO]) or
            any(stat_list(r.get(field, [])) for table, field in ((STAR, 'StatData'), (FAVOR, 'FavorRewardStat'))
                for r in tables[table] if r['UnitId'] in editions)):
        raise ValueError('A formerly irrelevant progression factor changes the sheet')

    units, milestones, passives = {}, {}, {}
    for uid in RELEASED:
        hero = editions[uid]
        row = templates[hero['m_StatStrID']]
        units[uid] = selected(row['m_StatData'])
        if set(units[uid]) != set(METRICS):
            raise ValueError(f'Missing native base stats for {uid}')
        blossom = blossoms.get(uid)
        if blossom and selected(templates[blossom['BlossomStatStrId']]['m_StatData']) != units[uid]:
            raise ValueError(f'Blossoming changes the native base trio for {uid}')
        forms = (row, templates[blossom['BlossomStatStrId']]) if blossom else (row,)
        if any(selected(growth[f['m_StatAddPerLevelStrID']]['StatAddPerLevelData']) for f in forms):
            raise ValueError(f'Unit-level input required for {uid}')

        ranks = sorted(resonance[uid], key=lambda r: r['ResonanceGrade'])
        if [(r['ResonanceGrade'], r['UnlockLevel']) for r in ranks] != [(i, i * 20) for i in range(1, 11)]:
            raise ValueError(f'Review resonance rank and level gates for {uid}')
        changes = [{'grade': r['ResonanceGrade'], 'stat': stat, 'value': value}
                   for r in ranks for stat, value in stat_list(r['StatData']).items()]
        if changes:
            milestones[uid] = changes

        breaks = sorted(r['LimitGrade'] for r in limits[uid])
        if breaks != [1, 2, 3]:
            raise ValueError(f'Review attainable limit breaks for {uid}')
        max_level = breaks[-1] + 1
        ordinary = passive_levels(hero['m_listSkill'], skills, levels, max_level)
        flower = passive_levels(blossom['BlossomListSkill'], skills, levels, max_level)[-1] if blossom else None
        affected = set().union(*ordinary, flower or {})
        if affected:
            stat, = affected  # The current five affected editions each change one stat.
            entry = {'stat': stat, 'levels': [level.get(stat, 0) for level in ordinary]}
            if flower is not None and flower.get(stat, 0) != entry['levels'][-1]:
                entry['blossom'] = flower.get(stat, 0)
            passives[uid] = entry

    return {'build': BUILD, 'source': {'catalogSha256': CATALOG_SHA256, 'rowsSha256': actual},
            'caps': selected(tables[CONST]), 'units': units, 'resonance': milestones, 'passives': passives}


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument('--tables', type=Path, required=True, help='Directory of decoded 279579 JSON tables')
    parser.add_argument('--output', type=Path, default=Path(__file__).resolve().parents[1] / 'planner' / 'baseline.json')
    args = parser.parse_args()
    tables = {name: load_rows(args.tables / (name + '.json')) for name in TABLES}
    tables[CONST] = json.loads((args.tables / (CONST + '.json')).read_bytes())['Data']['Battle']['StatDataCap']
    write_catalog(build(tables), args.output)


if __name__ == '__main__':
    main()
