"""Render the complete, offline-readable Arcana guide: python tools/build_arcana_guide.py."""
from collections import defaultdict
import json
from pathlib import Path

from guide_layout import document, esc, form_options, prose

ROOT = Path(__file__).resolve().parents[1] / 'arcana'
GRADES = ('SSR', 'SR', 'R')
STATS = ('힘', '체력', '인내', '집중', '보호')
REWARD_LABELS = {'stat': '능력치', 'resource': '자원', 'condition': '컨디션', 'buff': '효과', 'potential': '잠재력'}


def art(card, series, *, eager=False):
    w, h = (760, 420) if series == 'plates' else (240, 132)
    alt = f'{card["name"]}의 아르카나 일러스트와 카드 정보' if series == 'plates' else ''
    load = ' fetchpriority="high"' if series == 'plates' else ('' if eager else ' loading="lazy"')
    return f'<img src="art/{series}/{card["id"]}.webp" width="{w}" height="{h}" alt="{esc(alt)}"{load} decoding="async">'


def offered(entries):
    return dict.fromkeys(reward['id'] for entry in entries for route in entry['outcomes']
                         for branch in (route['success'], route.get('failure', []))
                         for reward in branch if reward['kind'] == 'potential')


def feature_pair(cards):
    # Two released Luna cards illustrate why a character name alone is insufficient.
    sample = [cards[i] for i in (7100301, 7104501)]
    links = ''.join(f'<a href="{c["id"]}.html">{art(c, "thumbs", eager=True)}<span><small>{esc(c["stat"])} 훈련</small><b>{esc(c["name"])}</b></span></a>' for c in sample)
    return f'<aside class="card-sample" aria-label="루나 카드 비교"><p>같은 루나, 다른 훈련</p><div>{links}</div></aside>'


def roster(catalog, cards, events, skills):
    listings = []
    ordered = sorted(cards.values(), key=lambda c: (GRADES.index(c['grade']), c['name'], c['id']))
    for i, c in enumerate(ordered):
        entries = events[str(c['id'])]
        words = (str(c['id']), c['name'], c['owner'], c['grade'], c['stat'], c.get('classTag'), c.get('specialTag'),
                 *(e['name'] for e in c['effects']), *(e['gate']['name'] for e in c['effects'] if e.get('gate')),
                 *(e['title'] for e in entries), *(skills[str(pid)]['name'] for pid in offered(entries)))
        terms = esc(' '.join(dict.fromkeys(w for w in words if w)))
        listings.append(f'<li data-grade="{esc(c["grade"])}" data-stat="{esc(c["stat"])}" data-terms="{terms}"><a class="shelf-card" href="{c["id"]}.html">{art(c, "thumbs", eager=i < 8)}<span class="shelf-copy"><span class="overline">{esc(c["grade"])} <span>/</span> {esc(c["stat"])} 훈련</span><strong>{esc(c["name"])}</strong><small>{esc(c["owner"])}</small></span></a></li>')
    count = len(listings)
    desc = '아르카나의 카드별 훈련 효과, 고유 효과의 인연 조건, 여정 이벤트 선택지와 잠재력 학습 조건을 비교하는 한국어 도감.'
    body = f'''<section class="atlas-head"><div class="wrap roster-hero"><div><p class="folio">여정 자료실 <span>/</span> 아르카나 편</p><h1>아르카나 도감</h1><p class="atlas-lead">어떤 카드를 덱에 넣을까요? 그림을 고르면 내 카드 레벨에서 열리는 효과와 여정에서 만날 선택지를 볼 수 있습니다.</p></div>{feature_pair(cards)}</div></section>
<section class="wrap roster-body" aria-labelledby="list-title"><div class="section-line"><h2 id="list-title">카드 목록</h2><p id="count" role="status" aria-live="polite">전체 {count}종</p></div>
<form id="filters" role="search" aria-label="아르카나 찾기" hidden><label class="search-box">카드·인물·효과·이벤트·잠재력<input type="search" id="query" placeholder="예: 루나, 곡예사가 아니다, 운명의 길" autocomplete="off"></label><label>등급<select id="grade">{form_options(GRADES, '등급')}</select></label><label>훈련 태그<select id="stat">{form_options(STATS, '훈련')}</select></label><button type="reset">초기화</button></form>
<ul class="roster-grid card-shelf" id="roster">{''.join(listings)}</ul><p id="empty" hidden>일치하는 아르카나가 없습니다. 다른 이름을 입력하거나 조건을 초기화해 주세요.</p></section>'''
    return document('arcana', '아르카나 도감', desc, body, catalog, listing=True)


