"""Project the reviewed Korean Arcana journey events from prepared, offline data.

    python tools/build_arcana_events.py --tables decoded --lookup journey-event-rewards.json \
        --controls installed-script-controls.json

The pinned lookup covers the previously public cards. Its event/reward tables
were compared row-for-row with build 279579; its Korean labels and physical
menus are from that installation. --tables takes CLIENT_<name>.json row arrays
or Data documents. --controls takes {build, catalog_sha256, scripts}, keyed by
normal/short .bytes address with the ordered cut controls. Only the linked
rows and scripts need to be present in these last two inputs. None of the raw
tables, scripts or unrelated journey data are copied into the website.

A card's group defines event eligibility, not draw order or odds. `previous`
is the required clear; `repeat: null` means the group row omits the flag.
`hero`, if present, is the event's actual BindUnit, not the person on the card.
A menu is one physical reward-bearing prompt; normal/short menus are alternate
forms, never extra steps. Each button points to an outcome by `anchor`, not
list position. `automatic` requires an explicit opening reward in both scripts;
a dialogue reply presenting an already pending result is not another award.
`success`/`failure` name source branches, not probabilities. A potential ID is
linked within that particular branch; neither learning nor a discount rate is
implied. A missing `amount` is unspecified, not zero, one, or a percentage.
"""

import argparse
from collections import defaultdict
from hashlib import sha256
import json
from pathlib import Path
import re

from build_skill_catalog import load_rows


BUILD = 279579
DATE = '2026-11-25'
CATALOG_SHA = 'ddd914bbf9e6bbe34c1b137cc8fc6156380c64bc75f6379a20faef1e261105cb'
LOOKUP_SHA = '3617a5d5a498256572d45de1f997c29d5068cd9478c48cf258ea2bca7d5bd219'
TABLES_SHA = '5e25792dc81256a09112968ca69bcc69d74af46529a18ac55d8790d48f76f6ef'
CONTROLS_SHA = '146bf9ae821652e204b8a3328ebb2f575e4627ce65fe6bd10e467de676c99c37'
FORMS = {'normal': 'CLIENT_', 'short': 'CLIENT_SHORTEN_'}
ANCHOR = re.compile(r'REWARD_ANCHOR_([1-9]\d*)\Z')
STYLE = re.compile(r'</?(?:color|size|b|i)(?:=[^>]*)?>', re.I)
KINDS = {'RT_STAT': 'stat', 'RT_STAMINA': 'resource', 'RT_POTEN_POINT': 'resource',
         'RT_CONDITION': 'condition', 'RT_JOURNEY_BUFF': 'buff', 'RT_SE_POTEN': 'potential'}


def digest(rows):
    """Pin ordered arrays, without depending on their JSON document wrappers."""
    h = sha256()
    for name, value in sorted(rows.items()):
        h.update(name.encode('ascii') + b'\0')
        h.update(json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(',', ':'),
                            allow_nan=False).encode('utf-8'))
        h.update(b'\n')
    return h.hexdigest()


def public_tables(folder, ids):
    selected = {}

    def take(name, key, allowed):
        rows = load_rows(folder / ('CLIENT_' + name + '.json'))
        selected[name] = [row for row in rows if row[key] in allowed]
        return selected[name]

    cards = take('ARCANA_TEMPLET', 'ArcanaId', ids)
    groups = take('ARCANA_EVENT_GROUP_TEMPLET', 'ArcanaEventGroupId', {c['ArcanaEventGroupId'] for c in cards})
    events = take('JOURNEY_EVENT_TEMPLET', 'EventGroupId', {g['JourneyEventGroupId'] for g in groups})
    take('CUTSCENE_TEMPLET', 'CutsceneId', {e['Cutscene'] for e in events})
    take('JOURNEY_REWARD_TEMPLET', 'RewardGroupId', {ref for e in events for a in e['RewardAnchorData']
         for side in ('SuccessReward', 'FailureReward') for ref in a.get(side, ())})
    if digest(selected) != TABLES_SHA:
        raise ValueError('Arcana-linked row arrays differ from the reviewed release')
    return selected


def unique(rows, key):
    result = {}
    for row in rows:
        value = row[key]
        if value in result:
            raise ValueError(f'Ambiguous {key} {value}; do not select a variant by title')
        result[value] = row
    return result


def grouped(rows, key):
    result = defaultdict(list)
    for row in rows:
        result[row[key]].append(row)
    return result


