"""Build the learning rules for potential rewards actually linked from arcana/events.json.

python tools/build_arcana_potentials.py --tables <prepared Korean 279579 JSON directory>
Only localized guide fields are published, never the original tables. Seeing an event,
receiving its reward, and meeting the requirements to learn a potential are distinct.
"""
import argparse
import json
from collections import defaultdict
from pathlib import Path

from build_skill_catalog import BUILD, Korean, indexed, load_rows, snapshot_digest, write_catalog

ARCANA = Path(__file__).resolve().parents[1] / 'arcana'
TABLES = ('CLIENT_SE_POTENTIAL_TEMPLET', 'CLIENT_POTENTIAL_LEVEL_GROUP_TEMPLET', 'STRING_COMMON')
# The canonical digest also includes the unit table, for category-bound learning rules.
UNIT_TABLE = 'CLIENT_UNIT_TEMPLET_BASE1'
ROWS_SHA256 = '2855b3882f927f05a2d037aa59831d4f1739faff520c2a61921e9dae611e4a8d'


def build(tables, events):
    if events['build'] != BUILD or snapshot_digest(tables) != ROWS_SHA256:
        raise ValueError('Potential definitions or event catalogue do not match the verified release')
    localized = Korean(tables['STRING_COMMON'])

    needed = {}
    for entries in events['cards'].values():
        for event in entries:
            for outcome in event['outcomes']:
                for branch in (outcome['success'], outcome.get('failure', [])):
                    for reward in branch:
                        if reward['kind'] == 'potential':
                            if needed.setdefault(reward['id'], reward['name']) != reward['name']:
                                raise ValueError(f'Conflicting potential names: {reward}')
    definitions = indexed(tables['CLIENT_SE_POTENTIAL_TEMPLET'], 'PotenId')
    levels = defaultdict(list)
    for row in tables['CLIENT_POTENTIAL_LEVEL_GROUP_TEMPLET']:
        levels[row['PotenLevelGroupId']].append(row)
    categories = {r['CharacterCategoryNum'] for r in tables[UNIT_TABLE] if r['m_NKM_UNIT_TYPE'] == 'NUT_SAVIOR'}
    skills = {}
    for pid, name in sorted(needed.items()):
        raw = definitions[pid]
        if name != localized(raw['PotenName']):
            raise ValueError(f'Event and learning tables disagree about {pid}')
        audience = raw['LevelUpRoleType']
        result = {'name': name}
        if audience == 'PLR_UNIT':
            category = raw['CharacterCategoryNum']
            if category not in categories:
                raise ValueError(f'Unknown character category {category} for {pid}')
            result['categoryId'] = category
        elif audience == 'PLR_PUBLIC':
            result['role'] = '공용'
        else:
            result['role'] = localized('NURT_' + audience.removeprefix('PLR_'))
        rows = sorted(levels[raw['PotenLevelGroupId']], key=lambda r: r['PotenLevelValue'])
        if not rows or [r['PotenLevelValue'] for r in rows] != list(range(1, len(rows) + 1)):
            raise ValueError(f'Invalid potential levels for {pid}')
        result['levels'] = [{'level': r['PotenLevelValue'], 'points': r['PotenLevelUpReqPP'],
                             'description': localized(r['PotenLevelDesc'])} for r in rows]
        skills[pid] = result
    return {'build': BUILD, 'rowsSha256': ROWS_SHA256, 'skills': skills}


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument('--tables', required=True, type=Path)
    parser.add_argument('--events', type=Path, default=ARCANA / 'events.json')
    parser.add_argument('--output', type=Path, default=ARCANA / 'potentials.json')
    args = parser.parse_args()
    tables = {k: load_rows(args.tables / (k + '.json')) for k in (*TABLES, UNIT_TABLE)}
    write_catalog(build(tables, json.loads(args.events.read_bytes())), args.output)


if __name__ == '__main__':
    main()
