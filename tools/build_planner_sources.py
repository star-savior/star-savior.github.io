"""Project selectable Journey potential sources from the reviewed Korean 279579 release.

    python tools/build_planner_sources.py --tables DECODED [--tables MORE_DECODED] \
        --lookup journey-event-rewards.json --controls installed-script-controls.json

Inputs are offline CLIENT_*.json/STRING_COMMON.json row tables and the pinned
companion's Korean menu proofs. No client, account or network access is needed.
The installed snapshot is authoritative for IDs, ownership, rewards and recipes.
The companion supplies the cutscene titles and corroborates the literal button
routes, not a broad permission to publish every row. The website's card events
remain in arcana/events.json and are never duplicated here.

An event id names a group, not one hero or one outcome. A released BindUnit=0
fallback and an edition-specific row can have the same result. Keep one shared
copy and record its exact bound editions, never a whole CharacterCategoryNum.
A differing override, if present, replaces the shared event of the same id.
`variantIds` are other source event IDs of this opportunity, not extra grants.
Merged hunt outcomes contain only rewards and quantities common to their tiers.
`exclusive` names alternatives, not consequences that may be accumulated;
`difficulties: null` requires an observed/hypothetical route, not all tiers.
`amount` is the source reward quantity, not a learned level, discount percent or
scenario-scaled PP. A pool preserves its candidate rows, not an all/choose-one
or probability rule. No gameplay outcomes, accounts or dialogue are exported.
"""
import argparse
from collections import defaultdict
from hashlib import sha256
import json
from pathlib import Path

from build_arcana_events import ANCHOR, FORMS, LOOKUP_SHA, displayed, grouped
from build_skill_catalog import BUILD, CATALOG_SHA256, DATE, RELEASED, Korean, indexed, load_rows, snapshot_digest


SITE = Path(__file__).resolve().parents[1]
ROWS_SHA = '8853e06e715f249c6e8d5d2f2c136dd05c6952386d1d4acd7fe911d80cba3b72'
CONTROLS_SHA = 'fa15e68595ca220c146968a38a3429f3204462144101af165269260a42001fcc'
TABLES = '''JOURNEY_SCENARIO_TEMPLET JOURNEY_TURN_TEMPLET JOURNEY_REQUEST_GROUP_TEMPLET
JOURNEY_TOWN_GROUP_TEMPLET JOURNEY_TOWN_TEMPLET BATTLE_TEMPLET_JOURNEY JOURNEY_NONBATTLE_TEMPLET
SE_POTENTIAL_TEMPLET RESONANCE_TEMPLET STAT_POTENTIAL_TEMPLET SCENARIO_POTEN_TEMPLET
CUTSCENE_TEMPLET JOURNEY_BUFF_TEMPLET JOURNEY_ITEM_TEMPLET_1 JOURNEY_ITEM_TEMPLET_2
REWARD_TYPE_TEMPLET JOURNEY_EVENT_TEMPLET JOURNEY_REWARD_TEMPLET UNIT_TEMPLET_BASE1'''.split()
# The battle-name key, its Korean label and the request's own battle difficulty
# must agree on its tier. These are not the difficulty of the Journey scenario.
HUNT_TIERS = {'1': ('EASY', 'Ⅰ'), '2': ('NORMAL', 'Ⅱ'), '3': ('HARD', 'Ⅲ')}
# Group 110 and the three ambush reward tables have no scenario->event link.
ENDING = 110
AMBUSH = {15011, 25011, 35011}
MERCHANT = 16191
WITCH_ALTERNATE = 20068
# Raw battle victory definitions without a released request/turn link are not
# selectable. The remaining excluded group is the explicitly named tutorial.
UNLINKED_VICTORIES = {851, 852, 853, 10530}
TUTORIAL = 890000001
WITCH_GROUP = 'witch-scene'


def checked_json(path, digest):
    raw = path.read_bytes()
    if sha256(raw).hexdigest() != digest:
        raise ValueError(f'Not the reviewed build-{BUILD} input: {path.name}')
    return json.loads(raw)