def effect_row(effect, maximum):
    steps, unlock = effect['changes'], effect['unlock']
    if not steps or steps[0]['level'] != unlock or any(not (unlock <= s['level'] <= maximum) for s in steps):
        raise ValueError(f'Incomplete change history for {effect["id"]}')
    unique = effect['kind'] == 'unique'
    gate = effect.get('gate')
    if bool(gate) != unique:
        raise ValueError(f'Inconsistent unique effect {effect["id"]}')
    title = gate['name'] if unique else effect['name']
    subtitle = f'{effect["name"]} · {effect["trigger"]}' if unique else effect['trigger']
    gate_html = f'<p class="affinity"><b>여정 중 인연 {gate["points"]} 이상일 때 발동</b></p>' if gate else ''
    rows = ''.join(f'<div data-at="{v["level"]}"><dt>Lv.{v["level"]}</dt><dd>{esc(v["display"])}</dd></div>' for v in steps)
    summary = f'수치가 바뀌는 레벨 · {len(steps)}단계' if len(steps) > 1 else '개방 시 수치'
    growth = f'<details class="growth"><summary>{summary}</summary><dl class="effect-steps">{rows}</dl></details>'
    marker = '고유 효과' if unique else '일반 효과'
    return f'''<article class="card-effect{' unique' if unique else ''}" data-unlock="{unlock}"><header><div><p class="effect-kicker">{marker} <span>· Lv.{unlock} 개방</span></p><h3>{esc(title)}</h3><p class="skill-meta">{esc(subtitle)}</p></div><b class="current-value">Lv.{maximum} · {esc(steps[-1]['display'])}</b></header>{gate_html}{growth}</article>'''


def effects_section(card):
    maximum = card['maxLevel']
    levels = ''.join(f'<option value="{n}">Lv.{n}</option>' for n in range(1, maximum + 1))
    caps = ' → '.join(f'{"기본" if b["stage"] == 0 else str(b["stage"]) + "돌파"} Lv.{b["maxLevel"]}' for b in card['limitBreaks'])
    rows = ''.join(effect_row(e, maximum) for e in sorted(card['effects'], key=lambda e: (e['kind'] != 'unique', e['unlock'])))
    return f'''<section class="guide-section first-section" id="effects"><p class="folio dark">01 <span>/</span> 편성</p><h2>카드 레벨별 여정 효과</h2><p class="section-hint">레벨은 카드의 성장 단계입니다. 고유 효과는 카드 레벨이 충분해도 해당 여정에서 인연 조건을 따로 채워야 합니다.</p><p class="caps">레벨 상한 <span>{esc(caps)}</span></p>
<div class="level-control" id="level-control" hidden><label for="card-level">내 카드 레벨</label><select id="card-level">{levels}</select><output id="level-status" for="card-level" aria-live="polite"></output></div><noscript><p>각 효과에 최대 레벨의 수치를 표시합니다. 아래 목록을 펼치면 중간 레벨도 확인할 수 있습니다.</p></noscript>
<div class="card-effects">{rows}</div><details class="guide-rule training-key"><summary>링크·감응·초감응은 어떻게 다른가요?</summary><p>아르카나가 참여하는 훈련이 링크 훈련입니다. 훈련과 그 카드의 태그가 일치하면 감응 훈련, 인연 포인트가 일정 기준에 도달한 상태에서 감응 훈련을 하면 초감응 훈련입니다. ‘발생 확률 상승’은 기회를, ‘효과 상승’은 훈련 결과를 바꿉니다. 게임에서 % 없이 표시하는 발생 보정은 이 도감에서도 정수로 표기합니다.</p><p>지원 의뢰 전용 효과는 토벌 의뢰와 평가전에 적용되지 않습니다.</p></details></section>'''


