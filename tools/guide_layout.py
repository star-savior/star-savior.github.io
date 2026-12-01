"""Shared page shell for the one-directory-deep guides and Journey planner."""
from html import escape


def esc(text):
    return escape(str(text), quote=True)


def prose(text):
    return '<br>'.join(esc(line) for line in text.splitlines())


def form_options(items, label):
    return f'<option value="">모든 {label}</option>' + ''.join(f'<option>{esc(v)}</option>' for v in items)


def document(area, title, description, content, catalog, *, listing=False, level_picker=False):
    nav = ['<a href="../">여정 서포트</a>']
    for folder, label in [('characters', '구원자 도감'), ('arcana', '아르카나 도감'), ('planner', '여정 세팅')]:
        active = folder == area
        current = (' aria-current="page"' if listing or area == 'planner' else ' aria-current="location"') if active else ''
        href = './' if active else f'../{folder}/'
        nav.append(f'<a href="{href}"{current}>{label}</a>')
    css = '<link rel="stylesheet" href="arcana.css">' if area == 'arcana' else ''
    script = '<script src="../guide-search.js" defer></script>' if listing else ''
    if level_picker:
        script += '<script src="levels.js" defer></script>'
    if area == 'planner':
        css = '<link rel="stylesheet" href="planner.css">'
        script = '<script type="module" src="planner.js"></script>'
    return f'''<!doctype html>
<html lang="ko"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#122238"><meta name="description" content="{esc(description)}">
<title>{esc(title)} | 스타세이비어</title><link rel="icon" href="../mark.svg" type="image/svg+xml">
<link rel="stylesheet" href="../site.css"><link rel="stylesheet" href="../guide.css">{css}{script}
</head><body class="guide {area}"><a class="skip" href="#main">본문으로 건너뛰기</a>
<header class="mast" id="top"><div class="wrap mast-inner"><a class="brand" href="../"><img src="../mark.svg" width="36" height="36" alt="">스타 세이비어</a><nav aria-label="사이트 메뉴">{''.join(nav)}</nav></div></header>
<main id="main">{content}</main>
<footer><div class="wrap guide-footer"><div><b>스타세이비어 비공식 팬 도감</b><p>한국어 게임 자료 {esc(catalog['date'])} · 빌드 {esc(catalog['build'])}. 게임 이미지와 명칭의 권리는 각 권리자에게 있습니다.</p></div><a href="https://starsavior.com/kr/guidelines">2차 창작 가이드라인</a><a href="#top">처음으로</a></div></footer></body></html>
'''