def read_tables(directories):
    tables = {}
    for name in (*('CLIENT_' + n for n in TABLES), 'STRING_COMMON'):
        path = next((p for d in directories if (p := d / (name + '.json')).is_file()), None)
        if path is None:
            raise FileNotFoundError(f'{name}.json is not in the supplied --tables directories')
        tables[name] = load_rows(path)
    if snapshot_digest(tables) != ROWS_SHA:
        raise ValueError('Input tables differ from the reviewed release')
    return {k.removeprefix('CLIENT_'): v for k, v in tables.items()}


def production(rows):
    return [r for r in rows if r.get('ContentsTag') == 'MAIN_OPEN']


def public_turns(turns, towns, town_groups):
    """Walk actual town branches; a missing town uses the client’s TownId=0 fallback."""
    by_turn = grouped(turns, 'TurnNum')
    current = towns.intersection(r['TownId'] for r in by_turn[min(by_turn)])
    for number in sorted(by_turn):
        variants = indexed(by_turn[number], 'TownId')
        destinations = set()
        for town in sorted({t if t in variants else 0 for t in current}):
            row = variants[town]
            yield row
            if row['MainPhaseType'] == 'MPT_MOVE_TOWN':
                destinations.update(t['TownId'] for t in town_groups[row['TownGroupId']])
        current = towns.intersection(destinations) or current


def victory_routes(tables, events, localize):
    scenarios = [s for s in production(tables['JOURNEY_SCENARIO_TEMPLET']) if s.get('ScenarioDifficulty')]
    turns = grouped(production(tables['JOURNEY_TURN_TEMPLET']), 'ScenarioTurnGroupId')
    towns = {r['TownId'] for r in production(tables['JOURNEY_TOWN_TEMPLET'])}
    town_groups = grouped(production(tables['JOURNEY_TOWN_GROUP_TEMPLET']), 'TownGroupId')
    requests = grouped(production(tables['JOURNEY_REQUEST_GROUP_TEMPLET']), 'RequestGroupId')
    battles = {True: indexed(production(tables['BATTLE_TEMPLET_JOURNEY']), 'BattleID'),
               False: indexed(production(tables['JOURNEY_NONBATTLE_TEMPLET']), 'BattleID')}
    boards = defaultdict(dict)
    for scenario in scenarios:
        for turn in public_turns(turns[scenario['TurnGroupId']], towns, town_groups):
            if turn['BattleOpenType'] != 'OPEN':
                continue
            for req in requests[turn['BattleGroupId']]:
                battle = battles[req['IsBattle']][req['BattleId']]
                eid = battle.get('AfterBattleWinEventId1')
                if eid not in events:
                    continue
                family, _, tier = battle['BattleName'].rpartition('_')
                request, _, numeral = localize(battle['BattleName']).rpartition(' 의뢰 ')
                if (not req['IsBattle'] or not family.endswith('_RAID_REQUEST') or not request or
                        HUNT_TIERS.get(tier) != (battle.get('Difficulty'), numeral)):
                    raise ValueError(f'Unreviewed playable request: {battle["BattleName"]}')
                slot = (scenario['ScenarioId'], turn['TurnNum'], turn['BattleGroupId'], family, request)
                link = (req['BattleId'], eid)
                if boards[slot].setdefault(tier, link) != link:
                    raise ValueError(f'A request tier has conflicting battles: {slot}/{tier}')
    routes, slots = {}, []
    for (scenario, turn, board, family, request), tiers in boards.items():
        eids = sorted({eid for _, eid in tiers.values()})
        if tiers.keys() != HUNT_TIERS.keys() or any(eid in routes for eid in eids):
            raise ValueError(f'Incomplete or ambiguous hunt opportunity: {scenario}/{turn}/{board}/{family}')
        slots.append({eid: [int(t) for t, (_, win) in tiers.items() if win == eid] for eid in eids})
        for eid in eids:
            routes[eid] = {'difficulties': [scenario], 'turn': turn, 'request': request,
                           'exclusive': f'request-{scenario}-{turn}', 'source': f'{turn}턴 · {request} 승리'}
    return routes, slots