def reward_list(rewards):
    parts = []
    for r in rewards:
        kind, name = r['kind'], esc(r['name'])
        if kind == 'potential':
            name = f'<a href="#potential-{r["id"]}">{name}</a>'
        amount = (f'<b class="{"loss" if r["amount"] < 0 else "amount"}">{r["amount"]:+d}</b>'
                  if 'amount' in r else '<small>수량 미표기</small>')
        parts.append(f'<li><span class="reward-kind">{REWARD_LABELS[kind]}</span> {name} {amount}</li>')
    return '<ul class="route-rewards">' + ''.join(parts) + '</ul>' if parts else '<p class="section-hint">기재된 보상 없음</p>'


def event_article(entry, ids):
    choice = entry['mode'] == 'choice'
    labels = defaultdict(list)
    # Follow the dialogue's visible button order, not the numeric reward anchor order.
    for menu in sorted(entry.get('menus', []), key=lambda m: m['form'] == 'short'):
        for button in menu['buttons']:
            pair = (menu['form'], button['label'])
            if pair not in labels[button['anchor']]:
                labels[button['anchor']].append(pair)
    outcomes = {o['anchor']: o for o in entry['outcomes']}
    if choice and labels.keys() != outcomes.keys():
        raise ValueError(f'Event {entry["id"]}: visible choices do not cover reward routes')
    previous = entry.get('previous')
    context = []
    if previous:
        title = esc(previous['title'])
        if previous['id'] in ids:
            title = f'<a href="#event-{previous["id"]}">{title}</a>'
        context.append(f'선행 이벤트: {title} 완료')
    if entry.get('hero'):
        context.append('구원자 조건: ' + esc(entry['hero']['name']))
    context.append({True: '반복 가능', False: '반복 불가', None: '반복 여부 미표기'}[entry['repeat']])
    branches = []
    for anchor in (labels if choice else outcomes):
        route = outcomes[anchor]
        heading = ''
        if choice:
            forms = labels[anchor]
            primary = forms[0][1]
            aliases = ''.join(f'<small>{"요약" if form == "short" else "일반"} 대사: {esc(label)}</small>' for form, label in forms[1:] if label != primary)
            heading = f'<h4>{esc(primary)}</h4>{aliases}'
        conditions = ' · '.join(esc(s) for s in route.get('conditions', []))
        if conditions:
            heading += f'<p class="route-condition">판정 조건: {conditions}</p>'
        if 'failure' in route:
            rewards = f'<div class="route-result"><b>성공</b>{reward_list(route["success"])}</div><div class="route-result fail"><b>실패</b>{reward_list(route["failure"])}</div>'
        else:
            rewards = reward_list(route['success'])
        branches.append(f'<div class="event-route">{heading}{rewards}</div>')
    return f'<article class="linked-event" id="event-{entry["id"]}"><p class="overline">{"보상이 갈리는 선택" if choice else "보상 선택 없음"}</p><h3>{esc(entry["title"])}</h3><p class="event-context">{" · ".join(context)}</p>{"".join(branches)}</article>'


def events_section(entries):
    ids = {e['id'] for e in entries}
    listing = ''.join(event_article(e, ids) for e in entries)
    return f'<section class="guide-section" id="events"><p class="folio dark">02 <span>/</span> 분기</p><h2>연계 이벤트</h2><p class="section-hint">등장 순서나 발생을 보장하는 목록이 아닙니다. 선행 이벤트가 필요한지, 대사에 따라 보상이 갈리는지 먼저 확인하세요. 성공 확률이나 기재되지 않은 수량은 추정하지 않았습니다.</p>{listing}</section>'


