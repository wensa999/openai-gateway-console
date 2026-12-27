"""UI regression for an isolated seed-local Worker. Requires Playwright and Edge."""
import json
import os
import re
from pathlib import Path
from urllib.parse import quote

from playwright.sync_api import expect, sync_playwright

BASE = os.environ['GW_BASE'].rstrip('/')
if not re.fullmatch(r'http://(127\.0\.0\.1|localhost):\d+', BASE):
    raise ValueError('Use a separate local Worker with seed-local.mjs')
OUT = Path(os.environ.get('ARTIFACT_DIR', '../tmp/gateway-ui'))
OUT.mkdir(parents=True, exist_ok=True)
ADMIN = 'test-admin-dev'
TABS = ['overview', 'upstreams', 'routing', 'activity', 'playground', 'settings']
checks, errors = [], []


def check(name, ok=True):
    if not ok:
        raise AssertionError(name)
    checks.append(name)
    print('PASS', name, flush=True)


def new_page(browser, token=ADMIN, width=1440):
    state = [{'name': 'gw_theme', 'value': 'light'}]
    if token:
        state.append({'name': 'gw_admin_token', 'value': token})
    ctx = browser.new_context(viewport={'width': width, 'height': 900},
                              permissions=['clipboard-read', 'clipboard-write'],
                              storage_state={'cookies': [], 'origins': [{'origin': BASE, 'localStorage': state}]})
    page = ctx.new_page()
    page.set_default_timeout(6500)
    page.on('pageerror', lambda err: errors.append(str(err)))
    requests = []
    page.on('request', lambda req: requests.append(req.url))
    page.add_init_script("""const originalFetch = window.fetch;
        window.dashboardStarts = [];
        window.fetch = function (url, opts) {
          if (String(url).includes('/api/gw/dashboard')) dashboardStarts.push(document.readyState);
          return originalFetch.call(this, url, opts);
        }""")
    return page, requests


def ready(page, tab):
    content = '.metric-card' if tab == 'overview' else '.panel-card'
    expect(page.locator(f'#panel-{tab} {content}').first).to_be_visible()
    expect(page.locator('#tab-' + tab)).to_have_attribute('aria-selected', 'true')
    expect(page.locator('main [role=tabpanel]:visible')).to_have_count(1)


def visit(page, tab):
    page.locator('#tab-' + tab).click()
    ready(page, tab)


def close_dialog(page):
    dialog = page.get_by_role('dialog')
    expect(dialog).to_be_visible()
    page.keyboard.press('Escape')
    expect(dialog).to_have_count(0)