def hunt_signature(eid, editions, rows):
    """Only pool-free potential offers on a single unconditional win are interchangeable."""
    signature = []
    for uid, event in sorted(editions.items()):
        if event['mode'] != 'automatic' or event.get('menus') or len(event['outcomes']) != 1:
            return eid
        win, = event['outcomes']
        if win.keys() != {'anchor', 'success'} or win['anchor'] != 1:
            return eid
        rewards = win['success']
        pids = tuple(sorted(r['id'] for r in rewards if r['kind'] == 'potential'))
        if not pids or any(c['kind'] == 'potential' for r in rewards for c in r.get('candidates', ())):
            return eid
        signature.append((uid, rows[eid, uid]['Cutscene'], pids))
    return tuple(signature)


def hunt_event(variants, ranks):
    first = variants[0]
    event = {**first, 'variantIds': [v['id'] for v in variants[1:]]}
    if len(variants) == 1:
        return event
    tiers = []
    for variant in variants:
        rewards = variant['outcomes'][0]['success']
        by_id = {(r['kind'], r.get('id', r.get('groupId', r['name']))): r for r in rewards}
        if len(by_id) != len(rewards):
            raise ValueError(f'A hunt has repeated reward identities: {variant["id"]}')
        tiers.append(by_id)
    shared = []
    for key, reward in tiers[0].items():
        versions = [t[key] for t in tiers if key in t]
        if len(versions) != len(tiers):
            continue  # e.g. a different medal item at each tier, not a guaranteed prize
        if any(v != reward for v in versions):
            reward = {k: v for k, v in reward.items() if k != 'amount'}
            if any({k: v for k, v in row.items() if k != 'amount'} != reward for row in versions):
                raise ValueError(f'Inconsistent definition of hunt reward {key}')
        shared.append(reward)
    event['outcomes'] = [{'anchor': 1, 'success': shared}]
    event['tiers'] = sorted(({'tier': t, 'rewards': v['outcomes'][0]['success']}
                             for v in variants for t in ranks[v['id']]), key=lambda r: r['tier'])
    return event


def merge_hunts(slots, editions, rows):
    for slot in slots:
        compatible = defaultdict(list)
        for eid in sorted(slot):
            compatible[hunt_signature(eid, editions[eid], rows)].append(eid)
        for ids in compatible.values():
            first = ids[0]
            editions[first] = {uid: hunt_event([editions[eid][uid] for eid in ids], slot) for uid in editions[first]}
            for alias in ids[1:]:
                del editions[alias]


def ambush_event(editions, rows):
    ids = sorted(AMBUSH)
    first = ids[0]
    common, thresholds = None, []
    for eid in ids:
        raw = rows[eid, 0]
        if editions[eid].keys() != {0} or raw['Cutscene'] != rows[first, 0]['Cutscene']:
            raise ValueError('The ambush alternatives no longer share one unbound scene')
        event = editions[eid][0]
        evade, defend, escape = event['outcomes']
        check = raw['RewardAnchorData'][1]
        threshold = check.get('RewardRequestCount')
        if (event['mode'] != 'choice' or (check.get('RequestType'), check.get('RewardRequest')) != ('RR_STAT', 'JST_ENDURANCE')
                or defend['anchor'] != 2 or defend.get('conditions') != [f'인내 {threshold} 이상 필요']
                or escape != {'anchor': 3, 'unresolved': True, 'success': []}):
            raise ValueError(f'Unreviewed ambush defense or escape anchor: {eid}')
        thresholds.append(threshold)
        # Compare the physical menu, all rewards, other conditions and unknown anchors.
        # Only the installed endurance threshold is allowed to vary.
        merged = {**event, 'id': first, 'outcomes': [evade, {k: v for k, v in defend.items() if k != 'conditions'}, escape]}
        if common is not None and common != merged:
            raise ValueError('Ambush alternatives disagree beyond their defense thresholds')
        common = merged
    if sorted(thresholds) != [125, 150, 175]:
        raise ValueError('Unreviewed ambush defense threshold alternatives')
    levels = ' / '.join(map(str, sorted(thresholds)))
    common['outcomes'][1]['conditions'] = [f'경로별 인내 요구치: {levels} 중 하나 (해당 수치 이상 필요)']
    return {**common, 'variantIds': ids[1:]}


