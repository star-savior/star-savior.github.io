"""Export the Korean combat guide from an already prepared, offline release snapshot.

    python tools/build_skill_catalog.py --tables decoded --strings ko/STRING_COMMON.json

Each named table is a UTF-8 JSON document with a Data array. Older numeric-key
objects and JSONC localization are accepted too. The inputs are *not* shipped
with the website. No installation, game process, network, credentials or SDK is
used. --output defaults to characters/catalog.json next to the tools directory.

For a new release, review the public roster (including edition IDs), update the
release identity and pin the SHA-256 of the canonical row arrays. The digest
below covers every input, including Korean localization: similar-looking text
from a different build is not a substitute. Table hashes do not depend on file
indentation, BOMs, or the extraction tool's document wrappers.
"""

import argparse
from collections import defaultdict
from dataclasses import dataclass, field
from hashlib import sha256
from html import unescape
import json
from pathlib import Path
import re


BUILD = 279579
DATE = '2026-11-25'
CATALOG_SHA256 = 'ddd914bbf9e6bbe34c1b137cc8fc6156380c64bc75f6379a20faef1e261105cb'
ROWS_SHA256 = 'f6665c77525b729e6d8153aaf3a109131176e8a64303240df4e9346d950e8ec5'
# A new raw savior-shaped row is not permission to publish an unreleased unit.
RELEASED = (
    1000, 1001, 1002, 1003, 1005, 1008, 1009, 1010, 1011, 1013, 1014, 1015,
    1016, 1017, 1018, 1019, 1020, 1021, 1023, 1024, 1025, 1026, 1027, 1029,
    1030, 1031, 1032, 1033, 1034, 1039, 1040, 1041, 1042, 1043, 1044, 1045,
    1046, 1049, 1051, 1052, 1053, 1054, 1055, 1056, 1057, 1058, 1059, 1060,
    1061, 1501, 1502, 1506, 1507, 1508, 1509, 1510, 1511, 3001, 3002, 3003,
)
TABLES = (
    'CLIENT_UNIT_TEMPLET_BASE1', 'CLIENT_DICTIONARY_UNIT_TEMPLET',
    'CLIENT_SKILL_TEMPLET_1', 'CLIENT_SKILL_LEVEL_GROUP_TEMPLET_1',
    'CLIENT_SE_TEMPLET_SKILL_1', 'CLIENT_SE_TEMPLET_NOVA_BURST',
    'CLIENT_NOVA_BURST_TEMPLET', 'CLIENT_BLOSSOM_TEMPLET', 'CLIENT_BUFF_TEMPLET',
    'CLIENT_BUFF_RANDOM_TEMPLET', 'CLIENT_NORMAL_ITEM_TEMPLET_1',
    'CLIENT_BATTLE_EFFECT_TEMPLET', 'CLIENT_SE_TEMPLET_BATTLE_EFFECT',
    'CLIENT_JOURNEY_ITEM_TEMPLET_1', 'CLIENT_JOURNEY_EVENT_TEMPLET',
    'CLIENT_JOURNEY_REWARD_TEMPLET', 'STRING_COMMON',
)
SLOT_LABELS = ('SI_SKILL1', 'SI_SKILL2', 'SI_SKILL3', 'SI_UNIQUE_PASSIVE')
NOVA_SLOTS = (
    ('Attack', 'NSI_SKILL_1_ATTACK'), ('Special', 'NSI_SKILL_2_SPECIAL'),
    ('Hyper', 'NSI_SKILL_3_HYPER'),
)
ACTIVATION = {'NST_ACTIVE': 'SI_SKILL_INFO_ACTIVE', 'NST_REACT': 'SI_SKILL_INFO_PASSIVE',
              'NST_UNIQUE_PASSIVE': 'SI_SKILL_INFO_PASSIVE'}
JSON_STRING = r'"(?:[^"\\]|\\.)*"'
COMMENTS = re.compile(JSON_STRING + r'|//[^\r\n]*|/\*[\s\S]*?\*/')
TRAILING_COMMA = re.compile(JSON_STRING + r'|,(?=\s*[}\]])')
RICH_TAGS = re.compile(r'</?(?:b|i|u)>|</color>|<color=[#\w]+>', re.I)
GOLD = re.compile(r'<color=#DD982C>(.*?)</color>', re.I | re.S)


