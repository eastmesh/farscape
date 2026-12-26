"""Online browser check of the Strudel sample library. Requires Playwright, Chromium and internet access."""
import os
import shutil
from pathlib import Path
from playwright.sync_api import sync_playwright

web = Path(__file__).resolve().parents[1] / 'web'
BODY = '<label><select id="channelSettingsSoundMode"></select></label><div id="messageSoundStatus"></div>'
# One or more sounds from every part of the library.
SOUNDS = {
    'drum kit': 's("bd hh sd cp")', 'Dirt-Samples': 's("amencutup:1 808bd arpy casio")',
    'drum machine': 's("bd sd").bank("RolandTR909")', 'drum machine alias': 's("bd sd").bank("tr909")',
    'piano': 'note("c3 e4").s("piano")', 'VCSL': 'note("c3 e3").s("kalimba tom_mallet:2")', 'mridangam': 's("mridangam_ta")',
    'soundfonts': 'note("c3 e4").s("gm_acoustic_bass gm_epiano1:1")', 'ZZFX': 'note("c3").s("z_square")',
    'wavetables': 'note("c3").s("wt_digital wt_digital_echoes")',
}
RENDER = '''async sounds => Promise.all(Object.entries(sounds).map(async ([name,code]) => {
  try{
    const {list,problem}=await TrackStudio.render(code,{cycles:1,samples:true}).promise;
    let peak=0;for(const n of list[0])peak=Math.max(peak,Math.abs(n));
    return [name,peak,problem];
  }catch(error){return [name,0,error.message];}
}))'''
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
proxy = os.environ.get('HTTPS_PROXY')
with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path=shutil.which('chromium'),
                                         proxy={'server': proxy, 'bypass': 'localhost'} if proxy else None)
    context = browser.new_context()
    context.set_default_timeout(45000)
    context.route('**/vendor/strudel/*', lambda route: route.fulfill(
        path=web / 'vendor/strudel' / route.request.url.split('/')[-1], content_type='text/javascript'))
    # A secure origin, because wavetables need an AudioWorklet.
    context.route('http://localhost/studio', lambda route: route.fulfill(content_type='text/html', body=BODY))

    def studio():
        page = context.new_page()
        page.goto('http://localhost/studio')
        page.add_script_tag(path=web / 'strudel.js')
        page.evaluate('TrackStudio.configure({volume:50,enabled:true,messages:true})')
        return page

    page = studio()
    for name, peak, problem in page.evaluate(RENDER, SOUNDS):
        print(name, round(peak, 3), problem, flush=True)
        assert peak > .003 and not problem, (name, peak, problem)
    # The first live note must sound even though its file has to download.
    for key, code in [('a', 'note("c3").s("gm_trumpet")'), ('a', 's("amencutup")'), (None, 's("bd*4")')]:
        page.evaluate('([key,code])=>TrackStudio.load(key,code,document.body,{samples:true})', [key, code])
        frame = page.frames[-1]
        frame.locator('button:enabled').wait_for()
        frame.evaluate(METER)
        frame.locator('button').click()
        page.wait_for_function('k=>["ready","playing"].includes(TrackStudio.state(k))', arg=key)
        frame.wait_for_function('window.peak > 0.004', polling=40, timeout=3000)
        assert not page.evaluate('k=>TrackStudio.error(k)', key)
        print('live', code, flush=True)
        page.evaluate('TrackStudio.stopAll()')
    # Without the library, the error says how to get it.
    assert 'sample library' in page.evaluate('TrackStudio.render(`s("bd")`).promise.then(()=>"",e=>e.message)')
    # One unreachable list or sound must not silence the others, and the player says what is missing.
    context.route('**/uzu-wavetables/**', lambda route: route.abort())
    context.route('**/uzu-drumkit/main/hh/**', lambda route: route.abort())
    for code, text in [('s("bd")', 'wavetables'), ('s("bd hh")', 'hh')]:
        page.evaluate('code=>TrackStudio.load("a",code,document.body,{samples:true})', code)
        page.frames[-1].locator('button:enabled').click()
        page.wait_for_function('text=>TrackStudio.state("a")==="ready"&&TrackStudio.error("a").includes(text)', arg=text,
                               timeout=15000)
        page.evaluate('TrackStudio.stopAll()')
    browser.close()
