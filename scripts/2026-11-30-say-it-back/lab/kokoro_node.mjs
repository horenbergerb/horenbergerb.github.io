// Kokoro (timestamped ONNX export) in node, for the lab scripts.
import { KokoroTTS } from "kokoro-js";
import { env, Tensor } from "@huggingface/transformers";
import { phonemize } from "phonemizer";
import fs from "fs";
import path from "path";
const here = path.dirname(new URL(import.meta.url).pathname);
env.cacheDir = path.join(here, "hf-cache");
export const MODEL = "onnx-community/Kokoro-82M-v1.0-ONNX-timestamped";
let tts;
const voices = new Map();
export async function init(dtype = "q8") { tts = await KokoroTTS.from_pretrained(MODEL, { dtype, device: "cpu" }); return tts; }
export { phonemize };
export function makeSynth(voice = "af_heart", speed = 1) {
  return async (phon) => {
    if (!voices.has(voice)) voices.set(voice, new Float32Array(fs.readFileSync(path.join(here, `node_modules/kokoro-js/voices/${voice}.bin`)).buffer));
    const { input_ids } = tts.tokenizer(phon, { truncation: true });
    const n = Math.min(Math.max(input_ids.dims.at(-1) - 2, 0), 509);
    const style = voices.get(voice).slice(256 * n, 256 * n + 256);
    const out = await tts.model({ input_ids, style: new Tensor("float32", style, [1, 256]), speed: new Tensor("float32", [speed], [1]) });
    return { wave: out.waveform.data, sr: 24000, durations: Array.from(out.durations.data, Number), speed, voice };
  };
}