def check_startup(browser, dashboard):
    for token in ['', 'invalid-local-pass']:
        page, requests = new_page(browser, token, 320)
        page.goto(BASE)
        expect(page.get_by_label('管理口令', exact=True)).to_be_visible()
        check('invalid login clears storage' if token else 'anonymous login uses application request',
              len([r for r in requests if '/api/gw/dashboard' in r]) == 1 and
              page.evaluate("!localStorage.getItem('gw_admin_token') && !window.takeGatewayDashboard") and
              page.evaluate("dashboardStarts[0] === 'loading'") == bool(token))
        if not token:
            page.get_by_label('管理口令', exact=True).fill(ADMIN)
            page.get_by_role('button', name='进入管理台').click()
            ready(page, 'overview')
            page.get_by_label('锁定管理台').click()
            expect(page.get_by_label('管理口令', exact=True)).to_be_visible()
            check('login and lock', page.evaluate("!localStorage.getItem('gw_admin_token')"))
        page.context.close()

    # The fixture Worker keeps its test-admin-dev token. Verify the alternate
    # browser header against a synthetic response, without changing that token.
    sample = '中文测试口令'
    page, _ = new_page(browser, sample)
    page.route('**/api/gw/dashboard?*', lambda route: route.fulfill(json=dashboard))
    with page.expect_request('**/api/gw/dashboard?*') as req:
        page.goto(BASE)
    ready(page, 'overview')
    check('UTF-8 startup header and one-time handoff', req.value.headers.get('x-admin-token-utf8') == quote(sample)
          and 'x-admin-token' not in req.value.headers and page.evaluate('dashboardStarts.length === 1 && !window.takeGatewayDashboard'))
    page.context.close()

    page, requests = new_page(browser, width=320)
    prefix = '/app-preview/app-' + 'a' * 32
    page.route(BASE + prefix + '/', lambda route: route.fulfill(response=page.request.get(BASE)))
    page.route(BASE + prefix + '/__pb/api/gw/dashboard?*', lambda route: route.fulfill(json=dashboard))
    page.goto(BASE + prefix + '/')
    ready(page, 'overview')
    check('preview uses prefixed dashboard only', [r.split('?')[0] for r in requests if '/api/gw/dashboard' in r]
          == [BASE + prefix + '/__pb/api/gw/dashboard'] and page.evaluate("dashboardStarts[0] !== 'loading'"))
    address = page.get_by_label('复制网关地址')
    expect(address).to_contain_text(BASE + prefix + '/__pb/api/gw/v1')
    check('long preview address wraps', address.evaluate('el => el.scrollWidth <= el.clientWidth + 1'))
    page.context.close()

    page, requests = new_page(browser)
    page.route('**/api/gw/dashboard?*', lambda route: route.fulfill(status=404, json={}))
    page.goto(BASE + '/#routing')
    ready(page, 'routing')
    expect(page.locator('li[draggable]')).to_have_count(5)
    page.get_by_role('button', name=re.compile('链路设置')).click()
    expect(page.locator('#chain-timeout')).to_be_visible()
    check('legacy state fallback hides unsupported controls', any('/api/gw/state' in r for r in requests) and
          not page.locator('#chain-routing,#chain-budget,#chain-idle,input[id^="weight-"]').count())
    page.context.close()


def check_lazy_tabs(browser):
    page, requests = new_page(browser)
    held = []
    page.route('**/assets/OriginsPanel-*.js', lambda route: held.append(route))
    page.goto(BASE)
    ready(page, 'overview')
    page.locator('#tab-upstreams').click()
    expect(page.locator('#panel-upstreams [role=status]')).to_be_visible()
    visit(page, 'routing')
    assert len(held) == 1
    with page.expect_response('**/assets/OriginsPanel-*.js') as module:
        held.pop().continue_()
    module.value.finished()
    ready(page, 'routing')
    visit(page, 'upstreams')
    expect(page.locator('#upstream article')).to_have_count(10)
    check('slow module cannot replace newer selection, subsequent visit reuses it',
          sum('/assets/OriginsPanel-' in url for url in requests) == 1)
    page.route('**/assets/LiveStatusPanel-*.js', lambda route: route.abort())
    page.locator('#tab-activity').click()
    expect(page.get_by_role('button', name='重新加载页面')).to_be_visible()
    visit(page, 'overview')
    check('a failed section download leaves navigation operational')
    page.context.close()


