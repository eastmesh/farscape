// One mix per page. Only the bundled, trusted presets reach Walzer.
window.MessageMusic = (() => {
  'use strict';
  const tempos = {night: 72, lofi: 86, pulse: 112};
  const scale = [60, 63, 65, 67, 70, 72, 75, 79];
  let mix, session, timer, voices = 0;
  const history = [];
  function hash(value) {
    let h = 0;
    for (const char of String(value)) h = (Math.imul(31,h) + char.codePointAt(0)) >>> 0;
    return h;
  }

  function tone(key,sender,mode){
    const voice=['pluck','flute','glass'].includes(mode)?mode:['flute','pluck','glass'][hash(key)%3];
    const midi=scale[hash(sender||key)%scale.length]+(voice==='glass'?12:0)+(key.startsWith('dm:')?12:0);
    return {voice,midi};
  }

  function score({song, note}, preset, options) {
    const layer = (pattern, wave, level, attack = .02) =>
      note(pattern).sound(wave).attack(attack).release(.32).gain(level);
    const pad = layer('<[c3,g3] [eb3,bb3] [f3,c4] [g3,d4]>', 'sine', .09 * (options.pad ?? 100) / 100, .3);
    const keys = layer(preset === 'pulse' ? 'c4 g4 eb4 bb4 g4 eb4 f4 g4' :
      preset === 'lofi' ? 'eb4 ~ [g4 bb4] ~' : 'g4 ~ ~ eb4', 'triangle', .055 * (options.keys ?? 100) / 100);
    const bass = layer('<c2 eb2 f2 g2>', 'sine', .13 * (options.bass ?? 100) / 100);
    const beat = layer('c2 ~ c2 ~', 'sine', .13 * (options.beat ?? 100) / 100).decay(.08).sustain(0);
    const lead = layer('~ g5 ~ [eb5 c5]', 'sine', .04 * (options.lead ?? 100) / 100);
    return song({bpm:options.tempo || tempos[preset], bars:4}, {
      pad, keys, 0.1:{bass}, 0.3:{beat}, 0.6:{lead}
    });
  }

  let paused = false;
  function setPaused(value) {
    paused = value;
    if (paused) stop();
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
        (session && (!settings.musicBacking || session.preset !== settings.defaultSound))) stop();
    else if (mix) mix.gain.setTargetAtTime(settings.volume / 100, mix.context.currentTime, .03);
  }

  function tick() {
    const now = performance.now();
    while (history.length && now - history[0] >= 60000) history.shift();
    if (!history.length || now >= session.until) return stop();
    session.player?.setIntensity(Math.min(1, history.length / 40));
    const fade = Math.min(1, (session.until - now) / 4000);
    session.bus.gain.setTargetAtTime(fade * (session.options.volume ?? 100) / 100, mix.context.currentTime, .25);
  }

  function bufferedPlayer(current, scoreData, onFailure) {
    const ctx = current.bus.context;
    const worker = new Worker('/walzer-buffer.js');
    const sources = new Set();
    let next = 0, intensity = 0, closed = false;
    const request = () => {
      if (!closed && current === session) worker.postMessage({intensity});
    };
    worker.onerror = onFailure;
    worker.onmessage = ({data}) => {
      if (closed || current !== session) return;
      if (data.error) return onFailure(Error(data.error));
      if (data.ready) {
        // Six quarter-second buffers tolerate short stalls. Each completion
        // requests one replacement, bounding the queue even in suspended tabs.
        for (let i=0;i<6;i++) request();
        return;
      }
      try {
        const buffer = ctx.createBuffer(2,data.left.length,ctx.sampleRate);
        buffer.copyToChannel(data.left,0);
        buffer.copyToChannel(data.right,1);
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.connect(current.bus);
        sources.add(source);
        source.onended = () => {
          sources.delete(source);
          source.disconnect();
          request();
        };
        if (next <= ctx.currentTime) next = ctx.currentTime + .06;
        source.start(next);
        next += buffer.duration;
      } catch (err) { onFailure(err); }
    };
    worker.postMessage({score:scoreData,rate:ctx.sampleRate});
    return {
      setIntensity(value) { intensity = value; },
      dispose() {
        closed = true;
        worker.terminate();
        for (const source of sources) source.stop();
        sources.clear();
      }
    };
  }

  function unavailable(current,error) {
    if (session !== current) return;
    console.warn('Walzer unavailable',error);
    stop();
    document.getElementById('messageSoundStatus').textContent = 'Ambient playback unavailable. Playing musical notes only.';
  }

  async function start(current) {
    try {
      const api = await import('./walzer/index.js');
      if (session !== current) return;
      const program = score(api,current.preset,current.options);
      if (mix.context.audioWorklet) {
        try {
          const player = current.player = new api.Player({
            context:mix.context, output:current.bus, base:'/walzer/', audio:'/walzer/audio/', intensity:0
          });
          await player.load(program);
          if (session !== current) return;
          await player.play();
          if (session === current) tick();
          return;
        } catch (err) {
          if (session !== current) return;
          current.player?.dispose();
          console.warn('Trying buffered Walzer playback',err);
        }
      }
      current.player = bufferedPlayer(current,api.compileProgram(program).score,err=>unavailable(current,err));
      tick();
    } catch (err) { unavailable(current,err); }
  }

  function play(settings, key, messages, {preview=false, replay=false, mode='default'} = {}) {
    const instrument = ['pluck','flute','glass'].includes(mode);
    if (mode !== 'default' && !instrument) return false;
    if (!paused && window.TrackStudio?.trigger(key)) {
      for (let i=1;i<Math.min(messages.length,8);i++) window.TrackStudio.trigger(key);
      return true;
    }
    const ambientPreset = Object.prototype.hasOwnProperty.call(tempos,settings.defaultSound);
    if (!ambientPreset && !instrument && settings.defaultSound !== 'musical') return false;
    // Consume silent events so the caller does not fall back to a chime.
    if (paused && !preview) return true;
    const preset = ambientPreset && settings.musicBacking === true ? settings.defaultSound : 'musical';
    const ctx = window.ChannelAudio.getAudioContext(window);
    if (ctx?.state !== 'running') return false;
    if (preview || (session && (session.preview || session.preset !== preset))) stop();
    if (!mix) {
      mix = ctx.createGain();
      mix.gain.value = settings.volume / 100;
      mix.connect(ctx.destination);
    }
    // Limit bursts, including when a poll delivers several conversations together.
    for (const message of messages) {
      if (voices >= 8) break;
      const osc = ctx.createOscillator(), env = ctx.createGain(), t = ctx.currentTime;
      const {voice,midi}=tone(key,message[2],mode);
      osc.type = voice === 'pluck' ? 'triangle' : 'sine';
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
    if (!ctx.audioWorklet && !window.Worker) {
      document.getElementById('messageSoundStatus').textContent = 'Playing notes only. This browser lacks audio workers.';
      return true;
    }
    const now = performance.now();
    if (!session) {
      const bus = ctx.createGain();
      bus.gain.value = (settings.walzer?.volume ?? 100) / 100;
      bus.connect(mix);
      session = {preset,bus,preview,options:settings.walzer || {}};
      timer = setInterval(tick,500);
      start(session);
    }
    session.until = now + (preview ? 8000 : 60000);
    for (let i=0; i<(preview ? 28 : Math.min(40,messages.length)); i++) history.push(now);
    if (history.length > 40) history.splice(0,history.length-40);
    tick();
    return true;
  }
  return {tone, play, configure, stop, setPaused, get paused(){return paused;}, tempo:preset=>tempos[preset]};
})();
