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
  static createStudioMixGraph(ctx, { bpm = 150, musicStyle = "hardtek", vocalStyle = "auto", autoVocal = true } = {}) {
    const master = ctx.createGain(); master.gain.value = 0.78;
    const glue = ctx.createDynamicsCompressor();
    glue.threshold.value = -15; glue.knee.value = 9; glue.ratio.value = 3.5;
    glue.attack.value = 0.004; glue.release.value = 0.22;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -1.2; limiter.knee.value = 0;
    limiter.ratio.value = 20; limiter.attack.value = 0.001; limiter.release.value = 0.09;
    master.connect(glue).connect(limiter).connect(ctx.destination);

    const beatInput = ctx.createGain(); beatInput.gain.value = 0.78;
    const beatLow = ctx.createBiquadFilter(); beatLow.type = "highpass"; beatLow.frequency.value = 28;
    const beatGlue = ctx.createDynamicsCompressor();
    beatGlue.threshold.value = -17; beatGlue.ratio.value = 2.2;
    beatInput.connect(beatLow).connect(beatGlue).connect(master);

    const voiceInput = ctx.createGain();
    // Style-aware vocal presets: these are practical DSP starting points, not a substitute for a studio engineer.
    const selectedVocalStyle = autoVocal ? (vocalStyle === "auto" ? musicStyle : vocalStyle) : "natural";
    const presets = {
      hardtek: { hp: 92, warmth: -1.8, presence: 2.2, air: 0.7, threshold: -25, ratio: 3.8, drive: 1.16, reverb: 0.055, delay: 0.105 },
      techno:  { hp: 82, warmth: -1.0, presence: 1.8, air: 1.5, threshold: -23, ratio: 3.3, drive: 1.10, reverb: 0.105, delay: 0.14 },
      hardstyle:{ hp: 90, warmth: -1.5, presence: 2.4, air: 1.1, threshold: -25, ratio: 3.8, drive: 1.15, reverb: 0.085, delay: 0.12 },
      rap:     { hp: 88, warmth: -0.5, presence: 2.5, air: 1.3, threshold: -27, ratio: 4.2, drive: 1.08, reverb: 0.035, delay: 0.055 },
      chill:   { hp: 65, warmth: 0.5, presence: 1.0, air: 2.0, threshold: -20, ratio: 2.5, drive: 1.03, reverb: 0.20, delay: 0.20 },
      natural: { hp: 75, warmth: 0.0, presence: 1.0, air: 0.5, threshold: -20, ratio: 2.4, drive: 1.02, reverb: 0.04, delay: 0.025 }
    };
    const preset = presets[selectedVocalStyle] || presets.natural;
    const highpass = ctx.createBiquadFilter(); highpass.type = "highpass"; highpass.frequency.value = preset.hp; highpass.Q.value = 0.7;
    const warmth = ctx.createBiquadFilter(); warmth.type = "lowshelf"; warmth.frequency.value = 180; warmth.gain.value = preset.warmth;
    const presence = ctx.createBiquadFilter(); presence.type = "peaking"; presence.frequency.value = 3200; presence.Q.value = 0.9; presence.gain.value = preset.presence;
    const air = ctx.createBiquadFilter(); air.type = "highshelf"; air.frequency.value = 10500; air.gain.value = preset.air;
    const vocalComp = ctx.createDynamicsCompressor();
    vocalComp.threshold.value = preset.threshold; vocalComp.knee.value = 12; vocalComp.ratio.value = preset.ratio;
    vocalComp.attack.value = 0.006; vocalComp.release.value = 0.16;
    const saturator = ctx.createWaveShaper();
    const curve = new Float32Array(2048);
    for (let i=0;i<curve.length;i++) { const x=(i/(curve.length-1))*2-1; curve[i]=Math.tanh(x*preset.drive)/Math.tanh(preset.drive); }
    saturator.curve = curve; saturator.oversample = "4x";
    const voiceDry = ctx.createGain(); voiceDry.gain.value = 0.94;
    const voicePan = ctx.createStereoPanner(); voicePan.pan.value = 0;
    voiceInput.connect(highpass).connect(warmth).connect(presence).connect(air).connect(vocalComp).connect(saturator);
    saturator.connect(voiceDry).connect(voicePan).connect(master);

    // Short room reverb and tempo-synced echo add space without replacing the dry voice.
    const reverb = ctx.createConvolver(), impulseLength = Math.floor(ctx.sampleRate * 1.15);
    const impulse = ctx.createBuffer(2, impulseLength, ctx.sampleRate);
    for (let c=0;c<2;c++) { const data=impulse.getChannelData(c); for(let i=0;i<impulseLength;i++) data[i]=(Math.random()*2-1)*Math.pow(1-i/impulseLength,3.8); }
    reverb.buffer = impulse;
    const reverbSend = ctx.createGain(); reverbSend.gain.value = preset.reverb;
    const reverbReturn = ctx.createGain(); reverbReturn.gain.value = 0.2;
    saturator.connect(reverbSend).connect(reverb).connect(reverbReturn).connect(master);

    const delay = ctx.createDelay(1.5), feedback = ctx.createGain(), delaySend = ctx.createGain(), delayReturn = ctx.createGain();
    delay.delayTime.value = Math.max(0.08, Math.min(0.75, (60/Math.max(90,Math.min(180,bpm)))*0.75));
    feedback.gain.value = 0.19; delaySend.gain.value = preset.delay; delayReturn.gain.value = 0.42;
    saturator.connect(delaySend).connect(delay); delay.connect(delayReturn).connect(master); delay.connect(feedback).connect(delay);
    return { voiceInput, voicePan, beatInput, master, limiter, vocalPreset: selectedVocalStyle };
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