def potential_article(pid, skill, units):
    if 'categoryId' in skill:
        learners = ' · '.join(f'<a href="../characters/{u["id"]}.html">{esc(u["displayName"])}</a>' for u in units[skill['categoryId']])
        if not learners:
            raise ValueError(f'No released learner for {pid}')
    else:
        learners = esc(skill['role'])
    first, *later = skill['levels']
    upgrade = ''
    if later:
        rows = ''.join(f'<div><dt>Lv.{s["level"]}</dt><dd><b>기본 {s["points"]} PP</b><br>{prose(s["description"])}</dd></div>' for s in later)
        upgrade = f'<details class="growth"><summary>다음 레벨의 효과와 포인트</summary><dl class="level-rows">{rows}</dl></details>'
    return f'<article class="learned" id="potential-{pid}"><h3>{esc(skill["name"])}</h3><p class="learner">학습 대상 · {learners}</p><p class="pp">Lv.1 · 기본 {first["points"]} PP</p><p>{prose(first["description"])}</p>{upgrade}</article>'


def potentials_section(entries, skills, units):
    ids = offered(entries)
    if ids:
        desc = '이벤트에서 후보가 제시되는 것과 배워서 효과를 쓰는 것은 다릅니다. 학습 대상과 기본 잠재력 포인트(PP)를 확인하세요. 할인은 반영하지 않았습니다.'
        rows = ''.join(potential_article(pid, skills[str(pid)], units) for pid in ids)
    else:
        desc = '이 카드의 연계 이벤트에는 직접 보상으로 기재된 잠재력이 없습니다. 여정의 다른 경로는 이 목록에 포함하지 않습니다.'
        rows = ''
    return f'<section class="guide-section" id="potentials"><p class="folio dark">03 <span>/</span> 학습</p><h2>이벤트에서 만나는 잠재력</h2><p class="section-hint">{desc}</p>{rows}</section>'


def expert_section(card, mode):
    bands = sorted({s['level'] for row in card['expert'] for s in row['tiers']})
    heads = ''.join(f'<th scope="col">Lv.{n}</th>' for n in bands)
    body = []
    for row in card['expert']:
        tiers = {t['level']: t['display'] for t in row['tiers']}
        cells = ''.join(f'<td>{esc(tiers.get(n, "—"))}</td>' for n in bands)
        body.append(f'<tr><th scope="row">{esc(row["name"])}<small>{esc(row["stat"])}</small></th>{cells}</tr>')
    rules = ' · '.join(esc(req) for req in mode['requirements'])
    return f'<section class="guide-section" id="expert"><p class="folio dark">별도 모드 <span>/</span> 자율</p><h2>{esc(mode["name"])}</h2><p class="section-hint">{rules}</p><details class="growth expert"><summary>이 모드의 환산 수치 보기</summary><p>일반 여정과 다른 환산표입니다. 각 행은 일반 효과가 이 모드에서 어떤 수치로 바뀌는지 보여 줍니다. 해당 카드 레벨 구간의 열만 읽으며, 이전 열이나 일반 여정 효과와 합산하지 않습니다.</p><div class="tier-scroll" tabindex="0" role="region" aria-label="심화 자율 여정 레벨 구간별 수치"><table><thead><tr><th scope="col">일반 효과 → 적용 항목</th>{heads}</tr></thead><tbody>{"".join(body)}</tbody></table></div></details></section>'


def relatives(card, family, units):
    others = [c for c in family if c['id'] != card['id']]
    if others:
        links = ''.join(f'<li><a href="{c["id"]}.html">{art(c, "thumbs")}<span><small>{esc(c["grade"])} · {esc(c["stat"])}</small><b>{esc(c["name"])}</b></span></a></li>' for c in others)
        related = f'<ul class="card-relations">{links}</ul>'
    else:
        related = '<p class="section-hint">이 도감에 같은 인물 분류의 다른 카드는 없습니다.</p>'
    heroes = ''.join(f'<a href="../characters/{u["id"]}.html"><img src="../characters/art/portraits/{u["id"]}.webp" width="40" height="40" loading="lazy" alt=""><span>{esc(u["displayName"])}</span></a>' for u in units)
    return f'<section class="guide-section" id="relations"><p class="folio dark">연관 <span>/</span> 편성 비교</p><h2>같은 인물의 다른 카드</h2><p class="section-hint">인물 분류가 같은 아르카나 두 장은 한 덱에 함께 넣을 수 없습니다. 여정을 떠나는 구원자와 같은 타이틀의 카드 한 장을 편성하는 것은 가능하며, 해당 카드의 훈련 효과가 5% 상승합니다.</p>{related}<h3 class="related-title">구원자 도감에서 보기</h3><div class="hero-relations">{heroes}</div></section>'


