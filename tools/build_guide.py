"""Rebuild the static Korean guide from characters/{catalog,tactics}.json: python tools/build_guide.py."""
from collections import defaultdict
from html import escape
from pathlib import Path
import json

ROOT = Path(__file__).resolve().parents[1] / 'characters'


def esc(text):
    return escape(str(text), quote=True)


def prose(text):
    return '<br>'.join(esc(line) for line in text.splitlines())


def image(group, stem, size, *, eager=False):
    loading = '' if eager else ' loading="lazy"'
    return (f'<img src="art/{group}/{esc(stem)}.webp" width="{size}" height="{size}"'
            f' alt=""{loading} decoding="async">')


def document(title, description, content, catalog, *, script=False):
    js = '<script src="roster.js" defer></script>' if script else ''
    return f'''<!doctype html>
<html lang="ko"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#122238"><meta name="description" content="{esc(description)}">
<title>{esc(title)} | 스타세이비어</title><link rel="icon" href="../mark.svg" type="image/svg+xml">
<link rel="stylesheet" href="../site.css"><link rel="stylesheet" href="guide.css">{js}
</head><body class="guide"><a class="skip" href="#main">본문으로 건너뛰기</a>
<header class="mast" id="top"><div class="wrap mast-inner"><a class="brand" href="../"><img src="../mark.svg" width="36" height="36" alt="">스타 세이비어</a><nav aria-label="사이트 메뉴"><a href="../">여정 서포트</a><a href="./" aria-current="{'page' if script else 'location'}">구원자 도감</a></nav></div></header>
<main id="main">{content}</main>
<footer><div class="wrap guide-footer"><div><b>스타세이비어 비공식 팬 도감</b><p>한국어 게임 자료 {esc(catalog['date'])} · 빌드 {esc(catalog['build'])}. 게임 이미지와 명칭의 권리는 각 권리자에게 있습니다.</p></div><a href="https://starsavior.com/kr/guidelines">2차 창작 가이드라인</a><a href="#top">처음으로</a></div></footer></body></html>
'''


def tags(u):
    return (f'<ul class="identity-tags" aria-label="구원자 정보"><li>{esc(u["rarity"])}</li>'
            f'<li>{esc(u["element"])} 속성</li><li>{esc(u["role"])}</li></ul>')


def form_options(items, label):
    return f'<option value="">모든 {label}</option>' + ''.join(f'<option>{esc(v)}</option>' for v in sorted(items))


def unit_skills(u):
    for skill in (*u['skills'], *u.get('blossom', {}).get('skills', [])):
        yield skill
        yield from skill.get('variants', [])


def roster(catalog, tactics, units):
    cards = []
    for index, u in enumerate(units):
        uid = u['id']
        terms = [str(uid), u['name'], u['title'], u['displayName'], tactics[str(uid)]['title']]
        if u.get('alias'):
            terms.append(u['alias'])
        terms.extend(s['name'] for s in unit_skills(u))
        terms.extend(e['name'] for e in u.get('effects', []))
        subtitle = u.get('alias') or (u['title'] if u['title'] not in u['displayName'] else u['rarity'] + ' 구원자')
        cards.append(f'''<li data-role="{esc(u['role'])}" data-element="{esc(u['element'])}" data-terms="{esc(' '.join(dict.fromkeys(terms)))}">
<a class="roster-card" href="{uid}.html">{image('portraits', uid, 88, eager=index < 8)}<span class="roster-copy"><span class="overline">{esc(u['element'])} · {esc(u['role'])}</span><strong>{esc(u['displayName'])}</strong><span class="subtitle">{esc(subtitle)}</span></span></a></li>''')
    editions = [u for u in units if u['name'] == '아세라']
    comparison = ''.join(f'<a href="{u["id"]}.html">{image("portraits", u["id"], 54, eager=True)}<span><small>{esc(u["element"])} 속성</small><b>{esc(u["title"])}</b></span></a>' for u in editions)
    spotlight = (f'<aside class="edition-sample" aria-label="아세라 버전 비교"><p>아세라 <span>/</span> 같은 이름, 다른 스킬</p><div>{comparison}</div></aside>' if len(editions) > 1 else '')
    roles = form_options({u['role'] for u in units}, '직업')
    elements = form_options({u['element'] for u in units}, '속성')
    count = len(units)
    body = f'''<section class="atlas-head"><div class="wrap roster-hero"><div><p class="folio">전투 자료실 <span>/</span> 구원자 편</p><h1>구원자 도감</h1><p class="atlas-lead">누구의 스킬을 살펴볼까요? 초상화를 고르면 발동 조건과 전투에서의 쓰임을 함께 볼 수 있습니다.</p></div>{spotlight}</div></section>
<section class="wrap roster-body" aria-labelledby="list-title"><div class="section-line"><h2 id="list-title">구원자 목록</h2><p id="count" role="status" aria-live="polite">전체 {count}종</p></div>
<form id="filters" role="search" aria-label="구원자 찾기" hidden><label class="search-box">이름·칭호·스킬·효과<input type="search" id="query" placeholder="예: 아세라, 장막 베기, 보호막" autocomplete="off"></label><label>직업<select id="role">{roles}</select></label><label>속성<select id="element">{elements}</select></label><button type="reset">초기화</button></form>
<ul class="roster-grid" id="roster">{''.join(cards)}</ul><p id="empty" hidden>일치하는 구원자가 없습니다. 다른 이름을 입력하거나 검색 조건을 초기화해 주세요.</p></section>'''
    return document('구원자 도감', '스타세이비어 구원자와 별도 버전의 전투 스킬, 노바 버스트, 발동 조건을 비교하는 한국어 도감.', body, catalog, script=True)


