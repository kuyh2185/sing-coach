// 마이크(입력 0)와 노래 소리(입력 1)를 같은 시간축으로 잘라 화면 쪽에 넘긴다. 소리를 내보내지는 않는다.
class Recorder extends AudioWorkletProcessor {
  constructor() {
    super();
    this.size = 2048;
    this.alloc();
  }
  alloc() {
    this.mic = new Float32Array(this.size);
    this.tab = new Float32Array(this.size);
    this.n = 0;
  }
  mixInto(dst, input, len) {
    const ch = input ? input.length : 0;
    if (!ch || !input[0]) return;
    for (let c = 0; c < ch; c++) {
      const src = input[c];
      for (let i = 0; i < len; i++) dst[this.n + i] += src[i] / ch;
    }
  }
  process(inputs) {
    const len = 128;
    if (this.n === 0) this.frame = currentFrame;
    this.mixInto(this.mic, inputs[0], len);
    this.mixInto(this.tab, inputs[1], len);
    this.n += len;
    if (this.n >= this.size) {
      this.port.postMessage({ mic: this.mic, tab: this.tab, frame: this.frame }, [this.mic.buffer, this.tab.buffer]);
      this.alloc();
    }
    return true;
  }
}
registerProcessor('recorder', Recorder);
