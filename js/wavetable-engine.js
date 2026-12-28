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
const MM2_WT_LS_TABLES_KEY = 'mm2_wavetables_v1';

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
        this._sliceRevisions = new Uint32Array(MM2_WT_SLICES);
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
        this._sliceRevisions[idx]++;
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
            keyframeMask: Array.from({ length: MM2_WT_SLICES }, () => false),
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

    /**
     * Iterative 512-point radix-2 Cooley-Tukey DIT FFT returning Web Audio PeriodicWave
     * coefficients `{ real: Float32Array(256), imag: Float32Array(256) }` with DC removed.
     */
    function computePeriodicWaveCoeffs(slice512) {
        const N = MM2_WT_SAMPLES; // 512
        const half = N >> 1;      // 256
        const re = new Float64Array(N);
        const im = new Float64Array(N);
        const copyLen = Math.min(slice512 ? slice512.length : 0, N);
        for (let i = 0; i < copyLen; i++) {
            const v = slice512[i];
            re[i] = Number.isFinite(v) ? v : 0;
        }

        // Bit-reversal permutation
        for (let i = 1, j = 0; i < N; i++) {
            let bit = N >> 1;
            for (; j & bit; bit >>= 1) j ^= bit;
            j ^= bit;
            if (i < j) {
                const tmp = re[i];
                re[i] = re[j];
                re[j] = tmp;
            }
        }

        // Cooley-Tukey butterfly stages
        for (let len = 2; len <= N; len <<= 1) {
            const ang = (-2 * Math.PI) / len;
            const wLenRe = Math.cos(ang);
            const wLenIm = Math.sin(ang);
            const halfLen = len >> 1;
            for (let i = 0; i < N; i += len) {
                let wRe = 1;
                let wIm = 0;
                for (let j = 0; j < halfLen; j++) {
                    const uIdx = i + j;
                    const vIdx = uIdx + halfLen;
                    const uRe = re[uIdx];
                    const uIm = im[uIdx];
                    const tRe = re[vIdx] * wRe - im[vIdx] * wIm;
                    const tIm = re[vIdx] * wIm + im[vIdx] * wRe;
                    re[uIdx] = uRe + tRe;
                    im[uIdx] = uIm + tIm;
                    re[vIdx] = uRe - tRe;
                    im[vIdx] = uIm - tIm;
                    const nextRe = wRe * wLenRe - wIm * wLenIm;
                    wIm = wRe * wLenIm + wIm * wLenRe;
                    wRe = nextRe;
                }
            }
        }

        const real = new Float32Array(half);
        const imag = new Float32Array(half);
        const scale = 2 / N;
        real[0] = 0;
        imag[0] = 0;
        for (let k = 1; k < half; k++) {
            real[k] = re[k] * scale;
            imag[k] = -im[k] * scale;
        }
        return { real, imag };
    }

    const _MM2_WT_MIP_BANDS = [
        { offset: 0, length: 512, maxHarmonic: 256, realNyquist: false },
        { offset: 16896, length: 128, maxHarmonic: 64, realNyquist: true },
        { offset: 21120, length: 64, maxHarmonic: 32, realNyquist: true },
        { offset: 23232, length: 64, maxHarmonic: 16, realNyquist: false },
        { offset: 25344, length: 64, maxHarmonic: 8, realNyquist: false },
        { offset: 27456, length: 64, maxHarmonic: 4, realNyquist: false },
        { offset: 29568, length: 64, maxHarmonic: 2, realNyquist: false },
        { offset: 31680, length: 32, maxHarmonic: 1, realNyquist: false }
    ];

    let _wtDftCos512 = null;
    let _wtDftSin512 = null;
    function _ensureWtDftTables() {
        if (_wtDftCos512 && _wtDftSin512) return;
        const maxK = 64;
        _wtDftCos512 = new Float64Array(maxK * MM2_WT_SAMPLES);
        _wtDftSin512 = new Float64Array(maxK * MM2_WT_SAMPLES);
        const step = (2 * Math.PI) / MM2_WT_SAMPLES;
        for (let k = 1; k <= maxK; k++) {
            const row = (k - 1) * MM2_WT_SAMPLES;
            for (let n = 0; n < MM2_WT_SAMPLES; n++) {
                const ang = step * k * n;
                _wtDftCos512[row + n] = Math.cos(ang);
                _wtDftSin512[row + n] = Math.sin(ang);
            }
        }
    }

    /**
     * Validates a hardware wavetable name (1..11 printable ASCII characters, non-empty after trim).
     */
    function validateHardwareWavetableName(name) {
        const str = String(name ?? '').trimEnd();
        if (!str.trim() || str.length > MM2_WT_NAME_MAX) {
            throw new Error(`Wavetable name must be 1 to ${MM2_WT_NAME_MAX} printable ASCII characters.`);
        }
        for (let i = 0; i < str.length; i++) {
            const code = str.charCodeAt(i);
            if (code < 32 || code > 126) {
                throw new Error(`Wavetable name must be 1 to ${MM2_WT_NAME_MAX} printable ASCII characters.`);
            }
        }
        return str;
    }

    /**
     * Encodes an MM2Wavetable (33 x 512) into the 32,768-byte hardware flash record:
     * - Per-slice DC removal and unit-peak normalization (silent/pure-DC stays zero)
     * - 8-band real-DFT brick-wall mipmaps (512, 128, 64x5, 32)
     * - Global peak normalization across all 33 slices and 8 bands into signed Int8 [-127, 127]
     * - 11-byte space-padded ASCII name at offset 32736 and 21 zero padding bytes
     */
    function encodeWavetableRecord(wavetable, nameOverride = null) {
        const samples = wavetable instanceof MM2Wavetable ? wavetable.samples : wavetable;
        if (!samples || samples.length < MM2_WT_TOTAL_SAMPLES) {
            throw new Error('Wavetable must contain 33 x 512 (16,896) samples.');
        }
        const resolvedName = validateHardwareWavetableName(
            nameOverride !== null && nameOverride !== undefined
                ? nameOverride
                : (wavetable instanceof MM2Wavetable ? wavetable.name : '')
        );

        _ensureWtDftTables();
        const floatAudio = new Float64Array(SYSEX_WT_RAW_AUDIO_LEN);
        const normSlice = new Float64Array(MM2_WT_SAMPLES);
        const re = new Float64Array(65);
        const im = new Float64Array(65);
        const invHalfN = 2 / MM2_WT_SAMPLES;
        let globalPeak = 0;

        for (let s = 0; s < MM2_WT_SLICES; s++) {
            const srcBase = s * MM2_WT_SAMPLES;
            let sum = 0;
            for (let n = 0; n < MM2_WT_SAMPLES; n++) {
                const v = Number(samples[srcBase + n]) || 0;
                normSlice[n] = v;
                sum += v;
            }
            const mean = sum / MM2_WT_SAMPLES;
            let peak = 0;
            for (let n = 0; n < MM2_WT_SAMPLES; n++) {
                const centered = normSlice[n] - mean;
                normSlice[n] = centered;
                const a = Math.abs(centered);
                if (a > peak) peak = a;
            }
            if (peak === 0) continue;

            for (let n = 0; n < MM2_WT_SAMPLES; n++) {
                const u = normSlice[n] / peak;
                normSlice[n] = u;
                floatAudio[srcBase + n] = u;
                const au = Math.abs(u);
                if (au > globalPeak) globalPeak = au;
            }

            for (let k = 1; k <= 64; k++) {
                const row = (k - 1) * MM2_WT_SAMPLES;
                let r = 0;
                let m = 0;
                for (let n = 0; n < MM2_WT_SAMPLES; n++) {
                    const u = normSlice[n];
                    r += u * _wtDftCos512[row + n];
                    m -= u * _wtDftSin512[row + n];
                }
                re[k] = r * invHalfN;
                im[k] = m * invHalfN;
            }

            for (let bi = 1; bi < _MM2_WT_MIP_BANDS.length; bi++) {
                const band = _MM2_WT_MIP_BANDS[bi];
                const dstBase = band.offset + s * band.length;
                const strideFactor = MM2_WT_SAMPLES / band.length;
                for (let n = 0; n < band.length; n++) {
                    const srcIdx = n * strideFactor;
                    let v = 0;
                    for (let k = 1; k <= band.maxHarmonic; k++) {
                        const row = (k - 1) * MM2_WT_SAMPLES;
                        const weight = (band.realNyquist && k === band.length / 2) ? 0.5 : 1.0;
                        v += weight * (re[k] * _wtDftCos512[row + srcIdx] - im[k] * _wtDftSin512[row + srcIdx]);
                    }
                    floatAudio[dstBase + n] = v;
                    const av = Math.abs(v);
                    if (av > globalPeak) globalPeak = av;
                }
            }
        }

        const record = new Uint8Array(SYSEX_WT_RECORD_LEN);
        const signedView = new Int8Array(record.buffer);
        if (globalPeak > 0) {
            const scale = 127 / globalPeak;
            for (let i = 0; i < SYSEX_WT_RAW_AUDIO_LEN; i++) {
                signedView[i] = _wtClamp(Math.round(floatAudio[i] * scale), -127, 127);
            }
        }
        const padded = resolvedName.padEnd(MM2_WT_NAME_MAX, ' ');
        for (let i = 0; i < MM2_WT_NAME_MAX; i++) {
            record[SYSEX_WT_RAW_AUDIO_LEN + i] = padded.charCodeAt(i);
        }
        return record;
    }

    /**
     * Wraps a 32,768-byte wavetable record (or MM2Wavetable) into a 65,546-byte
     * hardware flash SysEx message (0x30 <slot> 0x01 <65536 high/low nibbles>).
     * Intended strictly for direct USB-MIDI hardware transfer (not .syx file export).
     */
    function encodeWavetableSysEx(wavetableOrRecord, slotIndex, nameOverride = null) {
        if (!Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex >= MM2_WT_SLOTS) {
            throw new Error(`Wavetable slot must be between WT01 and WT${String(MM2_WT_SLOTS).padStart(2, '0')}.`);
        }
        const record = (wavetableOrRecord instanceof Uint8Array && wavetableOrRecord.length === SYSEX_WT_RECORD_LEN)
            ? wavetableOrRecord
            : encodeWavetableRecord(wavetableOrRecord, nameOverride);

        const sysex = new Uint8Array(SYSEX_WT_WRITE_LEN);
        for (let i = 0; i < SYSEX_HEADER.length; i++) sysex[i] = SYSEX_HEADER[i];
        sysex[6] = CMD_WRITE_WAVETABLE;
        sysex[7] = slotIndex;
        sysex[8] = SYSEX_WT_FORMAT_VER;
        for (let i = 0; i < SYSEX_WT_RECORD_LEN; i++) {
            const byte = record[i];
            sysex[9 + i * 2] = (byte >> 4) & 0x0F;
            sysex[10 + i * 2] = byte & 0x0F;
        }
        sysex[SYSEX_WT_WRITE_LEN - 1] = SYSEX_END;
        return sysex;
    }

    return {
        MM2_WT_SLICES,
        MM2_WT_SAMPLES,
        MM2_WT_TOTAL_SAMPLES,
        MM2_WT_SLOTS,
        MM2_WT_NAME_MAX,
        sanitizeWavetableName,
        validateHardwareWavetableName,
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
        computePeriodicWaveCoeffs,
        synthesizeFromHarmonics,
        morphSlices,
        morphAllKeyframes,
        decodeWavBuffer,
        convertAudioToMM2Wavetable,
        encodeWavBuffer,
        encodeWavetableRecord,
        encodeWavetableSysEx,
        createBlankWavetable
    };
})();