def growth(skill):
    rows = []
    for lv in skill['levels']:
        if lv['level'] <= 1:
            continue
        name = f'<strong>{esc(lv["name"])}</strong>' if lv.get('name') else ''
        cd = lv.get('cooldown')
        timing = f'<small class="level-cooldown">쿨타임 {cd}턴</small>' if cd is not None else ''
        rows.append(f'<div><dt>Lv. {lv["level"]}</dt><dd>{name}{timing}{prose(lv["description"])}</dd></div>')
    if not rows:
        return ''
    return f'<details class="growth"><summary>레벨별 효과</summary><dl class="level-rows">{"".join(rows)}</dl></details>'


def skill_body(skill):
    meta = [skill.get('activation'), skill.get('target')]
    cooldown = skill.get('cooldown')
    if cooldown is not None and (cooldown or skill['kind'] != '고유 패시브'):
        meta.append(f'쿨타임 {cooldown}턴' if cooldown else '쿨타임 없음')
    meta.append('Lv. 1 기준')
    line = ' · '.join(esc(s) for s in meta if s)
    nova = skill.get('nova')
    nova_html = ''
    if nova:
        label = '노바 버스트 추가 효과 · 특화 스킬' if nova['highlighted'] else '노바 버스트 추가 효과'
        nova_html = f'<aside class="nova"><b>{label}</b><p>{prose(nova["description"])}</p></aside>'
    return f'<p class="skill-meta">{line}</p><p class="skill-description">{prose(skill["description"])}</p>{nova_html}{growth(skill)}'


def skill_section(skills, prefix):
    items = []
    for slot, s in enumerate(skills, 1):
        variants = []
        for form in s.get('variants', []):
            variants.append(f'''<details class="variant"><summary>{image('skills', form['icon'], 40)}<span><small>조건부 변형</small><b>{esc(form['name'])}</b></span></summary>
<div class="variant-inner"><p class="condition"><b>교체 조건</b> {prose(form['condition'])}</p>{skill_body(form)}</div></details>''')
        items.append(f'''<article class="skill-row" id="{prefix}-{slot}"><div class="skill-icon">{image('skills', s['icon'], 72)}<span>{slot:02}</span></div><div class="skill-text"><p class="overline">{esc(s['kind'])}</p><h3>{esc(s['name'])}</h3>{skill_body(s)}{''.join(variants)}</div></article>''')
    return '\n'.join(items)


