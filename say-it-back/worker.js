// Say It Back: speech building off the main thread. One job at a time; the model stays loaded between jobs.
import { buildSong } from './builder.js';
self.onmessage = async (e) => {
  const { id, cfg } = e.data;
  try {
    const n = await buildSong(cfg, (text) => self.postMessage({ id, type: 'status', text }), (line, i, n, total) => self.postMessage({ id, type: 'line', line, i, n, total }, [line.wave.buffer]));
    self.postMessage({ id, type: 'done', n });
  } catch (err) { self.postMessage({ id, type: 'error', message: String(err && err.message || err) }); }
};
