"""Build the four linked Korean Journey planner pages and their shared selection roster.

Refresh the source, skill, graduation and base-stat projections with
their build_planner_* exporters before publishing. The browser loads only the
small roster and the data needed by the current page, not the full guide catalogues.
"""
import json
from hashlib import sha256
from pathlib import Path

from guide_layout import document

ROOT = Path(__file__).resolve().parents[1]

STEPS = (
    ('hero', 'index.html', '구원자', '구원자 선택', '여정을 떠날 구원자를 고르세요. 같은 이름의 다른 판본은 구분해서 계산합니다.'),
    ('deck', 'arcana.html', '아르카나', '아르카나 편성', '카드 아래에서 잠재스킬을 비교하고, 서로 다른 인물의 아르카나 다섯 장을 편성하세요.'),
    ('events', 'events.html', '이벤트', '이벤트 선택', '편성한 카드의 선택지를 차례로 고르세요. 대사 아래에 훈련 스탯, 자원, 잠재력 등 그 결과의 효과를 모두 표시합니다.'),
    ('skills', 'skills.html', '잠재스킬·결과', '잠재스킬 선택과 졸업 결과', '확정 잠재스킬은 이미 반영했습니다. 선택 보상은 배울 스킬을 고르고, 레벨과 할인을 조정하세요.'),
)

HERO = '''<section class="hero-selection" aria-labelledby="selected-name"><div id="hero-face"></div><div><h2 id="selected-name">구원자를 선택하세요</h2><p id="hero-meta"></p><div class="hero-settings"><label>여정 난이도<select id="difficulty"></select></label><label>구원자 공명<select id="resonance"></select></label><div id="intrinsic-fields"></div></div></div></section>
<div class="catalog-search"><label for="unit-search">이름·칭호·직업으로 찾기</label><input id="unit-search" type="search" placeholder="예: 루나, 레인저" autocomplete="off"><p id="unit-count" role="status"></p></div><ul class="unit-roster" id="unit-roster" aria-label="구원자 판본"></ul>'''

EVENTS = '''<p class="guide-note">토벌 승리·카드 이벤트 완료 기준입니다. 만나지 않은 갈림길은 비워 두세요. 훈련 스탯과 지급 자원은 난이도·카드 효과로 보정되기 전 보상표 수치입니다.</p><div id="route-list"></div><div id="scenario-pick"></div>'''

SKILLS = '''<div class="plan-columns"><section id="learning"><h2>잠재스킬</h2><p class="intro-note">고정 보상은 레벨만 바꿀 수 있습니다. 여러 출처에서 같은 스킬을 얻어도 능력치는 한 번만 더합니다.</p><div id="skill-list"></div></section>
<section class="plan-report" id="results" aria-labelledby="result-title"><h2 id="result-title">장비 없는 졸업 능력치</h2><div id="stat-sheet"></div>
<details class="training-fields" id="training"><summary>최종 훈련값 입력</summary><p>힘·체력·인내·집중·보호는 이벤트 보상을 포함한 여정 종료값을 입력하세요. 이미 입력한 훈련값에 이벤트 보상을 다시 더하지 않습니다.</p><div id="axis-fields"></div><p id="training-hint"></p></details></section></div>'''

CONTENT = {'hero': HERO, 'deck': '<div id="deck-editor"></div>', 'events': EVENTS, 'skills': SKILLS}


def page(step):
    key, _, _, title, hint = STEPS[step]
    nav = ''.join(f'<li><a data-go="{other}"' + (' aria-current="step"' if other == key else '') +
                  f' href="{file}"><span>{n}</span>{label}</a></li>'
                  for n, (other, file, label, _, _) in enumerate(STEPS, 1))
    back = '' if step == 0 else f'<a class="prev" data-go="{STEPS[step-1][0]}" href="{STEPS[step-1][1]}">이전: {STEPS[step-1][2]}</a>'
    onward = '' if step == len(STEPS)-1 else f'<a class="next" data-go="{STEPS[step+1][0]}" href="{STEPS[step+1][1]}">다음: {STEPS[step+1][2]}</a>'
    return f'''<section class="atlas-head departure"><div class="wrap"><p class="folio">여정 세팅 <span>{step+1} / 4</span></p><h1>{title}</h1><p class="atlas-lead">{hint}</p></div></section>
<div class="wrap"><nav class="step-nav" aria-label="여정 세팅 단계"><ol>{nav}</ol></nav><p id="boot" role="status">세팅 자료를 불러오는 중입니다.</p>
<noscript>계산기를 사용하려면 자바스크립트를 켜 주세요. <a href="../arcana/">아르카나 도감</a>은 그대로 볼 수 있습니다.</noscript>
<div id="workspace" class="planning" data-step="{key}" hidden><div class="step-tools"><p id="lineup-note" role="status"></p>{onward}</div>{CONTENT[key]}
<nav class="step-foot" aria-label="단계 이동">{back}{onward}</nav><p class="footnote">현재 주소를 복사하면 같은 세팅을 다시 열 수 있습니다. 게임이나 계정에는 반영하지 않습니다.</p></div></div>'''


def pick_fields(rows, keys):
    return [{k: row[k] for k in keys if row.get(k) is not None} for row in rows]


def assets_for(folder):
    # A deploy may change wire formats without a new game build. Pages caches
    # each URL individually; pin imports AND fetched projections to this HTML.
    modules = 'planner.js navigation.js hero.js deck.js choices.js skills.js report.js pp.js model.js graduation.js base-stats.js'.split()
    tables = 'roster.json sources.json skills.json graduation.json baseline.json ../arcana/events.json'.split()
    names = [p if p.startswith('../') else './' + p for p in [*modules, *tables, 'planner.css', 'deck.css']]
    return {p: f'{p}?v={sha256((folder / p).read_bytes()).hexdigest()[:12]}' for p in names}


def main():
    heroes, cards = (json.loads((ROOT / section / 'catalog.json').read_bytes()) for section in ('characters', 'arcana'))
    if heroes['build'] != cards['build']:
        raise ValueError('Update both rosters to the same release before building the planner')
    roster = {'build': heroes['build'],
              'units': pick_fields(sorted(heroes['units'], key=lambda u: (u['name'], u['id'])),
                                   ('id', 'displayName', 'name', 'alias', 'title', 'role', 'element', 'categoryId')),
              'cards': pick_fields(sorted(cards['cards'], key=lambda c: (('SSR', 'SR', 'R').index(c['grade']), c['name'])),
                                   ('id', 'name', 'owner', 'categoryId', 'grade', 'stat'))}
    folder = ROOT / 'planner'
    folder.mkdir(exist_ok=True)
    (folder / 'roster.json').write_text(json.dumps(roster, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8', newline='\n')
    assets = assets_for(folder)
    imports = json.dumps({'imports': {p: v for p, v in assets.items() if not p.endswith('.css')}}, separators=(',', ':'))
    scripts = f'<script type="importmap">{imports}</script><script type="module" src="{assets["./planner.js"]}"></script>'
    for n, (key, filename, _, title, hint) in enumerate(STEPS):
        css = ['planner.css', 'deck.css'] if key == 'deck' else ['planner.css']
        styles = ''.join(f'<link rel="stylesheet" href="{assets["./" + name]}">' for name in css)
        html = document('planner', f'{title} · 여정 세팅', hint, page(n), heroes, extra_head=styles + scripts)
        (folder / filename).write_text(html, encoding='utf-8', newline='\n')
    print(f'Built {len(STEPS)} planner pages for {len(roster["units"])} editions and {len(roster["cards"])} cards')


if __name__ == '__main__':
    main()
