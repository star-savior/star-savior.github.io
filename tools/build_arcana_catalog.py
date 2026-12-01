"""Export the Korean Arcana guide from prepared, offline release data.

    python tools/build_arcana_catalog.py --tables decoded --strings ko/STRING_COMMON.json

Provide the named tables as UTF-8 JSON row arrays or documents with a Data
array. CLIENT_CONST_TEMPLET.json is a decoded JSON object: only its
Data.Arcana.GradeData is used. No game installation, bundles, network, SDK, or
account are accessed. Inputs are private; only the derived guide is published.

A new revision needs review of the visible roster, its public memory-piece and
limit-break mission entries, and the canonical input digest, including Korean
strings. A named row or an image in the client alone is not release evidence.
"""

import argparse
from collections import defaultdict
from hashlib import sha256
import json
from pathlib import Path

from build_skill_catalog import Korean, indexed, load_rows, plain, write_catalog


BUILD = 279579
DATE = '2026-11-25'
CATALOG_SHA256 = 'ddd914bbf9e6bbe34c1b137cc8fc6156380c64bc75f6379a20faef1e261105cb'
ROWS_SHA256 = '8fb96265471e65141ddf18856a08d2cf218991415b964b39b59a68029afd36ed'
RELEASED = (
    5999901, 5999902, 5999903, 5999904, 5999905, 5999906, 5999907, 5999908,
    5999909, 5999910, 5999911, 5999912, 5999913, 5999914, 5999915, 5999916,
    5999917, 5999918, 5999919, 5999920, 6100101, 6100201, 6100301, 6100601,
    6100701, 6101401, 6101501, 6101801, 6101901, 6102201, 6102601, 6102701,
    6103001, 6103401, 6150601, 7040101, 7100301, 7100501, 7100801, 7100901,
    7101001, 7101101, 7101301, 7101401, 7101601, 7101602, 7101701, 7102001,
    7102101, 7102301, 7102401, 7102501, 7102601, 7102901, 7103101, 7103201,
    7103301, 7103302, 7103901, 7104001, 7104101, 7104201, 7104301, 7104401,
    7104501, 7104601, 7104901, 7105101, 7105201, 7105301, 7105401, 7105501,
    7105601, 7105701, 7105801, 7105901, 7106001, 7106101, 7150101, 7150201,
    7150701, 7150801, 7300101, 7300201, 7300301,
)
CARDS = 'CLIENT_ARCANA_TEMPLET'
GROUPS = 'CLIENT_ARCANA_PROMOTE_GROUP_TEMPLET'
OPTIONS = 'CLIENT_ARCANA_PROMOTE_TEMPLET'
UNIQUES = 'CLIENT_ARCANA_UNIQUE_PROMOTE_TEMPLET'
LEVELS = 'CLIENT_ARCANA_LEVEL_GROUP_TEMPLET'
BONUSES = 'CLIENT_EXPERT_JOURNEY_ARCANA_BONUS_TEMPLET'
SCENARIOS = 'CLIENT_JOURNEY_SCENARIO_TEMPLET'
MISSIONS = 'CLIENT_MISSION_TAB_TEMPLET'
ITEMS = 'CLIENT_NORMAL_ITEM_TEMPLET_1'
STRINGS = 'STRING_COMMON'
CONSTANTS = 'CLIENT_CONST_TEMPLET'
ROW_TABLES = (CARDS, GROUPS, OPTIONS, UNIQUES, LEVELS, BONUSES, SCENARIOS, MISSIONS, ITEMS, STRINGS)