def button_route(cuts, outcomes):
    """Only literal reward requests can choose the branch. Ignore cosmetic replies."""
    opening = ANCHOR.fullmatch(cuts[0].get('RewardAnchor', ''))
    decision = ()
    for cut in cuts:
        buttons = cut.get('JumpAnchorData', ())
        targets = [ANCHOR.fullmatch(b.get('JumpAnchorId', '')) for b in buttons]
        if not any(targets):
            continue
        if opening or decision or not all(targets):
            raise ValueError('Mixed or sequential reward menu requires complete path review')
        decision = tuple((displayed(b['JumpAnchorStringId_KOR']), int(m[1]))
                         for b, m in zip(buttons, targets, strict=True))
    if opening and {int(opening[1])} == outcomes:
        return ()
    if decision and outcomes <= {n for _, n in decision}:
        return decision
    raise ValueError('Missing physically evidenced reward path')


def event_mode(file, scripts, preview, outcomes):
    routes = {f: button_route(scripts[p + file + '.bytes'], outcomes) for f, p in FORMS.items()}
    observed = {tuple((b['label'], b['anchor']) for b in menu['buttons']) for menu in preview['menus']
                if any(b['anchor'] and not b.get('shared') for b in menu['buttons'])}
    if observed != {route for route in routes.values() if route} or not all(
            m['source'] == 'installed' for m in preview['menus']):
        raise ValueError(f'Installed prompt proofs disagree: {file}')
    if not any(routes.values()):
        return {'mode': 'automatic'}, set()
    if not all(routes.values()):
        raise ValueError(f'Mixed automatic/interactive script forms: {file}')
    if routes['normal'] == routes['short']:
        routes = {'both': routes['normal']}
    missing = {n for route in routes.values() for _, n in route} - outcomes
    menus = [{'form': form, 'buttons': [{'label': label, 'anchor': n} for label, n in options]}
             for form, options in routes.items()]
    return {'mode': 'choice', 'menus': menus}, missing


