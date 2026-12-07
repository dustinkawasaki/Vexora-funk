// VEXORA local pitch correction DSP.
// All processing stays in the browser; no audio is uploaded.
const SCALE_STEPS = {
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  chromatic: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]
};
const NOTE_NAMES = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];

function downsample(data, sampleRate) {
  const factor = Math.max(1, Math.floor(sampleRate / 12000));
  if (factor === 1) return { data, sampleRate, factor };
  const length = Math.floor(data.length / factor);
  const out = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    let sum = 0;
    for (let j = 0; j < factor; j++) sum += data[i * factor + j];
    out[i] = sum / factor;
  }
  return { data: out, sampleRate: sampleRate / factor, factor };
}

// YIN-style cumulative-mean-normalized difference function.
// It avoids many octave errors caused by simply selecting the strongest autocorrelation peak.
function detectPitch(frame, offset, sampleRate) {
  const size = 1024;
  if (offset < 0 || offset + size >= frame.length) return null;
  let mean = 0;
  for (let i = 0; i < size; i++) mean += frame[offset + i];
  mean /= size;
  let energy = 0;
  for (let i = 0; i < size; i++) {
    const value = frame[offset + i] - mean;
    energy += value * value;
  }
  if (Math.sqrt(energy / size) < 0.006) return null;

  const minLag = Math.max(12, Math.floor(sampleRate / 520));
  const maxLag = Math.min(190, Math.floor(sampleRate / 68));
  const difference = new Float64Array(maxLag + 1);
  let running = 0;
  for (let lag = 1; lag <= maxLag; lag++) {
    let sum = 0;
    const limit = size - lag;
    for (let i = 0; i < limit; i++) {
      const a = frame[offset + i] - mean;
      const b = frame[offset + i + lag] - mean;
      const delta = a - b;
      sum += delta * delta;
    }
    difference[lag] = sum;
    running += sum;
  }
  if (!running) return null;

  let cumulative = 0;
  const normalized = new Float64Array(maxLag + 1);
  normalized[0] = 1;
  for (let lag = 1; lag <= maxLag; lag++) {
    cumulative += difference[lag];
    normalized[lag] = difference[lag] * lag / (cumulative || 1);
  }

  let selected = -1;
  for (let lag = minLag; lag <= maxLag; lag++) {
    if (normalized[lag] < 0.16) {
      while (lag + 1 <= maxLag && normalized[lag + 1] < normalized[lag]) lag++;
      selected = lag;
      break;
    }
  }
  if (selected < 0) {
    let best = 1;
    for (let lag = minLag; lag <= maxLag; lag++) {
      if (normalized[lag] < best) {
        best = normalized[lag];
        selected = lag;
      }
    }
    if (best > 0.28) return null;
  }
  if (selected <= 0) return null;

  const left = normalized[Math.max(1, selected - 1)];
  const center = normalized[selected];
  const right = normalized[Math.min(maxLag, selected + 1)];
  const denominator = left - 2 * center + right;
  const adjustment = Math.abs(denominator) < 1e-9 ? 0 : 0.5 * (left - right) / denominator;
  const refinedLag = selected + Math.max(-0.5, Math.min(0.5, adjustment));
  const hz = sampleRate / refinedLag;
  if (!Number.isFinite(hz) || hz < 65 || hz > 520) return null;
  return 69 + 12 * Math.log2(hz / 440);
}

function nearestScaleMidi(midi, key, scale) {
  const steps = SCALE_STEPS[scale] || SCALE_STEPS.minor;
  const candidates = [];
  const base = Math.round(midi);
  for (let note = base - 12; note <= base + 12; note++) {
    if (steps.includes(((note - key) % 12 + 12) % 12)) candidates.push(note);
  }
  return candidates.reduce((best, note) =>
    Math.abs(note - midi) < Math.abs(best - midi) ? note : best, candidates[0]);
}

async function decodeBlob(blob) {
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) throw new Error("Web Audio wird in diesem Browser nicht unterstützt.");
  const context = new AudioContextClass();
  try {
    return await context.decodeAudioData(await blob.arrayBuffer());
  } finally {
    await context.close();
  }
}

function toMono(buffer) {
  const mono = new Float32Array(buffer.length);
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    const data = buffer.getChannelData(channel);
    for (let i = 0; i < data.length; i++) mono[i] += data[i] / buffer.numberOfChannels;
  }
  return mono;
}

function estimateKey(histogram) {
  const major = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
  const minor = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
  let best = { score: -Infinity, key: 0, scale: "minor" };
  for (let key = 0; key < 12; key++) {
    for (const scale of ["major", "minor"]) {
      const profile = scale === "major" ? major : minor;
      let score = 0;
      for (let pc = 0; pc < 12; pc++) score += histogram[(pc + key) % 12] * profile[pc];
      if (score > best.score) best = { score, key, scale };
    }
  }
  return best;
}

export async function analyzePitchKey(blob) {
  const audio = await decodeBlob(blob);
  const mono = toMono(audio);
  const reduced = downsample(mono, audio.sampleRate);
  const histogram = new Array(12).fill(0);
  const notes = [];
  const hop = 512;
  for (let offset = 0; offset + 1024 < reduced.data.length; offset += hop) {
    const midi = detectPitch(reduced.data, offset, reduced.sampleRate);
    if (midi !== null) {
      const rounded = Math.round(midi);
      histogram[((rounded % 12) + 12) % 12]++;
      notes.push(rounded);
    }
  }
  if (!notes.length) throw new Error("Ich konnte keine stabile Gesangstonhöhe erkennen. Bitte nimm die Stimme klar und möglichst ohne laute Hintergrundmusik auf.");
  const estimate = estimateKey(histogram);
  notes.sort((a, b) => a - b);
  return {
    key: estimate.key,
    scale: estimate.scale,
    medianMidi: notes[Math.floor(notes.length / 2)],
    pitchClass: NOTE_NAMES[estimate.key],
    samples: notes.length
  };
}