def detail(card, note, catalog, entries, skills, units, family):
    labels = (card['grade'], card['stat'] + ' 훈련', card.get('classTag'), card.get('specialTag'))
    tags = ''.join(f'<li>{esc(s)}</li>' for s in labels if s)
    head = f'''<section class="atlas-head"><div class="wrap entry-head"><div><a class="back" href="./">← 아르카나 목록</a><p class="edition-title">{esc(card["owner"])}</p><h1>{esc(card["name"])}</h1><ul class="identity-tags" aria-label="카드 정보">{tags}</ul><p class="headline">{esc(note)}</p><a class="plan-entry" href="../planner/?cards={card["id"]}">이 카드로 여정 세팅</a></div><figure class="plate">{art(card, "plates")}</figure></div></section>'''
    sections = [('effects', '레벨별 효과', effects_section(card)), ('events', '연계 이벤트', events_section(entries)),
                ('potentials', '잠재력 학습', potentials_section(entries, skills, units)),
                ('expert', '심화 자율 여정', expert_section(card, catalog['expertMode'])),
                ('relations', '같은 인물 비교', relatives(card, family, units[card['categoryId']]))]
    toc = ''.join(f'<a href="#{key}">{label}</a>' for key, label, _ in sections)
    content = ''.join(section for _, _, section in sections)
    body = f'{head}<div class="wrap entry-grid"><nav class="contents" aria-label="카드 목차"><b>이 카드에서</b>{toc}</nav><div class="entry-body">{content}<a class="return" href="./">← 아르카나 목록으로</a></div></div>'
    return document('arcana', card['name'] + ' · 아르카나', note, body, catalog, level_picker=True)


def main():
    catalog, event_db, pot_db, notes = (json.loads((ROOT / f'{n}.json').read_bytes()) for n in ('catalog', 'events', 'potentials', 'field-notes'))
    characters = json.loads((ROOT.parent / 'characters' / 'catalog.json').read_bytes())
    if len({x['build'] for x in (catalog, event_db, pot_db, characters)}) != 1:
        raise ValueError('Guide sources do not describe the same release')
    cards = {c['id']: c for c in catalog['cards']}
    keys = {str(k) for k in cards}
    events, skills = event_db['cards'], pot_db['skills']
    if len(cards) != len(catalog['cards']) or keys != notes.keys() or keys != events.keys():
        raise ValueError('Card roster, events and field notes must agree exactly')
    if {c['stat'] for c in cards.values()} != set(STATS) or {c['grade'] for c in cards.values()} != set(GRADES):
        raise ValueError('Review search facets for this release')
    units, families = defaultdict(list), defaultdict(list)
    for u in characters['units']:
        units[u['categoryId']].append(u)
    for c in sorted(cards.values(), key=lambda c: (GRADES.index(c['grade']), c['name'])):
        if c['categoryId'] not in units:
            raise ValueError(f'No released character for {c["name"]}')
        families[c['categoryId']].append(c)
    (ROOT / 'index.html').write_text(roster(catalog, cards, events, skills), encoding='utf-8', newline='\n')
    for cid, card in cards.items():
        key = str(cid)
        page = detail(card, notes[key], catalog, events[key], skills, units, families[card['categoryId']])
        (ROOT / f'{cid}.html').write_text(page, encoding='utf-8', newline='\n')
    print(f'Built {len(cards)} Arcana pages and index for {catalog["build"]}')


if __name__ == '__main__':
    main()
