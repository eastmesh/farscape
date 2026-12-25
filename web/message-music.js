// One mix per page. Only the bundled, trusted presets reach Walzer.
window.MessageMusic = (() => {
  'use strict';
  const tempos = {night: 72, lofi: 86, pulse: 112};
  const scale = [60, 63, 65, 67, 70, 72, 75, 79];
  let mix, session, timer, voices = 0, failed = false;
  const history = [];
  function hash(value) {
    let h = 0;
    for (const char of String(value)) h = (Math.imul(31,h) + char.codePointAt(0)) >>> 0;
    return h;
  }

  function score({song, note}, preset) {
    const layer = (pattern, wave, level, attack = .02) =>
      note(pattern).sound(wave).attack(attack).release(.32).gain(level);
    const pad = layer('<[c3,g3] [eb3,bb3] [f3,c4] [g3,d4]>', 'sine', .09, .3);
    const keys = layer(preset === 'pulse' ? 'c4 g4 eb4 bb4 g4 eb4 f4 g4' :
      preset === 'lofi' ? 'eb4 ~ [g4 bb4] ~' : 'g4 ~ ~ eb4', 'triangle', .055);
    const bass = layer('<c2 eb2 f2 g2>', 'sine', .13);
    const beat = layer('c2 ~ c2 ~', 'sine', .13).decay(.08).sustain(0);
    const lead = layer('~ g5 ~ [eb5 c5]', 'sine', .04);
    return song({bpm:tempos[preset], bars:4}, {
      pad, keys, 0.1:{bass}, 0.3:{beat}, 0.6:{lead}
    });
  }

  function stop() {
    clearInterval(timer);
    history.length = 0;
    const old = session;
    session = null;
    if (mix) {
      const output = mix;
      mix = null;
      output.gain.setTargetAtTime(0, output.context.currentTime, .015);
      setTimeout(() => { output.disconnect(); old?.player?.dispose(); }, 100);
    }
  }

  function configure(settings) {
    if (!settings.enabled || !settings.messages || !settings.volume ||
        (session && session.preset !== settings.defaultSound)) stop();
    else if (mix) mix.gain.setTargetAtTime(settings.volume / 100, mix.context.currentTime, .03);
  }

  function tick() {
    const now = performance.now();
    while (history.length && now - history[0] >= 60000) history.shift();
    if (!history.length || now >= session.until) return stop();
    session.player?.setIntensity(Math.min(1, history.length / 40));
    const fade = Math.min(1, (session.until - now) / 4000);
    session.bus.gain.setTargetAtTime(fade, mix.context.currentTime, .25);
  }

  async function start(current) {
    try {
      const api = await import('./walzer/index.js');
      if (session !== current) return;
      const player = current.player = new api.Player({
        context:mix.context, output:current.bus, base:'/walzer/', audio:'/walzer/audio/', intensity:0
      });
      await player.load(score(api, current.preset));
      if (session !== current) return;
      await player.play();
      if (session === current) tick();
    } catch (error) {
      if (session !== current) return;
      console.warn('Walzer unavailable', error);
      failed = true;
      current.player?.dispose();
      current.player = null;
      document.getElementById('messageSoundStatus').textContent = 'Ambient playback unavailable. Playing musical notes only.';
    }
  }

  function play(settings, key, messages, {preview=false, replay=false, mode='default'} = {}) {
    const instrument = ['pluck','flute','glass'].includes(mode);
    if (mode !== 'default' && !instrument) return false;
    const ambient = Object.prototype.hasOwnProperty.call(tempos,settings.defaultSound);
    if (!ambient && !instrument && settings.defaultSound !== 'musical') return false;
    const preset = ambient ? settings.defaultSound : 'musical';
    const ctx = window.ChannelAudio.getAudioContext(window);
    if (ctx?.state !== 'running') return false;
    if (preview || (session && (session.preview || session.preset !== preset))) stop();
    if (!mix) {
      mix = ctx.createGain();
      mix.gain.value = settings.volume / 100;
      mix.connect(ctx.destination);
    }
    // Limit bursts, including when a poll delivers several conversations together.
    for (const message of messages.slice(-4)) {
      if (voices >= 8) break;
      const osc = ctx.createOscillator(), env = ctx.createGain(), t = ctx.currentTime;
      const voice = instrument ? mode : ['flute','pluck','glass'][hash(key) % 3];
      osc.type = voice === 'pluck' ? 'triangle' : 'sine';
      const midi = scale[hash(message[2] || key) % scale.length] + (voice === 'glass' ? 12 : 0) + (key.startsWith('dm:') ? 12 : 0);
      osc.frequency.value = 440 * 2 ** ((midi - 69) / 12);
      env.gain.setValueAtTime(0,t);
      env.gain.linearRampToValueAtTime(.09,t+(voice === 'flute' ? .07 : .012));
      env.gain.exponentialRampToValueAtTime(.0001,t+(voice === 'pluck' ? .42 : .95));
      osc.connect(env).connect(mix);
      voices++;
      osc.onended = () => { voices--; env.disconnect(); };
      osc.start(t);
      osc.stop(t+1);
    }
    if (replay || preset === 'musical') return true;
    if (!ctx.audioWorklet || failed) {
      document.getElementById('messageSoundStatus').textContent = 'Playing notes only. Ambient music needs HTTPS or localhost and AudioWorklet support.';
      return true;
    }
    const now = performance.now();
    if (!session) {
      const bus = ctx.createGain();
      bus.connect(mix);
      session = {preset,bus,preview};
      timer = setInterval(tick,500);
      start(session);
    }
    session.until = now + (preview ? 8000 : 60000);
    for (let i=0; i<(preview ? 28 : Math.min(40,messages.length)); i++) history.push(now);
    if (history.length > 40) history.splice(0,history.length-40);
    tick();
    return true;
  }
  return {play, configure, stop};
})();
