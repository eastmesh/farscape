"""Linux smoke test after cargo build --locked. Uses Playwright, Chromium and isolated test history."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.request
import wave

from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
url = 'http://127.0.0.1:8971'
if not sys.platform.startswith('linux'):
    raise SystemExit('This test uses an isolated Linux XDG data directory.')

with tempfile.TemporaryDirectory() as home, sync_playwright() as playwright:
    env = dict(os.environ, HOME=home, XDG_DATA_HOME=home)
    simulator = subprocess.Popen([sys.executable, root / 'tools/radio_sim.py', '--busy', '--tcp', '5197'],
                                 stdout=subprocess.DEVNULL)
    server = None
    try:
        server = subprocess.Popen([root / 'target/debug/farscape', '--bind', '127.0.0.1:8971'], env=env)
        time.sleep(2)
        assert simulator.poll() is None and server.poll() is None, 'Check test ports 8971 and 5197'
        action = {'op': 'connect', 'transport': 'tcp', 'endpoint': '127.0.0.1:5197'}
        request = urllib.request.Request(url + '/api/action', data=json.dumps(action).encode(),
                                         headers={'Origin': url, 'Content-Type': 'application/json'})
        with urllib.request.urlopen(request, timeout=10) as reply:
            assert reply.status == 202
        browser = playwright.chromium.launch(executable_path=shutil.which('chromium'))
        page = browser.new_page()
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.set_default_timeout(60000)
        page.goto(url, wait_until='domcontentloaded')
        page.wait_for_function('channelPreferenceIds.size>0 && data.length>2')
        page.evaluate("document.querySelectorAll('dialog[open]').forEach(d=>d.close())")
        page.get_by_role('button', name='Day Mix', exact=True).first.click()
        if not page.locator('#mixTracks fieldset').count():
            # The simulator can span midnight.
            page.fill('#mixDate', page.evaluate("new Date(Date.now()-86400000).toLocaleDateString('sv-SE')"))
        page.locator('#mixTracks input[type=checkbox]').first.check()
        page.locator('#mixTracks input[type=checkbox]').first.uncheck()
        page.click('#renderMix')
        page.wait_for_function("document.querySelector('#mixPlayer').duration===240")
        assert page.locator('#mixPlayer').evaluate('audio=>audio.paused')
        with page.expect_download() as download:
            page.click('#saveMix')
        with wave.open(str(download.value.path()), 'rb') as wav:
            assert wav.getnframes() == 240 * 22050 and wav.getframerate() == 22050
        page.click('#stopMix')
        assert page.locator('#mixPlayer').is_hidden()
        page.set_viewport_size({'width': 375, 'height': 750})
        assert page.locator('#dayMixer').evaluate('d=>d.scrollWidth<=d.clientWidth')
        page.click('#closeMix')
        assert not errors, errors
        browser.close()
    finally:
        for child in [server, simulator]:
            if child:
                child.terminate()
                child.wait()