def detail(u, guide, catalog, editions):
    uid, display = u['id'], esc(u['displayName'])
    relatives = [v for v in editions if v['id'] != uid]
    related = ''
    if relatives:
        links = ''.join(f'<a href="{v["id"]}.html">{image("portraits", v["id"], 42)}<span>{esc(v["title"])} · {esc(v["element"])}</span></a>' for v in relatives)
        related = f'<div class="related"><b>같은 이름의 다른 버전</b>{links}</div>'
    title_line = f'<p class="edition-title">{esc(u["title"])}</p>' if u['title'] not in u['displayName'] else ''
    if u.get('alias'):
        title_line += f'<p class="edition-title">다른 표기 · {esc(u["alias"])}</p>'
    head = f'''<section class="atlas-head"><div class="wrap entry-head"><div><a class="back" href="./">← 구원자 목록</a>{title_line}<h1>{display}</h1>{tags(u)}<p class="headline">{esc(guide['title'])}</p>{related}</div>
<figure class="plate"><img src="art/plates/{uid}.webp" width="760" height="420" alt="{display}의 전투 도해. 캐릭터 일러스트 옆에 기본기부터 고유 패시브까지 네 스킬의 아이콘을 배치했습니다." fetchpriority="high"></figure></div></section>'''
    notes = []
    for n in guide['notes']:
        slot = n['slot']
        if not 1 <= slot <= len(u['skills']):
            raise ValueError(f'{uid}: invalid tactic slot {slot}')
        s = u['skills'][slot - 1]
        notes.append(f'<li><a href="#skill-{slot}">{image("skills", s["icon"], 42)}<span>{esc(s["kind"])} · {esc(s["name"])}</span></a><p>{esc(n["text"])}</p></li>')
    mechanics = f'<section class="field-notes" id="mechanics"><p class="folio dark">01 <span>/</span> 운용</p><h2>전투에서 이렇게</h2><p class="section-hint">기본 스킬 1레벨 기준 해설입니다.</p><ol class="notes">{"".join(notes)}</ol></section>'
    rules = f'<details class="guide-rule"><summary>노바 버스트 · 고유 패시브 성장 규칙</summary><p><b>노바 버스트</b><br>{prose(catalog["novaGuide"])}</p><p><b>한계 돌파</b><br>{prose(catalog["passiveGuide"])}</p></details>'
    skills = f'<section class="guide-section" id="skills"><p class="folio dark">02 <span>/</span> 기술</p><h2>전투 스킬</h2>{rules}{skill_section(u["skills"], "skill")}</section>'
    sections = [('mechanics', '운용 해설'), ('skills', '전투 스킬')]
    extra = []
    blossom = u.get('blossom')
    if blossom:
        sections.append(('blossom', '수호성 개화'))
        extra.append(f'<section class="guide-section" id="blossom"><p class="folio dark">성장 <span>/</span> {esc(blossom["rarity"])}</p><h2>{esc(blossom["name"])}</h2><p class="condition">{esc(blossom["condition"])}</p>{skill_section(blossom["skills"], "blossom-skill")}</section>')
    charm = u.get('journeyCharm')
    if charm:
        sections.append(('charm', '여정 전용 부적'))
        extra.append(f'<section class="guide-section" id="charm"><p class="folio dark">여정 전투 한정</p><h2>전용 부적</h2><h3>{esc(charm["name"])}</h3><p>{prose(charm["description"])}</p></section>')
    effects = []
    for e in u.get('effects', []):
        icon = image('effects', e['icon'], 40) if e.get('icon') else ''
        context = ' / '.join(esc(c) for c in e['contexts'])
        effects.append(f'<div><dt>{icon}<span><b>{esc(e["name"])}</b><small>{esc(e["kind"])} · {context}</small></span></dt><dd>{prose(e["description"])}</dd></div>')
    if effects:
        sections.append(('effects', '관련 효과'))
        extra.append(f'<section class="guide-section" id="effects"><p class="folio dark">용어 <span>/</span> 상태</p><h2>관련 효과</h2><dl class="effect-list">{"".join(effects)}</dl></section>')
    toc = ''.join(f'<a href="#{ref}">{label}</a>' for ref, label in sections)
    body = f'{head}<div class="wrap entry-grid"><nav class="contents" aria-label="이 구원자의 목차"><b>이 페이지에서</b>{toc}</nav><div class="entry-body">{mechanics}{skills}{"".join(extra)}<a class="return" href="./">← 구원자 목록으로</a></div></div>'
    title = f'{u["displayName"]} 스킬·기믹'
    return document(title, guide['title'], body, catalog)


def main():
    catalog = json.loads((ROOT / 'catalog.json').read_bytes())
    tactics = json.loads((ROOT / 'tactics.json').read_bytes())
    units = sorted(catalog['units'], key=lambda u: (u['name'], u['id']))
    ids = {str(u['id']) for u in units}
    if ids != tactics.keys() or len(ids) != len(units):
        raise ValueError('Catalog and editorial tactics must cover exactly the same distinct units')
    by_name = defaultdict(list)
    for u in units:
        by_name[u['name']].append(u)
    for u in units:
        uid = u['id']
        (ROOT / f'{uid}.html').write_text(detail(u, tactics[str(uid)], catalog, by_name[u['name']]), encoding='utf-8', newline='\n')
    (ROOT / 'index.html').write_text(roster(catalog, tactics, units), encoding='utf-8', newline='\n')
    print(f'Built roster and {len(units)} static character pages for {catalog["build"]}')


if __name__ == '__main__':
    main()
