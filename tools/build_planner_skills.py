"""Export learnable Korean Journey potentials from prepared 279579 tables.

    python tools/build_planner_skills.py --tables <private decoded directory>

Run after build_planner_sources.py. Only abilities linked by the reviewed planner
sources or public Arcana events are exported, not the full potential table.
`points` is the base PP for that step, before any discount. `modifiers` is the
whole contribution at that level, not an increment over the previous level.
`effectTags` groups actual permanent or triggered effects for card discovery;
unlike `modifiers`, these labels must never be used to calculate sheet stats.
"""
import argparse
from collections import defaultdict
import json
from pathlib import Path

from build_skill_catalog import (BUILD, CATALOG_SHA256, DATE, RELEASED, Korean, indexed,
                                 load_rows, snapshot_digest, write_catalog)

SITE = Path(__file__).resolve().parents[1]
POTENTIALS = 'CLIENT_SE_POTENTIAL_TEMPLET'
LEVELS = 'CLIENT_POTENTIAL_LEVEL_GROUP_TEMPLET'
SIGNALS = 'CLIENT_SE_TEMPLET_POTEN'
BUFFS = 'CLIENT_BUFF_TEMPLET'
STATS = 'CLIENT_STAT_TYPE_TEMPLET'
UNITS = 'CLIENT_UNIT_TEMPLET_BASE1'
STRINGS = 'STRING_COMMON'
TABLES = (POTENTIALS, LEVELS, SIGNALS, BUFFS, STATS, UNITS, STRINGS)
ROWS_SHA256 = '2c8e91a0259601230e8ac8580865c6b96ff302286f348b0cf58a6f0fb90bdb8a'
# Pin the reachable ID union separately: MAIN_OPEN alone includes definitions
# that none of the reviewed Savior, Arcana or scenario sources actually grant.
SELECTION_SHA256 = '6938d0e256eab44ff722788e1c6074eab298fe68b7d7aada464cff1e5794f96a'

# Keep the planner's flat and percentage columns distinct even when a given
# loadout only has a training contribution or has no hit/evasion modifier.
FLAT_BASE = ('NST_ATK', 'NST_HP', 'NST_DEF', 'NST_TURN_SPEED')
RATE_BASE = ('NST_NV_RATE_ATK', 'NST_NV_RATE_HP', 'NST_NV_RATE_DEF', 'NST_NV_RATE_TURN_SPEED',
             'NST_RATE_CRITICAL', 'NST_RATE_CRITICAL_DAMAGE', 'NST_RATE_EFFECT_HIT',
             'NST_RATE_EFFECT_EVADE', 'NST_RATE_HIT', 'NST_RATE_EVADE')
# No stand-alone display label for the first two in STRING_COMMON; the third
# changes *maximum* toughness, not current toughness. Use the level's wording.
LEVEL_LABELS = {
    'NST_RATE_PREEMPTIVE_DEFEND': ('선제 방어 발생 확률', 'SI_POTEN_DESC_PASSIVE_30006_01'),
    'NST_RATE_DAMAGE_VAMPIRISM': ('생명력 흡수율', 'SI_POTEN_STAT_DESC_RRATE_DAMAGE_VAMPIRISM'),
    'NST_SUPER_ARMOR': ('강인도 최대치', 'SI_POTEN_STAT_DESC_SUPER_ARMOR'),
}
# The deck filter groups flat/rate bonuses by what changes, not what triggers
# or scales the effect. In particular, turn speed is not action gauge.
EFFECT_GROUPS = {
    'NST_NV_RATE_ATK': '공격력', 'NST_NV_RATE_HP': '최대 생명력', 'NST_NV_RATE_DEF': '방어력',
    'NST_RATE_CRITICAL_DAMAGE_REDUCE': '치명타 피해 저항',
    'NST_RATE_DAMAGE_UP_SKILL_SPECIAL': '피해 증가', 'NST_RATE_DAMAGE_UP_ADJUST_MOON': '피해 증가',
    'NST_RATE_DAMAGE_VAMPIRISM': '생명력 회복',
}
BUFF_ACTIONS = {
    'AddDamage': '연쇄 피해', 'Barrier': '보호막', 'Heal': '생명력 회복',
    'NovaForceUp': '노바 포스', 'SpeedGaugeUp': '행동 게이지', 'EnforceSkill': '추가 행동',
}
LEARNING_RULES = {
    'learn': 'SI_GUIDE_DESC_50402', 'discount': 'SI_GUIDE_DESC_50405',
    'role': 'SI_GUIDE_DESC_50407', 'category': 'SI_GUIDE_DESC_50408',
    'scenario': 'SI_JOURNEY_JOURNEY_POTEN_ONLY_ONE',
}


