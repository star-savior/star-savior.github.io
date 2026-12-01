"""Build the Journey planning desk from the two released guide rosters.

Refresh planner/sources.json first, then skills.json and graduation.json with their
build_planner_* exporters. Regenerate the two guides and run this script to embed
only their small rosters, not the full catalogues. From the site root, verify with
`node --test tools/planner.test.mjs`.
"""
import json
from pathlib import Path

from guide_layout import document

ROOT = Path(__file__).resolve().parents[1]


def pick_fields(rows, keys):
    return [{k: row[k] for k in keys if row.get(k) is not None} for row in rows]


def main():
    heroes, cards = (json.loads((ROOT / section / 'catalog.json').read_bytes()) for section in ('characters', 'arcana'))
    if heroes['build'] != cards['build']:
        raise ValueError('Update both rosters to the same release before building the planner')
    roster = {'build': heroes['build'],
              'units': pick_fields(sorted(heroes['units'], key=lambda u: (u['name'], u['id'])),
                                   ('id', 'displayName', 'name', 'alias', 'title', 'role', 'element', 'categoryId')),
              'cards': pick_fields(sorted(cards['cards'], key=lambda c: (('SSR', 'SR', 'R').index(c['grade']), c['name'])),
                                   ('id', 'name', 'owner', 'categoryId', 'grade', 'stat'))}
    encoded = json.dumps(roster, ensure_ascii=False, separators=(',', ':')).replace('<', '\\u003c')
    slots = ''.join(f'<button class="slot" id="slot-{i}" type="button" aria-haspopup="dialog" data-slot="{i}">아르카나 {i+1} 선택</button>' for i in range(5))
    description = '구원자와 아르카나 다섯 장을 편성하고 이벤트 선택지, 배울 잠재력, 훈련 결과에 따른 졸업 전투 능력치를 비교하세요.'
    body = f'''<section class="atlas-head departure" aria-labelledby="plan-title"><div class="wrap">
<h1 id="plan-title">여정 세팅</h1><p class="atlas-lead">구원자 옆에 아르카나를 놓고, 어떤 잠재력을 배울지 골라 보세요.</p>
<p id="boot" role="status">세팅 자료를 불러오는 중입니다.</p><noscript><p>계산기를 사용하려면 자바스크립트를 켜 주세요. <a href="../characters/">구원자 도감</a>과 <a href="../arcana/">아르카나 도감</a>은 그대로 볼 수 있습니다.</p></noscript>
<div id="formation" hidden><div class="deck"><button class="slot hero-slot" type="button" id="hero-slot" data-slot="hero" aria-haspopup="dialog">구원자 선택</button><div class="card-slots" role="group" aria-label="아르카나 다섯 칸">{slots}</div></div>
<div class="board-tools"><label>여정 난이도 <select id="difficulty"></select></label><label>구원자 공명 <select id="resonance"></select></label><button type="button" id="example-plan">갈림길 예시 보기</button><span id="deck-count"></span></div></div></div></section>
<div class="wrap planning" id="planning" hidden><nav class="plan-jumps" aria-label="세팅 항목"><a href="#branches">이벤트 선택</a><a href="#learning">잠재력 학습</a><a href="#results">졸업 능력치</a></nav>
<div class="plan-columns"><div class="plan-inputs"><section id="branches" aria-labelledby="branch-title"><h2 id="branch-title">이벤트 선택</h2><p class="intro-note">서로 다른 보상은 하나씩 비교하세요. 선행 조건을 만족하고 그 이벤트를 만났을 때의 결과입니다. 훈련값·PP 보상은 난이도 보정 전 수치입니다.</p><div id="route-list"></div></section>
<section id="learning" aria-labelledby="learn-title"><h2 id="learn-title">잠재력 학습</h2><p class="intro-note">후보만으로는 능력치가 오르지 않습니다. 배울 레벨을 고르세요. 같은 잠재력은 한 번만 반영하며, PP는 할인 전 누적 비용입니다.</p><div id="scenario-pick"></div><div id="skill-list"></div></section></div>
<section id="results" class="plan-report" aria-labelledby="result-title"><h2 id="result-title">졸업 능력치</h2><p class="intro-note">이 여정에서 얻는 변화량입니다. 구원자의 기본 능력치와 장비는 포함하지 않습니다.</p>
<div id="stat-sheet"></div><details class="training-fields" id="training" open><summary>졸업 훈련값 입력</summary><p>여정 종료 화면의 값이나 비교할 목표값을 넣으세요. 구원자를 바꿔도 목표값은 유지됩니다. 이벤트 보상까지 포함한 최종값이므로 훈련 보상은 다시 더하지 않습니다.</p><div id="axis-fields"></div><p id="training-hint"></p></details><div id="learned-effects"></div></section></div>
<p class="footnote">선택은 현재 주소에 저장됩니다. 게임이나 계정에는 반영되지 않습니다. 다른 스텔라 아카이브에서 물려받는 축복은 편성만으로 특정할 수 없어 자동으로 더하지 않습니다.</p></div>
<dialog id="picker" aria-labelledby="pick-title"><div class="pick-head"><h2 id="pick-title">편성 선택</h2><button type="button" id="pick-close">닫기</button></div><label class="pick-search" for="pick-search">이름으로 찾기</label><input type="search" id="pick-search" autocomplete="off"><div class="pick-tools"><p id="pick-count" role="status"></p><button type="button" id="pick-clear">이 칸 비우기</button></div><ul id="pick-list"></ul></dialog>
<script type="application/json" id="roster-data">{encoded}</script>'''
    out = ROOT / 'planner' / 'index.html'
    out.parent.mkdir(exist_ok=True)
    out.write_text(document('planner', '여정 세팅 · 잠재력과 졸업 능력치', description, body, heroes), encoding='utf-8', newline='\n')
    print(f'Built Journey planner for {len(roster["units"])} Savior editions and {len(roster["cards"])} Arcana cards')


if __name__ == '__main__':
    main()
