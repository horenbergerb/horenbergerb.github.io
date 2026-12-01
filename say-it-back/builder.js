// Say It Back: turning typed text into a song with the Kokoro speech model. Runs inside worker.js so the page stays
// responsive (a phone needs that most), and directly on the page where module workers are missing.
import { buildLine, wrapLines } from './engine.js';

let tts = null, phonemize = null, TensorClass = null;
const voices = new Map();

// cfg: { text, voice, speed, bpm, kokoroUrl, phonemizerUrl, voiceBase, model, maxLines }
// onLine(line, index, lines being built, lines the text was wrapped into)
export async function buildSong(cfg, onStatus, onLine) {
  if (!tts) {
    onStatus('Loading the speech library…');
    const [{ KokoroTTS }, ph] = await Promise.all([import(cfg.kokoroUrl), import(cfg.phonemizerUrl)]);
    phonemize = ph.phonemize;
    tts = await KokoroTTS.from_pretrained(cfg.model, { dtype: 'q8', device: 'wasm', progress_callback: (p) => {
      if (p.status === 'progress' && p.file && p.total > 1e6) onStatus(`Downloading the speech model: ${(p.loaded / 1e6).toFixed(0)} of ${(p.total / 1e6).toFixed(0)} MB`);
    } });
    TensorClass = tts.tokenizer('a').input_ids.constructor;
  }
  if (!voices.has(cfg.voice)) voices.set(cfg.voice, new Float32Array(await (await fetch(cfg.voiceBase + cfg.voice + '.bin')).arrayBuffer()));
  const synth = async (phon) => {
    const { input_ids } = tts.tokenizer(phon, { truncation: true });
    const n = Math.min(Math.max(input_ids.dims.at(-1) - 2, 0), 509);
    const style = voices.get(cfg.voice).slice(256 * n, 256 * n + 256);
    const out = await tts.model({ input_ids, style: new TensorClass('float32', style, [1, 256]), speed: new TensorClass('float32', [cfg.speed], [1]) });
    return { wave: new Float32Array(out.waveform.data), sr: 24000, durations: Array.from(out.durations.data, Number), speed: cfg.speed, voice: cfg.voice };
  };
  const all = await wrapLines(cfg.text, phonemize), texts = all.slice(0, cfg.maxLines || 16);
  if (!texts.length) throw new Error('Type at least one line.');
  for (let i = 0; i < texts.length; i++) {
    onStatus(`Speaking line ${i + 1} of ${texts.length}…`);
    await new Promise((r) => setTimeout(r, 0));
    onLine(await buildLine(texts[i], { phonemize, synth, bpm: cfg.bpm }), i, texts.length, all.length);
  }
  return texts.length;
}
