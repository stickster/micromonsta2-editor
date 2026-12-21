/**
 * MicroMonsta 2 Wavetable Engine, RIFF WAV Codec, DSP Transforms, and Library
 * Pure Vanilla ES2022+, zero dependencies. Built strictly on the public v3.1 spec.
 * Hardware wavetable geometry: 33 slices x 512 samples (16,896 samples total), 48 slots (WT01..WT48).
 */

const MM2_WT_SLICES = 33;
const MM2_WT_SAMPLES = 512;
const MM2_WT_TOTAL_SAMPLES = MM2_WT_SLICES * MM2_WT_SAMPLES; // 16896
const MM2_WT_SLOTS = 48;
const MM2_WT_NAME_MAX = 11;
const MM2_WT_DB_NAME = 'MM2_Editor_Wavetables_DB';
const MM2_WT_DB_VERSION = 1;
const MM2_WT_STORE_TABLES = 'wavetables';
const MM2_WT_STORE_LINKS = 'slot_links';
const MM2_WT_LS_TABLES_KEY = 'mm2_wavetables_v1';
const MM2_WT_LS_LINKS_KEY = 'mm2_wavetable_links_v1';

/**
 * Sanitizes a wavetable name to printable ASCII (32..126), max 11 chars.
 */
function sanitizeWavetableName(name) {
    const src = String(name ?? '');
    let out = '';
    for (let i = 0; i < src.length && out.length < MM2_WT_NAME_MAX; i++) {
        const code = src.charCodeAt(i);
        out += (code >= 32 && code <= 126) ? src[i] : ' ';
    }
    return out.trimEnd();
}

function _wtClamp(v, min, max) {
    return Math.min(Math.max(v, min), max);
}