def check_layout(page):
    for theme in ['light', 'dark']:
        if theme == 'dark':
            page.get_by_label('切换到深色').click()
        check(theme + ' theme', page.evaluate("localStorage.gw_theme") == theme and
              page.evaluate("document.documentElement.classList.contains('dark')") == (theme == 'dark'))
        for width in [320, 390, 768, 1024, 1440]:
            page.set_viewport_size({'width': width, 'height': 900})
            expect(page.locator('.sidebar-tabs')).to_have_attribute('aria-orientation', 'vertical' if width >= 768 else 'horizontal')
            for tab in TABS:
                visit(page, tab)
                overflow = page.evaluate("""() => {
                    const nodes = document.querySelectorAll('.console-sidebar,.command-bar,.sidebar-tab,.sidebar-tab-label,.metric-card,.panel-card,.panel-body,article,li[draggable],.endpoint-card,button');
                    const bad = [...nodes].filter(e => e.clientWidth && e.scrollWidth > e.clientWidth + 2).map(e => e.id || e.tagName);
                    if (document.documentElement.scrollWidth > innerWidth) bad.push('document');
                    if ([...document.querySelectorAll('.sidebar-tab')].some(e => e.getBoundingClientRect().right > innerWidth)) bad.push('tab');
                    return bad;
                }""")
                if overflow:
                    raise AssertionError((theme, width, tab, overflow))
                if tab == 'overview':
                    expect(page.locator('.metric-card .card-edge')).to_have_count(4)
                    # Compare actual note text, not the entire flex item's box.
                    overlap = page.locator('.metric-card').evaluate_all("""cards => cards.filter(c => {
                      const e = c.querySelector('.card-edge').getBoundingClientRect();
                      const range = document.createRange(); range.selectNodeContents(c.children[2]);
                      const t = range.getBoundingClientRect(); return t.bottom > e.top && t.right > e.left;
                    }).map(c => c.title)""")
                    if overlap:
                        raise AssertionError((theme, width, 'edge overlaps text', overlap))
                if tab == 'upstreams':
                    cards = page.locator('#upstream article')
                    expect(cards).to_have_count(10)
                    cols = cards.evaluate_all('els => new Set(els.map(e => e.getBoundingClientRect().left)).size')
                    if cols != (2 if width >= 1280 else 1):
                        raise AssertionError((theme, width, 'wrong column count', cols))
                if tab == 'overview' or width in (320, 1440):
                    page.screenshot(path=str(OUT / f'{theme}-{width}-{tab}.png'), full_page=True)
            check(f'{theme} {width}px, six loaded panels, labels, edges and horizontal fit')
    page.get_by_label('切换到浅色').click()


def check_copy(page, scope, description):
    page.evaluate("navigator.clipboard.writeText('')")
    with page.expect_response('**/api/gw/keys/*/copy') as response:
        scope.locator('button[aria-label^="复制上游密钥"]').first.click()
    r = response.value
    page.wait_for_function("async () => ['ka','kb'].includes(await navigator.clipboard.readText())")
    check(description + ' single mock key copied', r.status == 200 and r.request.method == 'POST' and
          'no-store' in r.headers['cache-control'] and page.evaluate("!Object.values(localStorage).some(x => ['ka','kb'].includes(x))"))
    page.evaluate("navigator.clipboard.writeText('')")


def restore(page, resource, data):
    response = page.request.patch(BASE + '/api/' + resource, data=data, headers={'x-admin-token': ADMIN}, max_redirects=0)
    if not response.ok:
        raise AssertionError('fixture restore failed: ' + resource)


