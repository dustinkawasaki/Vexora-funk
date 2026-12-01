// VEXORA Audio Engine — browser-local DSP core.
// No network requests, telemetry, paid APIs, or external audio services.
export class VexoraAudioEngine {
  constructor() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) throw new Error("Web Audio wird von diesem Browser nicht unterstützt.");
    this.context = new AC();
    this.input = this.context.createGain();
    this.highpass = this.context.createBiquadFilter();
    this.highpass.type = "highpass";
    this.highpass.frequency.value = 70;
    this.low = this.context.createBiquadFilter();
    this.low.type = "lowshelf";
    this.low.frequency.value = 180;
    this.mid = this.context.createBiquadFilter();
    this.mid.type = "peaking";
    this.mid.frequency.value = 2800;
    this.mid.Q.value = 0.8;
    this.high = this.context.createBiquadFilter();
    this.high.type = "highshelf";
    this.high.frequency.value = 9000;
    this.compressor = this.context.createDynamicsCompressor();
    this.compressor.threshold.value = -18;
    this.compressor.knee.value = 18;
    this.compressor.ratio.value = 3;
    this.compressor.attack.value = 0.008;
    this.compressor.release.value = 0.18;
    this.master = this.context.createGain();
    this.master.gain.value = 0.8;
    this.limiter = this.context.createDynamicsCompressor();
    this.limiter.threshold.value = -3;
    this.limiter.knee.value = 0;
    this.limiter.ratio.value = 20;
    this.limiter.attack.value = 0.002;
    this.limiter.release.value = 0.08;
    this.input.connect(this.highpass).connect(this.low).connect(this.mid).connect(this.high).connect(this.compressor).connect(this.master).connect(this.limiter).connect(this.context.destination);
    this.streamSource = null;
    this.mediaDestination = this.context.createMediaStreamDestination();
    this.limiter.connect(this.mediaDestination);
  }
  async resume() { if (this.context.state !== "running") await this.context.resume(); }
  setEQ({ lowDb, midDb, highDb } = {}) {
    if (Number.isFinite(lowDb)) this.low.gain.setTargetAtTime(Math.max(-12, Math.min(12, lowDb)), this.context.currentTime, .02);
    if (Number.isFinite(midDb)) this.mid.gain.setTargetAtTime(Math.max(-12, Math.min(12, midDb)), this.context.currentTime, .02);
    if (Number.isFinite(highDb)) this.high.gain.setTargetAtTime(Math.max(-12, Math.min(12, highDb)), this.context.currentTime, .02);
  }
  setCompressor({ threshold, ratio } = {}) {
    if (Number.isFinite(threshold)) this.compressor.threshold.setTargetAtTime(Math.max(-40, Math.min(0, threshold)), this.context.currentTime, .02);
    if (Number.isFinite(ratio)) this.compressor.ratio.setTargetAtTime(Math.max(1, Math.min(12, ratio)), this.context.currentTime, .02);
  }
  connectMicrophone(stream) {
    if (this.streamSource) this.streamSource.disconnect();
    this.streamSource = this.context.createMediaStreamSource(stream);
    this.streamSource.connect(this.input);
  }
  disconnectMicrophone() {
    if (this.streamSource) this.streamSource.disconnect();
    this.streamSource = null;
  }
  async renderBeat({ bpm = 150, style = "hardtek", bars = 16, sampleRate = 44100 } = {}) {
    bpm = Math.max(90, Math.min(180, Number(bpm) || 150));
    bars = Math.max(4, Math.min(32, Number(bars) || 16));
    const beat = 60 / bpm, bar = beat * 4, duration = bars * bar;
    const length = Math.ceil(duration * sampleRate);
    const offline = new OfflineAudioContext(2, length, sampleRate);
    const master = offline.createGain(); master.gain.value = .72;
    const comp = offline.createDynamicsCompressor(); comp.threshold.value = -8; comp.ratio.value = 4; comp.attack.value = .003; comp.release.value = .12;
    master.connect(comp).connect(offline.destination);
    const hard = style === "hardtek" || style === "hardstyle";
    const kickEvery = style === "chill" ? 4 : 1;
    const bassNotes = style === "chill" ? [55, 49, 41, 46] : [55, 55, 65, 49];
    const addKick = (t, accent = 1) => {
      const osc = offline.createOscillator(), gain = offline.createGain();
      osc.type = "sine"; osc.frequency.setValueAtTime(145, t); osc.frequency.exponentialRampToValueAtTime(42, t + .13);
      gain.gain.setValueAtTime(.0001, t); gain.gain.exponentialRampToValueAtTime(.95 * accent, t + .004); gain.gain.exponentialRampToValueAtTime(.0001, t + .34);
      osc.connect(gain).connect(master); osc.start(t); osc.stop(t + .36);
    };
    const addNoise = (t, duration, level, highpass) => {
      const n = Math.max(1, Math.floor(sampleRate * duration)), buffer = offline.createBuffer(1, n, sampleRate), data = buffer.getChannelData(0);
      for (let i=0;i<n;i++) data[i] = Math.random() * 2 - 1;
      const src = offline.createBufferSource(), filter = offline.createBiquadFilter(), gain = offline.createGain();
      src.buffer = buffer; filter.type = "highpass"; filter.frequency.value = highpass;
      gain.gain.setValueAtTime(level, t); gain.gain.exponentialRampToValueAtTime(.0001, t + duration);
      src.connect(filter).connect(gain).connect(master); src.start(t); src.stop(t + duration);
    };
    const addBass = (t, hz, dur, level = .2) => {
      const osc = offline.createOscillator(), filter = offline.createBiquadFilter(), gain = offline.createGain();
      osc.type = hard ? "sawtooth" : "triangle"; osc.frequency.value = hz;
      filter.type = "lowpass"; filter.frequency.setValueAtTime(hard ? 850 : 420, t); filter.frequency.exponentialRampToValueAtTime(150, t + dur);
      gain.gain.setValueAtTime(.0001,t); gain.gain.exponentialRampToValueAtTime(level,t+.012); gain.gain.setValueAtTime(level*.72,t+dur*.65); gain.gain.exponentialRampToValueAtTime(.0001,t+dur);
      osc.connect(filter).connect(gain).connect(master); osc.start(t); osc.stop(t+dur+.01);
    };
    const addLead = (t, hz, dur, level=.055) => {
      const osc=offline.createOscillator(), filter=offline.createBiquadFilter(), gain=offline.createGain();
      osc.type="triangle"; osc.frequency.value=hz; filter.type="lowpass"; filter.frequency.value=hard?3200:1800;
      gain.gain.setValueAtTime(.0001,t); gain.gain.exponentialRampToValueAtTime(level,t+.018); gain.gain.exponentialRampToValueAtTime(.0001,t+dur);
      osc.connect(filter).connect(gain).connect(master); osc.start(t); osc.stop(t+dur+.02);
    };
    const progression = [0, -5, -3, -7], scale = [0, 3, 5, 7, 10, 12, 15, 17];
    const start = .06;
    for (let step=0; step<bars*4; step++) {
      const t = start + step*beat;
      if (step % kickEvery === 0) addKick(t, step % 4 === 0 ? 1 : .82);
      if (style !== "chill") {
        addNoise(t + beat*.5, .075, style === "hardstyle" ? .2 : .13, 6500);
        if (step % 2 === 1) addNoise(t, .11, .13, 1500);
      } else if (step % 4 === 2) addNoise(t, .18, .045, 4200);
      const root = 55 * Math.pow(2, progression[Math.floor(step/4)%4]/12);
      if (step % 2 === 0 || hard) addBass(t, root, beat*(hard?.78:1.7), hard?.24:.12);
      if (step % 4 === 0) {
        const note = scale[(Math.floor(step/4)*2)%scale.length];
        addLead(t + beat*.04, 440*Math.pow(2,(note-9)/12), beat*.62, style==="chill"?.045:.06);
        if (hard && step % 8 === 0) addLead(t+beat*.5, 440*Math.pow(2,(note+7-9)/12), beat*.28, .035);
      }
    }
    const rendered = await offline.startRendering();
    return audioBufferToWav(rendered);
  }
  async close() { this.disconnectMicrophone(); await this.context.close(); }
}
export function audioBufferToWav(buffer) {
  const channels = Math.min(2, buffer.numberOfChannels), frames = buffer.length, bytes = 44 + frames * channels * 2;
  const out = new ArrayBuffer(bytes), view = new DataView(out);
  const write = (offset, value) => { for (let i=0;i<value.length;i++) view.setUint8(offset+i,value.charCodeAt(i)); };
  write(0,"RIFF"); view.setUint32(4,bytes-8,true); write(8,"WAVE"); write(12,"fmt "); view.setUint32(16,16,true);
  view.setUint16(20,1,true); view.setUint16(22,channels,true); view.setUint32(24,buffer.sampleRate,true);
  view.setUint32(28,buffer.sampleRate*channels*2,true); view.setUint16(32,channels*2,true); view.setUint16(34,16,true);
  write(36,"data"); view.setUint32(40,bytes-44,true);
  let offset=44;
  for(let i=0;i<frames;i++) for(let c=0;c<channels;c++) {
    const sample=Math.max(-1,Math.min(1,buffer.getChannelData(c)[i]));
    view.setInt16(offset,sample<0?sample*32768:sample*32767,true); offset+=2;
  }
  return new Blob([out],{type:"audio/wav"});
}