def load_rows(path):
    text = path.read_text(encoding='utf-8-sig')
    try:
        data = json.loads(text)
    except json.JSONDecodeError:
        keep_string = lambda m: m[0] if m[0].startswith('"') else ''
        data = json.loads(TRAILING_COMMA.sub(keep_string, COMMENTS.sub(keep_string, text)))
    if isinstance(data, dict):
        data = data['Data'] if 'Data' in data else [data[str(i)] for i in range(len(data))]
    if not isinstance(data, list):
        raise ValueError(f'Expected rows in {path.name}')
    return data


def snapshot_digest(tables):
    digest = sha256()
    for name in sorted(tables):
        digest.update(name.encode('ascii') + b'\0')
        digest.update(json.dumps(tables[name], ensure_ascii=False, sort_keys=True,
                                 separators=(',', ':'), allow_nan=False).encode('utf-8'))
        digest.update(b'\n')
    return digest.hexdigest()


def indexed(rows, field):
    result = {}
    for row in rows:
        key = row[field]
        if key in result:
            raise ValueError(f'Duplicate {field}: {key}')
        result[key] = row
    return result


def plain(text):
    text = re.sub(r'<br\s*/?>', '\n', text, flags=re.I)
    text = unescape(RICH_TAGS.sub('', text)).replace('\r\n', '\n').replace('\r', '\n')
    if re.search(r'</?[A-Za-z][^>]*>|\{\d[^}]*\}|@@', text):
        raise ValueError(f'Unresolved rich text or arguments: {text!r}')
    return '\n'.join(line.strip() for line in text.strip().split('\n'))


def art_stem(filename):
    match = re.fullmatch(r'([\w-]+)\.png', filename, re.I | re.ASCII)
    if not match:
        raise ValueError(f'Unexpected icon name: {filename!r}')
    return match[1].lower()


def norm(name):
    return ''.join(name.split())


@dataclass
class References:
    # A glossary entry can be a prerequisite, a removal target, or one possible
    # outcome. Inclusion never asserts that the unit unconditionally applies it.
    signals: set = field(default_factory=set)
    keywords: set = field(default_factory=set)


class Korean:
    def __init__(self, rows):
        self.values = {}
        for row in rows:
            if str(row.get('OpenTag', '')).startswith(('DEV_', 'TEST_')):
                continue
            value = row.get('Value', '').strip()
            if value:
                for key in row.get('Keys') or [row['Key']]:
                    self.values[key] = value

    def __call__(self, key, refs=None):
        key, *args = key.split('@@')
        rich = self.values[key]
        if args:
            rich = rich.format(*args)
        if refs is not None:
            refs.keywords.update(norm(plain(term)).removesuffix('스택') for term in GOLD.findall(rich))
        return plain(rich)

    def has(self, key):
        return key.split('@@', 1)[0] in self.values