def check_pool(page, item, dashboard):
    origin = next(o for o in dashboard['origins'] if o['name'] == 'good')
    keys = [k for k in dashboard['keys'] if k['originId'] == origin['id']]
    assert origin['enabled'] and len(keys) == 2 and all(k['enabled'] for k in keys)
    enabled = item.get_by_label('启用上游', exact=True)
    switches = item.get_by_label('启用密钥', exact=True)
    cursor = item.get_by_text('下一把', exact=True)
    live = page.locator('#live li').filter(has=page.get_by_text('good', exact=True))

    def check_node(reason):
        visit(page, 'routing')
        node = page.locator('#chain li[draggable]').filter(has=page.get_by_text('m-good', exact=True))
        expect(node).to_contain_text(reason)
        expect(node.get_by_label('启用节点', exact=True)).to_be_disabled()
        expect(node.get_by_label('启用节点', exact=True)).to_have_attribute('aria-checked', 'true')
        expect(node.get_by_label('测活这个节点', exact=True)).to_be_disabled()
        check('node switch retains its setting, probe disabled: ' + reason)

    def toggle(control):
        with page.expect_response(lambda r: '/api/gw/dashboard?' in r.url and 'live=1' in r.url) as refreshed:
            with page.expect_response(lambda r: r.request.method == 'PATCH') as patch:
                control.click()
        assert patch.value.ok and refreshed.value.ok
        return refreshed.value.json()

    try:
        expect(cursor).to_have_count(1)
        state = toggle(enabled)
        expect(cursor).to_have_count(0)
        expect(item.get_by_role('button', name='测活', exact=True)).to_be_disabled()
        for i in range(2):
            expect(switches.nth(i)).to_be_disabled()
            expect(switches.nth(i)).to_have_attribute('aria-checked', 'true')
        visit(page, 'activity')
        expect(live).to_contain_text('上游已停用')
        check_node('上游已停用')
        check('disabled upstream never shown in rotation', not next(o for o in state['cursors'] if o['id'] == origin['id'])['enabled'])
        visit(page, 'upstreams')
        toggle(enabled)
        expect(cursor).to_have_count(1)
        toggle(switches.first)
        toggle(enabled)
        state = toggle(enabled)
        check('pause and resume preserve mixed key switches', [k['enabled'] for k in state['keys'] if k['originId'] == origin['id']] == [False, True])
        toggle(switches.last)
        expect(enabled).to_be_enabled()
        expect(enabled).to_have_attribute('aria-checked', 'true')
        expect(item.get_by_text('密钥全关')).to_be_visible()
        visit(page, 'activity')
        expect(live).to_contain_text('无可用密钥')
        check_node('无密钥')
        visit(page, 'upstreams')
        with page.expect_response(lambda r: 'live=1' in r.url):
            item.get_by_role('button', name='全部启用').click()
        expect(cursor).to_have_count(1)
        visit(page, 'activity')
        expect(live).to_contain_text(re.compile('第 [12]/2 把'))
        check('empty pool distinguished from disabled origin and recovered')
        visit(page, 'upstreams')
    finally:
        restore(page, 'gw_origins/' + origin['id'], {'enabled': origin['enabled']})
        for key in keys:
            restore(page, 'gw_keys/' + key['id'], {'enabled': key['enabled']})


