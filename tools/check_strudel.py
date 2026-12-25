"""Offline browser smoke test. Requires Playwright and Chromium."""
import shutil
from pathlib import Path
from playwright.sync_api import sync_playwright

script = Path(__file__).resolve().parents[1] / 'web' / 'strudel.js'
with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path=shutil.which('chromium'))
    page = browser.new_page()
    source = script.read_text()
    external, loads = [], []
    def serve(route):
        if route.request.url == 'http://localhost/vendor/strudel/web-1.4.0.js':
            loads.append(route.request.url)
            route.fulfill(path=script.parent / 'vendor/strudel/web-1.4.0.js', content_type='text/javascript')
        else:
            external.append(route.request.url[:150])
            route.abort()
    page.route('**/*', serve)
    page.on('console', lambda msg: print(msg.text[:160]))
    page.on('requestfailed', lambda request: print(request.url, request.failure))
    page.set_default_timeout(35000)
    page.route('http://localhost/studio', lambda route: route.fulfill(
        content_type='text/html',
        body='<label><select id="channelSettingsSoundMode"></select></label><div id="messageSoundStatus"></div>'))
    page.goto('http://localhost/studio')
    page.add_script_tag(content=source)
    page.evaluate('TrackStudio.configure({volume:50,enabled:true,messages:true});TrackStudio.select("a")')
    for preset in page.evaluate('TrackStudio.presets'):
        print(preset['name'], flush=True)
        index = int(preset['kind'] == 'backing')
        panel = page.locator('details').nth(index)
        if not panel.evaluate('p=>p.open'):
            panel.locator('summary').click()
        panel.locator('input').check()
        panel.locator('select').select_option(preset['id'])
        assert not panel.locator('input').is_checked()
        assert panel.locator('textarea').input_value() == preset['source']
        assert not page.locator('iframe').count()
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
        if preset['id'] == 'builtin:0':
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
    assert len(loads) == 1 and not external, (loads, external)
    browser.close()