function encodeWav(channels, sampleRate, length) {
  const count = channels.length;
  const bytes = 44 + length * count * 2;
  const buffer = new ArrayBuffer(bytes);
  const view = new DataView(buffer);
  const write = (offset, value) => {
    for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i));
  };
  write(0, "RIFF"); view.setUint32(4, bytes - 8, true);
  write(8, "WAVE"); write(12, "fmt "); view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); view.setUint16(22, count, true);
  view.setUint32(24, sampleRate, true); view.setUint32(28, sampleRate * count * 2, true);
  view.setUint16(32, count * 2, true); view.setUint16(34, 16, true);
  write(36, "data"); view.setUint32(40, bytes - 44, true);
  let offset = 44;
  for (let i = 0; i < length; i++) {
    for (let channel = 0; channel < count; channel++) {
      const sample = Math.max(-1, Math.min(1, channels[channel][i]));
      view.setInt16(offset, sample < 0 ? sample * 32768 : sample * 32767, true);
      offset += 2;
    }
  }
  return new Blob([buffer], { type: "audio/wav" });
}

export async function correctPitchBlob(blob, options = {}) {
  const audio = await decodeBlob(blob);
  const sampleRate = audio.sampleRate;
  const length = audio.length;
  const sourceChannels = Array.from({ length: Math.min(2, audio.numberOfChannels) }, (_, channel) => audio.getChannelData(channel));
  const mono = toMono(audio);
  const reduced = downsample(mono, sampleRate);
  const output = sourceChannels.map(() => new Float32Array(length));
  const weights = new Float32Array(length);
  const grain = 2048;
  const hop = 512;
  const key = Math.max(0, Math.min(11, Number(options.key) || 0));
  const scale = SCALE_STEPS[options.scale] ? options.scale : "minor";
  const amount = Math.max(0, Math.min(1, Number(options.amount ?? 0.75) / 100));
  const autoDirector = options.autoDirector !== false;
  let previousMidi = null;
  let stableFrames = 0;
  let sustainedSections = 0;
  let inSustain = false;
  let smoothedRatio = 1;
  const window = new Float32Array(grain);
  for (let i = 0; i < grain; i++) window[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (grain - 1));

  for (let position = 0; position < length; position += hop) {
    const analysisOffset = Math.floor((position + grain / 2 - 512) / reduced.factor);
    const midi = detectPitch(reduced.data, Math.max(0, analysisOffset), reduced.sampleRate);
    let targetRatio = 1;
    if (midi !== null) {
      const target = nearestScaleMidi(midi, key, scale);
      const difference = target - midi;
      if (previousMidi !== null && Math.abs(midi - previousMidi) < 0.75) {
        stableFrames++;
      } else {
        stableFrames = 0;
        inSustain = false;
      }
      let strength = amount;
      if (autoDirector) {
        if (stableFrames >= 6) {
          strength = Math.min(1, amount * 1.22);
          if (!inSustain) {
            sustainedSections++;
            inSustain = true;
          }
        } else if (stableFrames < 2) {
          strength = amount * 0.72;
        } else {
          strength = amount * 0.9;
        }
      }
      targetRatio = Math.pow(2, (difference * strength) / 12);
      previousMidi = midi;
    } else {
      previousMidi = null;
      stableFrames = 0;
      inSustain = false;
    }

    // Smooth correction changes to avoid abrupt pitch jumps between analysis frames.
    smoothedRatio += (targetRatio - smoothedRatio) * (targetRatio < smoothedRatio ? 0.42 : 0.24);
    const center = position + grain / 2;
    const available = Math.min(grain, length - position);
    for (let i = 0; i < available; i++) {
      const sourcePosition = center + (i - grain / 2) * smoothedRatio;
      const low = Math.floor(sourcePosition);
      const fraction = sourcePosition - low;
      if (low < 0 || low + 1 >= length) continue;
      const weight = window[i];
      weights[position + i] += weight;
      for (let channel = 0; channel < sourceChannels.length; channel++) {
        const source = sourceChannels[channel];
        output[channel][position + i] += (source[low] * (1 - fraction) + source[low + 1] * fraction) * weight;
      }
    }
    if (position % (hop * 120) === 0 && typeof options.onProgress === "function") {
      options.onProgress(Math.min(99, Math.round(position / length * 100)));
      await new Promise(resolve => setTimeout(resolve, 0));
    }
  }

  for (let i = 0; i < length; i++) {
    const weight = weights[i];
    for (let channel = 0; channel < sourceChannels.length; channel++) {
      output[channel][i] = weight > 1e-5 ? output[channel][i] / weight : sourceChannels[channel][i];
    }
  }
  const fade = Math.min(Math.floor(sampleRate * 0.006), Math.floor(length / 2));
  for (let channel = 0; channel < output.length; channel++) {
    for (let i = 0; i < fade; i++) {
      const gain = i / Math.max(1, fade);
      output[channel][i] = sourceChannels[channel][i] * (1 - gain) + output[channel][i] * gain;
      const end = length - 1 - i;
      output[channel][end] = sourceChannels[channel][end] * (1 - gain) + output[channel][end] * gain;
    }
  }
  return {
    blob: encodeWav(output, sampleRate, length),
    sustainedSections,
    key,
    scale
  };
}