def displayed(text):
    value = STYLE.sub('', text).strip()
    if not value or '@@' in value or value.startswith(('SI_', 'JST_', 'REWARD_ANCHOR_')):
        raise ValueError(f'Unresolved Korean display string: {text!r}')
    return value


def reward(ref, caption, rewards, potential_names):
    # A reference is a group, not a promise to distribute every member. Every
    # group reached by these reviewed cards has exactly one MAIN_OPEN member.
    rows = rewards[ref]
    if len(rows) != 1 or rows[0]['ContentsTag'] != 'MAIN_OPEN':
        raise ValueError(f'Reward {ref} is not a reviewed singleton; pool semantics required')
    row = rows[0]
    kind = KINDS[row['RewardType']]
    field = 'Stat' if kind == 'stat' else 'Quantity'
    low, high = row.get(field + 'Min'), row.get(field + 'Max')
    if low != high or (low is not None and type(low) is not int):
        raise ValueError(f'Reward {ref} needs range semantics')
    prefix = {'potential': '잠재력: ', 'buff': '여정 효과: '}.get(kind, '')
    suffix = f' {low:+d}' if low is not None else ' (수량 원표 미기재)'
    if not caption.startswith(prefix) or not caption.endswith(suffix):
        raise ValueError(f'Reward {ref}: verified caption disagrees with the raw type or amount')
    name = displayed(caption[len(prefix):-len(suffix)])
    result = {'kind': kind, 'name': name}
    if kind == 'potential':
        pid = row['RewardId']
        if potential_names[pid] != name:
            raise ValueError(f'Reward {ref}: potential ID and localized name disagree')
        result['id'] = pid
    if low is not None:
        result['amount'] = low
    return result


def make_outcomes(event, preview, rewards, names):
    result = []
    for number, (raw, known) in enumerate(zip(event['RewardAnchorData'], preview['choices'], strict=True), 1):
        if not known['known']:
            raise ValueError(f'Unresolved reward metadata in event {preview["id"]}')
        outcome = {'anchor': number}
        for side, key in (('SuccessReward', 'success'), ('FailureReward', 'failure')):
            if side in raw:
                outcome[key] = [reward(ref, text, rewards, names)
                                for ref, text in zip(raw[side], known[key], strict=True)]
        if terms := known.get('conditions'):
            outcome['conditions'] = [displayed(term) for term in terms]
        result.append(outcome)
    return result


def form_route(cuts, anchors):
    """Read literal selection requests in physical order, independently of table order."""
    opening = ANCHOR.fullmatch(cuts[0].get('RewardAnchor') or '')
    decision = ()
    for cut in cuts:
        options = cut.get('JumpAnchorData', ())
        targets = [ANCHOR.fullmatch(b.get('JumpAnchorId') or '') for b in options]
        if not any(targets):
            continue  # Dialogue/presentation is not a new reward request.
        if decision or opening or not all(targets):
            raise ValueError('Multiple or mixed reward menus; review the complete branch paths')
        decision = tuple((displayed(b['JumpAnchorStringId_KOR']), int(m[1]))
                         for b, m in zip(options, targets, strict=True))
    if decision:
        if {a for _, a in decision} == anchors:
            return decision
    elif opening and {int(opening[1])} == anchors:
        return ()
    raise ValueError('Not all outcomes have a proven physical route or explicit opening request')


def route(file, scripts, preview):
    anchors = set(range(1, len(preview['choices']) + 1))
    routes = {form: form_route(scripts[prefix + file + '.bytes'], anchors) for form, prefix in FORMS.items()}
    # The verified whole-script projection also knows about shared, pending and
    # unresolved replies. A direct fork must match its complete unsplit prompt.
    found = {tuple((b['label'], b['anchor']) for b in m['buttons']) for m in preview['menus']
             if any(b['anchor'] and not b.get('shared') for b in m['buttons'])}
    if found != {buttons for buttons in routes.values() if buttons}:
        raise ValueError(f'Physical and verified menu paths disagree for event {preview["id"]}')
    if routes['normal'] == routes['short']:
        if not routes['normal']:
            return {'mode': 'automatic'}
        routes = {'both': routes['normal']}
    elif not all(routes.values()):
        raise ValueError('One script form is automatic and the other is not')
    return {'mode': 'choice', 'menus': [{'form': form, 'buttons': [{'label': s, 'anchor': n} for s, n in buttons]}
                                       for form, buttons in routes.items()]}