def public_ids(sources, events):
    if sources['build'] != BUILD or events['build'] != BUILD:
        raise ValueError('Planner sources and Arcana events must be from the reviewed release')
    ids = set(sources['potentialIds'])
    for card in events['cards'].values():
        for event in card:
            for outcome in event['outcomes']:
                for branch in ('success', 'failure'):
                    ids.update(r['id'] for r in outcome.get(branch, ()) if r['kind'] == 'potential')
    return sorted(ids)


def audience(row, heroes, text):
    role = row['LevelUpRoleType']
    if role == 'PLR_PUBLIC':
        return {'role': '공용'}
    if role == 'PLR_UNIT':
        category = row['CharacterCategoryNum']
        if not any(h['CharacterCategoryNum'] == category for h in heroes):
            raise ValueError(f'No released Savior for category {category}')
        return {'categoryId': category}
    role_key = 'NURT_' + role.removeprefix('PLR_')
    if not any(h['m_NKM_UNIT_ROLE_TYPE'] == role_key for h in heroes):
        raise ValueError(f'No released Savior for role {role}')
    return {'role': text(role_key)}


def project_level(row, stat_units, signals, buffs, text):
    modifiers = []
    for entry in row.get('PotenLevelStat', ()):
        stat = entry['PotenLevelStatType']
        if set(entry) == {'PotenLevelStatType', 'PotenLevelStatRate'}:
            # Source rates are basis points; send ordinary percentages to JS.
            rate = entry['PotenLevelStatRate']
            value, unit = (rate / 100 if rate % 100 else rate // 100), '%'
        elif set(entry) == {'PotenLevelStatType', 'PotenLevelStatValue'}:
            value, unit = entry['PotenLevelStatValue'], ''
        else:
            raise ValueError(f'Unreviewed native modifier for {stat}')
        if stat_units.setdefault(stat, unit) != unit:
            raise ValueError(f'Conflicting display units for {stat}')
        modifiers.append({'stat': stat, 'value': value})

    result = {'level': row['PotenLevelValue'], 'points': row['PotenLevelUpReqPP'],
              'description': text(row['PotenLevelDesc']), 'modifiers': modifiers}
    # Special effects execute on combat events. Never sum their buff stats,
    # probabilities, stacks, healing, damage, or gauge changes as base stats.
    for code in row.get('PotenLevelSe', ()):
        signal = signals[code]
        trigger = signal['m_Condition']['m_ActiveType']
        if not trigger or (trigger == 'NSEAT_BATTLE_START' and
                           (signal['m_BuffLifeTurn'] <= 0 or buffs[signal['m_BuffStrID']].get('TurnInfinite'))):
            raise ValueError(f'Unreviewed persistent or untriggered signal: {code}')
        result['hasTriggeredEffect'] = True
    return result


def stat_name(key, text):
    if key in LEVEL_LABELS:
        name, level_key = LEVEL_LABELS[key]
        if not text.values[level_key].startswith(name):
            raise ValueError(f'{key} does not match the reviewed level wording')
        return name
    return text(key)


def effect_tags(rows, signals, buffs, text):
    stats = {entry['PotenLevelStatType'] for row in rows for entry in row.get('PotenLevelStat', ())}
    tags = set()
    for key in {signals[code]['m_BuffStrID'] for row in rows for code in row.get('PotenLevelSe', ())}:
        buff = buffs[key]
        stats.update(entry['NKM_STAT_TYPE'] for entry in buff.get('Stats', ()))
        tags.update(label for flag, label in BUFF_ACTIONS.items() if buff.get(flag))
    tags.update(EFFECT_GROUPS.get(stat) or stat_name(stat, text) for stat in stats)
    return sorted(tags)


def build(tables, sources, events):
    digest = snapshot_digest(tables)
    if digest != ROWS_SHA256:
        raise ValueError(f'Prepared potential tables do not match build {BUILD}: {digest}')
    ids = public_ids(sources, events)
    selection = snapshot_digest({'potentialIds': ids})
    if selection != SELECTION_SHA256:
        raise ValueError(f'Unexpected public potential source IDs: {selection}')
    text = Korean(tables[STRINGS])
    definitions = indexed((r for r in tables[POTENTIALS] if r['ContentsTag'] == 'MAIN_OPEN'), 'PotenId')
    signals = indexed((r for r in tables[SIGNALS] if r['ContentsTag'] == 'MAIN_OPEN'), 'm_SEStrID')
    buffs = indexed(tables[BUFFS], 'm_BuffStrID')
    heroes = [r for r in tables[UNITS] if r['m_UnitID'] in RELEASED and r['m_NKM_UNIT_TYPE'] == 'NUT_SAVIOR']
    levels = defaultdict(list)
    for row in tables[LEVELS]:
        if row['ContentsTag'] == 'MAIN_OPEN':
            levels[row['PotenLevelGroupId']].append(row)

    stat_units = dict.fromkeys(FLAT_BASE, '') | dict.fromkeys(RATE_BASE, '%')
    native = {r['StatType'] for r in tables[STATS] if r['ContentsTag'] == 'MAIN_OPEN'}
    if not stat_units.keys() <= native:
        raise ValueError('Missing public combat stat definitions')
    skills = {}
    for pid in ids:
        definition = definitions[pid]
        rows = sorted(levels[definition['PotenLevelGroupId']], key=lambda r: r['PotenLevelValue'])
        if not rows or [r['PotenLevelValue'] for r in rows] != list(range(1, len(rows) + 1)):
            raise ValueError(f'Missing or ambiguous levels for potential {pid}')
        skills[pid] = {'name': text(definition['PotenName']), **audience(definition, heroes, text),
                       'effectTags': effect_tags(rows, signals, buffs, text),
                       'levels': [project_level(r, stat_units, signals, buffs, text) for r in rows]}
    return {'build': BUILD, 'date': DATE, 'locale': 'ko',
            'source': {'catalogSha256': CATALOG_SHA256, 'rowsSha256': digest,
                       'selectionSha256': selection},
            'learningRules': {name: text(key) for name, key in LEARNING_RULES.items()},
            'stats': {key: {'name': stat_name(key, text), 'unit': unit} for key, unit in stat_units.items()},
            'skills': skills}


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument('--tables', required=True, type=Path, help='Private directory of prepared 279579 tables')
    parser.add_argument('--sources', type=Path, default=SITE / 'planner/sources.json')
    parser.add_argument('--events', type=Path, default=SITE / 'arcana/events.json')
    parser.add_argument('--output', type=Path, default=SITE / 'planner/skills.json')
    args = parser.parse_args()
    tables = {name: load_rows(args.tables / f'{name}.json') for name in TABLES}
    result = build(tables, json.loads(args.sources.read_bytes()), json.loads(args.events.read_bytes()))
    write_catalog(result, args.output)


if __name__ == '__main__':
    main()