def check_actions(page, requests, dashboard):
    page.locator('#tab-settings').press('Home')
    ready(page, 'overview')
    expect(page.locator('#tab-overview')).to_be_focused()
    page.get_by_label('复制模型别名').click()
    page.wait_for_function("async () => await navigator.clipboard.readText() === 'auto'")
    page.locator('.metric-card').first.click()
    close_dialog(page)
    for i, tab in enumerate(['upstreams', 'routing', 'activity'], 1):
        page.locator('.metric-card').nth(i).click()
        ready(page, tab)
        page.go_back()
        ready(page, 'overview')
    check('four actionable metrics, model alias copy, hash back')
    page.set_viewport_size({'width': 320, 'height': 880})
    page.locator('#tab-overview').press('ArrowDown')
    ready(page, 'activity')
    page.locator('#tab-activity').press('End')
    ready(page, 'settings')
    page.locator('#tab-settings').press('Home')
    page.locator('#tab-overview').press('ArrowRight')
    ready(page, 'upstreams')
    check('mobile keyboard across rows, End, Home and Right')

    page.get_by_role('button', name='添加上游', exact=True).first.click()
    page.locator('#origin-name').fill('local-draft')
    close_dialog(page)
    page.get_by_role('button', name='接入示例').click()
    dialog = page.get_by_role('dialog')
    for name in ['curl', 'Python', 'Node', 'agent 环境变量']:
        dialog.get_by_role('tab', name=name).click()
        code = dialog.locator('pre:visible').inner_text()
        check(name + ' complete URL and dialog fits', BASE + '/v1' in code and
              dialog.evaluate('e => e.scrollWidth <= e.clientWidth + 1 && [...e.querySelectorAll("[role=tab]")].every(t=>t.scrollWidth<=t.clientWidth+1)'))
    close_dialog(page)
    page.get_by_label('请求日志', exact=True).click()
    close_dialog(page)
    search = page.get_by_label('搜索上游')
    search.fill('good')
    item = page.locator('#panel-upstreams article')
    expect(item).to_have_count(1)
    toggle = item.locator('[aria-controls^="origin-keys-"]')
    expect(toggle).to_have_attribute('aria-expanded', 'true')
    check('no key fetched before click', not any(r.endswith('/copy') for r in requests))
    check_copy(page, item, 'list')
    toggle.click()
    visit(page, 'routing')
    visit(page, 'upstreams')
    expect(search).to_have_value('good')
    expect(toggle).to_have_attribute('aria-expanded', 'false')
    item.get_by_role('button', name='编辑', exact=True).click()
    pool = dialog.locator('#origin-key-pool')
    expect(pool).to_be_visible()
    check_copy(page, pool, 'editor')
    dialog.locator('[aria-controls="origin-key-pool"]').click()
    expect(pool).to_be_hidden()
    expect(dialog.locator('#origin-append-keys')).to_be_visible()
    close_dialog(page)
    check('independent pools, search persists, exactly two copy requests', sum(r.endswith('/copy') for r in requests) == 2)
    toggle.click()
    check_pool(page, item, dashboard)
    item.get_by_role('button', name='测活', exact=True).click()
    details = item.get_by_role('button', name=re.compile('看明细'))
    expect(details).to_contain_text('2 通')
    details.click()
    expect(item.get_by_text(re.compile('可用模型'))).to_be_visible()
    item.get_by_role('button', name='模型', exact=True).click()
    dialog.get_by_placeholder('手填模型名，回车加入').fill('m-good')
    dialog.get_by_placeholder('手填模型名，回车加入').press('Enter')
    dialog.get_by_role('button', name=re.compile('加入调用链')).click()
    expect(page.get_by_text('这些模型已经在当前链路里了')).to_be_visible()
    expect(dialog.get_by_role('button', name='m-good')).to_have_attribute('aria-pressed', 'true')
    close_dialog(page)
    check('upstream probe and duplicate model selection retained')
    search.fill('')
    visit(page, 'settings')
    draft = page.get_by_label('新网关访问密钥')
    draft.fill('discard-this-draft')
    visit(page, 'overview')
    visit(page, 'settings')
    expect(draft).to_have_value('')
    expect(page.get_by_role('button', name='保存', exact=True)).to_be_disabled()
    check('unsaved key discarded on tab change')

    page.locator('#policy header button').click()
    expect(page.locator('#policy .card-edge')).to_be_hidden()
    expect(page.locator('#policy input')).to_have_count(0)
    check('collapsed policy retains summary without large padding', page.locator('#policy .panel-body').evaluate('el => parseFloat(getComputedStyle(el).paddingBottom) < 20'))
    visit(page, 'routing')
    page.set_viewport_size({'width': 560, 'height': 320})
    page.get_by_role('button', name='添加节点').click()
    expect(dialog.get_by_label('上游', exact=True)).to_contain_text('edge403')
    dialog.locator('#node-model').fill('m-edge')
    dialog.get_by_role('button', name='加入链路', exact=True).click()
    expect(page.get_by_text(re.compile('这个模型已经在这条链路'))).to_be_visible()
    expect(dialog.locator('#node-model')).to_have_value('m-edge')
    check('duplicate node retains draft in short viewport', dialog.evaluate('el => el.clientHeight <= innerHeight'))
    close_dialog(page)
    page.set_viewport_size({'width': 320, 'height': 880})
    page.get_by_role('button', name=re.compile('链路设置')).click()
    expect(page.locator('#chain-idle')).to_be_visible()
    expect(page.locator('#chain-alias')).to_have_value('auto')
    weight = page.locator('input[id^="weight-"]').first
    expect(weight).to_have_value('1')
    try:
        for value in ['3', '1']:
            weight.fill(value)
            with page.expect_response(lambda r: '/api/gw_chain_nodes/' in r.url and r.request.method == 'PATCH') as updated:
                weight.press('Enter')
            expect(weight).to_be_enabled()
            check('confirmed weight ' + value, updated.value.ok and updated.value.json()['weight'] == int(value))
            page.reload()
            ready(page, 'routing')
            expect(weight).to_have_value(value)
    finally:
        restore(page, 'gw_chain_nodes/' + dashboard['nodes'][0]['id'], {'weight': 1})
    weight.fill('1001')
    weight.press('Enter')
    expect(weight).to_have_value('1')
    check('invalid weight restored')
    visit(page, 'playground')
    prompt = page.locator('#test-prompt')
    prompt.fill('draft stays across tabs')
    visit(page, 'overview')
    visit(page, 'playground')
    expect(prompt).to_have_value('draft stays across tabs')
    page.get_by_label('测试链路', exact=True).select_option(label='轮询链路')
    send = page.get_by_role('button', name='发送请求', exact=True)
    for stream, expected in [(False, 'ok from good'), (True, 'hello stream')]:
        if stream:
            page.locator('#test [role=switch]').click()
        send.click()
        expect(page.get_by_test_id('test-response')).to_have_text(expected, timeout=15000)
        expect(page.get_by_text('SSE 汇总' if stream else '非流式响应', exact=True)).to_be_visible()
        expect(send).to_be_enabled()
    check('prompt retained, real mock JSON and SSE results')
    try:
        visit(page, 'settings')
        master = page.get_by_label('允许流式响应', exact=True)
        master.click()
        expect(master).to_have_attribute('aria-checked', 'false')
        visit(page, 'playground')
        switch = page.locator('#test [role=switch]')
        expect(switch).to_be_disabled()
        expect(switch).to_have_attribute('aria-checked', 'false')
        expect(switch).to_have_text('SSE 协议 关')
        with page.expect_request('**/api/gw/test') as actual:
            send.click()
        expect(page.get_by_test_id('test-response')).to_have_text('ok from good')
        expect(send).to_be_enabled()
        check('global stream toggle controls both UI and request', actual.value.post_data_json['stream'] is False)
    finally:
        restore(page, 'gw/settings', {'stream_enabled': dashboard['settings']['stream_enabled']})
    page.goto(BASE + '/#settings')
    ready(page, 'settings')
    check('hash deep link')