def build(tables_dir, lookup_path, controls_path):
    source = lookup_path.read_bytes()
    if sha256(source).hexdigest() != LOOKUP_SHA:
        raise ValueError('Use the reviewed event lookup, not a historical or unreviewed public roster')
    lookup = json.loads(source)
    if (lookup['build'], lookup['menu_build'], lookup['menu_catalog_sha256']) != (278314, BUILD, CATALOG_SHA):
        raise ValueError('Lookup does not attest the installed Korean menus and matching tables')
    cards = unique(lookup['arcana'], 'id')
    tables = public_tables(tables_dir, cards.keys())
    arcana = unique(tables['ARCANA_TEMPLET'], 'ArcanaId')
    groups = grouped(tables['ARCANA_EVENT_GROUP_TEMPLET'], 'ArcanaEventGroupId')
    events = unique(tables['JOURNEY_EVENT_TEMPLET'], 'EventGroupId')
    previews = unique((e for e in lookup['events'] if e['id'] in events), 'id')
    cutscenes = unique(tables['CUTSCENE_TEMPLET'], 'CutsceneId')
    raw = json.loads(controls_path.read_bytes())
    if (raw['build'], raw['catalog_sha256']) != (BUILD, CATALOG_SHA):
        raise ValueError('Script controls belong to a different release')
    addresses = {p + c['CutsceneFile'] + '.bytes' for c in cutscenes.values() for p in FORMS.values()}
    scripts = {key: raw['scripts'][key] for key in addresses}
    if digest(scripts) != CONTROLS_SHA:
        raise ValueError('Arcana script controls differ from the reviewed release')

    rewards = grouped(tables['JOURNEY_REWARD_TEMPLET'], 'RewardGroupId')
    potentials = {p['id']: p['name'] for p in lookup['potentials']}
    heroes = {h['id']: h['name'] for h in lookup['saviors']}
    details = {}
    for eid, row in events.items():
        preview = previews[eid]
        if row['ContentsTag'] != 'MAIN_OPEN' or preview.get('requirements') or row['BindUnit'] != preview.get('unit', 0):
            raise ValueError(f'Unreviewed eligibility for event {eid}')
        event = {'id': eid, 'title': displayed(preview['title'])}
        if uid := row['BindUnit']:
            event['hero'] = {'id': uid, 'name': displayed(heroes[uid])}
        event.update(route(cutscenes[row['Cutscene']]['CutsceneFile'], scripts, preview))
        event['outcomes'] = make_outcomes(row, preview, rewards, potentials)
        details[eid] = event

    by_card = {}
    for aid, card in sorted(cards.items()):
        raw_card = arcana[aid]
        links = groups[raw_card['ArcanaEventGroupId']]
        if raw_card['View'] is not True or sorted(g['JourneyEventGroupId'] for g in links) != card['events']:
            raise ValueError(f'Card {aid} does not match the reviewed visible card/group links')
        entries = []
        for link in links:
            eid = link['JourneyEventGroupId']
            if (link['ContentsTag'] != 'MAIN_OPEN' or aid not in previews[eid]['arcana']
                    or events[eid]['BindArcana'] not in (0, aid)):
                raise ValueError(f'Unreviewed card/event link {aid}/{eid}')
            entry = {**details[eid], 'repeat': link.get('IsEventRepeat')}
            if previous := link.get('ReqEventClear'):
                entry['previous'] = {'id': previous, 'title': details[previous]['title']}
            entries.append(entry)
        by_card[str(aid)] = entries
    return {'build': BUILD, 'date': DATE, 'cards': by_card}


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument('--tables', required=True, type=Path, help='Prepared CLIENT_*.json table directory')
    parser.add_argument('--lookup', required=True, type=Path, help='Verified Korean journey-event-rewards.json')
    parser.add_argument('--controls', required=True, type=Path, help='Prepared installed-script-controls.json')
    parser.add_argument('--output', type=Path, default=Path(__file__).resolve().parents[1] / 'arcana' / 'events.json')
    args = parser.parse_args()
    catalog = build(args.tables, args.lookup, args.controls)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with args.output.open('w', encoding='utf-8', newline='\n') as out:
        json.dump(catalog, out, ensure_ascii=False, indent=2)
        out.write('\n')


if __name__ == '__main__':
    main()