class Rewards:
    def __init__(self, tables, localize):
        self.localize = localize
        self.groups = grouped(tables['JOURNEY_REWARD_TEMPLET'], 'RewardGroupId')
        self.potentials = indexed(production(tables['SE_POTENTIAL_TEMPLET']), 'PotenId')
        self.items = indexed(tables['JOURNEY_ITEM_TEMPLET_1'] + tables['JOURNEY_ITEM_TEMPLET_2'], 'ItemId')
        self.names = {
            'RT_SE_POTEN': ('potential', self.potentials, 'PotenName'),
            'RT_STAT_POTEN': ('statPotential', indexed(production(tables['STAT_POTENTIAL_TEMPLET']), 'PotenId'), 'PotenName'),
            'RT_JOURNEY_ITEM': ('item', self.items, 'ItemName'),
            'RT_JOURNEY_BUFF': ('buff', indexed(production(tables['JOURNEY_BUFF_TEMPLET']), 'JourneyBuffId'), 'JourneyBuffName'),
        }
        self.resources = {r['RewardType']: r['RewardName'] for r in production(tables['REWARD_TYPE_TEMPLET'])}

    def row(self, raw):
        if raw['ContentsTag'] != 'MAIN_OPEN':
            raise ValueError('A non-release reward would enter the public snapshot')
        rt = raw['RewardType']
        if rt in self.names:
            kind, table, key = self.names[rt]
            target = table[raw['RewardId']]
            if target.get('ContentsTag') != 'MAIN_OPEN':
                raise ValueError(f'Unreviewed reward target: {rt}/{raw["RewardId"]}')
            reward = {'kind': kind, 'name': self.localize(target[key]), 'id': raw['RewardId']}
        elif rt == 'RT_STAT':
            reward = {'kind': 'stat', 'name': self.localize(raw['RewardStrId'])}
        elif rt in {'RT_COIN', 'RT_STAMINA', 'RT_POTEN_POINT', 'RT_CONDITION'}:
            reward = {'kind': 'condition' if rt == 'RT_CONDITION' else 'resource',
                      'name': self.localize(self.resources[rt])}
        else:
            raise ValueError(f'Unreviewed reward kind: {rt}')
        field = 'Stat' if rt == 'RT_STAT' else 'Quantity'
        low, high = raw.get(field + 'Min'), raw.get(field + 'Max')
        if low != high or low is not None and type(low) is not int:
            raise ValueError(f'Unreviewed reward range: {raw["RewardGroupId"]}')
        if low is not None:
            reward['amount'] = low
        return reward

    def group(self, ref):
        rows = self.groups[ref]
        if not rows:
            raise ValueError(f'Unresolved reward group {ref}')
        members = [self.row(r) for r in rows]
        if len(members) == 1:
            return members[0]
        return {'kind': 'pool', 'groupId': ref, 'name': '보상 후보 · 지급 방식 미확인', 'candidates': members}

    def has_potential(self, event):
        return any(row['RewardType'] == 'RT_SE_POTEN' for a in event.get('RewardAnchorData', ())
                   for side in ('SuccessReward', 'FailureReward') for ref in a.get(side, ())
                   for row in self.groups[ref])

    def event(self, row, preview, scene, scripts):
        if preview.get('unit', 0) != row['BindUnit'] or preview['id'] != row['EventGroupId'] or (
                row['BindArcana'] or preview.get('arcana') or preview.get('requirements') or row.get('SelectType')):
            raise ValueError('Unexpected ownership or eligibility on a non-card event')
        outcomes = []
        for i, (raw, known) in enumerate(zip(row['RewardAnchorData'], preview['choices'], strict=True), 1):
            if not known['known'] or ('RequestType' in raw) != bool(known.get('conditions')):
                raise ValueError(f'Unresolved anchor in event {preview["id"]}')
            out = {'anchor': i, 'success': [self.group(g) for g in raw['SuccessReward']]}
            if 'FailureReward' in raw:
                out['failure'] = [self.group(g) for g in raw['FailureReward']]
            if known.get('conditions'):
                out['conditions'] = [displayed(s) for s in known['conditions']]
            outcomes.append(out)
        mode, missing = event_mode(scene['CutsceneFile'], scripts, preview, {o['anchor'] for o in outcomes})
        if missing and not (preview['id'] in AMBUSH and missing == {3}):
            raise ValueError(f'Unreviewed button without an anchor row: {preview["id"]}/{missing}')
        for n in sorted(missing):
            # A real third button is present in both forms but there is no third
            # reward anchor in this group. Never substitute the second reward.
            outcomes.append({'anchor': n, 'unresolved': True, 'success': []})
        return {'id': preview['id'], 'title': displayed(preview['title']), **mode, 'outcomes': outcomes}


def resonance_rows(tables, potentials):
    units = indexed(tables['UNIT_TEMPLET_BASE1'], 'm_UnitID')
    if set(units) != set(RELEASED) or any(r['m_NKM_UNIT_TYPE'] != 'NUT_SAVIOR' for r in units.values()):
        raise ValueError('Only the reviewed playable roster may be exported')
    unlocks = grouped(production(tables['RESONANCE_TEMPLET']), 'UnitId')
    by_str = indexed(potentials.values(), 'PotenStrId')
    heroes = {}
    for uid in RELEASED:
        rows = sorted(unlocks[uid], key=lambda r: r['ResonanceGrade'])
        if [r['ResonanceGrade'] for r in rows] != list(range(1, 11)):
            raise ValueError(f'Unreviewed resonance progression: {uid}')
        resonance = [{'id': by_str[r['GetPotenId']]['PotenId'], 'grade': r['ResonanceGrade'], 'level': r['UnlockLevel']}
                     for r in rows if r.get('GetPotenId')]
        heroes[uid] = {'resonance': resonance, 'boundEventIds': [], 'events': []}
    return heroes


