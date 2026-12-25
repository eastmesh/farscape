// Sample-free scores use the same Walzer 0.2.0 WASM ABI as engine/worklet.js.
// One worker per mix. Terminating it releases the engine and its private heap.
let engine, handle, frames;
async function load({score, rate}) {
  const res = await fetch('/walzer/engine/music-engine.wasm');
  if (!res.ok) throw Error('Walzer engine unavailable');
  const {instance} = await WebAssembly.instantiate(await res.arrayBuffer(), {});
  engine = instance.exports;
  handle = engine.music_new();
  const bytes = new TextEncoder().encode(JSON.stringify(score));
  const ptr = engine.music_alloc(bytes.length);
  new Uint8Array(engine.memory.buffer, ptr, bytes.length).set(bytes);
  const error = engine.music_load(handle, ptr, bytes.length, rate);
  engine.music_free(ptr, bytes.length);
  if (error) throw Error('Walzer could not load this score');
  frames = Math.round(rate / 4);
}

function render(intensity) {
  engine.music_intensity(handle, intensity);
  const left = new Float32Array(frames), right = new Float32Array(frames);
  for (let offset=0; offset<frames; offset+=4096) {
    const count = Math.min(4096, frames-offset);
    const ptr = engine.music_render(handle,count);
    if (!ptr) throw Error('Walzer render failed');
    const samples = new Float32Array(engine.memory.buffer,ptr,count*2);
    for (let i=0;i<count;i++) {
      left[offset+i] = samples[2*i];
      right[offset+i] = samples[2*i+1];
    }
  }
  postMessage({left,right},[left.buffer,right.buffer]);
}

self.onmessage = async ({data}) => {
  try {
    if (data.score) {
      await load(data);
      postMessage({ready:true});
    } else render(data.intensity);
  } catch (err) {
    postMessage({error:err.message});
  }
};
