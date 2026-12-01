"""Publish the Korean normal Journey's training-to-combat conversion (build 279579).

    python tools/build_planner_graduation.py --tables decoded

The private input directory contains UTF-8 CLIENT_* JSON tables and STRING_COMMON.json
(or pass --strings). For CLIENT_CONST_TEMPLET.json only Data.JourneyStat is needed.
The pinned rows supply the coefficients, released heroes' roles, difficulty caps
and Korean labels. AXES identifies the five combat destinations and their units.

Rule references (archived offline client, not part of the public data):
  NKM StatFactorBundle (decompiled lines 18200–18216) and NKCStellarMemory's
  Journey attribute tooltip (307416–307448; consumed at 386918–386943) apply the
  role coefficient then truncate each native stat; neither reads character level.
  NKMConstTemplet (29450–29476) reads each Multiply* destination as basis points.
  The NKM percentage helpers (32546–32554) and NKC stat formatter (329621–329627)
  distinguish native integers from percentage points. See graduation.js for order.
  NKMStatGradeTemplet (30208–30225) selects the last threshold <= the entered
  attribute for its letter badge. The score multiplier does not alter combat.
  The equipped-unit preview uses the hero's level and gear (NKC 307252–307276,
  307451–307460), not the archive's fame level as an independent equipment bonus.
  SI_FAME_LEVEL_DESC describes fame in the separate archive/Journey-level context.

Example: with 힘/체력/인내/집중/보호 = 15/6/6/25/50, the five contributions are
12, 39, 3, 1%, 2% for 니엘 (1000) and 16, 36, 2, 1%, 2% for 아세라 (1001).
These are before other stat factors, not a prediction of an event or final unit stats.
"""
import argparse
import json
from pathlib import Path

from build_skill_catalog import (
    BUILD, CATALOG_SHA256, RELEASED, Korean, indexed, load_rows, snapshot_digest, write_catalog,
)

UNITS = 'CLIENT_UNIT_TEMPLET_BASE1'
ROLES = 'CLIENT_JOURNEY_STAT_ROLE_TYPE_TEMPLET'
SCENARIOS = 'CLIENT_JOURNEY_SCENARIO_TEMPLET'
GRADES = 'CLIENT_STAT_GRADE_TEMPLET'
CONSTANTS = 'CLIENT_CONST_TEMPLET'
STRINGS = 'STRING_COMMON'
ROWS_SHA256 = '138afb6d3f6f41e4a0339ee2d54a3389eeea57b039a7260bd8413ba2cc8e2175'
AXES = (
    ('Power', 'NST_ATK', ''), ('Health', 'NST_HP', ''), ('Endurance', 'NST_DEF', ''),
    ('Focus', 'NST_RATE_EFFECT_HIT', '%'), ('Protect', 'NST_RATE_EFFECT_EVADE', '%'),
)
NORMAL_SCENARIOS = {1: 'SD_EASY', 2: 'SD_NORMAL', 3: 'SD_HARD'}


def grade_bands(rows, attributes, cap):
    # All five released axes share one ladder. Avoid duplicating it and never
    # publish ranks above the highest attainable normal Journey value.
    ladders = {tuple(sorted((r['StatValue'], r['StatGrade']) for r in rows
                            if r['StatType'] == axis['key'] and r['StatValue'] <= cap))
               for axis in attributes}
    if len(ladders) != 1:
        raise ValueError('Review per-attribute grade bands')
    return [{'min': threshold, 'name': rank.removeprefix('SG_').replace('_PLUS', '+')}
            for threshold, rank in ladders.pop()]


def build(tables):
    actual = snapshot_digest(tables)
    if actual != ROWS_SHA256:
        raise ValueError(f'Graduation data do not match reviewed build {BUILD}: {actual}')
    ko = Korean(tables[STRINGS])
    attributes = []
    for axis, stat, unit in AXES:
        key = 'JST_' + axis.upper()
        destinations = tables[CONSTANTS]['Multiply' + axis]
        if set(destinations) != {stat} or destinations[stat] <= 0:
            raise ValueError(f'Review the combat destinations and units for {key}')
        attributes.append({'key': key, 'name': ko(key), 'stat': stat, 'statName': ko(stat),
                           'unit': unit, 'coefficient': destinations[stat]})

    playable = indexed((r for r in tables[UNITS] if r['m_NKM_UNIT_TYPE'] == 'NUT_SAVIOR'), 'm_UnitID')
    if tuple(sorted(playable)) != RELEASED:
        raise ValueError('The playable roster differs from the reviewed character guide')
    role_rows = indexed((r for r in tables[ROLES] if r['ContentsTag'] == 'MAIN_OPEN'), 'JourneyStatRoleType')
    unit_roles, roles = {}, {}
    for uid in RELEASED:
        hero = playable[uid]
        # The native R/null-role branch gives no conversion. All released heroes here are SR/SSR.
        if hero['UnitGrade'] not in ('SR', 'SSR'):
            raise ValueError(f'Review graduation eligibility for {uid}')
        role = hero['JourneyStatRoleType']
        unit_roles[uid] = role
        if role not in roles:
            roles[role] = {'name': ko(hero['m_NKM_UNIT_ROLE_TYPE']),
                           'multipliers': [role_rows[role]['Multiply' + axis] for axis, _, _ in AXES]}

    # The invitation group's three published difficulties only, not the tutorial or advanced Auto bonuses.
    ordinary = indexed((r for r in tables[SCENARIOS] if r['ContentsTag'] == 'MAIN_OPEN'
                        and r['ScenarioGroupId'] == 1 and r.get('IsOldInvitation')), 'ScenarioId')
    if {sid: r['ScenarioDifficulty'] for sid, r in ordinary.items()} != NORMAL_SCENARIOS:
        raise ValueError('Review normal Journey scenario availability')
    difficulties = [{'id': sid, 'code': code, 'name': ko('SI_' + code.removeprefix('SD_')),
                     'max': ordinary[sid]['JourneyStatMaxLimit']} for sid, code in NORMAL_SCENARIOS.items()]
    return {'build': BUILD, 'source': {'catalogSha256': CATALOG_SHA256, 'rowsSha256': actual},
            'attributes': attributes, 'difficulties': difficulties, 'roles': roles, 'unitRoles': unit_roles,
            'bands': grade_bands(tables[GRADES], attributes, max(d['max'] for d in difficulties))}


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument('--tables', type=Path, required=True, help='Directory of decoded 279579 JSON tables')
    parser.add_argument('--strings', type=Path, help='Korean STRING_COMMON.json (defaults to --tables)')
    parser.add_argument('--output', type=Path,
                        default=Path(__file__).resolve().parents[1] / 'planner' / 'graduation.json')
    args = parser.parse_args()
    tables = {k: load_rows(args.tables / (k + '.json')) for k in (UNITS, ROLES, SCENARIOS, GRADES)}
    tables[STRINGS] = load_rows(args.strings or args.tables / (STRINGS + '.json'))
    tables[CONSTANTS] = json.loads((args.tables / (CONSTANTS + '.json')).read_bytes())['Data']['JourneyStat']
    write_catalog(build(tables), args.output)


if __name__ == '__main__':
    main()