def scenario_group(tables, details, rewards, localize):
    hard, = (s for s in production(tables['JOURNEY_SCENARIO_TEMPLET']) if s.get('ScenarioPotenGroupId'))
    if hard['ScenarioDifficulty'] != 'SD_HARD':
        raise ValueError('Scenario options belong to an unreviewed difficulty')
    recipes = production(tables['SCENARIO_POTEN_TEMPLET'])
    options, events = [], {}
    for event in details.values():
        if event['mode'] != 'automatic' or len(event['outcomes']) != 1:
            continue
        outcome, = event['outcomes']
        # These recipe outcomes share one scene and always offer exactly one SE
        # potential and +5 source PP. Never interpret the dialogue as 67 buttons.
        pids = [r['id'] for r in outcome['success'] if r['kind'] == 'potential']
        for pid in pids:
            events.setdefault(pid, []).append(event)
    seen, other_rewards, titles = set(), [], set()
    for row in sorted(recipes, key=lambda r: r['PotenId']):
        pid = row['PotenId']
        if row['ScenarioPotenGroupId'] != hard['ScenarioPotenGroupId'] or pid in seen:
            raise ValueError('Ambiguous scenario/recipe membership')
        seen.add(pid)
        event, = events[pid]
        outcome, = event['outcomes']
        other = [r for r in outcome['success'] if r['kind'] != 'potential']
        if set(outcome) != {'anchor', 'success'} or len(outcome['success']) != 2 or other != [
                {'kind': 'resource', 'name': localize('SI_POTEN_POINT'), 'amount': 5}]:
            raise ValueError('Scenario result differs from the reviewed branches')
        other_rewards = other
        titles.add(event['title'])
        materials = [localize(rewards.items[row[k]]['ItemName']) for k in ('MaterialJourneyItemId1', 'MaterialJourneyItemId2') if k in row]
        options.append({'id': pid, 'event': event['id'], 'materials': materials})
    title, = titles
    if len(options) != 67 or localize('SI_JOURNEY_JOURNEY_POTEN_ONLY_ONE') != '여정 잠재력은 1개만 습득 가능합니다.':
        raise ValueError('Unreviewed scenario option count/learning rule')
    return {hard['ScenarioId']: {'title': title, 'exclusive': WITCH_GROUP, 'maxLearned': 1,
                                 'otherRewards': other_rewards, 'options': options}}


def reward_notes(tables, events, ko):
    """Only the descriptions of buff, item and training-potential rewards shown in the planner."""
    used = {k: {} for k in ('buff', 'item', 'statPotential')}
    for event in events:
        bundles = [r['rewards'] for r in event.get('tiers', ())]
        bundles.extend(o[side] for o in event['outcomes'] for side in ('success', 'failure') if side in o)
        for bundle in bundles:
            for reward in bundle:
                for r in reward.get('candidates', (reward,)):
                    if r['kind'] in used:
                        used[r['kind']].setdefault(r['name'], set()).add(r.get('id'))
    notes = {}
    for kind, files, id_key, name_key, desc_key in (
        ('buff', ['JOURNEY_BUFF_TEMPLET'], 'JourneyBuffId', 'JourneyBuffName', 'JourneyBuffDesc'),
        ('item', ['JOURNEY_ITEM_TEMPLET_1', 'JOURNEY_ITEM_TEMPLET_2'], 'ItemId', 'ItemName', 'ItemDesc'),
        ('statPotential', ['STAT_POTENTIAL_TEMPLET'], 'PotenId', 'PotenName', 'PotenDesc'),
    ):
        result = {}
        for file in files:
            for row in production(tables[file]):
                if not ko.has(row[name_key]):
                    continue
                name = ko(row[name_key])
                wanted = used[kind].get(name)
                if not wanted or (None not in wanted and row[id_key] not in wanted):
                    continue
                desc = ko(row[desc_key])
                if kind == 'buff' and row.get('TurnCount', 0) > 0:
                    desc += f' ({row["TurnCount"]}턴)'
                if result.setdefault(name, desc) != desc:
                    raise ValueError(f'A reward name needs edition-specific descriptions: {name}')
        if result.keys() != used[kind].keys():
            raise ValueError(f'Unresolved {kind} rewards: {used[kind].keys() - result.keys()}')
        notes[kind] = result
    return notes


