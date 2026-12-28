"""Offline browser smoke test. Requires Playwright and Chromium."""
import shutil
from pathlib import Path
from playwright.sync_api import sync_playwright

script = Path(__file__).resolve().parents[1] / 'web' / 'strudel.js'
# Meter the output before it reaches the device.
METER = """() => {
  const ctx=strudel.getAudioContext(),connect=AudioNode.prototype.connect;
  const meter=ctx.createAnalyser(),data=new Float32Array(2048);
  window.peak=0;
  AudioNode.prototype.connect=function(dest,...args){
    if(dest===ctx.destination)connect.call(this,meter);
    return connect.call(this,dest,...args);
  };
  setInterval(()=>{meter.getFloatTimeDomainData(data);window.peak=Math.max(peak,...data)},15);
}"""
with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path=shutil.which('chromium'))
    page = browser.new_page()
    source = script.read_text()
    external, loads = [], []
    def serve(route):
        name = route.request.url.split('/')[-1]
        if '/vendor/strudel/' in route.request.url:
            loads.append(route.request.url)
            route.fulfill(path=script.parent / 'vendor/strudel' / name, content_type='text/javascript')
        else:
            external.append(route.request.url[:150])
            route.abort()
    page.route('**/*', serve)
    page.on('requestfailed', lambda request: print(request.url, request.failure))
    page.set_default_timeout(15000)
    BODY = ('<label><select id="channelSettingsSoundMode"><option>default</option><option>strudel</option></select></label><div id="messageSoundStatus"></div>')
    page.route('http://localhost/studio', lambda route: route.fulfill(content_type='text/html', body=BODY))
    page.goto('http://localhost/studio')
    page.add_script_tag(path=script.parent / 'channel-audio.js')
    page.add_script_tag(content=source)
    page.evaluate('TrackStudio.configure({volume:50,enabled:true,messages:true});TrackStudio.select("a")')
    presets = page.evaluate('TrackStudio.presets')
    # The first instrument and the first loop go through the real editor.
    for preset in [presets[0], next(p for p in presets if p['kind'] == 'backing')]:
        print(preset['name'], flush=True)
        index = int(preset['kind'] == 'backing')
        panel = page.locator('details').nth(index)
        if not panel.evaluate('p=>p.open'):
            panel.locator('summary').click()
        panel.locator('input').check()
        assert panel.locator('optgroup').count() >= 3
        panel.locator('select').select_option(preset['id'])
        assert not panel.locator('input').is_checked()
        assert panel.locator('textarea').input_value() == preset['source']
        assert not page.locator('iframe').count()
        # Load code starts by itself after the click. The rest of this check needs a player whose button waits.
        panel.locator('button').first.click()
        page.wait_for_function('k=>["ready","playing"].includes(TrackStudio.state(k))', arg=None if index else 'a')
        if not index:
            assert page.locator('#channelSettingsSoundMode').input_value() == 'strudel'
        panel.evaluate('(box,[k,code])=>TrackStudio.load(k,code,box)', [None if index else 'a', preset['source']])
        frame = page.frames[-1]
        frame.locator('button:enabled').wait_for()
        frame.evaluate(METER)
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
            page.wait_for_function('TrackStudio.state("a")==="preview"')
            page.wait_for_function('TrackStudio.state("a")==="ready"')
            assert page.locator('iframe').count() == 1 and not frame.is_detached()
            frame.evaluate('window.peak=0')
            assert page.evaluate('TrackStudio.trigger("a")')
            frame.wait_for_function('window.peak > 0', polling=40)
        panel.locator('button').last.click()
        assert frame.is_detached()
    assert len(loads) == 2, loads

    # Every preset must sound on plain LAN HTTP, where browsers withhold AudioWorklet. Batches keep this quick.
    def play(source, loop):
        tab = browser.new_page()
        tab.route('**/*', serve)
        tab.route('http://farscape.lan/studio', lambda route: route.fulfill(content_type='text/html', body=BODY))
        tab.goto('http://farscape.lan/studio')
        assert not tab.evaluate('isSecureContext')
        tab.add_script_tag(content=source_js)
        tab.evaluate('TrackStudio.configure({volume:50,enabled:true,messages:true})')
        assert tab.evaluate('([key,code])=>TrackStudio.load(key,code,document.body)', [None if loop else 'a', source])
        return tab
    def start(tab):
        frame = tab.frames[-1]
        frame.locator('button:enabled').wait_for()
        frame.evaluate(METER)
        frame.locator('button').click()
        return frame
    source_js = source
    for first in range(0, len(presets), 6):
        batch = presets[first:first + 6]
        tabs = [play(preset['source'], preset['kind'] == 'backing') for preset in batch]
        frames = [start(tab) for tab in tabs]
        for preset, tab, frame in zip(batch, tabs, frames):
            frame.wait_for_function('window.peak > 0.004', polling=40)
            tab.wait_for_timeout(250)
            key = None if preset['kind'] == 'backing' else 'a'
            state, error = tab.evaluate('k=>[TrackStudio.state(k),TrackStudio.error(k)]', key)
            assert state in ('ready', 'playing') and not error, (preset['name'], state, error)
            print(preset['name'], round(frame.evaluate('peak'), 3), flush=True)
        for tab in tabs:
            tab.close()
    # Day Mix renders programs without a player. Every preset must give finite, audible, unclipped samples.
    tab = play('note("60").s("sine")', False)
    for result in tab.evaluate('''async () => {
      const results=[];
      for(let i=0;i<TrackStudio.presets.length;i+=6)results.push(...await Promise.all(TrackStudio.presets.slice(i,i+6).map(async p=>{
        const {list,problem}=await TrackStudio.render(p.source,p.kind==='backing'?{cycles:8,bpm:120}:{cycles:4}).promise;
        let peak=0;for(const part of list)for(const n of part)peak=Math.max(peak,Number.isFinite(n)?Math.abs(n):99);
        return [p.name,p.kind,list.length,list[0].length,peak,problem];
      })));
      return results;
    }'''):
        name, kind, parts, length, peak, problem = result
        assert not problem and .005 < peak < 1.5, result
        assert parts == (1 if kind == 'backing' else 4), result
        assert kind == 'track' or length == 8 * 2 * 22050, result
    # Longer messages must last longer, and pitch must move named notes as well as numbers.
    lengths = tab.evaluate('''async () => {
      const size=async (code,options)=>(await TrackStudio.render(code,{cycles:1,...options}).promise).list[0];
      const code='note("60").s("sine").decay(.2).sustain(0)';
      const crossings=part=>{let n=0;for(let i=1;i<2000;i++)if(part[i-1]<0&&part[i]>=0)n++;return n;};
      const named='n("0").scale("C4:minor").s("sine")';
      return [(await size(code,{duration:.4})).length,(await size(code,{duration:2})).length,
        crossings(await size(named,{})),crossings(await size(named,{pitch:12}))];
    }''')
    assert lengths[1] > 3 * lengths[0], lengths
    assert abs(lengths[3] - 2 * lengths[2]) <= 2, lengths
    assert 'nosuchsound' in tab.evaluate('TrackStudio.render(`s("nosuchsound")`).promise.then(()=>"",e=>e.message)')
    assert tab.locator('iframe').count() == 1
    tab.close()
    # A loop that cannot sound says why instead of only showing Playing.
    tab = play('note("c3").s("supersaw")', True)
    start(tab)
    tab.wait_for_function('/HTTPS/.test(TrackStudio.error(null))')
    assert tab.evaluate('TrackStudio.state(null)') == 'playing'
    tab.close()
    assert not external, external
    browser.close()
