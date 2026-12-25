"""Optional online browser smoke test. Requires Playwright and Chromium."""
import base64
import os
import shutil
from pathlib import Path
from playwright.sync_api import sync_playwright

script = Path(__file__).resolve().parents[1] / 'web' / 'strudel.js'
with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path=shutil.which('chromium'))
    page = browser.new_page()
    # CI can supply the matching npm dist/index.js. Chromium still verifies its integrity.
    bundle = os.environ.get('STRUDEL_WEB_BUNDLE')
    source = script.read_text()
    if bundle:
        payload = base64.b64encode(Path(bundle).read_bytes()).decode()
        source = source.replace('https://cdn.jsdelivr.net/npm/@strudel/web@1.4.0/dist/index.js',
                                'data:text/javascript;base64,' + payload)
    page.on('console', lambda msg: print(msg.text[:160]))
    page.on('requestfailed', lambda request: print(request.url, request.failure))
    page.set_default_timeout(35000)
    page.route('http://localhost/studio', lambda route: route.fulfill(
        content_type='text/html',
        body='<label><select id="channelSettingsSoundMode"></select></label><div id="messageSoundStatus"></div>'))
    page.goto('http://localhost/studio')
    page.add_script_tag(content=source)
    page.evaluate('TrackStudio.configure({volume:50,enabled:true,messages:true});TrackStudio.select("a")')
    for index in [0, 1]:
        panel = page.locator('details').nth(index)
        panel.locator('summary').click()
        panel.locator('textarea').fill('note("60").s("sine").gain(0.01).release(.05)')
        panel.locator('button').first.click()
        frame = page.frames[-1]
        frame.locator('button:enabled').wait_for()
        # Meter the output before it reaches the device.
        frame.evaluate("""() => {
          const ctx=strudel.getAudioContext(),connect=AudioNode.prototype.connect;
          const meter=ctx.createAnalyser(),data=new Float32Array(2048);
          window.peak=0;
          AudioNode.prototype.connect=function(dest,...args){
            if(dest===ctx.destination)connect.call(this,meter);
            return connect.call(this,dest,...args);
          };
          setInterval(()=>{meter.getFloatTimeDomainData(data);window.peak=Math.max(peak,...data)},15);
        }""")
        frame.locator('button').click()
        frame.wait_for_function('window.peak > 0', polling=40)
        if index == 0:
            page.wait_for_timeout(2600)
            frame.evaluate('window.peak=0')
            page.wait_for_timeout(300)
            assert frame.evaluate('peak') == 0
            assert page.evaluate('TrackStudio.trigger("a")')
            frame.wait_for_function('window.peak > 0', polling=40)
            # A short audition must leave the live instrument armed.
            assert page.evaluate('TrackStudio.load("a", TrackStudio.draft("a"), document.body, {preview:true})')
            audition = page.frames[-1]
            with page.expect_event('framedetached', predicate=lambda removed: removed == audition):
                audition.locator('button:enabled').click()
                page.wait_for_function('TrackStudio.state("a")==="preview"')
            page.wait_for_function('TrackStudio.state("a")==="ready"')
            assert audition.is_detached() and not frame.is_detached()
            frame.evaluate('window.peak=0')
            assert page.evaluate('TrackStudio.trigger("a")')
            frame.wait_for_function('window.peak > 0', polling=40)
        panel.locator('button').last.click()
        assert frame.is_detached()
    browser.close()
