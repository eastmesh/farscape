"""Browser check of host-stored Mixer settings and song splitting. Linux, after cargo build --locked. Uses Playwright and Chromium."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.request

from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
url = 'http://127.0.0.1:8972'
SONG = '''setcpm(30)
// a comment
sub: note("<36 34 32 31>").s("sine").gain(.5)
$: s("white*4").decay(.05).sustain(0).gain(.3)
lead: note("<72 75>").s("triangle").gain(.3)
'''
# What v0.14.0 left in a browser.
OLD = '''async radio => {
  const scope='radio:'+radio,open=indexedDB.open('farscape-mixer',1);
  localStorage.setItem('farscape.mixer.v1.'+scope,JSON.stringify({schemaVersion:1,settings:{grid:'1/8',bpm:111,backingLevel:40,allowLive:true},tracks:[]}));
  localStorage.setItem('farscape.daymix.v1',JSON.stringify({bpm:77,timing:'full',mood:''}));
  await new Promise((resolve,reject)=>{
    open.onerror=()=>reject(open.error);
    open.onupgradeneeded=()=>{
      open.result.createObjectStore('presets',{keyPath:['scope','id']}).createIndex('radio','scope');
      open.result.createObjectStore('drafts');
    };
    open.onsuccess=()=>{
      const tx=open.result.transaction(['presets','drafts'],'readwrite');
      tx.objectStore('presets').put({scope,id:'old1',name:'Old preset',kind:'backing',source:'s("sbd")',runtime:'x',revision:2});
      tx.objectStore('drafts').put('note("50").s("sine")',[scope,'']);
      tx.oncomplete=()=>{open.result.close();resolve();};
    };
  });
}'''


def serve(env):
    server = subprocess.Popen([root / 'target/debug/farscape', '--bind', '127.0.0.1:8972'], env=env)
    for _ in range(50):
        try:
            urllib.request.urlopen(url + '/api/mixer-store', timeout=2).close()
            return server
        except OSError:
            time.sleep(.1)
    raise SystemExit('Farscape did not start.')


with tempfile.TemporaryDirectory() as home, sync_playwright() as playwright:
    env = dict(os.environ, HOME=home, XDG_DATA_HOME=home)
    simulator = subprocess.Popen([sys.executable, root / 'tools/radio_sim.py', '--busy', '--tcp', '5198'], stdout=subprocess.DEVNULL)
    server = serve(env)
    try:
        action = {'op': 'connect', 'transport': 'tcp', 'endpoint': '127.0.0.1:5198'}
        urllib.request.urlopen(urllib.request.Request(url + '/api/action', data=json.dumps(action).encode(),
                               headers={'Origin': url, 'Content-Type': 'application/json'}), timeout=10).close()
        browser = playwright.chromium.launch(executable_path=shutil.which('chromium'))
        errors = []

        def visit(query='', touch=False, before=None, size=(1280, 900)):
            context = browser.new_context(has_touch=touch, viewport={'width': size[0], 'height': size[1]})
            page = context.new_page()
            page.set_default_timeout(15000)
            page.on('pageerror', lambda error: errors.append(str(error)))
            if before:
                page.goto(url + '/manifest.webmanifest')
                before(page)
            page.goto(url + '/' + query, wait_until='domcontentloaded')
            page.wait_for_function('channelPreferenceIds.size>0 && data.length>2 && MixerStore.loaded')
            page.evaluate("document.querySelectorAll('dialog[open]').forEach(d=>d.close())")
            page.click('#mixerTab')
            return page

        probe = visit()
        radio = probe.evaluate('lastState.radioIdentity')
        assert probe.evaluate("MixerState.settings().bpm") == 96
        probe.context.close()
        # An upgrading browser hands its settings to the host, then forgets them.
        first = visit(before=lambda page: page.evaluate(OLD, radio))
        assert first.input_value('[data-mx=bpm]') == '111'
        assert [p['name'] for p in first.evaluate('MixerState.list()')] == ['Old preset']
        assert first.evaluate('MixerState.draft(null)') == 'note("50").s("sine")'
        first.wait_for_function("!Object.keys(localStorage).some(k=>/^farscape\\.(mixer|daymix)/.test(k))")
        # Another browser has them, and each sees what the other changes.
        second = visit('?compat=legacy', touch=True)
        assert second.input_value('[data-mx=bpm]') == '111'
        second.fill('[data-mx=bpm]', '123')
        second.press('[data-mx=bpm]', 'Tab')
        first.wait_for_function("document.querySelector('[data-mx=bpm]').value==='123'", timeout=13000)
        # Bind the parts of a song to tracks, once with a mouse and once by touch in legacy mode.
        for page, touch in [(first, False), (second, True)]:
            press = (lambda at: at.tap()) if touch else (lambda at: at.click())
            panel = page.locator('[data-mx=song]')
            if not panel.locator('details').evaluate('d=>d.open'):
                press(panel.locator('summary'))
            panel.locator('textarea').fill(SONG)
            rows = panel.locator('.mx-part')
            names = rows.locator('b').all_inner_texts()
            assert len(names) == 3 and names[0] == 'sub' and names[2] == 'lead', names
            rows.nth(0).locator('select').select_option(label='Public')
            rows.nth(2).locator('select').select_option(label='#test')
            rows.nth(1).locator('select').select_option('backing')
            press(rows.nth(0).locator('button'))
            page.wait_for_function("TrackStudio.state('song:preview')==='preview'")
            page.once('dialog', lambda dialog: dialog.accept())
            press(panel.locator('button.mx-primary'))
            page.wait_for_function('''() => {
              const keys=[...document.querySelectorAll('.mx-player')].map(row=>row.track);
              return keys.length===3 && keys.every(key=>['ready','playing'].includes(TrackStudio.state(key)));
            }''')
            public = page.evaluate("[...document.querySelectorAll('.mx-player')].find(row=>row.textContent.startsWith('Public')).track")
            code = page.evaluate('key=>MixerState.draft(key)', public)
            assert 'sub: note' in code and '_lead:' in code and '_$:' in code and 'setcpm(30)' in code, code
            assert page.evaluate('key=>TrackStudio.trigger(key)', public)
            assert not page.evaluate('key=>TrackStudio.error(key)', public)
            page.screenshot(path=os.environ.get('SHOT', home) + f'/song-{int(touch)}.png')
            page.click('[data-mx=stopAll]')
            assert not page.locator('.mx-player').count()
            page.click('[data-mx=resume]')
        # Strudel code is one of a channel's sounds. After a reload one press starts every channel that uses it.
        first.reload()
        first.wait_for_function('channelPreferenceIds.size>0 && data.length>2 && MixerStore.loaded')
        first.evaluate("document.querySelectorAll('dialog[open]').forEach(d=>d.close())")
        state = "name=>TrackStudio.state([...channelPreferenceIds].find(([id])=>trackNameOf('channel',id)===name)[1])"
        first.wait_for_selector('.mx-start:not([hidden])')
        assert first.inner_text('.mx-start') == 'Start Strudel channels (2)'
        assert first.evaluate(state, 'Public') == 'stopped'
        first.click('.mx-start')
        first.wait_for_function(f"['Public','#test'].every(name=>({state})(name)==='ready')")
        first.wait_for_selector('.mx-start', state='hidden')
        first.get_by_role('button', name='Edit Public', exact=True).click()
        assert first.input_value('[data-mx=mode]') == 'strudel'
        # Another sound ends it, and choosing Strudel code again starts the saved code.
        first.select_option('[data-mx=mode]', 'pluck')
        first.wait_for_function(f"({state})('Public')==='stopped'")
        first.select_option('[data-mx=mode]', 'strudel')
        first.wait_for_function(f"({state})('Public')==='ready'")
        # A channel with no code yet asks for some, then Load code is the only press.
        first.get_by_role('button', name='Edit #hiking', exact=True).click()
        first.select_option('[data-mx=mode]', 'strudel')
        assert 'Load code' in first.inner_text('[data-mx=notice]')
        first.select_option('[data-mx=preset]', 'builtin:0')
        first.click('[data-mx=load]')
        first.wait_for_function(f"({state})('#hiking')==='ready'")
        assert not first.inner_text('[data-mx=error]')
        first.screenshot(path=os.environ.get('SHOT', home) + '/channel.png')
        # Strudel code can be the backing track, from the same menu as the built-in styles.
        assert first.input_value('[data-bt=style]') == 'strudel', 'assigning a part to the loop chose it'
        first.select_option('[data-bt=style]', 'pulse')
        first.click('[data-bt=play]')
        first.wait_for_function('BackingTrack.playing && !TrackStudio.hasBacking')
        first.select_option('[data-bt=style]', 'strudel')
        first.wait_for_function('BackingTrack.playing && TrackStudio.hasBacking')
        assert first.locator('[data-bt=shape]').is_hidden() and first.inner_text('[data-bt=status]').lower() == 'playing'
        first.locator('[data-bt=play]').scroll_into_view_if_needed()
        first.screenshot(path=os.environ.get('SHOT', home) + '/backing.png')
        first.click('[data-bt=play]')
        first.wait_for_function('!BackingTrack.active && !TrackStudio.hasBacking')
        # Its automatic options follow the timeline once it has been started here.
        first.check('[data-bt=withPlayback]')
        first.evaluate('BackingTrack.playback(true)')
        first.wait_for_function('TrackStudio.hasBacking')
        first.evaluate('BackingTrack.playback(false)')
        first.wait_for_function('!TrackStudio.hasBacking')
        first.uncheck('[data-bt=withPlayback]')
        first.click('[data-bt=edit]')
        assert first.inner_text('[data-mx=name]') == 'Backing loop' and first.input_value('#mxSource')
        # The Mixer lists what the timeline shows, in the same order.
        names = "[...document.querySelectorAll('.mx-strip')].map(row=>row.getAttribute('aria-label'))"
        first.set_viewport_size({'width': 1900, 'height': 900})
        first.evaluate("hideTrack('channel',[...channelPreferenceIds].find(([id])=>trackNameOf('channel',id)==='#emergency')[0]);MixerController.sync()")
        first.wait_for_function(f"!{names}.includes('#emergency')")
        listed = first.evaluate('MixerController.keys()')
        first.click('#timelineTab')
        first.wait_for_function('lastTimelineTrackKeys.length>0')
        assert listed == first.evaluate('lastTimelineTrackKeys'), listed
        first.click('#mixerTab')
        first.evaluate("showAllTracks();MixerController.sync()")
        first.wait_for_function(f"{names}.includes('#emergency')")
        first.evaluate("showAllTracks()")
        first.set_viewport_size({'width': 1280, 'height': 900})
        # The channel's own palette offers it too.
        first.evaluate("()=>{const [id]=[...channelPreferenceIds].find(([id])=>trackNameOf('channel',id)==='#weather');openChannelSettings(id,'#weather')}")
        first.wait_for_selector('#channelSettingsSoundMode:enabled')
        first.select_option('#channelSettingsSoundMode', 'strudel')
        palette = first.locator('#channelSettingsDialog details', has=first.locator('textarea'))
        palette.locator('textarea').fill('note("60").s("sine")')
        palette.get_by_role('button', name='Load code').click()
        first.wait_for_function(f"({state})('#weather')==='ready'")
        first.click('#channelSettingsSave')
        first.wait_for_selector('#channelSettingsDialog', state='hidden')
        assert first.evaluate(state, '#weather') == 'ready'
        # Day Mix can use that code through "My Mixer backing track".
        first.click('[data-mx=dayMix]')
        first.wait_for_selector('#dayMixer[open]')
        if not first.locator('#mixTracks fieldset').count():
            first.fill('#mixDate', first.evaluate("new Date(Date.now()-86400000).toLocaleDateString('sv-SE')"))
        first.select_option('#dayMixer [data-set=backing]', 'mixer')
        first.click('#renderMix')
        first.wait_for_function("document.querySelector('#mixStatus').textContent.includes('notes rendered')", timeout=60000)
        first.click('#closeMix')
        first.evaluate("MixerStore.set('daymix',{...MixerStore.get('daymix'),bpm:77})")
        # The same backing choice by touch, with every fallback on.
        second.locator('[data-bt=style]').select_option('strudel')
        second.locator('[data-bt=play]').tap()
        second.wait_for_function('BackingTrack.playing && TrackStudio.hasBacking')
        second.locator('[data-bt=play]').tap()
        second.wait_for_function('!BackingTrack.active && !TrackStudio.hasBacking')
        phone = visit(touch=True, size=(375, 740))
        assert phone.locator('.mx-part').count() == 3
        assert phone.evaluate('document.documentElement.scrollWidth<=innerWidth')
        phone.locator('.mx-parts').scroll_into_view_if_needed()
        phone.screenshot(path=os.environ.get('SHOT', home) + '/song-phone.png')
        # Edits made while the host is away are kept, reported and saved once it returns.
        first.evaluate('MixerStore.flush()')
        server.terminate()
        server.wait()
        first.fill('[data-mx=bpm]', '99')
        first.press('[data-mx=bpm]', 'Tab')
        first.wait_for_function("document.querySelector('[data-mx=warning]').textContent.includes('not saved yet')")
        server = serve(env)
        first.wait_for_function("!MixerStore.warning && document.querySelector('[data-mx=warning]').hidden", timeout=13000)
        with urllib.request.urlopen(url + '/api/mixer-store') as reply:
            items = json.load(reply)['items']
        assert items[f'mix:radio:{radio}']['bpm'] == 99 and items['daymix']['bpm'] == 77
        assert items[f'song:radio:{radio}']['source'] == SONG
        assert not errors, errors
        browser.close()
    finally:
        for child in [server, simulator]:
            child.terminate()
            child.wait()
