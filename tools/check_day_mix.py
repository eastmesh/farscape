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
        # A mood, a custom length and compressed silence, rendered with a backing track.
        page.select_option('#mixMood', 'rave')
        page.select_option('#mixLength', 'custom')
        page.fill('#mixMinutes', '0')
        page.fill('#mixSeconds', '45')
        page.press('#mixSeconds', 'Tab')
        assert page.input_value('#mixSeconds') == '45' and page.input_value('#mixMood') == 'rave'
        page.uncheck('[data-set=wholeBars]')
        page.click('#renderMix')
        page.wait_for_function("document.querySelector('#mixPlayer').duration===45")
        page.click('#stopMix')
        # Every control survives a change of day, closing the dialog and a reload.
        page.evaluate('''() => {
          const day=document.querySelector('#mixDate').value,[from]=DayMix.dayBounds(day);
          data.push(...data.filter(m=>m[1]>=from && !isOutgoingMessage(m)).map(m=>[m[0],from-3600,...m.slice(2)]));
        }''')
        row = '#mixTracks fieldset >> nth=0'
        name = page.locator(row).locator('legend').inner_text().split(' · ')[0]
        def controls():
            # Tracks follow the day's messages, so find this one by name.
            return page.evaluate('''name => {
              const row=[...document.querySelectorAll('#mixTracks fieldset')].find(r=>r.firstChild.textContent.startsWith(name+' · '));
              const [level,mute,solo]=row.querySelectorAll('input'),[voice,octave]=row.querySelectorAll('select');
              return [level.value,mute.checked,solo.checked,voice.value,octave.value,row.querySelector('textarea')?.value];
            }''', name)
        code = 'note("<60 67>").s("triangle").decay(.2).sustain(0)'
        page.locator(row).locator('select').first.select_option('strudel')
        page.wait_for_function("document.querySelector('#mixTracks textarea').value.length>0")
        page.locator(row).locator('textarea').fill(code)
        page.locator(row).locator('select').nth(1).select_option('-1')
        page.locator(row).locator('input[type=range]').fill('35')
        page.locator(row).locator('input[type=checkbox]').nth(0).check()
        page.locator(row).locator('input[type=checkbox]').nth(1).check()
        page.select_option('#mixTiming', 'full')
        kept = ['35', True, True, 'strudel', '-1', code]
        assert controls() == kept, controls()
        today = page.input_value('#mixDate')
        earlier = page.evaluate("day=>new Date((DayMix.dayBounds(day)[0]-3600)*1000).toLocaleDateString('sv-SE')", today)
        page.fill('#mixDate', earlier)
        page.wait_for_function("document.querySelector('#mixTracks textarea')?.value.length>0")
        assert controls() == kept, controls()
        # Render straight after changing day, while the code may still be loading.
        page.locator('#mixTracks fieldset').first.locator('input[type=checkbox]').nth(0).uncheck()
        page.fill('#mixDate', today)
        page.click('#renderMix')
        page.wait_for_function("document.querySelector('#mixPlayer').duration>0")
        page.fill('#mixDate', earlier)
        page.click('#closeMix')
        page.get_by_role('button', name='Day Mix', exact=True).first.click()
        assert page.input_value('#mixDate') == earlier
        page.click('#closeMix')
        page.reload()
        page.wait_for_function('channelPreferenceIds.size>0 && data.length>2')
        page.evaluate("document.querySelectorAll('dialog[open]').forEach(d=>d.close())")
        page.get_by_role('button', name='Day Mix', exact=True).first.click()
        page.fill('#mixDate', today)
        page.wait_for_function("document.querySelector('#mixTracks textarea')?.value.length>0")
        # Solo is dropped on reload, as in Mixer.
        assert controls() == ['35', False, False, 'strudel', '-1', code], controls()
        assert [page.input_value('#mixMood'), page.input_value('#mixTiming'), page.input_value('#mixSeconds')] == ['', 'full', '45']
        page.click('#mixReset')
        assert controls()[:5] == ['80', False, False, '', '0'], controls()
        assert page.input_value('#mixTiming') == 'trim' and page.input_value('#mixMood') == 'field'
        page.set_viewport_size({'width': 375, 'height': 750})
        assert page.locator('#dayMixer').evaluate('d=>d.scrollWidth<=d.clientWidth')
        page.click('#closeMix')
        # The backing track runs from the timeline and stops with everything else.
        page.click('#backingToggle')
        page.wait_for_function('BackingTrack.playing')
        page.click('#mixerEmergency')
        assert not page.evaluate('BackingTrack.active')
        page.click('#mixerEmergency')
        # Also exercise the integrated Mixer with a real radio session and a fresh browser store.
        page.click('#mixerTab')
        page.locator('[data-control=edit]').first.click()
        editor = page.locator('#mxSource')
        program = 'note("60").gain(0.01)'
        page.select_option('[data-mx=preset]', value='builtin:0')
        assert editor.input_value() == page.evaluate('TrackStudio.presets[0].source')
        assert page.locator('[data-mx=presetTools]').is_hidden()
        assert not page.locator('#mixerView iframe').count()
        editor.fill(program)
        page.once('dialog', lambda dialog: dialog.accept('Test instrument'))
        page.click('[data-mx=save]')
        page.select_option('[data-mx=preset]', label='Test instrument')
        with page.expect_download() as preset:
            page.click('[data-mx=export]')
        saved = json.loads(preset.value.path().read_text())
        assert saved['source'] == program
        assert not page.locator('#mixerView iframe').count()
        page.click('[data-mx=back]')
        page.set_viewport_size({'width': 1280, 'height': 800})
        page.locator('[data-control=mute]').first.click()
        page.wait_for_function("document.querySelector('[data-control=mute]').getAttribute('aria-pressed')==='true'")
        page.locator('[data-control=reset]').first.click()
        page.locator('[data-control=solo]').first.click()
        page.wait_for_function("document.querySelector('[data-control=solo]').getAttribute('aria-pressed')==='true'")
        page.locator('[data-control=reset]').first.click()
        page.select_option('[data-mx=grid]', '1/8')
        page.check('[data-mx=replayEnabled]')
        page.click('[data-mx=playReplay]')
        page.click('[data-mx=pauseReplay]')
        page.click('[data-mx=stopReplay]')
        page.click('[data-mx=stopAll]')
        assert page.evaluate('MixerRouter.stopped')
        page.click('#timelineTab')
        page.click('#mixerEmergency')
        assert not page.evaluate('MixerRouter.stopped')
        page.click('#mixerTab')
        page.reload()
        page.wait_for_function("document.querySelector('[data-mx=grid]')?.value==='1/8'")
        page.locator('[data-control=edit]').first.click()
        page.wait_for_function("document.querySelector('#mxSource').value.length>0")
        assert editor.input_value() == program
        assert not page.locator('#mixerView iframe').count()
        assert not page.locator('[data-mx=error]').inner_text()
        page.set_viewport_size({'width': 320, 'height': 700})
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
        # Exercise the embedded runtime from the actual host, with external traffic blocked.
        remote = []
        def local_only(route):
            if route.request.url.startswith(url + '/'):
                route.continue_()
            else:
                remote.append(route.request.url[:150])
                route.abort()
        page.route('**/*', local_only)
        page.evaluate('TrackStudio.configure({volume:25,enabled:true,messages:true})')
        # Preview plays at the first click, for a track and for the loop, without a player to press.
        page.evaluate('''() => {
          const ctx=ChannelAudio.getAudioContext(window),meter=ctx.createAnalyser(),wave=new Float32Array(2048);
          ChannelAudio.getOutput(ctx).connect(meter);
          window.peak=0;setInterval(()=>{meter.getFloatTimeDomainData(wave);peak=Math.max(peak,...wave);},15);
        }''')
        for backing in [False, True]:
            if backing:
                page.click('[data-mx=back]')
                page.click('[data-mx=backingEdit]')
            page.locator('[data-mx=preset]').select_option(index=1)
            for stop in [False, True]:
                page.evaluate('peak=0')
                page.click('[data-mx=preview]')
                page.wait_for_function('peak>.004')
                page.wait_for_function("document.querySelector('[data-mx=state]').textContent==='preview'")
                assert not page.locator('iframe').count()
                if stop:
                    page.click('[data-mx=stopProgram]')
                page.wait_for_function("document.querySelector('[data-mx=state]').textContent==='Draft'", timeout=4500)
            assert not page.locator('[data-mx=error]').inner_text()
        page.click('[data-mx=back]')
        page.locator('[data-control=edit]').first.click()
        page.select_option('[data-mx=preset]', value='builtin:0')
        page.click('[data-mx=load]')
        player = page.frame_locator('#mixerView iframe')
        player.locator('button:enabled').click(timeout=12000)
        page.wait_for_selector('#mixerView iframe[hidden]', state='attached', timeout=12000)
        page.click('[data-mx=stopAll]')
        assert not page.locator('#mixerView iframe').count()
        assert not remote, remote
        assert not errors, errors
        browser.close()
    finally:
        for child in [server, simulator]:
            if child:
                child.terminate()
                child.wait()
