// 반주가 섞인 소리에서 가장 두드러진 멜로디 한 줄을 뽑는다(Essentia의 Melodia).
import { HOP } from './dsp.js';

// essentia: 이미 만들어진 Essentia 객체. 반환 함수: (signal, sr) → 10ms마다의 Hz(없으면 0)
export function makeMelodyExtractor(essentia) {
  // opts.minDuration, opts.timeContinuity(ms): 빠르게 재생한 소리에서 짧아진 음을 놓치지 않으려고 줄여 쓴다
  return async function extractMelody(signal, sr, opts = {}) {
    const hop = Math.round(sr * HOP);
    // 영상 볼륨이 작아도 같게 나오도록 크기를 맞춘다
    let peak = 0;
    for (let i = 0; i < signal.length; i++) { const v = Math.abs(signal[i]); if (v > peak) peak = v; }
    if (peak > 1e-6 && (peak < 0.5 || peak > 1)) { const g = 0.9 / peak; const c = new Float32Array(signal.length); for (let i = 0; i < signal.length; i++) c[i] = signal[i] * g; signal = c; }
    const vec = essentia.arrayToVector(signal);
    let res;
    try {
      // 순서: binResolution, filterIterations, frameSize, guessUnvoiced, harmonicWeight, hopSize, magnitudeCompression,
      // magnitudeThreshold, maxFrequency, minDuration, minFrequency, numberHarmonics, peakDistributionThreshold,
      // peakFrameThreshold, pitchContinuity, referenceFrequency, sampleRate, timeContinuity, voiceVibrato, voicingTolerance
      res = essentia.PredominantPitchMelodia(vec, 10, 3, 2048, false, 0.8, hop, 1, 40, 1200, opts.minDuration ?? 100, 100, 20, 0.9, 0.9, 27.5625, 55, sr, opts.timeContinuity ?? 100, false, 1.4);
      const pitch = essentia.vectorToArray(res.pitch);
      return new Float32Array(pitch);
    } finally {
      try { vec.delete(); res && res.pitch.delete(); res && res.pitchConfidence.delete(); } catch (e) { /* 이미 지워짐 */ }
    }
  };
}
