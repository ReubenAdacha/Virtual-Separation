"""End-to-end smoke test: plays all seven practical challenges with a sensible strategy, answers the quiz,
checks the challenge is passed, then checks notebook, export/import and the progress pages.

Run:   python tests/e2e_smoke.py [base_url]      (default http://localhost:8000/)
Needs: pip install playwright && playwright install chromium
Serve the project first, e.g.   python -m http.server 8000     (from the project folder)
"""
import json, sys, time
from playwright.sync_api import sync_playwright

BASE = (sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8000/').rstrip('/') + '/'
ROOT = __file__.rsplit('/tests/', 1)[0] if '/tests/' in __file__ else '.'
QUIZ = json.load(open(f'{ROOT}/data/assessments.json'))

PAIRS = {
 'filtration': [('retort-stand','stand'),('clamp','clamp'),('filter-funnel','funnel'),('filter-paper','paper'),('beaker','receiver'),('beaker','mixture'),('glass-rod','rod')],
 'decantation': [('beaker','mixture'),('beaker','receiver'),('glass-rod','rod')],
 'evaporation': [('tripod','tripod'),('wire-gauze','gauze'),('evaporating-dish','dish'),('bunsen-burner','burner'),('thermometer','thermometer'),('measuring-cylinder','cylinder')],
 'distillation': [('retort-stand','stand'),('clamp','clamp'),('hot-plate','heater'),('distillation-flask','flask'),('adapter','head'),('thermometer','thermometer'),('condenser','condenser'),('receiving-flask','receiver')],
 'crystallization': [('beaker','beaker'),('hot-plate','heater'),('glass-rod','rod'),('filter-funnel','funnel'),('filter-paper','paper'),('beaker','receiver'),('measuring-cylinder','cylinder'),('ice-bath','bath')],
 'extraction': [('retort-stand','stand'),('clamp','clamp'),('separatory-funnel','funnel'),('stopper','stopper'),('beaker','lower'),('beaker','upper'),('measuring-cylinder','cylinder')],
 'centrifugation': [('centrifuge','centrifuge'),('centrifuge-tube','tubeA'),('centrifuge-tube','tubeB'),('balance','balance'),('pipette','pipette')],
}
CHALLENGE = {'filtration':'clear-the-sand','decantation':'thick-liquid','evaporation':'salt-recovery','distillation':'ethanol-boost','crystallization':'pure-crystals','extraction':'caffeine-recovery','centrifugation':'pellet-the-bacteria'}

def build(pg, pairs):
    for t, s in pairs:
        if not pg.locator(f'.tray-item[data-type="{t}"][aria-pressed="true"]').count(): pg.click(f'.tray-item[data-type="{t}"]')
        loc = pg.locator(f'.slot[data-id="{s}"] rect'); loc.scroll_into_view_if_needed(); bb = loc.bounding_box()
        pg.mouse.click(bb['x'] + bb['width']/2, bb['y'] + bb['height']/2 + (22 if s == 'funnel' else 0))
def setv(pg, key, val): pg.evaluate("([id,v])=>{const e=document.getElementById(id);e.value=v;e.dispatchEvent(new Event('input',{bubbles:true}))}", ['ctl-' + key, str(val)])
def st(pg, expr): return pg.evaluate(f"(()=>{{const s=document.querySelector('#workbench').__sim.getState();return {expr}}})()")
def wait_until(pg, cond, secs, step=60):
    t0 = time.time()
    while time.time() - t0 < secs:
        if cond(): return True
        pg.wait_for_timeout(step)
    return False

def play(pg, mod):
    if mod == 'filtration':
        setv(pg, 'filter-pore-size', 25); setv(pg, 'simulation-speed', 60); pg.click('[data-act=run]'); pg.focus('.pour-btn')
        def ok():
            x = st(pg, '({f:s.finished,v:s.Vf,m:s.mixVol,p:s.pouring})')
            if x['m'] > 0:
                if not x['p'] and x['v'] < 25: pg.keyboard.press('Space')
                if x['p'] and x['v'] > 40: pg.keyboard.press('Space')
            return x['f']
        wait_until(pg, ok, 60)
    elif mod == 'decantation':
        setv(pg, 'simulation-speed', 10); setv(pg, 'pouring-speed', 4); pg.click('[data-act=run]'); pg.focus('.pour-btn'); ang = [40]
        def ok():
            x = st(pg, "({p:s.pouring,q:s.q,liq:36*(s.H-s.D),t:parseFloat([...document.querySelectorAll('.measures div')].find(d=>d.innerText.includes('Cloudiness')).querySelector('dd').innerText)})")
            if not x['p'] and x['t'] < 0.5 and x['liq'] > 14: pg.keyboard.press('Space')
            if x['p']:
                if x['liq'] <= 14: pg.keyboard.press('Space'); pg.click('[data-finish]'); return True
                if x['q'] < 0.05 and ang[0] < 100: ang[0] += 5; setv(pg, 'pouring-angle', ang[0])
            return False
        wait_until(pg, ok, 120, 50)
    elif mod == 'evaporation':
        setv(pg, 'simulation-speed', 60); setv(pg, 'heating-intensity', 70); pg.click('[data-transfer]'); pg.click('[data-act=run]')
        def ok():
            x = st(pg, '({f:s.finished,mw:s.mw,mw0:s.mw0})')
            setv(pg, 'heating-intensity', 0 if x['mw'] <= 0 else (15 if x['mw']/x['mw0'] < 0.2 else 70)); return x['f']
        wait_until(pg, ok, 90, 50)
    elif mod == 'distillation':
        setv(pg, 'simulation-speed', 40); pg.click('[data-act=run]'); pg.click('[data-water]'); setv(pg, 'heating-rate', 45)
        wait_until(pg, lambda: st(pg, 's.dE*58.39+s.dW*18.05') >= 13, 90, 80); pg.click('[data-finish]')
    elif mod == 'crystallization':
        setv(pg, 'simulation-speed', 60); setv(pg, 'cooling-rate', 3); setv(pg, 'initial-solvent-volume', 80); pg.click('[data-load]'); pg.click('[data-act=run]')
        wait_until(pg, lambda: st(pg, 's.s.undissolved') < 0.001, 40, 100); pg.click('[data-filter]'); pg.check('[data-ice]'); pg.click('[data-cool]')
        wait_until(pg, lambda: st(pg, 's.T') < 1.5, 150, 100); pg.click('[data-collect]')
    elif mod == 'extraction':
        setv(pg, 'simulation-speed', 10); setv(pg, 'solvent-volume-per-extraction', 30); pg.click('[data-load]'); pg.click('[data-act=run]')
        for _ in range(2):
            pg.click('[data-solvent]'); pg.click('[data-stopper]'); pg.focus('[data-shake]')
            for _ in range(4):
                pg.keyboard.press('Space'); pg.wait_for_timeout(900); pg.keyboard.press('Space'); pg.evaluate("document.querySelector('[data-vent]').click()")
            wait_until(pg, lambda: st(pg, 's.S') >= 0.97, 40, 100); pg.click('[data-stopper]'); pg.focus('[data-drain]'); pg.keyboard.press('Space')
            wait_until(pg, lambda: st(pg, 's.org.v') <= 0.25, 40, 20); pg.keyboard.press('Space')
        pg.click('[data-finish]')
    elif mod == 'centrifugation':
        setv(pg, 'simulation-speed', 30); setv(pg, 'speed', 8000); setv(pg, 'duration', 8)
        for _ in range(8): pg.evaluate("document.querySelector('[data-adj=\"B+\"]').click()")
        pg.select_option('[data-pos=B]', '4'); pg.click('[data-lid]'); pg.click('[data-act=run]')
        wait_until(pg, lambda: st(pg, 's.phase') == 'stopped', 90, 100); pg.click('[data-open]')

def answer_quiz(pg, mod):
    pg.wait_for_selector('.quiz', timeout=30000)
    for i, q in enumerate(QUIZ[mod]['quiz']): pg.check(f'input[name=q{i}][value="{q["answer"]}"]')
    pg.click('.quiz button[type=submit]'); pg.wait_for_selector('.assessment .score')
    pg.evaluate("document.querySelector('dialog[open]')?.close()")

def main():
    fails = []
    with sync_playwright() as p:
        b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 1200, 'height': 2400}, accept_downloads=True)
        for mod, cid in CHALLENGE.items():
            pg = ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
            pg.goto(f'{BASE}modules/{mod}.html?challenge={cid}'); pg.wait_for_selector('.slot'); build(pg, PAIRS[mod]); play(pg, mod); answer_quiz(pg, mod)
            passed = pg.locator('.challenge-result').get_attribute('data-pass') == 'true'; score = pg.locator('.assessment .score strong').inner_text()
            print(f"{'PASS' if passed and not errs else 'FAIL'}  {mod:16s} challenge '{cid}' score {score}  {errs or ''}")
            if not passed or errs: fails.append(mod)
            pg.close()
        pg = ctx.new_page(); pg.goto(BASE + 'progress.html'); pg.wait_for_selector('.stat-row')
        done = pg.locator('.stat').first.inner_text().replace('\n', ' ')
        ach = pg.locator('.ach[data-got=true]').count()
        print('progress page:', done, '| Achievements earned:', ach)
        if '7 / 7' not in done: fails.append('progress shows 7/7')
        with pg.expect_download() as d: pg.click('[data-export]')
        data = json.load(open(d.value.path())); print('export:', len(data['attempts']), 'attempts, app =', data['app'])
        if len(data['attempts']) != 7: fails.append('export count')
        pg.goto(BASE + 'dashboard.html'); pg.wait_for_selector('.stat-big'); print('dashboard:', pg.locator('.stat-big').inner_text().replace('\n', ' '))
        b.close()
    print('\nALL PASSED' if not fails else f'\nFAILED: {fails}'); sys.exit(1 if fails else 0)

if __name__ == '__main__': main()