# These are the Korean client option-slot keys, not translations inferred
# from the English-like identifiers (notably BIG_SUCCESS means potency).
TRIGGERS = {
    'PT_JOURNEY_START': ('SI_JOURNEY_START_EFFECT', 'SI_START_JOURNEY'),
    'PT_TRAINNING': ('SI_NORMAL_TR_EFFECT', 'SI_ON_TRAINING'),
    'PT_TRAINNING_TAG': ('SI_RESPONSE_TR_EFFECT', 'SI_ON_RESPONSE_TRAINING'),
    'PT_REQUEST': ('SI_REQUEST_EFFECT', 'SI_ON_REQUEST'),
}
OPTION_NAMES = {
    'PT_START_STAT': 'SI_JOURNEY_START_BONUS',
    'PT_START_COIN': 'SI_JOURNEY_START_COIN',
    'PT_START_PP': 'SI_JOURNEY_START_PP',
    'PT_START_ARCANAPOINT': 'SI_JOURNEY_START_ARCANAPOINT',
    'TRAINING_VALUE_UP': 'SI_JOURNEY_TR_VALUE_UP',
    'TRAINING_SUPPORT_RATE_UP': 'SI_JOURNEY_TR_APPEAR_RATE_UP',
    'TRAINING_BONUS_PP': 'SI_JOURNEY_TR_ADD_PP',
    'TRAINING_FAIL_DOWN': 'SI_JOURNEY_TR_FAIL_RATE_DOWN',
    'TRAINING_BIG_SUCCESS_BONUS': 'SI_JOURNEY_BIG_RESPONSE_TR_VALUE_UP',
    'TRAINING_BONUS_TAG': 'SI_JOURNEY_RESPONSE_TR_ACTIVE_RATE_UP',
    'TRAINING_VALUE_UP_TAG': 'SI_JOURNEY_RESPONSE_TR_ADD_STAT',
    'TRAINING_VALUE_RATE_UP_TAG': 'SI_JOURNEY_RESPONSE_TR_VALUE_UP',
    'TRAINING_EXP_RATE_UP': 'SI_ARCANA_TRAINING_EXP_UP',
    'TRAINING_CONDITION_EFFICIENCY_UP': 'SI_TRAINING_CONDITION_EFFICIENCY_UP',
    'TRAINING_INCREASE_VALUE_UP': 'SI_TRAINING_INCREASE_VALUE_UP',
    'REQUEST_REWARD_COIN_INCREASE': 'SI_REQUEST_REWARD_COIN_INCREASE',
    'REQUEST_SUCCESS_RATE_UP': 'SI_REQUEST_SUCCESS_RATE_UP',
}
SPECIAL_LABELS = {'AST_SE': 'SI_SE_SUPPORT', 'AST_SUPER_ARMOR': 'SI_SUPER_ARMOR_SUPPORT'}


def snapshot_digest(tables):
    digest = sha256()
    for name in sorted((*ROW_TABLES, CONSTANTS)):
        digest.update(name.encode('ascii') + b'\0')
        digest.update(json.dumps(tables[name], ensure_ascii=False, sort_keys=True,
                                 separators=(',', ':'), allow_nan=False).encode('utf-8'))
        digest.update(b'\n')
    return digest.hexdigest()


def main_open(rows):
    return (row for row in rows if row['ContentsTag'] == 'MAIN_OPEN')


def roster(tables):
    visible = indexed((r for r in tables[CARDS] if r.get('View') is True), 'ArcanaId')
    pieces = {r['ItemId'] for r in main_open(tables[ITEMS]) if r['NormalItemSubType'] == 'STN_ARCANA_PIECE'}
    tabs = {r['MissionTabId'] for r in main_open(tables[MISSIONS]) if r['MissionViewType'] == 'MGT_ARCANA_LIMIT'}
    if (tuple(sorted(visible)) != RELEASED or any(
            r.get('ScenarioUnique') or not r['ContentsTag'].startswith('TAG_ARCANA_')
            or r.get('PieceItemId') not in pieces or r.get('ArcanaLimitMissionTabId') not in tabs
            for r in visible.values())):
        raise ValueError('Player-visible cards, piece items or limit-break missions differ from reviewed release')
    return visible


def level_caps(tables):
    levels = defaultdict(set)
    for row in main_open(tables[LEVELS]):
        levels[row['ArcanaGrade']].add(row['ArcanaLevel'])
    result = {}
    for row in tables[CONSTANTS]:
        grade, first, step = row['ArcanaGrade'], row['StartLevel'], row['MaxLevelPerGrade']
        domain = levels[grade]
        caps = list(range(first, max(domain) + 1, step))
        # SI_GUIDE_DESC_30501 explicitly permits three breaks, each +5. The
        # starting cap is NOT the card's initial level; it depends on rarity.
        if (domain != set(range(1, max(domain) + 1)) or len(caps) != 4
                or step != 5 or caps[-1] != max(domain)):
            raise ValueError(f'Inconsistent level or limit-break domain for {grade}')
        result[grade] = [{'stage': stage, 'maxLevel': cap} for stage, cap in enumerate(caps)]
    return result


