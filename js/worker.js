// 무거운 분석을 화면과 떨어진 곳에서 돌린다.
import { trackPitch } from './dsp.js';
import { analyzeSession, registerFeatures } from './analyze.js';
import { makeMelodyExtractor } from './melody.js';

let extractor = null;
async function getExtractor() {
  if (extractor) return extractor;
  const [{ EssentiaWASM }, { default: Essentia }] = await Promise.all([import('../vendor/essentia-wasm.es.js'), import('../vendor/essentia.js-core.es.js')]);
  extractor = makeMelodyExtractor(new Essentia(EssentiaWASM));
  return extractor;
}

self.onmessage = async (ev) => {
  const m = ev.data;
  try {
    if (m.cmd === 'analyze') {
      const needRef = !!(m.ref && !m.refF0);
      const extractMelody = needRef ? await getExtractor() : null;
      const rep = await analyzeSession({
        mic: m.mic, sr: m.sr, ref: m.ref || null, refF0: m.refF0 || null, refOffsetSec: m.refOffsetSec || 0,
        latencyMs: m.latencyMs ?? null, registerModel: m.registerModel || null, extractMelody,
        progress: (text, p) => self.postMessage({ id: m.id, progress: p, text }),
      });
      self.postMessage({ id: m.id, done: true, rep, mic: m.mic }, [m.mic.buffer]);
    } else if (m.cmd === 'melody') {
      const ex = await getExtractor();
      const f0 = await ex(m.signal, m.sr);
      self.postMessage({ id: m.id, done: true, f0 }, [f0.buffer]);
    } else if (m.cmd === 'features') {
      const tr = trackPitch(m.mic, m.sr);
      const feats = registerFeatures(tr, 0, tr.f0.length, 1);
      self.postMessage({ id: m.id, done: true, feats });
    }
  } catch (e) {
    self.postMessage({ id: m.id, error: String((e && e.stack) || e) });
  }
};