with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='msedge', headless=True)
    page, requests = new_page(browser)
    with page.expect_response('**/api/gw/dashboard?*') as first:
        page.goto(BASE)
    ready(page, 'overview')
    dashboard = first.value.json()
    check('local seeded dashboard', dashboard['settings']['gateway_key'] == 'sk-gw-test-key' and
          len(dashboard['origins']) == 10 and all(o['base_url'].startswith('http://127.0.0.1:8798/') for o in dashboard['origins']))
    check('one early dashboard, no other startup API, handoff cleared', len([r for r in requests if '/api/' in r]) == 1 and
          page.evaluate("dashboardStarts.length === 1 && dashboardStarts[0] === 'loading' && !window.takeGatewayDashboard"))
    check('six tabs, garden removed', page.get_by_role('tab').count() == 6 and not page.get_by_text('山水小卷').count())
    check('sections and dialogs lazy', not any(re.search(r'(Panel|panel-controls|TestBench|Drawer|Dialog|InkGarden)-', r) for r in requests))
    check_layout(page)
    check_actions(page, requests, dashboard)
    check('no third-party resources', all(r.startswith(BASE + '/') for r in requests))
    page.context.close()
    check_startup(browser, dashboard)
    check_lazy_tabs(browser)
    browser.close()
    check('no unhandled JavaScript errors', not errors)
(OUT / 'checks.json').write_text(json.dumps(checks, ensure_ascii=False, indent=2), encoding='utf-8')
print('ALL PASS', len(checks))
