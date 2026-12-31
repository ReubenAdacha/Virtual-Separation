"""Accessibility audit with axe-core on every page, in light and dark themes, plus phone width.

Run:   python tests/a11y_audit.py path/to/axe.min.js [base_url]
Get axe:  npm pack axe-core && tar xzf axe-core-*.tgz   (the file is package/axe.min.js)
Needs: pip install playwright && playwright install chromium
"""
import sys
from playwright.sync_api import sync_playwright

AXE = sys.argv[1]; BASE = (sys.argv[2] if len(sys.argv) > 2 else 'http://localhost:8000/').rstrip('/') + '/'
PAGES = ['index','dashboard','modules','equipment','challenges','notebook','progress','about'] + ['modules/' + m for m in ['filtration','decantation','evaporation','distillation','crystallization','extraction','centrifugation']]
TAGS = ['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa','best-practice']
found = 0
with sync_playwright() as p:
    b = p.chromium.launch()
    for label, kw in [('light', dict(viewport={'width':1200,'height':900}, color_scheme='light')), ('dark', dict(viewport={'width':1200,'height':900}, color_scheme='dark')), ('phone', dict(viewport={'width':390,'height':844}, has_touch=True, is_mobile=True))]:
        ctx = b.new_context(**kw); pg = ctx.new_page()
        for u in PAGES:
            pg.goto(f'{BASE}{u}.html'); pg.wait_for_timeout(1000); pg.add_script_tag(path=AXE)
            for v in pg.evaluate("t=>axe.run(document,{runOnly:t})", TAGS)['violations']:
                found += len(v['nodes']); print(f"[{v['impact']}] {label}:{u}: {v['id']} ({len(v['nodes'])})  {v['nodes'][0]['html'][:80]}")
        ctx.close()
    b.close()
print('No violations.' if not found else f'{found} violations.'); sys.exit(1 if found else 0)
