"""Cold Edge clients against a seeded, isolated baseline and tabbed console, in that order."""
import gzip
import json
import os
import re
from pathlib import Path
from statistics import median
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright


BASES = os.environ['BENCH_BASES'].split(',')
RUNS = int(os.getenv('CONSOLE_SAMPLES', '7'))
if len(set(BASES)) != 2 or len(BASES) != 2 or RUNS < 5 or not all(
        re.fullmatch(r'http://(127\.0\.0\.1|localhost):\d+', base) for base in BASES):
    raise ValueError('BENCH_BASES must specify two isolated local Workers; CONSOLE_SAMPLES >= 5')

# Stamp an animation frame with actual metrics and the local endpoint, not the shell or a spinner.
OVERVIEW = r'''
window.addEventListener('DOMContentLoaded', () => {
  function measure() {
    const cards = document.querySelectorAll('.metric-card');
    const address = document.querySelector('[aria-label="复制网关地址"]');
    if (cards.length !== 4 || !cards[3].offsetWidth || !address?.textContent.includes(location.origin + '/v1') ||
        !/上游服务\s*10/.test(cards[1].textContent) || !/调用链\s*9/.test(cards[2].textContent) ||
        !/5\s*\/\s*5/.test(cards[3].textContent)) return requestAnimationFrame(measure);
    window.overviewReady = performance.now();
  }
  requestAnimationFrame(measure);
});'''

# The original page renders both lists on entry. In the new console measure each first click separately.
LIST = '''([id, selector, count]) => new Promise((resolve, reject) => {
  const start = performance.now();
  const tab = document.getElementById(id);
  if (tab) tab.click();
  function measure() {
    const rows = document.querySelectorAll(selector);
    if (rows.length === count && rows[count - 1].offsetWidth) return resolve(tab ? performance.now() - start : 0);
    if (performance.now() - start > 6000) return reject(new Error('Missing content: ' + selector));
    requestAnimationFrame(measure);
  }
  requestAnimationFrame(measure);
})'''


def sample(browser, version, latency):
    base = BASES[version]
    state = [{'name': 'gw_theme', 'value': 'light'}, {'name': 'gw_admin_token', 'value': 'test-admin-dev'}]
    context = browser.new_context(viewport={'width': 1440, 'height': 900}, service_workers='block',
                                  storage_state={'cookies': [], 'origins': [{'origin': base, 'localStorage': state}]})
    try:
        page = context.new_page()
        session = context.new_cdp_session(page)
        session.send('Network.enable')
        session.send('Network.setCacheDisabled', {'cacheDisabled': True})
        session.send('Network.emulateNetworkConditions', {'offline': False, 'latency': latency,
                                                          'downloadThroughput': -1, 'uploadThroughput': -1})
        page.add_init_script(OVERVIEW)
        responses, errors = [], []
        page.on('pageerror', lambda err: errors.append(str(err)))
        page.on('response', lambda response: responses.append(response))
        page.goto(base + '/', wait_until='domcontentloaded')
        page.wait_for_function('() => window.overviewReady > 0', timeout=8000)
        if version == 0:
            page.locator('#ink-garden-title').wait_for()
            assert page.locator('#upstream article').count() == 10 and page.locator('#chain li[draggable]').count() == 5
        else:
            assert page.locator('#tab-overview[aria-selected=true]').count() == 1
        # Collect all automatic downloads, including lazy decoration. This wait is NOT part of overviewMs.
        page.wait_for_load_state('networkidle')
        paths = [urlsplit(r.url).path for r in responses]
        assert all(r.ok and r.url.startswith(base + '/') for r in responses)
        assert [p for p in paths if '/api/' in p] == ['/__pb/api/gw/dashboard']
        assets = [r.body() for r in responses if urlsplit(r.url).path.endswith(('.js', '.css'))]
        timings = page.evaluate(r'''performance.getEntriesByType('resource').filter(e => /\.(js|css)$/.test(e.name))
            .map(e => [e.decodedBodySize, e.encodedBodySize, e.transferSize])''')
        decoded, encoded, transfer = map(sum, zip(*timings))
        assert len(timings) == len(assets) and decoded == sum(map(len, assets)) and transfer > 0, 'Incomplete JS/CSS timings'
        result = {'overviewMs': page.evaluate('window.overviewReady'), 'jsCssRequests': len(assets),
                  'jsCssBytes': decoded, 'jsCssEncodedBytes': encoded, 'jsCssTransferBytes': transfer,
                  'jsCssGzipBytes': sum(len(gzip.compress(b, compresslevel=9, mtime=0)) for b in assets),
                  'dashboardRequests': 1}
        for label, tab, selector, count in [('Upstreams', 'tab-upstreams', '#upstream article', 10),
                                            ('Routing', 'tab-routing', '#chain li[draggable]', 5)]:
            start = len(responses)
            result['first' + label + 'ClickMs'] = page.evaluate(LIST, [tab, selector, count])
            new_assets = [r for r in responses[start:] if urlsplit(r.url).path.endswith(('.js', '.css'))]
            result['first' + label + 'Requests'] = len(new_assets)
            assert all(r.ok and r.url.startswith(base + '/') for r in new_assets)
        assert not errors, errors
        return result
    finally:
        context.close()


with sync_playwright() as tool:
    edge = tool.chromium.launch(channel='msedge', headless=True)
    output = {'browser': edge.version, 'samplesPerVersion': RUNS, 'cache': False, 'results': []}
    for latency in (0, 180):
        rows = [[], []]
        for i in range(RUNS):
            for version in ((0, 1) if i % 2 == 0 else (1, 0)):
                rows[version].append(sample(edge, version, latency))
        for base, values in zip(BASES, rows):
            stats = {k: round(median(v[k] for v in values), 1) for k in values[0]}
            print(base, 'latency', latency, stats, flush=True)
            output['results'].append({'base': base, 'latencyMs': latency, 'median': stats, 'runs': values})
    edge.close()
    if path := os.getenv('CONSOLE_BENCH_OUTPUT'):
        Path(path).write_text(json.dumps(output, indent=2), encoding='utf-8')