class CombatCatalog:
    def __init__(self, tables):
        self.t = Korean(tables['STRING_COMMON'])
        self.units = indexed(tables['CLIENT_UNIT_TEMPLET_BASE1'], 'm_UnitID')
        self.visible_units = {r['DictionaryUnitId'] for r in tables['CLIENT_DICTIONARY_UNIT_TEMPLET'] if r.get('View')}
        self.skills = indexed(tables['CLIENT_SKILL_TEMPLET_1'], 'm_SkillStrID')
        self.levels = defaultdict(list)
        for row in tables['CLIENT_SKILL_LEVEL_GROUP_TEMPLET_1']:
            self.levels[row['SkillLevelGroupID']].append(row)
        for rows in self.levels.values():
            rows.sort(key=lambda r: r['SkillLevelValue'])
            if [r['SkillLevelValue'] for r in rows] != list(range(1, len(rows) + 1)):
                raise ValueError(f'Non-consecutive levels for {rows[0]["SkillLevelGroupID"]}')
        self.novas = indexed(tables['CLIENT_NOVA_BURST_TEMPLET'], 'NovaBurstStrID')
        self.blossoms = indexed((r for r in tables['CLIENT_BLOSSOM_TEMPLET']
                                 if r.get('ContentsTag') == 'MAIN_OPEN'), 'UnitId')
        self.items = indexed(tables['CLIENT_NORMAL_ITEM_TEMPLET_1'], 'ItemId')
        self.buffs = indexed(tables['CLIENT_BUFF_TEMPLET'], 'm_BuffStrID')
        self.pools = indexed(tables['CLIENT_BUFF_RANDOM_TEMPLET'], 'RandomBuffStrId')
        self.by_effect_name = defaultdict(list)
        for code, buff in self.buffs.items():
            if self.visible_buff(buff) and self.t.has(buff['m_BuffName']):
                self.by_effect_name[norm(self.t(buff['m_BuffName']))].append(code)
        self.battle = indexed(tables['CLIENT_BATTLE_EFFECT_TEMPLET'], 'BattleEffectStrId')
        # The legacy unnumbered skill SE table contains same-ID DEV copies.
        # Only the numbered player skill table and the explicit Nova/battle links apply.
        self.signals = indexed((r for name in ('CLIENT_SE_TEMPLET_SKILL_1', 'CLIENT_SE_TEMPLET_NOVA_BURST',
                                               'CLIENT_SE_TEMPLET_BATTLE_EFFECT')
                                for r in tables[name] if r.get('ContentsTag') in (None, 'MAIN_OPEN')), 'm_SEStrID')
        self.charms = self.available_charms(tables)

    @staticmethod
    def visible_buff(row):
        return row.get('ContentsTag') == 'MAIN_OPEN' and row.get('m_bShowBuffInfo') is True

    def available_charms(self, tables):
        # Metadata alone is insufficient: at least one character-bound encounter
        # must actually point to a released, positive item reward.
        item_rewards = defaultdict(set)
        for row in tables['CLIENT_JOURNEY_REWARD_TEMPLET']:
            if (row.get('ContentsTag') == 'MAIN_OPEN' and row['RewardType'] == 'RT_JOURNEY_ITEM'
                    and row.get('QuantityMin', 0) > 0):
                item_rewards[row['RewardGroupId']].add(row['RewardId'])
        acquired = defaultdict(set)
        for event in tables['CLIENT_JOURNEY_EVENT_TEMPLET']:
            if event.get('ContentsTag') == 'MAIN_OPEN' and event.get('BindUnit') in RELEASED:
                for anchor in event.get('RewardAnchorData', []):
                    for group in anchor.get('SuccessReward', []):
                        acquired[event['BindUnit']].update(item_rewards.get(group, ()))
        effects = {b['BattleEffectId']: b for b in self.battle.values() if b.get('TargetUnitId') in RELEASED}
        result = {}
        for item in tables['CLIENT_JOURNEY_ITEM_TEMPLET_1']:
            effect = effects.get(item.get('BattleEffectId'))
            if item.get('ItemSubType') != 'ST_CHARM' or not effect:
                continue
            uid = effect['TargetUnitId']
            if (item['ItemId'] not in acquired[uid] or
                    item.get('ContentsTag') not in ('MAIN_OPEN', self.units[uid]['ContentsTag'])):
                continue
            if uid in result:
                raise ValueError(f'Multiple distinct public signature charms: {uid}')
            result[uid] = (item, effect['BattleEffectSeStrId'])
        return result

    def signal_rows(self, roots):
        # A fatal-hit trigger, for instance, dispatches another battle effect
        # which can visibly grant immortality. Do not follow unrelated boss or
        # tutorial alternatives that merely share a condition or a visual name.
        todo = list(roots)
        seen = set()
        while todo:
            code = todo.pop()
            if code in seen:
                continue
            seen.add(code)
            signal = self.signals[code]
            yield signal
            if child := signal.get('DamageBreakBattleEffectStrId'):
                todo.extend(self.battle[child]['BattleEffectSeStrId'])

    def skill(self, code, kind, refs, *, branch=None):
        skill = self.skills[code]
        base_cd = cd = skill['m_CoolTurn']
        levels = []
        for row in self.levels[skill['SkillLevelGroup']]:
            refs.signals.update(row.get('SkillLevelSE', ()))
            description = self.t(row['SkillLevelDesc'], refs)
            if branch:
                description = branch(description)
            level = {'level': row['SkillLevelValue']}
            key = row['SkillLevelName']
            if self.t.has(key):
                level['name'] = self.t(key)
            elif not (skill['m_NKM_SKILL_TYPE'] == 'NST_UNIQUE_PASSIVE' and level['level'] > 1
                      and re.fullmatch(r'\w+_UNIQUE_PASSIVE_NAME_\d+', key)):
                raise KeyError(f'Missing level title: {key}')
            # Some passive levels have a complete new description but no short
            # Korean title; use the full tooltip, not a made-up improvement.
            level['description'] = description
            cd -= row.get('SkillLevelCoolTurnReduce', 0)
            if cd != base_cd:
                level['cooldown'] = cd
            levels.append(level)
        result = {'id': skill['m_SkillID'], 'name': self.t(skill['m_SkillName']), 'kind': kind,
                  'activation': self.t(ACTIVATION[skill['m_NKM_SKILL_TYPE']]),
                  'icon': art_stem(skill['m_SkillIcon']), 'cooldown': base_cd,
                  'description': levels[0]['description'], 'levels': levels}
        if skill['m_TARGET_TYPE'] != 'NSTT_INVALID':
            result['target'] = self.t(skill['m_TARGET_TYPE'])
        return result

    def switched_skill(self, code, parent, refs, charm_name):
        original = self.skills[code]
        name = self.t(original['m_SkillName'])
        tooltip = self.t(self.levels[original['SkillLevelGroup']][0]['SkillLevelDesc'])
        branch = None
        if charm_name:
            condition = f'여정 전투에서 전용 부적 「{charm_name}」 보유 시 적용됩니다.'
        elif match := re.search(r'자신의 턴에 사용 시 [^\n]*?대신 ' + re.escape(name) + r'[을를] 사용합니다\.', tooltip):
            condition = match[0]
            def branch(text):
                # The game stores the basic and replacement versions in a single
                # tooltip. Do not attribute the basic attack's rewards to this form.
                return re.split(r'\n' + re.escape(name) + r'\s*:\s*', text, maxsplit=1)[1]
        elif original['m_SkillID'] == 10165 and name == parent['name']:
            # Both of Lin's forms are named 청풍명월 and share a single description.
            def moon_sentences(text):
                sentences = re.split(r'(?<=다\.)\s+', text)
                return [next(s for s in sentences if s.startswith('자신이 명월(해제불가) 상태이면 ')),
                        next(s for s in sentences if s.startswith('자신의 턴에 청풍명월 사용 후 '))]
            condition = moon_sentences(tooltip)[0]
            def branch(text):
                return ' '.join(moon_sentences(text))
        else:
            raise ValueError(f'No sourced Korean activation condition for replacement skill {code}')
        result = self.skill(code, '조건부 변형', refs, branch=branch)
        result['condition'] = condition
        return result

    def skill_set(self, keys, nova_key, refs, nova_refs, variant_refs, charm=None):
        if len(keys) != len(SLOT_LABELS):
            raise ValueError(f'Unrecognized skill slot layout for {nova_key}')
        result = {code: self.skill(code, self.t(label), refs) for code, label in zip(keys, SLOT_LABELS)}
        nova = self.novas[nova_key]
        nova_refs.signals.update(nova.get('InstantNovaBurstSe', ()))
        for code, (prefix, slot_id) in zip(keys, NOVA_SLOTS):
            desc = nova.get(prefix + 'NovaBurstDesc')
            links = nova.get(prefix + 'NovaBurstSe', ())
            if bool(desc) != bool(links):
                raise ValueError(f'Unpaired Nova description and effect: {nova_key}, {prefix}')
            if desc:
                nova_refs.signals.update(links)
                result[code]['nova'] = {'description': self.t(desc, nova_refs),
                                        'highlighted': slot_id == nova['HighlightSkillIndex']}
        cases = [(refs.signals | nova_refs.signals, variant_refs, None)]
        if charm:
            cases.append((charm[1].signals, charm[1], charm[0]))
        for signals, scope, charm_name in cases:
            changes = {(r['BeforeChangeSkillStrId'], r['AfterChangeSkillStrId'])
                       for r in self.signal_rows(signals) if r.get('BeforeChangeSkillStrId') in result}
            for before, after in sorted(changes):
                if after not in result:
                    parent = result[before]
                    variant = self.switched_skill(after, parent, scope, charm_name)
                    parent.setdefault('variants', []).append(variant)
        return list(result.values())

    def buff_entry(self, code):
        buff = self.buffs[code]
        kind = 'SI_BOOST_EFFECT' if buff.get('IsBoostBuff') else ('SI_BUFF' if buff['IsPositive'] else 'SI_DEBUFF')
        return {'name': self.t(buff['m_BuffName']), 'kind': self.t(kind),
                'icon': art_stem(buff['m_IconName']), 'description': self.t(buff['m_BuffDesc'])}

    def glossary(self, scopes):
        effects = {}
        for context, refs in scopes.items():
            found, pools = set(), set()
            for se in self.signal_rows(refs.signals):
                found.update(se[k] for k in ('m_BuffStrID', 'BuffTurnChangeStrId', 'DeleteSpecificBuffStrId') if se.get(k))
                if group := se.get('RandomBuffStrId'):
                    pools.add(group)
            entries = []
            for group in sorted(pools):
                pool = self.pools[group]
                if pool.get('ContentsTag') != 'MAIN_OPEN':
                    raise ValueError(f'Non-public pool on public skill: {group}')
                members = pool['BuffStrId']
                found.update(members)
                options = ', '.join(self.t(self.buffs[b]['m_BuffName']) for b in members)
                entries.append({'name': self.t(pool['RandomBuffName']), 'kind': '무작위 효과',
                                'icon': art_stem(pool['IconName']),
                                'description': f'다음 효과 중 무작위로 {pool["BuffCount"]}개가 적용됩니다: {options}.'})
            # Hidden implementation buffs can count a particular visible status;
            # neither their internal names nor arbitrary condition alternatives belong here.
            found.update(s for b in tuple(found) if isinstance(s := self.buffs[b].get('SpecificBuffCount'), str))
            found = {b for b in found if self.visible_buff(self.buffs[b])}
            for keyword in refs.keywords:
                candidates = self.by_effect_name.get(keyword, ())
                if not candidates or any(b in found for b in candidates):
                    continue
                # If spellings collide, first prefer an explicitly linked status
                # for this unit. Never silently choose a different enemy/item effect.
                if len(candidates) > 1:
                    signatures = {(self.buffs[b]['m_IconName'], self.t(self.buffs[b]['m_BuffDesc'])) for b in candidates}
                    if len(signatures) != 1:
                        continue
                found.add(candidates[0])
            entries.extend(self.buff_entry(b) for b in sorted(found))
            for entry in entries:
                key = (entry['name'], entry['icon'], entry['description'])
                if key not in effects:
                    effects[key] = dict(entry, contexts=[])
                if context not in effects[key]['contexts']:
                    effects[key]['contexts'].append(context)
        return [effects[k] for k in sorted(effects)]

    def unit(self, uid):
        u = self.units[uid]
        if (u.get('m_NKM_UNIT_TYPE') != 'NUT_SAVIOR' or str(u['ContentsTag']).startswith(('DEV_', 'TEST_'))
                or (uid not in self.visible_units and uid != 1000)):
            raise ValueError(f'Unconfirmed playable unit: {uid}')
        title = self.t(u['m_UnitTitleString'])
        if uid == 1000 and not self.t.has(u['m_UnitNameString']):
            # The protagonist's name slot can be personalized. The official bond
            # item prints their canonical name without ever reading a player name.
            bond = self.t(self.items[u['PieceItemId']]['ItemName'])
            name = re.fullmatch(r'\[' + re.escape(title) + r' : ([^\]]+)\]의 인연', bond)[1]
        else:
            name = self.t(u['m_UnitNameString'])
        out = {'id': uid, 'name': name, 'title': title, 'categoryId': u['CharacterCategoryNum'],
               'displayName': name if u['CharacterCategoryNum'] == uid else f'{title} {name}',
               'role': self.t(u['m_NKM_UNIT_ROLE_TYPE']), 'element': self.t(u['NKM_UNIT_ADJUST_TYPE']),
               'rarity': u['UnitGrade']}
        alias = (u.get('Comment') or '').strip()
        if alias and norm(alias) not in {norm(name), norm(title), norm(out['displayName'])}:
            out['alias'] = alias
        scopes = defaultdict(References)
        charm = None
        if uid in self.charms:
            item, signals = self.charms[uid]
            refs = scopes['여정 전투 · 전용 부적']
            refs.signals.update(signals)
            # Individual implementation steps generally do not have separate
            # strings; the first named step carries the combined public tooltip.
            texts = dict.fromkeys(self.t(k, refs) for s in signals
                                  if (k := self.signals[s].get('m_SEDesc')) and self.t.has(k))
            if not texts:
                raise ValueError(f'No displayed effect for a released charm: {uid}')
            cname = self.t(item['ItemName'])
            out['journeyCharm'] = {'name': cname, 'description': '\n'.join(texts)}
            charm = (cname, refs)
        out['skills'] = self.skill_set(u['m_listSkill'], u['NovaBurstStrId'], scopes['기본 스킬'],
                                       scopes['노바 버스트'], scopes['조건부 변형'], charm)
        if row := self.blossoms.get(uid):
            stone = self.t(self.items[row['BlossomReqItemId']]['ItemName'])
            out['blossom'] = {'name': self.t('SI_STAR_BLOSSOM'), 'rarity': 'SSR',
                              'condition': f'모든 한계 돌파를 완료한 SR 구원자가 {stone} {row["BlossomReqItemValue"]}개로 수호성 개화를 진행하면 적용됩니다.',
                              'skills': self.skill_set(row['BlossomListSkill'], row['BlossomNovaBurstStrId'],
                                                       scopes['수호성 개화'], scopes['개화 후 노바 버스트'],
                                                       scopes['개화 후 조건부 변형'])}
        out['effects'] = self.glossary(scopes)
        return out


