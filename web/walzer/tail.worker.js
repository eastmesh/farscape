// src/backends/wasm-runtime.ts
/**
* Load a score's JSON bytes into a new handle with the recordings given beside it. A
* `source` handle shares the recordings and prepared rooms it already holds.
*/
function loadWasmScore(exports, json, samples, sampleRate, source = 0) {
	const handle = exports.music_new();
	const pass = (parts, call) => {
		const ptrs = parts.map((bytes) => {
			if (!bytes) return 0;
			const ptr = exports.music_alloc(bytes.length);
			new Uint8Array(exports.memory.buffer, ptr, bytes.length).set(bytes);
			return ptr;
		});
		const result = call(...ptrs);
		parts.forEach((bytes, i) => bytes && exports.music_free(ptrs[i], bytes.length));
		return result;
	};
	const raw = (channel) => channel && new Uint8Array(channel.buffer, channel.byteOffset, channel.byteLength);
	const text = new TextEncoder();
	let result = 0;
	for (const [id, sample] of Object.entries(samples)) {
		const name = text.encode(id);
		result ||= pass([
			name,
			raw(sample.data),
			raw(sample.right)
		], (idPtr, left, right) => exports.music_sample(handle, idPtr, name.length, sample.sampleRate, left, right, sample.data.length));
	}
	result ||= pass([json], (ptr) => source ? exports.music_load_live(handle, source, ptr, json.length, sampleRate) : exports.music_load(handle, ptr, json.length, sampleRate));
	if (result !== 0) {
		const error = new TextDecoder().decode(new Uint8Array(exports.memory.buffer, exports.music_error_ptr(handle), exports.music_error_len(handle)));
		exports.music_destroy(handle);
		throw new Error(error);
	}
	return handle;
}
// src/backends/tail.worker.ts
const BLOCK = 4096;
const CHUNK = 2 * BLOCK;
const FADE = .5;
let engine;
let base = 0;
let latest = 0;
const channel = new MessageChannel();
const waiting = [];
channel.port1.onmessage = () => waiting.shift()?.();
const breathe = () => new Promise((resolve) => {
	waiting.push(resolve);
	channel.port2.postMessage(0);
});
self.onmessage = async ({ data }) => {
	const id = latest = data.id;
	try {
		engine ??= WebAssembly.instantiate(data.module, {}).then((instance) => instance.exports);
		const e = await engine;
		const handle = loadWasmScore(e, new Uint8Array(data.program), data.samples, data.sampleRate, base);
		if (base) e.music_destroy(base);
		base = handle;
		if (id !== latest) return;
		const rate = data.sampleRate, target = Math.round(data.position * rate), start = Math.max(0, target - Math.round(data.lookback * rate));
		e.music_intensity(handle, data.intensity);
		e.music_jump(handle, start);
		for (let at = start, blocks = 0; at < target; blocks++) {
			const frames = Math.min(BLOCK, target - at);
			e.music_render(handle, frames);
			at += frames;
			if (blocks % 8 === 7) {
				await breathe();
				if (id !== latest) return;
			}
		}
		e.music_cut(handle, target);
		e.music_fade_voices(handle);
		const total = Math.round(data.length * rate), fade = Math.round(FADE * rate);
		for (let offset = 0; offset < total;) {
			const frames = Math.min(CHUNK, total - offset), chunk = new Float32Array(frames * 2);
			for (let done = 0; done < frames;) {
				const count = Math.min(BLOCK, frames - done), ptr = e.music_render(handle, count);
				chunk.set(new Float32Array(e.memory.buffer, ptr, count * 2), done * 2);
				done += count;
			}
			for (let i = Math.max(0, total - fade - offset); i < frames; i++) {
				const gain = (total - offset - i) / fade;
				chunk[i * 2] *= gain;
				chunk[i * 2 + 1] *= gain;
			}
			const reply = {
				type: "tail",
				id,
				offset,
				data: chunk
			};
			self.postMessage(reply, { transfer: [chunk.buffer] });
			offset += frames;
			await breathe();
			if (id !== latest) return;
		}
	} catch (error) {
		const reply = {
			type: "error",
			id,
			message: String(error)
		};
		self.postMessage(reply);
	}
};