function _wtGenerateId() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
        return 'wt_' + crypto.randomUUID();
    }
    return `wt_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Represents a single 33 x 512 MicroMonsta 2 wavetable.
 */
class MM2Wavetable {
    constructor({
        id = null,
        name = 'Untitled',
        samples = null,
        keyframeMask = null,
        sourceInfo = null,
        createdAt = null,
        updatedAt = null
    } = {}) {
        this.id = id || _wtGenerateId();
        this.name = sanitizeWavetableName(name) || 'Untitled';
        this.samples = new Float32Array(MM2_WT_TOTAL_SAMPLES);
        if (samples) {
            const copyLen = Math.min(samples.length, MM2_WT_TOTAL_SAMPLES);
            for (let i = 0; i < copyLen; i++) {
                this.samples[i] = Number.isFinite(samples[i]) ? _wtClamp(samples[i], -1, 1) : 0;
            }
        }
        this.keyframeMask = Array.isArray(keyframeMask) && keyframeMask.length === MM2_WT_SLICES
            ? keyframeMask.map(Boolean)
            : Array.from({ length: MM2_WT_SLICES }, (_, i) => i === 0 || i === MM2_WT_SLICES - 1);
        this.sourceInfo = sourceInfo ? { ...sourceInfo } : { format: 'user', slices: MM2_WT_SLICES, samplesPerSlice: MM2_WT_SAMPLES };
        const now = Date.now();
        this.createdAt = createdAt ?? now;
        this.updatedAt = updatedAt ?? now;
    }

    /** Returns a copy of slice `index` (0..32) as a Float32Array(512). */
    getSlice(index) {
        const idx = _wtClamp(Math.round(index), 0, MM2_WT_SLICES - 1);
        const start = idx * MM2_WT_SAMPLES;
        return new Float32Array(this.samples.subarray(start, start + MM2_WT_SAMPLES));
    }

    /** Writes 512 samples into slice `index` (0..32). */
    setSlice(index, samples512, { markKeyframe = true } = {}) {
        const idx = _wtClamp(Math.round(index), 0, MM2_WT_SLICES - 1);
        const start = idx * MM2_WT_SAMPLES;
        const n = Math.min(samples512.length, MM2_WT_SAMPLES);
        for (let i = 0; i < n; i++) {
            const v = samples512[i];
            this.samples[start + i] = Number.isFinite(v) ? _wtClamp(v, -1, 1) : 0;
        }
        if (markKeyframe) {
            this.keyframeMask[idx] = true;
        }
        this.updatedAt = Date.now();
    }

    /** Returns the interpolated 512-sample waveform for MM2 OSC Shape (0..127). */
    sampleAtShape(shape0to127) {
        const shape = _wtClamp(Number(shape0to127) || 0, 0, 127);
        const sliceFloat = (shape / 127) * (MM2_WT_SLICES - 1);
        const lowerSlice = Math.floor(sliceFloat);
        const upperSlice = Math.min(MM2_WT_SLICES - 1, lowerSlice + 1);
        const frac = sliceFloat - lowerSlice;

        const out = new Float32Array(MM2_WT_SAMPLES);
        const offA = lowerSlice * MM2_WT_SAMPLES;
        const offB = upperSlice * MM2_WT_SAMPLES;
        const inv = 1 - frac;
        for (let i = 0; i < MM2_WT_SAMPLES; i++) {
            out[i] = this.samples[offA + i] * inv + this.samples[offB + i] * frac;
        }
        return { sliceFloat, lowerSlice, upperSlice, frac, samples: out };
    }

    clone({ newId = false } = {}) {
        return new MM2Wavetable({
            id: newId ? null : this.id,
            name: this.name,
            samples: new Float32Array(this.samples),
            keyframeMask: [...this.keyframeMask],
            sourceInfo: this.sourceInfo ? { ...this.sourceInfo } : null,
            createdAt: newId ? Date.now() : this.createdAt,
            updatedAt: Date.now()
        });
    }
}

/**
 * Pure-JS WAV Codec, Resampler, Harmonic Analyzer, Generators, and Transforms.
 */
const WavetableEngine = (() => {
    function _cubicSample(arr, start, len, pos) {
        // Periodic cubic Catmull-Rom interpolation within a single cycle
        const wrapped = ((pos % len) + len) % len;
        const i1 = Math.floor(wrapped);
        const t = wrapped - i1;
        const i0 = (i1 - 1 + len) % len;
        const i2 = (i1 + 1) % len;
        const i3 = (i1 + 2) % len;
        const p0 = arr[start + i0];
        const p1 = arr[start + i1];
        const p2 = arr[start + i2];
        const p3 = arr[start + i3];
        const a0 = -0.5 * p0 + 1.5 * p1 - 1.5 * p2 + 0.5 * p3;
        const a1 = p0 - 2.5 * p1 + 2.0 * p2 - 0.5 * p3;
        const a2 = -0.5 * p0 + 0.5 * p2;
        const a3 = p1;
        return ((a0 * t + a1) * t + a2) * t + a3;
    }

    function resampleCycle(src, targetLen = MM2_WT_SAMPLES, start = 0, srcLen = null) {
        const len = srcLen === null ? (src.length - start) : srcLen;
        const out = new Float32Array(targetLen);
        if (len <= 0) return out;
        if (len === targetLen && start === 0 && src.length === targetLen) {
            out.set(src);
            return out;
        }
        if (len === targetLen) {
            for (let i = 0; i < targetLen; i++) out[i] = src[start + i];
            return out;
        }
        const ratio = len / targetLen;
        for (let i = 0; i < targetLen; i++) {
            out[i] = _wtClamp(_cubicSample(src, start, len, i * ratio), -1, 1);
        }
        return out;
    }

    function removeDcOffset(slice) {
        const out = new Float32Array(slice.length);
        if (slice.length === 0) return out;
        let sum = 0;
        for (let i = 0; i < slice.length; i++) sum += slice[i];
        const mean = sum / slice.length;
        for (let i = 0; i < slice.length; i++) out[i] = slice[i] - mean;
        return out;
    }

    function normalizeSlice(slice, targetPeak = 0.99) {
        const out = new Float32Array(slice.length);
        let peak = 0;
        for (let i = 0; i < slice.length; i++) {
            const a = Math.abs(slice[i]);
            if (a > peak) peak = a;
        }
        if (peak < 1e-7) return out;
        const gain = targetPeak / peak;
        for (let i = 0; i < slice.length; i++) out[i] = _wtClamp(slice[i] * gain, -1, 1);
        return out;
    }

    function normalizeTable(samples, targetPeak = 0.99) {
        const out = new Float32Array(samples.length);
        let peak = 0;
        for (let i = 0; i < samples.length; i++) {
            const a = Math.abs(samples[i]);
            if (a > peak) peak = a;
        }
        if (peak < 1e-7) return out;
        const gain = targetPeak / peak;
        for (let i = 0; i < samples.length; i++) out[i] = _wtClamp(samples[i] * gain, -1, 1);
        return out;
    }

    function zeroCrossAlignSlice(slice) {
        const n = slice.length;
        let bestIdx = 0;
        let found = false;
        for (let i = 0; i < n; i++) {
            const prev = slice[(i - 1 + n) % n];
            const cur = slice[i];
            if (prev <= 0 && cur > 0) {
                bestIdx = i;
                found = true;
                break;
            }
        }
        if (!found) return new Float32Array(slice);
        const out = new Float32Array(n);
        for (let i = 0; i < n; i++) out[i] = slice[(i + bestIdx) % n];
        return out;
    }

    function invertSlice(slice) {
        const out = new Float32Array(slice.length);
        for (let i = 0; i < slice.length; i++) out[i] = -slice[i];
        return out;
    }

    function reverseSlice(slice) {
        const out = new Float32Array(slice.length);
        const n = slice.length;
        for (let i = 0; i < n; i++) out[i] = slice[n - 1 - i];
        return out;
    }

    function mirrorSlice(slice) {
        const out = new Float32Array(slice.length);
        const half = Math.floor(slice.length / 2);
        for (let i = 0; i < half; i++) {
            const v = slice[i * 2];
            out[i] = v;
            out[slice.length - 1 - i] = -v;
        }
        return out;
    }

    function phaseShiftSlice(slice, fraction = 0.125) {
        const n = slice.length;
        const shift = ((Math.round(fraction * n) % n) + n) % n;
        const out = new Float32Array(n);
        for (let i = 0; i < n; i++) out[i] = slice[(i + shift) % n];
        return out;
    }

    function smoothSlice(slice, passes = 1) {
        let cur = new Float32Array(slice);
        const n = cur.length;
        for (let p = 0; p < passes; p++) {
            const next = new Float32Array(n);
            for (let i = 0; i < n; i++) {
                next[i] = 0.25 * cur[(i - 1 + n) % n] + 0.5 * cur[i] + 0.25 * cur[(i + 1) % n];
            }
            cur = next;
        }
        return cur;
    }

    function foldSlice(slice, drive = 1.6) {
        const out = new Float32Array(slice.length);
        for (let i = 0; i < slice.length; i++) {
            let v = slice[i] * drive;
            while (v > 1 || v < -1) {
                if (v > 1) v = 2 - v;
                if (v < -1) v = -2 - v;
            }
            out[i] = v;
        }
        return out;
    }

    function generateWave(type = 'sine', param = 0.5, len = MM2_WT_SAMPLES) {
        const out = new Float32Array(len);
        const p = _wtClamp(Number(param), 0, 1);
        for (let i = 0; i < len; i++) {
            const x = i / len; // 0..1
            const phase = x * 2 * Math.PI;
            switch (type) {
                case 'triangle':
                    out[i] = x < 0.25 ? x * 4 : (x < 0.75 ? 2 - x * 4 : x * 4 - 4);
                    break;
                case 'saw':
                    out[i] = 1 - 2 * x;
                    break;
                case 'square':
                    out[i] = x < 0.5 ? 1 : -1;
                    break;
                case 'pulse': {
                    const width = _wtClamp(0.05 + p * 0.9, 0.05, 0.95);
                    out[i] = x < width ? 1 : -1;
                    break;
                }
                case 'fold': {
                    const gain = 1 + p * 4;
                    let v = Math.sin(phase) * gain;
                    while (v > 1 || v < -1) {
                        if (v > 1) v = 2 - v;
                        if (v < -1) v = -2 - v;
                    }
                    out[i] = v;
                    break;
                }
                case 'formant': {
                    const mult = 1 + Math.round(p * 11);
                    const win = 0.5 * (1 - Math.cos(phase));
                    out[i] = Math.sin(phase * mult) * win;
                    break;
                }
                case 'fm': {
                    const idx = p * 5;
                    out[i] = Math.sin(phase + Math.sin(phase * 2) * idx);
                    break;
                }
                case 'chebyshev': {
                    const order = 1 + Math.round(p * 9);
                    out[i] = Math.cos(order * Math.acos(_wtClamp(Math.sin(phase), -1, 1)));
                    break;
                }
                case 'sine':
                default:
                    out[i] = Math.sin(phase);
                    break;
            }
        }
        return out;
    }

    /**
     * Real DFT returning magnitudes and phases for harmonics 1..numPartials.
     */
    function computeHarmonics(slice, numPartials = 64) {
        const N = slice.length;
        const K = Math.min(numPartials, Math.floor(N / 2));
        const mags = new Float32Array(K);
        const phases = new Float32Array(K);
        const scale = 2 / N;
        for (let k = 1; k <= K; k++) {
            let re = 0;
            let im = 0;
            const w = (2 * Math.PI * k) / N;
            for (let n = 0; n < N; n++) {
                const a = w * n;
                const s = slice[n];
                re += s * Math.cos(a);
                im -= s * Math.sin(a);
            }
            re *= scale;
            im *= scale;
            mags[k - 1] = Math.hypot(re, im);
            phases[k - 1] = Math.atan2(im, re);
        }
        return { mags, phases };
    }

    /**
     * Inverse harmonic synthesis from 1..K partial magnitudes and phases into a 512-sample cycle.
     */
    function synthesizeFromHarmonics(mags, phases = null, { normalize = true, len = MM2_WT_SAMPLES } = {}) {
        const out = new Float32Array(len);
        const K = mags.length;
        for (let k = 1; k <= K; k++) {
            const amp = mags[k - 1];
            if (amp === 0) continue;
            const ph = phases ? phases[k - 1] : (-Math.PI / 2); // default sine phase
            const w = (2 * Math.PI * k) / len;
            for (let n = 0; n < len; n++) {
                out[n] += amp * Math.cos(w * n + ph);
            }
        }
        return normalize ? normalizeSlice(out, 0.99) : out;
    }

    /**
     * Morphs intermediate slices between `startSlice` and `endSlice` (inclusive endpoints kept intact).
     */
    function morphSlices(wavetable, startSlice, endSlice, mode = 'linear') {
        const aIdx = _wtClamp(Math.round(startSlice), 0, MM2_WT_SLICES - 1);
        const bIdx = _wtClamp(Math.round(endSlice), 0, MM2_WT_SLICES - 1);
        if (Math.abs(bIdx - aIdx) <= 1) return wavetable;
        const lo = Math.min(aIdx, bIdx);
        const hi = Math.max(aIdx, bIdx);
        const sA = wavetable.getSlice(lo);
        const sB = wavetable.getSlice(hi);
        const span = hi - lo;

        if (mode === 'spectral') {
            const hA = computeHarmonics(sA, 64);
            const hB = computeHarmonics(sB, 64);
            const K = hA.mags.length;
            const mags = new Float32Array(K);
            const phases = new Float32Array(K);
            for (let s = lo + 1; s < hi; s++) {
                const t = (s - lo) / span;
                for (let k = 0; k < K; k++) {
                    mags[k] = hA.mags[k] * (1 - t) + hB.mags[k] * t;
                    let dp = hB.phases[k] - hA.phases[k];
                    while (dp > Math.PI) dp -= 2 * Math.PI;
                    while (dp < -Math.PI) dp += 2 * Math.PI;
                    phases[k] = hA.phases[k] + dp * t;
                }
                const morphed = synthesizeFromHarmonics(mags, phases, { normalize: false });
                // Clamp gently without altering relative dynamics unless clipping
                let peak = 0;
                for (let i = 0; i < morphed.length; i++) {
                    const av = Math.abs(morphed[i]);
                    if (av > peak) peak = av;
                }
                const finalSlice = peak > 1 ? normalizeSlice(morphed, 0.99) : morphed;
                wavetable.setSlice(s, finalSlice, { markKeyframe: false });
            }
        } else {
            const buf = new Float32Array(MM2_WT_SAMPLES);
            for (let s = lo + 1; s < hi; s++) {
                const t = (s - lo) / span;
                const inv = 1 - t;
                for (let i = 0; i < MM2_WT_SAMPLES; i++) {
                    buf[i] = sA[i] * inv + sB[i] * t;
                }
                wavetable.setSlice(s, buf, { markKeyframe: false });
            }
        }
        return wavetable;
    }

    function morphAllKeyframes(wavetable, mode = 'linear') {
        const kf = [];
        for (let i = 0; i < MM2_WT_SLICES; i++) {
            if (wavetable.keyframeMask[i]) kf.push(i);
        }
        if (kf.length < 2) return wavetable;
        for (let i = 0; i < kf.length - 1; i++) {
            morphSlices(wavetable, kf[i], kf[i + 1], mode);
        }
        return wavetable;
    }

    function _readAscii(view, offset, len) {
        let s = '';
        for (let i = 0; i < len; i++) {
            s += String.fromCharCode(view.getUint8(offset + i));
        }
        return s;
    }

    /**
     * Decodes a standard RIFF WAVE ArrayBuffer (PCM 8/16/24/32-bit or IEEE Float 32-bit).
     * Automatically downmixes multi-channel audio to mono and extracts Serum `clm ` frame size hints.
     */
    function decodeWavBuffer(arrayBuffer) {
        if (!arrayBuffer || arrayBuffer.byteLength < 44) {
            throw new Error('Invalid WAV file: buffer too small');
        }
        const view = new DataView(arrayBuffer);
        if (_readAscii(view, 0, 4) !== 'RIFF' || _readAscii(view, 8, 4) !== 'WAVE') {
            throw new Error('Invalid WAV file: missing RIFF/WAVE header');
        }

        let offset = 12;
        let fmt = null;
        let dataOffset = -1;
        let dataSize = 0;
        let detectedFrameSize = null;

        while (offset + 8 <= view.byteLength) {
            const chunkId = _readAscii(view, offset, 4);
            const chunkSize = view.getUint32(offset + 4, true);
            const bodyStart = offset + 8;
            if (bodyStart + chunkSize > view.byteLength && chunkId !== 'data') {
                break;
            }
            if (chunkId === 'fmt ') {
                const audioFormat = view.getUint16(bodyStart, true);
                const numChannels = view.getUint16(bodyStart + 2, true);
                const sampleRate = view.getUint32(bodyStart + 4, true);
                const bitsPerSample = view.getUint16(bodyStart + 14, true);
                fmt = { audioFormat, numChannels, sampleRate, bitsPerSample };
            } else if (chunkId === 'clm ') {
                const clmText = _readAscii(view, bodyStart, Math.min(chunkSize, 32));
                const match = clmText.match(/<!>(\d+)/);
                if (match) {
                    const parsed = parseInt(match[1], 10);
                    if (parsed > 0 && parsed <= 8192) detectedFrameSize = parsed;
                }
            } else if (chunkId === 'data') {
                dataOffset = bodyStart;
                dataSize = Math.min(chunkSize, view.byteLength - bodyStart);
            }
            offset = bodyStart + chunkSize + (chunkSize & 1);
        }

        if (!fmt || dataOffset < 0) {
            throw new Error('Invalid WAV file: missing fmt or data chunk');
        }
        const { audioFormat, numChannels, sampleRate, bitsPerSample } = fmt;
        if (audioFormat !== 1 && audioFormat !== 3) {
            throw new Error(`Unsupported WAV encoding (format ${audioFormat}); use PCM or IEEE Float`);
        }
        if (numChannels < 1 || numChannels > 8) {
            throw new Error(`Unsupported channel count: ${numChannels}`);
        }
        const bytesPerSample = bitsPerSample / 8;
        if (![1, 2, 3, 4].includes(bytesPerSample)) {
            throw new Error(`Unsupported bit depth: ${bitsPerSample}-bit`);
        }
        const frameStride = bytesPerSample * numChannels;
        const totalFrames = Math.floor(dataSize / frameStride);
        const samples = new Float32Array(totalFrames);

        for (let f = 0; f < totalFrames; f++) {
            let sum = 0;
            const framePos = dataOffset + f * frameStride;
            for (let ch = 0; ch < numChannels; ch++) {
                const p = framePos + ch * bytesPerSample;
                let s = 0;
                if (audioFormat === 3 && bytesPerSample === 4) {
                    s = view.getFloat32(p, true);
                } else if (bytesPerSample === 1) {
                    s = (view.getUint8(p) - 128) / 128;
                } else if (bytesPerSample === 2) {
                    s = view.getInt16(p, true) / 32768;
                } else if (bytesPerSample === 3) {
                    const b0 = view.getUint8(p);
                    const b1 = view.getUint8(p + 1);
                    const b2 = view.getUint8(p + 2);
                    let val = b0 | (b1 << 8) | (b2 << 16);
                    if (val & 0x800000) val |= ~0xFFFFFF;
                    s = val / 8388608;
                } else if (bytesPerSample === 4) {
                    s = view.getInt32(p, true) / 2147483648;
                }
                sum += s;
            }
            samples[f] = _wtClamp(sum / numChannels, -1, 1);
        }

        return { sampleRate, numChannels, bitsPerSample, samples, detectedFrameSize };
    }

    /**
     * Converts mono float audio samples into a 33 x 512 MM2Wavetable.
     */
    function convertAudioToMM2Wavetable(samples, options = {}) {
        const {
            name = 'Imported',
            frameSize = 'auto',
            detectedFrameSize = null,
            removeDc = true,
            normalize = 'table',
            zeroCrossAlign = false,
            sampleRate = 44100
        } = options;

        const outSamples = new Float32Array(MM2_WT_TOTAL_SAMPLES);
        let usedFrameSize = MM2_WT_SAMPLES;
        let sourceFrames = 0;
        const n = samples.length;

        if (n === 0) {
            throw new Error('Cannot import empty audio buffer');
        }

        const isNativeMM2 = (frameSize === 'auto' || Number(frameSize) === MM2_WT_SAMPLES) && n === MM2_WT_TOTAL_SAMPLES;
        if (isNativeMM2) {
            outSamples.set(samples);
            usedFrameSize = MM2_WT_SAMPLES;
            sourceFrames = MM2_WT_SLICES;
        } else {
            let fSize = null;
            if (frameSize !== 'auto' && Number(frameSize) > 0) {
                fSize = Number(frameSize);
            } else if (detectedFrameSize && n >= detectedFrameSize) {
                fSize = detectedFrameSize;
            } else if (n <= 4096) {
                fSize = n; // single-cycle waveform
            } else if (n % 2048 === 0 && n / 2048 >= 2) {
                fSize = 2048; // Serum / Vital style
            } else if (n % 1024 === 0 && n / 1024 >= 2) {
                fSize = 1024;
            } else if (n % 512 === 0 && n / 512 >= 2) {
                fSize = 512;
            } else if (n % 256 === 0 && n / 256 >= 2) {
                fSize = 256;
            } else {
                fSize = Math.max(64, Math.floor(n / MM2_WT_SLICES));
            }
            usedFrameSize = fSize;
            sourceFrames = Math.max(1, Math.floor(n / fSize));

            for (let s = 0; s < MM2_WT_SLICES; s++) {
                if (sourceFrames === 1) {
                    const cyc = resampleCycle(samples, MM2_WT_SAMPLES, 0, Math.min(fSize, n));
                    outSamples.set(cyc, s * MM2_WT_SAMPLES);
                } else {
                    const pos = (s / (MM2_WT_SLICES - 1)) * (sourceFrames - 1);
                    const f0 = Math.floor(pos);
                    const f1 = Math.min(sourceFrames - 1, f0 + 1);
                    const frac = pos - f0;
                    const c0 = resampleCycle(samples, MM2_WT_SAMPLES, f0 * fSize, fSize);
                    const c1 = f1 === f0 ? c0 : resampleCycle(samples, MM2_WT_SAMPLES, f1 * fSize, fSize);
                    const dstOff = s * MM2_WT_SAMPLES;
                    const inv = 1 - frac;
                    for (let i = 0; i < MM2_WT_SAMPLES; i++) {
                        outSamples[dstOff + i] = c0[i] * inv + c1[i] * frac;
                    }
                }
            }
        }

        // Apply optional per-slice pre-processing
        if (removeDc || zeroCrossAlign || normalize === 'slice') {
            for (let s = 0; s < MM2_WT_SLICES; s++) {
                const off = s * MM2_WT_SAMPLES;
                let sl = new Float32Array(outSamples.subarray(off, off + MM2_WT_SAMPLES));
                if (removeDc) sl = removeDcOffset(sl);
                if (zeroCrossAlign) sl = zeroCrossAlignSlice(sl);
                if (normalize === 'slice') sl = normalizeSlice(sl, 0.99);
                outSamples.set(sl, off);
            }
        }
        const finalSamples = normalize === 'table' ? normalizeTable(outSamples, 0.99) : outSamples;

        return new MM2Wavetable({
            name,
            samples: finalSamples,
            keyframeMask: Array.from({ length: MM2_WT_SLICES }, () => true),
            sourceInfo: {
                format: isNativeMM2 ? 'native-33x512' : 'wav-import',
                sourceSamples: n,
                sourceFrameSize: usedFrameSize,
                sourceFrames,
                sampleRate
            }
        });
    }

    /**
     * Encodes an MM2Wavetable to a compliant mono 33 x 512 RIFF WAVE Uint8Array.
     */
    function encodeWavBuffer(wavetable, { bitDepth = 16, sampleRate = 44100 } = {}) {
        const samples = wavetable instanceof MM2Wavetable ? wavetable.samples : wavetable;
        const numSamples = Math.min(samples.length, MM2_WT_TOTAL_SAMPLES);
        const isFloat = bitDepth === 32;
        const bytesPerSample = isFloat ? 4 : 2;
        const dataSize = numSamples * bytesPerSample;
        const buffer = new ArrayBuffer(44 + dataSize);
        const view = new DataView(buffer);

        const writeStr = (off, str) => {
            for (let i = 0; i < str.length; i++) view.setUint8(off + i, str.charCodeAt(i));
        };

        writeStr(0, 'RIFF');
        view.setUint32(4, 36 + dataSize, true);
        writeStr(8, 'WAVE');
        writeStr(12, 'fmt ');
        view.setUint32(16, 16, true);
        view.setUint16(20, isFloat ? 3 : 1, true);
        view.setUint16(22, 1, true); // Mono
        view.setUint32(24, sampleRate, true);
        view.setUint32(28, sampleRate * bytesPerSample, true);
        view.setUint16(32, bytesPerSample, true);
        view.setUint16(34, isFloat ? 32 : 16, true);
        writeStr(36, 'data');
        view.setUint32(40, dataSize, true);

        let pos = 44;
        for (let i = 0; i < numSamples; i++) {
            const s = _wtClamp(samples[i] || 0, -1, 1);
            if (isFloat) {
                view.setFloat32(pos, s, true);
                pos += 4;
            } else {
                const int16 = s < 0 ? Math.round(s * 32768) : Math.round(s * 32767);
                view.setInt16(pos, _wtClamp(int16, -32768, 32767), true);
                pos += 2;
            }
        }
        return new Uint8Array(buffer);
    }

    function createBlankWavetable(name = 'New Table', preset = 'basic-morph') {
        const wt = new MM2Wavetable({
            name,
            keyframeMask: Array.from({ length: MM2_WT_SLICES }, (_, i) => i === 0 || i === MM2_WT_SLICES - 1)
        });
        if (preset === 'basic-morph') {
            wt.setSlice(0, generateWave('sine'));
            wt.setSlice(16, generateWave('saw'));
            wt.setSlice(32, generateWave('square'));
            wt.keyframeMask[16] = true;
            morphAllKeyframes(wt, 'linear');
        } else {
            const sine = generateWave('sine');
            for (let i = 0; i < MM2_WT_SLICES; i++) {
                wt.setSlice(i, sine, { markKeyframe: i === 0 || i === MM2_WT_SLICES - 1 });
            }
        }
        return wt;
    }

    return {
        MM2_WT_SLICES,
        MM2_WT_SAMPLES,
        MM2_WT_TOTAL_SAMPLES,
        MM2_WT_SLOTS,
        MM2_WT_NAME_MAX,
        sanitizeWavetableName,
        resampleCycle,
        removeDcOffset,
        normalizeSlice,
        normalizeTable,
        zeroCrossAlignSlice,
        invertSlice,
        reverseSlice,
        mirrorSlice,
        phaseShiftSlice,
        smoothSlice,
        foldSlice,
        generateWave,
        computeHarmonics,
        synthesizeFromHarmonics,
        morphSlices,
        morphAllKeyframes,
        decodeWavBuffer,
        convertAudioToMM2Wavetable,
        encodeWavBuffer,
        createBlankWavetable
    };
})();

/**
 * Local IndexedDB Wavetable Library and 48-Slot Hardware Link Registry.
 * Stores user-imported and user-edited wavetables in `MM2_Editor_Wavetables_DB`,
 * completely separate from `MM2_Editor_Librarian_DB`.
 */
class WavetableLibrary {
    constructor() {
        this.db = null;
        this.wavetables = [];
        this.slotLinks = new Map(); // slotIndex (0..47) -> wavetableId
        this.hardwareNames = [...(typeof FACTORY_WAVETABLE_NAMES !== 'undefined' ? FACTORY_WAVETABLE_NAMES : Array(48).fill(''))];
        this.hasHardwareNames = false;
        this._listeners = new Map();
    }

    on(event, cb) {
        if (!this._listeners.has(event)) this._listeners.set(event, new Set());
        this._listeners.get(event).add(cb);
    }

    off(event, cb) {
        if (this._listeners.has(event)) this._listeners.get(event).delete(cb);
    }

    emit(event, data) {
        if (this._listeners.has(event)) {
            for (const cb of this._listeners.get(event)) {
                try { cb(data); } catch (e) { console.error(`Error in WavetableLibrary [${event}]:`, e); }
            }
        }
    }

    async init() {
        await this._initDB();
        await this._loadAll();
        this.emit('update', { type: 'ready' });
    }

    _initDB() {
        return new Promise((resolve) => {
            if (typeof indexedDB === 'undefined') {
                resolve(null);
                return;
            }
            try {
                const req = indexedDB.open(MM2_WT_DB_NAME, MM2_WT_DB_VERSION);
                req.onupgradeneeded = (e) => {
                    const db = e.target.result;
                    if (!db.objectStoreNames.contains(MM2_WT_STORE_TABLES)) {
                        db.createObjectStore(MM2_WT_STORE_TABLES, { keyPath: 'id' });
                    }
                    if (!db.objectStoreNames.contains(MM2_WT_STORE_LINKS)) {
                        db.createObjectStore(MM2_WT_STORE_LINKS, { keyPath: 'slotIndex' });
                    }
                };
                req.onsuccess = (e) => {
                    this.db = e.target.result;
                    resolve(this.db);
                };
                req.onerror = () => resolve(null);
            } catch (e) {
                resolve(null);
            }
        });
    }

    async _loadAll() {
        if (!this.db) {
            if (typeof window !== 'undefined' && window.localStorage) {
                try {
                    const rawTables = window.localStorage.getItem(MM2_WT_LS_TABLES_KEY);
                    if (rawTables) {
                        const parsed = JSON.parse(rawTables);
                        if (Array.isArray(parsed)) {
                            this.wavetables = parsed.map(rec => new MM2Wavetable({
                                ...rec,
                                samples: rec.samples ? new Float32Array(rec.samples) : null
                            }));
                        }
                    }
                    const rawLinks = window.localStorage.getItem(MM2_WT_LS_LINKS_KEY);
                    if (rawLinks) {
                        const parsedLinks = JSON.parse(rawLinks);
                        this.slotLinks = new Map();
                        for (const entry of parsedLinks) {
                            if (entry && Number.isInteger(entry.slotIndex) && entry.wavetableId) {
                                this.slotLinks.set(entry.slotIndex, entry.wavetableId);
                            }
                        }
                    }
                } catch (e) {
                    console.warn('Failed to load wavetables from localStorage:', e);
                }
            }
            return;
        }

        await new Promise((resolve) => {
            try {
                const tx = this.db.transaction([MM2_WT_STORE_TABLES, MM2_WT_STORE_LINKS], 'readonly');
                const tReq = tx.objectStore(MM2_WT_STORE_TABLES).getAll();
                const lReq = tx.objectStore(MM2_WT_STORE_LINKS).getAll();
                tReq.onsuccess = () => {
                    const recs = tReq.result || [];
                    this.wavetables = recs.map(r => new MM2Wavetable({
                        ...r,
                        samples: r.samples instanceof Float32Array ? r.samples : new Float32Array(r.samples || [])
                    }));
                };
                lReq.onsuccess = () => {
                    this.slotLinks = new Map();
                    for (const entry of (lReq.result || [])) {
                        if (entry && Number.isInteger(entry.slotIndex) && entry.wavetableId) {
                            this.slotLinks.set(entry.slotIndex, entry.wavetableId);
                        }
                    }
                };
                tx.oncomplete = () => resolve();
                tx.onerror = () => resolve();
            } catch (e) {
                resolve();
            }
        });
    }

    async _persist() {
        if (!this.db) {
            if (typeof window !== 'undefined' && window.localStorage) {
                try {
                    const tablesData = this.wavetables.map(wt => ({
                        id: wt.id,
                        name: wt.name,
                        samples: Array.from(wt.samples),
                        keyframeMask: wt.keyframeMask,
                        sourceInfo: wt.sourceInfo,
                        createdAt: wt.createdAt,
                        updatedAt: wt.updatedAt
                    }));
                    window.localStorage.setItem(MM2_WT_LS_TABLES_KEY, JSON.stringify(tablesData));
                    const linksData = Array.from(this.slotLinks.entries()).map(([slotIndex, wavetableId]) => ({ slotIndex, wavetableId }));
                    window.localStorage.setItem(MM2_WT_LS_LINKS_KEY, JSON.stringify(linksData));
                } catch (e) {
                    console.warn('Failed to persist wavetables to localStorage:', e);
                }
            }
            return;
        }

        await new Promise((resolve) => {
            try {
                const tx = this.db.transaction([MM2_WT_STORE_TABLES, MM2_WT_STORE_LINKS], 'readwrite');
                const tStore = tx.objectStore(MM2_WT_STORE_TABLES);
                const lStore = tx.objectStore(MM2_WT_STORE_LINKS);
                tStore.clear().onsuccess = () => {
                    for (const wt of this.wavetables) {
                        tStore.put({
                            id: wt.id,
                            name: wt.name,
                            samples: wt.samples,
                            keyframeMask: wt.keyframeMask,
                            sourceInfo: wt.sourceInfo,
                            createdAt: wt.createdAt,
                            updatedAt: wt.updatedAt
                        });
                    }
                };
                lStore.clear().onsuccess = () => {
                    for (const [slotIndex, wavetableId] of this.slotLinks.entries()) {
                        lStore.put({ slotIndex, wavetableId });
                    }
                };
                tx.oncomplete = () => resolve();
                tx.onerror = () => resolve();
            } catch (e) {
                resolve();
            }
        });
    }

    setHardwareNames(names) {
        if (!Array.isArray(names) || names.length !== MM2_WT_SLOTS) return false;
        this.hardwareNames = names.map(n => sanitizeWavetableName(n));
        this.hasHardwareNames = true;
        this.emit('names-changed', { names: [...this.hardwareNames] });
        return true;
    }

    resetHardwareNames() {
        this.hardwareNames = [...(typeof FACTORY_WAVETABLE_NAMES !== 'undefined' ? FACTORY_WAVETABLE_NAMES : Array(48).fill(''))];
        this.hasHardwareNames = false;
        this.emit('names-changed', { names: [...this.hardwareNames] });
    }

    getSlotDisplayName(slotIdx) {
        const idx = _wtClamp(Math.round(slotIdx), 0, MM2_WT_SLOTS - 1);
        const hwName = this.hardwareNames[idx];
        const linked = this.getLinkedWavetable(idx);
        if (this.hasHardwareNames && hwName) return hwName;
        if (linked && linked.name) return linked.name;
        if (hwName) return hwName;
        return (typeof FACTORY_WAVETABLE_NAMES !== 'undefined' && FACTORY_WAVETABLE_NAMES[idx]) || '';
    }

    getOscAlgoLabels() {
        const vaLabels = typeof LOOKUPS !== 'undefined' && LOOKUPS.osc1Algos
            ? LOOKUPS.osc1Algos.slice(0, 12)
            : ['Sine', 'Sine Full', 'Sine Half', 'Triangle to Pulse', 'Triangle to Saw', 'Triangle to Square', 'Sawtooth', 'Supersaw 1', 'Supersaw 2', 'Synced Saw', 'Square to Pulse', 'Synced Square'];
        const wtLabels = Array.from({ length: MM2_WT_SLOTS }, (_, i) => {
            const name = this.getSlotDisplayName(i);
            return typeof formatOscWavetableLabel === 'function'
                ? formatOscWavetableLabel(i, name)
                : `WT${String(i + 1).padStart(2, '0')} · ${name}`;
        });
        return [...vaLabels, ...wtLabels];
    }

    getWavetable(id) {
        return this.wavetables.find(w => w.id === id) || null;
    }

    addWavetable(wavetable) {
        const wt = wavetable instanceof MM2Wavetable ? wavetable : new MM2Wavetable(wavetable);
        wt.name = sanitizeWavetableName(wt.name) || 'Untitled';
        wt.updatedAt = Date.now();
        this.wavetables.push(wt);
        this._persist();
        this.emit('update', { type: 'add', wavetable: wt });
        return wt;
    }

    updateWavetable(wavetable) {
        const idx = this.wavetables.findIndex(w => w.id === wavetable.id);
        if (idx === -1) return this.addWavetable(wavetable);
        wavetable.name = sanitizeWavetableName(wavetable.name) || 'Untitled';
        wavetable.updatedAt = Date.now();
        this.wavetables[idx] = wavetable;
        this._persist();
        this.emit('update', { type: 'modify', wavetable });
        return wavetable;
    }

    duplicateWavetable(id) {
        const src = this.getWavetable(id);
        if (!src) return null;
        const copy = src.clone({ newId: true });
        copy.name = sanitizeWavetableName(`${src.name.slice(0, 8)} CP`);
        return this.addWavetable(copy);
    }

    deleteWavetable(id) {
        const idx = this.wavetables.findIndex(w => w.id === id);
        if (idx === -1) return false;
        this.wavetables.splice(idx, 1);
        for (const [slotIdx, linkedId] of Array.from(this.slotLinks.entries())) {
            if (linkedId === id) this.slotLinks.delete(slotIdx);
        }
        this._persist();
        this.emit('update', { type: 'delete', id });
        this.emit('slot-links-changed', {});
        return true;
    }

    linkSlot(slotIdx, wavetableId) {
        const idx = _wtClamp(Math.round(slotIdx), 0, MM2_WT_SLOTS - 1);
        if (!this.getWavetable(wavetableId)) return false;
        this.slotLinks.set(idx, wavetableId);
        this._persist();
        this.emit('slot-links-changed', { slotIndex: idx, wavetableId });
        return true;
    }

    unlinkSlot(slotIdx) {
        const idx = _wtClamp(Math.round(slotIdx), 0, MM2_WT_SLOTS - 1);
        if (!this.slotLinks.has(idx)) return false;
        this.slotLinks.delete(idx);
        this._persist();
        this.emit('slot-links-changed', { slotIndex: idx, wavetableId: null });
        return true;
    }

    getLinkedSlotId(slotIdx) {
        return this.slotLinks.get(slotIdx) || null;
    }

    getLinkedWavetable(slotIdx) {
        const id = this.slotLinks.get(slotIdx);
        return id ? this.getWavetable(id) : null;
    }

    getSlotsForWavetable(wavetableId) {
        const out = [];
        for (const [slotIdx, id] of this.slotLinks.entries()) {
            if (id === wavetableId) out.push(slotIdx);
        }
        return out.sort((a, b) => a - b);
    }
}

/**
 * Lightweight on-demand Web Audio API single-cycle auditioner for previewing wavetables.
 */
class WavetableAuditioner {
    constructor() {
        this.ctx = null;
        this.osc = null;
        this.gain = null;
        this.isPlaying = false;
        this.wavetable = null;
        this.shape = 0;
        this.frequency = 130.81; // C3
    }

    _ensureContext() {
        if (this.ctx) return this.ctx;
        const AudioCtx = (typeof window !== 'undefined') && (window.AudioContext || window.webkitAudioContext);
        if (!AudioCtx) return null;
        this.ctx = new AudioCtx();
        return this.ctx;
    }

    _buildBuffer(ctx, slice512) {
        const buf = ctx.createBuffer(1, MM2_WT_SAMPLES, MM2_WT_SAMPLES * this.frequency);
        const ch = buf.getChannelData(0);
        ch.set(slice512);
        return buf;
    }

    start(wavetable, shape = 0, frequency = 130.81) {
        const ctx = this._ensureContext();
        if (!ctx) return false;
        this.stop();
        if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
            ctx.resume().catch(() => {});
        }
        this.wavetable = wavetable;
        this.shape = shape;
        this.frequency = frequency;
        const { samples } = wavetable.sampleAtShape(shape);
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.001, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.22, ctx.currentTime + 0.03);
        gain.connect(ctx.destination);

        const src = ctx.createBufferSource();
        src.buffer = this._buildBuffer(ctx, samples);
        src.loop = true;
        src.connect(gain);
        src.start();

        this.osc = src;
        this.gain = gain;
        this.isPlaying = true;
        return true;
    }

    update(wavetable = null, shape = null, frequency = null) {
        if (wavetable) this.wavetable = wavetable;
        if (shape !== null) this.shape = shape;
        if (frequency !== null) this.frequency = frequency;
        if (!this.isPlaying || !this.ctx || !this.wavetable) return;
        // Refresh looping buffer cleanly
        const { samples } = this.wavetable.sampleAtShape(this.shape);
        const nextSrc = this.ctx.createBufferSource();
        nextSrc.buffer = this._buildBuffer(this.ctx, samples);
        nextSrc.loop = true;
        nextSrc.connect(this.gain);
        nextSrc.start();
        if (this.osc) {
            try { this.osc.stop(); this.osc.disconnect(); } catch (e) {}
        }
        this.osc = nextSrc;
    }

    stop() {
        if (this.osc) {
            try { this.osc.stop(); this.osc.disconnect(); } catch (e) {}
            this.osc = null;
        }
        if (this.gain) {
            try { this.gain.disconnect(); } catch (e) {}
            this.gain = null;
        }
        this.isPlaying = false;
    }
}

if (typeof window !== 'undefined') {
    window.MM2Wavetable = MM2Wavetable;
    window.WavetableEngine = WavetableEngine;
    window.WavetableLibrary = WavetableLibrary;
    window.WavetableAuditioner = WavetableAuditioner;
}
if (typeof globalThis !== 'undefined') {
    globalThis.MM2Wavetable = MM2Wavetable;
    globalThis.WavetableEngine = WavetableEngine;
    globalThis.WavetableLibrary = WavetableLibrary;
    globalThis.WavetableAuditioner = WavetableAuditioner;
}