def build_catalog(tables):
    actual = snapshot_digest(tables)
    if actual != ROWS_SHA256:
        raise ValueError(f'Prepared data do not match verified build {BUILD}: {actual}')
    db = CombatCatalog(tables)
    return {'build': BUILD, 'date': DATE, 'locale': 'ko',
            'source': {'catalogSha256': CATALOG_SHA256, 'rowsSha256': actual},
            'novaGuide': '\n'.join(db.t(k) for k in ('SI_GUIDE_DESC_10802', 'SI_GUIDE_DESC_10803')),
            'passiveGuide': '. '.join(db.t('SI_GUIDE_DESC_11101').split('. ')[:2]) + '.',
            'units': [db.unit(uid) for uid in RELEASED]}


def write_catalog(catalog, path):
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open('w', encoding='utf-8', newline='\n') as out:
        json.dump(catalog, out, ensure_ascii=False, indent=2)
        out.write('\n')


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument('--tables', required=True, type=Path, help='Directory of prepared JSON tables')
    parser.add_argument('--strings', type=Path, help='Prepared Korean STRING_COMMON.json (defaults to --tables)')
    parser.add_argument('--output', type=Path,
                        default=Path(__file__).resolve().parents[1] / 'characters' / 'catalog.json')
    args = parser.parse_args()
    tables = {k: load_rows(args.strings if k == 'STRING_COMMON' and args.strings else args.tables / (k + '.json'))
              for k in TABLES}
    write_catalog(build_catalog(tables), args.output)


if __name__ == '__main__':
    main()