def change(level, raw, percent=False):
    if not percent:
        return {'level': level, 'value': raw, 'display': f'+{raw}'}
    integer, hundredths = divmod(raw, 100)
    number = f'{integer}.{hundredths:02d}'.rstrip('0').rstrip('.')
    return {'level': level, 'value': raw / 100 if hundredths else integer, 'display': f'+{number}%'}


class ArcanaCatalog:
    def __init__(self, tables):
        self.korean = Korean(tables[STRINGS])
        self.cards = roster(tables)
        self.caps = level_caps(tables)
        self.groups = defaultdict(list)
        for row in main_open(tables[GROUPS]):
            self.groups[row['PromoteGroupId']].append(row['PromoteId'])
        self.options = indexed(main_open(tables[OPTIONS]), 'PromoteId')
        self.uniques = indexed(tables[UNIQUES], 'UniquePromoteId')
        self.scenario, = (r for r in main_open(tables[SCENARIOS]) if r.get('ArcanaBonusGroupId'))
        if self.scenario['ScenarioDifficulty'] != 'SD_HARD':
            raise ValueError('Review the accessibility and scope of advanced Auto Journey')
        self.bonuses = defaultdict(dict)
        for r in main_open(tables[BONUSES]):
            if r['ArcanaBonusGroupId'] != self.scenario['ArcanaBonusGroupId']:
                continue
            bands = self.bonuses[r['PromoteId'], r['ArcanaTag']]
            level = r['ArcanaLevelMin']
            if level in bands:
                raise ValueError(f'Duplicate advanced-mode band at {level}: {r["PromoteId"]}, {r["ArcanaTag"]}')
            bands[level] = (r['ExpertJourneyBonusType'], r['ExpertJourneyBonusValue'])

    def text(self, key, *args):
        return plain(self.korean.values[key].format(*args))

    def effect(self, option, card_stat, maximum):
        eid = option['PromoteId']
        trigger, kind = option['PromoteActiveType'], option['PromoteValueType'].strip()
        heading_key, phase_key = TRIGGERS[trigger]
        explicit_stat = option.get('PromoteStatType')
        target = card_stat if kind in ('TRAINING_VALUE_UP_TAG', 'TRAINING_VALUE_RATE_UP_TAG') else explicit_stat
        stat = self.text(target) if target else None
        name = self.text(OPTION_NAMES[kind], stat) if stat else self.text(OPTION_NAMES[kind])
        unlock, step = option['UnlockLevel'], option['PromotePerLevel']
        flat = option.get('PromoteValue', 0)
        percent = flat == 0
        base = option['PromoteValueRate'] if percent else flat
        increment = option.get('PromoteAddPerValueRate' if percent else 'PromoteAddPerValue', 0)
        if not (1 <= unlock <= maximum and step > 0 and base > 0):
            raise ValueError(f'Option {eid} has no attainable positive effect')
        # The rate field uses hundredths of a percent. TRAINING_BONUS_TAG has
        # a chance-related name, but is a flat, un-percented value in the UI.
        # Integer division is relative to THIS option's unlock, not level 1.
        changes = [change(lv, base + (lv - unlock) // step * increment, percent)
                   for lv in (range(unlock, maximum + 1, step) if increment else (unlock,))]
        effect = {'id': eid, 'kind': 'normal', 'type': kind, 'trigger': self.text(heading_key),
                  'name': name, 'description': f'{self.text(phase_key)} · {name}',
                  'unlock': unlock, 'unit': 'percent' if percent else 'flat', 'changes': changes}
        if stat:
            effect['stat'] = stat
        if unique := self.uniques.get(eid):
            if unique['UniquePromoteActiveType'] != 'UPAT_ARCANA_POINT':
                raise ValueError(f'Unreviewed unique gate for {eid}')
            points = unique['UniquePromoteActiveValue']
            effect['kind'] = 'unique'
            effect['gate'] = {'name': self.text(unique['UniquePromoteTitle']), 'points': points,
                              'description': self.text('SI_JOURNEY_ABOVE_ARCANA_POINT', points)}
            # The shipped unique tooltip formats its base amount. Its stat
            # argument is present only for stat-addressing tooltip templates.
            args = [points]
            if explicit_stat or kind == 'TRAINING_VALUE_UP_TAG':
                args.append(stat)
            effect['description'] = self.text(f'SI_{trigger}_{kind}', *args, changes[0]['display'])
        return effect

    def expert_entry(self, effect, card_stat, maximum):
        # These are a separate mode's OPTION conversion bands, not ordinary
        # Journey procs or cumulative gains. Keep the mode table's own minima
        # explicit instead of treating normal option scaling as a mode bonus.
        bands = self.bonuses.get((effect['id'], card_stat))
        if not bands:
            if effect['kind'] == 'unique':
                return None
            raise ValueError(f'Missing advanced-mode bands for {effect["id"]}, {card_stat}')
        kinds = {kind for kind, _ in bands.values()}
        kind, = kinds
        stat = self.text('SI_POTEN_POINT' if kind == 'ABT_PP' else 'JST_' + kind.removeprefix('ABT_'))
        return {'effectId': effect['id'], 'name': effect['name'], 'stat': stat,
                'tiers': [change(lv, bands[lv][1]) for lv in sorted(bands) if lv <= maximum]}

    def card(self, cid):
        row = self.cards[cid]
        grade, stat = row['ArcanaGrade'], row['ArcanaTag']
        breaks = self.caps[grade]
        maximum = breaks[-1]['maxLevel']
        option_ids = self.groups[row['ArcanaPromoteGroupId']]
        if not option_ids or len(set(option_ids)) != len(option_ids):
            raise ValueError(f'Missing or repeated option binding for card {cid}')
        effects = [self.effect(self.options[i], stat, maximum) for i in option_ids]
        cls, special = row['ArcanaClassTag'], row['ArcanaSpecialTag']
        return {'id': cid, 'name': self.text(row['ArcanaName']), 'owner': self.text(row['ArcanaTitle']),
                'categoryId': row['CharacterCategoryNum'], 'grade': grade, 'stat': self.text(stat),
                'classTag': self.text('SI_SUPPORT_' + cls.split('_', 1)[1]) if cls != 'NONE' else None,
                'specialTag': self.text(SPECIAL_LABELS.get(special, 'SI_SUPPORT_' + special.removeprefix('AST_')))
                if special != 'NONE' else None,
                'maxLevel': maximum, 'limitBreaks': breaks, 'effects': effects,
                'expert': [entry for effect in effects if (entry := self.expert_entry(effect, stat, maximum))]}

    def expert_mode(self):
        return {'name': self.text('SI_EXPERT_AUTO_JOURNEY'), 'scenario': self.text(self.scenario['ScenarioTitle']),
                'difficulty': self.text('SI_HARD'), 'description': self.text('SI_EXPERT_AUTO_JOURNEY_DESC'),
                'requirements': [self.text('SI_EXPERT_AUTO_JOURNEY_TOAST_NEED_CONDITION'),
                                 self.text('SI_EXPERT_AUTO_JOURNEY_TOAST_NEED_CONDITION_02')]}


def build_catalog(tables):
    digest = snapshot_digest(tables)
    if digest != ROWS_SHA256:
        raise ValueError(f'Prepared data do not match reviewed build {BUILD}: {digest}')
    db = ArcanaCatalog(tables)
    return {'build': BUILD, 'date': DATE, 'locale': 'ko', 'catalogSha256': CATALOG_SHA256,
            'rowsSha256': digest, 'expertMode': db.expert_mode(), 'cards': [db.card(cid) for cid in RELEASED]}


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument('--tables', required=True, type=Path, help='Directory of prepared JSON tables')
    parser.add_argument('--strings', type=Path, help='Prepared Korean STRING_COMMON.json (defaults to --tables)')
    parser.add_argument('--output', type=Path, default=Path(__file__).resolve().parents[1] / 'arcana' / 'catalog.json')
    args = parser.parse_args()
    tables = {name: load_rows(args.strings if name == STRINGS and args.strings else args.tables / (name + '.json'))
              for name in ROW_TABLES}
    constants = json.loads((args.tables / (CONSTANTS + '.json')).read_text(encoding='utf-8-sig'))
    tables[CONSTANTS] = constants['Data']['Arcana']['GradeData']
    write_catalog(build_catalog(tables), args.output)


if __name__ == '__main__':
    main()