/**
 * Local IndexedDB Wavetable Library and Hardware Wavetable Name Registry.
 * Stores user-imported and user-edited wavetables in `MM2_Editor_Wavetables_DB`,
 * completely separate from `MM2_Editor_Librarian_DB`.
 */
class WavetableLibrary {
    constructor() {
        this.db = null;
        this.wavetables = [];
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
                } catch (e) {
                    console.warn('Failed to load wavetables from localStorage:', e);
                }
            }
            return;
        }

        await new Promise((resolve) => {
            try {
                const tx = this.db.transaction([MM2_WT_STORE_TABLES], 'readonly');
                const tReq = tx.objectStore(MM2_WT_STORE_TABLES).getAll();
                tReq.onsuccess = () => {
                    const recs = tReq.result || [];
                    this.wavetables = recs.map(r => new MM2Wavetable({
                        ...r,
                        samples: r.samples instanceof Float32Array ? r.samples : new Float32Array(r.samples || [])
                    }));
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
                } catch (e) {
                    console.warn('Failed to persist wavetables to localStorage:', e);
                }
            }
            return;
        }

        await new Promise((resolve) => {
            try {
                const tx = this.db.transaction([MM2_WT_STORE_TABLES], 'readwrite');
                const tStore = tx.objectStore(MM2_WT_STORE_TABLES);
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
        return this.hardwareNames[idx] ||
            (typeof FACTORY_WAVETABLE_NAMES !== 'undefined' && FACTORY_WAVETABLE_NAMES[idx]) ||
            '';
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

    renameWavetable(id, newName) {
        const wt = this.getWavetable(id);
        if (!wt) return null;
        const clean = sanitizeWavetableName(newName);
        if (!clean) return null;
        const conflict = this.wavetables.find(
            t => t.id !== id && t.name.toLowerCase() === clean.toLowerCase()
        );
        if (conflict) return null;
        wt.name = clean;
        wt.updatedAt = Date.now();
        this._persist();
        this.emit('update', { type: 'modify', wavetable: wt });
        return wt;
    }

    deleteWavetable(id) {
        const idx = this.wavetables.findIndex(w => w.id === id);
        if (idx === -1) return false;
        this.wavetables.splice(idx, 1);
        this._persist();
        this.emit('update', { type: 'delete', id });
        return true;
    }
}

/**
 * Click-free, phase-locked Web Audio API wavetable auditioner using two
 * continuously running OscillatorNodes with cached PeriodicWaves and
 * audio-rate GainNode crossfading.
 */
class WavetableAuditioner {
    constructor() {
        this.ctx = null;
        this.masterGain = null;
        this.voices = []; // [{ osc, gain, sliceIdx, rev, targetGain }]
        this.isPlaying = false;
        this.wavetable = null;
        this.shape = 0;
        this.frequency = 130.81; // C3
        this.volume = 100;
        this._cachedWavetable = null;
        this._waveCache = new Array(MM2_WT_SLICES).fill(null);
        this._waveCacheRev = new Uint32Array(MM2_WT_SLICES);
    }

    _volumeToGain(volume = 100) {
        const norm = _wtClamp(Number(volume) || 0, 0, 127) / 127;
        return Math.pow(norm, 1.4) * 0.30;
    }

    _ensureContext() {
        if (this.ctx) return this.ctx;
        const AudioCtx = (typeof window !== 'undefined') && (window.AudioContext || window.webkitAudioContext);
        if (!AudioCtx) return null;
        this.ctx = new AudioCtx();
        return this.ctx;
    }

    _createPeriodicWave(ctx, samples512) {
        const { real, imag } = WavetableEngine.computePeriodicWaveCoeffs(samples512);
        return ctx.createPeriodicWave(real, imag, { disableNormalization: true });
    }

    _getSliceWave(ctx, wt, sliceIdx) {
        if (this._cachedWavetable !== wt) {
            this._cachedWavetable = wt;
            this._waveCache = new Array(MM2_WT_SLICES).fill(null);
            this._waveCacheRev = new Uint32Array(MM2_WT_SLICES);
        }
        const rev = wt._sliceRevisions ? wt._sliceRevisions[sliceIdx] : 0;
        if (!this._waveCache[sliceIdx] || this._waveCacheRev[sliceIdx] !== rev) {
            this._waveCache[sliceIdx] = this._createPeriodicWave(ctx, wt.getSlice(sliceIdx));
            this._waveCacheRev[sliceIdx] = rev;
        }
        return this._waveCache[sliceIdx];
    }

    _shapeToSlicePos(shape) {
        const clamped = _wtClamp(Number(shape) || 0, 0, 127);
        const sliceFloat = (clamped / 127) * (MM2_WT_SLICES - 1);
        const lower = Math.floor(sliceFloat);
        const upper = Math.min(MM2_WT_SLICES - 1, lower + 1);
        const frac = sliceFloat - lower;
        return { sliceFloat, lower, upper, frac };
    }

    start(wavetable, shape = 0, frequency = 130.81, volume = null) {
        const ctx = this._ensureContext();
        if (!ctx || !wavetable) return false;
        this.stop();
        if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
            ctx.resume().catch(() => {});
        }
        this.wavetable = wavetable;
        this.shape = shape;
        this.frequency = frequency;
        if (volume !== null) {
            this.volume = _wtClamp(Number(volume) || 0, 0, 127);
        }

        const t0 = ctx.currentTime + 0.005;
        const { lower, upper, frac } = this._shapeToSlicePos(shape);
        const masterGain = ctx.createGain();
        masterGain.gain.setValueAtTime(0, t0);
        masterGain.gain.setTargetAtTime(this._volumeToGain(this.volume), t0, 0.006);
        masterGain.connect(ctx.destination);

        const specs = [
            { sliceIdx: lower, initGain: lower !== upper ? (1 - frac) : 1 },
            { sliceIdx: upper, initGain: lower !== upper ? frac : 0 }
        ];

        const voices = specs.map(({ sliceIdx, initGain }) => {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            const rev = wavetable._sliceRevisions ? wavetable._sliceRevisions[sliceIdx] : 0;
            osc.setPeriodicWave(this._getSliceWave(ctx, wavetable, sliceIdx));
            osc.frequency.setValueAtTime(frequency, t0);
            gain.gain.setValueAtTime(initGain, t0);
            osc.connect(gain);
            gain.connect(masterGain);
            osc.start(t0);
            return { osc, gain, sliceIdx, rev, targetGain: initGain };
        });

        this.masterGain = masterGain;
        this.voices = voices;
        this.isPlaying = true;
        return true;
    }

    update(wavetable = null, shape = null, frequency = null, volume = null) {
        if (wavetable) this.wavetable = wavetable;
        if (shape !== null) this.shape = shape;
        if (frequency !== null) this.frequency = frequency;
        if (volume !== null) this.volume = _wtClamp(Number(volume) || 0, 0, 127);
        if (!this.isPlaying || !this.ctx || !this.wavetable || this.voices.length < 2) return;

        const ctx = this.ctx;
        const now = ctx.currentTime;
        const tau = 0.005;
        const setGain = (voice, target) => {
            voice.targetGain = target;
            voice.gain.gain.setTargetAtTime(target, now, tau);
        };

        if (volume !== null && this.masterGain) {
            this.masterGain.gain.setTargetAtTime(this._volumeToGain(this.volume), now, tau);
        }

        if (frequency !== null) {
            this.voices[0].osc.frequency.setTargetAtTime(this.frequency, now, tau);
            this.voices[1].osc.frequency.setTargetAtTime(this.frequency, now, tau);
        }

        const wt = this.wavetable;
        const { lower, upper, frac } = this._shapeToSlicePos(this.shape);
        const [v0, v1] = this.voices;
        const sameWt = this._cachedWavetable === wt;
        const sliceRev = (idx) => (wt._sliceRevisions ? wt._sliceRevisions[idx] : 0);
        const matches = (v, idx) => sameWt && v.sliceIdx === idx && v.rev === sliceRev(idx);

        // Case 1: Single exact slice
        if (lower === upper || frac < 1e-4) {
            if (matches(v0, lower)) {
                setGain(v0, 1);
                setGain(v1, 0);
            } else if (matches(v1, lower)) {
                setGain(v1, 1);
                setGain(v0, 0);
            } else {
                const vQuiet = v0.targetGain <= v1.targetGain ? v0 : v1;
                const vLoud = vQuiet === v0 ? v1 : v0;
                vQuiet.osc.setPeriodicWave(this._getSliceWave(ctx, wt, lower));
                vQuiet.sliceIdx = lower;
                vQuiet.rev = sliceRev(lower);
                setGain(vQuiet, 1);
                setGain(vLoud, 0);
            }
            return;
        }

        const v0Lower = matches(v0, lower);
        const v1Lower = matches(v1, lower);
        const v0Upper = matches(v0, upper);
        const v1Upper = matches(v1, upper);

        // Case 2: Both adjacent slices already loaded with matching revisions
        if ((v0Lower && v1Upper) || (v1Lower && v0Upper)) {
            const vLower = v0Lower ? v0 : v1;
            const vUpper = v0Lower ? v1 : v0;
            setGain(vLower, 1 - frac);
            setGain(vUpper, frac);
            return;
        }

        // Case 3: Exactly one of lower/upper is already loaded (boundary crossing)
        if (v0Lower || v1Lower) {
            const vKeep = v0Lower ? v0 : v1;
            const vSwap = v0Lower ? v1 : v0;
            vSwap.osc.setPeriodicWave(this._getSliceWave(ctx, wt, upper));
            vSwap.sliceIdx = upper;
            vSwap.rev = sliceRev(upper);
            setGain(vKeep, 1 - frac);
            setGain(vSwap, frac);
            return;
        }
        if (v0Upper || v1Upper) {
            const vKeep = v0Upper ? v0 : v1;
            const vSwap = v0Upper ? v1 : v0;
            vSwap.osc.setPeriodicWave(this._getSliceWave(ctx, wt, lower));
            vSwap.sliceIdx = lower;
            vSwap.rev = sliceRev(lower);
            setGain(vSwap, 1 - frac);
            setGain(vKeep, frac);
            return;
        }

        // Case 4: Neither slice loaded (large jump, wavetable swap, or live edit of active slice)
        const vQuiet = v0.targetGain <= v1.targetGain ? v0 : v1;
        const vLoud = vQuiet === v0 ? v1 : v0;
        if (frac > 0.99) {
            vQuiet.osc.setPeriodicWave(this._getSliceWave(ctx, wt, upper));
            vQuiet.sliceIdx = upper;
            vQuiet.rev = sliceRev(upper);
        } else {
            const { samples } = wt.sampleAtShape(this.shape);
            vQuiet.osc.setPeriodicWave(this._createPeriodicWave(ctx, samples));
            vQuiet.sliceIdx = -1;
            vQuiet.rev = 0;
        }
        setGain(vQuiet, 1);
        setGain(vLoud, 0);
    }

    stop() {
        const oldVoices = this.voices;
        const oldMaster = this.masterGain;
        this.voices = [];
        this.masterGain = null;
        this.isPlaying = false;

        if (!oldMaster || !this.ctx) {
            for (const v of oldVoices) {
                try { v.osc.stop(); v.osc.disconnect(); } catch (e) {}
                try { v.gain.disconnect(); } catch (e) {}
            }
            if (oldMaster) {
                try { oldMaster.disconnect(); } catch (e) {}
            }
            return;
        }

        const now = this.ctx.currentTime;
        const stopAt = now + 0.045;
        oldMaster.gain.setTargetAtTime(0, now, 0.005);

        let remaining = oldVoices.length;
        const cleanupAll = () => {
            for (const v of oldVoices) {
                try { v.osc.disconnect(); } catch (e) {}
                try { v.gain.disconnect(); } catch (e) {}
            }
            try { oldMaster.disconnect(); } catch (e) {}
        };

        if (remaining === 0) {
            cleanupAll();
            return;
        }

        for (const v of oldVoices) {
            let handled = false;
            try {
                if ('onended' in v.osc) {
                    v.osc.onended = () => {
                        remaining--;
                        if (remaining <= 0) cleanupAll();
                    };
                    handled = true;
                }
            } catch (e) {}
            try {
                v.osc.stop(stopAt);
            } catch (e) {
                try { v.osc.stop(); } catch (_) {}
            }
            if (!handled) {
                remaining--;
                if (remaining <= 0) cleanupAll();
            }
        }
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
