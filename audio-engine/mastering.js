// VEXORA Mastering Core — deterministic offline master processing.
// This is a practical browser DSP chain, not a substitute for a mastering engineer.
export function createMasterChain(ctx, input, options = {}) {
  const highpass = ctx.createBiquadFilter();
  highpass.type = "highpass";
  highpass.frequency.value = 24;
  highpass.Q.value = 0.707;

  const lowShelf = ctx.createBiquadFilter();
  lowShelf.type = "lowshelf";
  lowShelf.frequency.value = 105;
  lowShelf.gain.value = Number(options.lowShelfDb ?? 0);

  const presence = ctx.createBiquadFilter();
  presence.type = "peaking";
  presence.frequency.value = 3200;
  presence.Q.value = 0.8;
  presence.gain.value = Number(options.presenceDb ?? 0);

  const glue = ctx.createDynamicsCompressor();
  glue.threshold.value = -16;
  glue.knee.value = 8;
  glue.ratio.value = 2.4;
  glue.attack.value = 0.012;
  glue.release.value = 0.18;

  const saturator = ctx.createWaveShaper();
  const curve = new Float32Array(4096);
  for (let i = 0; i < curve.length; i++) {
    const x = (i / (curve.length - 1)) * 2 - 1;
    curve[i] = Math.tanh(x * 1.12) / Math.tanh(1.12);
  }
  saturator.curve = curve;
  saturator.oversample = "4x";

  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -1.5;
  limiter.knee.value = 0;
  limiter.ratio.value = 20;
  limiter.attack.value = 0.001;
  limiter.release.value = 0.075;

  input.connect(highpass).connect(lowShelf).connect(presence)
    .connect(glue).connect(saturator).connect(limiter).connect(ctx.destination);

  return { highpass, lowShelf, presence, glue, saturator, limiter };
}

// Remove DC offset and apply conservative peak normalization after offline rendering.
// Gain is capped so a very quiet source is not excessively amplified.
export function finalizeAudioBuffer(buffer, targetPeakDb = -1, maxGain = 1.8) {
  const channels = Math.min(2, buffer.numberOfChannels);
  let peak = 0;
  for (let c = 0; c < channels; c++) {
    const data = buffer.getChannelData(c);
    let mean = 0;
    for (let i = 0; i < data.length; i++) mean += data[i];
    mean /= Math.max(1, data.length);
    for (let i = 0; i < data.length; i++) {
      data[i] -= mean;
      const magnitude = Math.abs(data[i]);
      if (magnitude > peak) peak = magnitude;
    }
  }
  if (!peak) return { peakBefore: 0, gain: 1, peakAfter: 0 };
  const target = Math.pow(10, targetPeakDb / 20);
  const gain = Math.min(maxGain, target / peak);
  const fadeFrames = Math.min(Math.floor(buffer.sampleRate * 0.008), Math.floor(buffer.length / 2));
  for (let c = 0; c < channels; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < data.length; i++) {
      let fade = 1;
      if (i < fadeFrames) fade = i / Math.max(1, fadeFrames);
      else if (i >= data.length - fadeFrames) fade = (data.length - 1 - i) / Math.max(1, fadeFrames);
      data[i] = Math.max(-1, Math.min(1, data[i] * gain * Math.max(0, fade)));
    }
  }
  return { peakBefore: peak, gain, peakAfter: peak * gain };
}

// Export interleaved stereo PCM WAV at 24-bit resolution.
export function audioBufferToWav24(buffer) {
  const channels = Math.min(2, buffer.numberOfChannels);
  const frames = buffer.length;
  const bytesPerSample = 3;
  const dataBytes = frames * channels * bytesPerSample;
  const out = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(out);
  const write = (offset, value) => {
    for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i));
  };
  write(0, "RIFF"); view.setUint32(4, out.byteLength - 8, true);
  write(8, "WAVE"); write(12, "fmt "); view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); view.setUint16(22, channels, true);
  view.setUint32(24, buffer.sampleRate, true);
  view.setUint32(28, buffer.sampleRate * channels * bytesPerSample, true);
  view.setUint16(32, channels * bytesPerSample, true); view.setUint16(34, 24, true);
  write(36, "data"); view.setUint32(40, dataBytes, true);
  let offset = 44;
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < channels; c++) {
      const sample = Math.max(-1, Math.min(1, buffer.getChannelData(c)[i]));
      let value = Math.round(sample < 0 ? sample * 8388608 : sample * 8388607);
      if (value < 0) value += 0x1000000;
      view.setUint8(offset++, value & 255);
      view.setUint8(offset++, (value >>> 8) & 255);
      view.setUint8(offset++, (value >>> 16) & 255);
    }
  }
  return new Blob([out], { type: "audio/wav" });
}