def build(tables, lookup, scripts, card_catalog):
    if ((lookup['build'], lookup['menu_build'], lookup['menu_catalog_sha256']) != (278314, BUILD, CATALOG_SHA256)
            or (scripts['build'], scripts['catalog_sha256']) != (BUILD, CATALOG_SHA256) or card_catalog['build'] != BUILD):
        raise ValueError('Installed menu, event or card release mismatch')
    localize = Korean(tables['STRING_COMMON'])
    rewards = Rewards(tables, localize)
    heroes = resonance_rows(tables, rewards.potentials)
    if {h['id'] for h in lookup['saviors']} != heroes.keys():
        raise ValueError('The reviewed companion and the public roster disagree')
    card_ids = {e['id'] for entries in card_catalog['cards'].values() for e in entries}
    if card_ids != {eid for c in lookup['arcana'] for eid in c['events']}:
        raise ValueError('Card event scope differs from the pinned companion')
    scenes = indexed(tables['CUTSCENE_TEMPLET'], 'CutsceneId')
    rows, previews = {}, {}
    # The companion attests variant *rows*. The group alone, or its Korean title,
    # is not unique; joining by list index alone is equally insufficient.
    for row, preview in zip(tables['JOURNEY_EVENT_TEMPLET'], lookup['events'], strict=True):
        eid, uid = row['EventGroupId'], row['BindUnit']
        if (preview['id'], preview.get('unit', 0)) != (eid, uid):
            raise ValueError('Unexpected companion event order or edition binding')
        if row['ContentsTag'] != 'MAIN_OPEN' or eid in card_ids or row['BindArcana'] or not rewards.has_potential(row):
            continue
        scene = scenes[row['Cutscene']]
        if f' · CUTSCENE {scene["CutsceneId"]} {scene["CutsceneFile"]} ·' not in preview['source']:
            raise ValueError(f'Companion points to a different cutscene: {eid}/{uid}')
        if (eid, uid) in rows or (uid and uid not in heroes):
            raise ValueError(f'Duplicate or unreviewed edition-specific variant {eid}/{uid}')
        rows[eid, uid], previews[eid, uid] = row, preview
    groups = {eid for eid, _ in rows}
    routes, hunt_slots = victory_routes(tables, groups, localize)
    cuts = {scenes[row['Cutscene']]['CutsceneFile'] for row in rows.values()}
    if not any('_TUTO_' in file for file in cuts) or '_TUTO_' not in scenes[rows[TUTORIAL, 0]['Cutscene']]['CutsceneFile']:
        raise ValueError('Tutorial exclusion not supported by the installed scene')
    if groups & set(routes) & UNLINKED_VICTORIES:
        raise ValueError('An unlinked victory now has a playable request; review it')
    scenario_pids = {r['PotenId'] for r in production(tables['SCENARIO_POTEN_TEMPLET'])}
    scenario_ids = {eid for (eid, uid), r in rows.items() if not uid and any(
        member.get('RewardId') in scenario_pids and member['RewardType'] == 'RT_SE_POTEN'
        for anchor in r['RewardAnchorData'] for g in anchor.get('SuccessReward', ()) for member in rewards.groups[g])}
    witch_scene, = {rows[eid, 0]['Cutscene'] for eid in scenario_ids}
    if rows[WITCH_ALTERNATE, 0]['Cutscene'] != witch_scene:
        raise ValueError('Non-recipe witch outcome does not use the material-option scene')
    common = set(routes) | AMBUSH | {ENDING, MERCHANT, WITCH_ALTERNATE}
    if common | scenario_ids | UNLINKED_VICTORIES | {TUTORIAL} != groups:
        raise ValueError('Unreviewed direct potential group; do not silently publish or drop it')
    details = {key: rewards.event(r, previews[key], scenes[r['Cutscene']], scripts['scripts'])
               for key, r in rows.items() if key[0] in common | scenario_ids}
    scenario = scenario_group(tables, {eid: details[eid, 0] for eid in scenario_ids}, rewards, localize)
    # A title with HARD in the installed file is affirmative evidence of its
    # declared form. It does not prove a date, a trigger, or a payout chance.
    for eid in (MERCHANT, WITCH_ALTERNATE):
        if not scenes[rows[eid, 0]['Cutscene']]['CutsceneFile'].startswith('JOURNEY_PF_HARD_'):
            raise ValueError('Lost the Hard scenario form declaration')
    routes[MERCHANT] = {'difficulties': [3], 'source': '어려움 시나리오 대본 · 등장 조건 미확인'}
    routes[WITCH_ALTERNATE] = {'difficulties': [3], 'exclusive': WITCH_GROUP, 'source': '재료 조합표 밖의 별도 결말 · 발생 조건 미확인'}
    routes[ENDING] = {'difficulties': None, 'source': '구원자 결말 · 난이도·발생 조건 미확인'}
    editions = {eid: {} for eid in common}
    for (eid, uid), event in details.items():
        if eid in editions:
            editions[eid][uid] = event
    merge_hunts(hunt_slots, editions, rows)
    ambush = ambush_event(editions, rows)
    for alias in ambush['variantIds']:
        del editions[alias]
    editions[ambush['id']] = {0: ambush}
    routes[ambush['id']] = {'difficulties': None, 'source': '습격 발생 조건·난이도 연결 미확인'}
    shared = []
    for eid, owners in sorted(editions.items()):
        route = routes[eid]
        if 'request' in route and any(e['variantIds'] for e in owners.values()):
            route = {**route, 'source': route['source'] + ' · 의뢰 단계별 공통 보상만 표기'}
        default = owners.get(0)
        if default:
            shared.append({**default, **route})
        for uid, detail in owners.items():
            if uid:
                heroes[uid]['boundEventIds'].append(eid)
                if detail != default:
                    heroes[uid]['events'].append({**detail, **route})
    ids = {r['id'] for h in heroes.values() for r in h['resonance']} | scenario_pids
    for event in details.values():
        for outcome in event['outcomes']:
            for side in ('success', 'failure'):
                for reward in outcome.get(side, ()):
                    ids.update(r['id'] for r in reward.get('candidates', (reward,)) if r['kind'] == 'potential')
    return {'build': BUILD, 'date': DATE, 'source': {'catalogSha256': CATALOG_SHA256, 'rowsSha256': ROWS_SHA,
            'menusSha256': CONTROLS_SHA, 'lookupSha256': LOOKUP_SHA},
            'rewardNotes': reward_notes(tables, [*shared, *(e for h in heroes.values() for e in h['events']),
                                                 *(e for es in card_catalog['cards'].values() for e in es)], localize),
            'rules': {'starter': '일반 잠재력 분류만으로 시작 시 제공되는 것은 아닙니다. 모든 구원자에게 무조건 부여되는 시작 잠재력은 확인되지 않았습니다.',
                      'resonance': localize('SI_GUIDE_DESC_10703'), 'maxResonanceGrade': 10,
                      'inheritance': localize('SI_GUIDE_DESC_40304'), 'blessingConversion': localize('SI_GUIDE_DESC_50406'),
                      'learning': localize('SI_GUIDE_DESC_50402'), 'role': localize('SI_GUIDE_DESC_50407'),
                      'category': localize('SI_GUIDE_DESC_50408')},
            'heroes': heroes, 'basic': [], 'sharedEvents': shared, 'scenario': scenario, 'potentialIds': sorted(ids)}


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument('--tables', required=True, action='append', type=Path, help='Repeatable prepared input directory (first matching table wins)')
    parser.add_argument('--lookup', required=True, type=Path, help='Reviewed Korean journey-event-rewards.json')
    parser.add_argument('--controls', required=True, type=Path, help='Build-279579 installed-script-controls.json')
    parser.add_argument('--cards', type=Path, default=SITE / 'arcana/events.json')
    parser.add_argument('--output', type=Path, default=SITE / 'planner/sources.json')
    args = parser.parse_args()
    result = build(read_tables(args.tables), checked_json(args.lookup, LOOKUP_SHA),
                   checked_json(args.controls, CONTROLS_SHA), json.loads(args.cards.read_bytes()))
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with args.output.open('w', encoding='utf-8', newline='\n') as stream:
        json.dump(result, stream, ensure_ascii=False, separators=(',', ':'), allow_nan=False)
        stream.write('\n')


if __name__ == '__main__':
    main()
