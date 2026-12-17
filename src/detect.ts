import type { Group, Segment } from './types.ts'

/** Find voiced intervals in mono PCM. Boundaries include breathing room for cuts. */
export function detectSpeech(samples: Float32Array, rate: number, pauseMs: number): Segment[] {
  if (!samples.length || !Number.isFinite(rate) || rate <= 0) return []
  const hop = Math.max(1, Math.round(rate / 100))
  const frames = new Float32Array(Math.ceil(samples.length / hop))
  const histogram = new Uint32Array(101)
  let peak = -100
  for (let frame = 0; frame < frames.length; frame++) {
    const from = frame * hop
    const to = Math.min(from + hop, samples.length)
    let energy = 0
    let sum = 0
    for (let i = from; i < to; i++) {
      sum += samples[i]
      energy += samples[i] * samples[i]
    }
    const n = to - from
    const variance = energy / n - (sum / n) ** 2
    const db = variance > 1e-10 ? Math.min(0, 10 * Math.log10(variance)) : -100
    histogram[Math.round(db) + 100]++
    frames[frame] = db
    peak = Math.max(peak, db)
  }
  if (peak < -65) return []

  function percentile(p: number) {
    let remaining = Math.ceil(frames.length * p)
    for (let i = 0; i < histogram.length; i++) {
      remaining -= histogram[i]
      if (remaining <= 0) return i - 100
    }
    return 0
  }
  // Don't let a single clipped click set the level of a whole recording.
  const floor = percentile(0.12)
  const voice = Math.max(percentile(0.98), peak - 18)
  const gate = Math.max(-65, voice - 32, floor + 8 < voice ? floor + 8 : voice - 22)
  const pause = Math.max(40, Number.isFinite(pauseMs) ? pauseMs : 450) / 1000
  const seconds = hop / rate
  const intervals: Segment[] = []
  let start = -1
  let last = -1
  let voiced = 0

  // Discard isolated clicks before joining words separated by a short breath.
  function finish() {
    if (voiced * seconds >= 0.05) {
      const begin = start * seconds
      const end = (last + 1) * seconds
      const prev = intervals.at(-1)
      if (prev && begin - prev.end < pause - 1e-6) prev.end = end
      else intervals.push({ start: begin, end })
    }
    start = -1
    voiced = 0
  }

  for (let i = 0; i < frames.length; i++) {
    if (frames[i] >= gate - (start >= 0 ? 3 : 0)) {
      if (start < 0) start = i
      last = i
      voiced++
    } else if (start >= 0 && i - last >= 3) {
      finish()
    }
  }
  finish()
  const duration = samples.length / rate
  return intervals.map(({ start, end }) => ({
    start: Math.max(0, start - Math.min(0.08, pause * 0.4)),
    end: Math.min(duration, end + Math.min(0.12, pause * 0.5)),
  }))
}

// A 32 ms window at 8 kHz. Only keep coarse spectral shape, not pitch peaks.
const N = 256
const BANDS = 24
const windowFn = Float32Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N))
const cos = Float32Array.from({ length: N / 2 }, (_, i) => Math.cos((2 * Math.PI * i) / N))
const sin = Float32Array.from({ length: N / 2 }, (_, i) => -Math.sin((2 * Math.PI * i) / N))
const reversed = Uint8Array.from({ length: N }, (_, i) => {
  let result = 0
  for (let bit = 0; bit < 8; bit++) result = result * 2 + ((i >> bit) & 1)
  return result
})

function fft(real: Float32Array, imag: Float32Array) {
  for (let size = 2; size <= N; size *= 2) {
    const half = size / 2
    for (let block = 0; block < N; block += size) {
      for (let p = block, k = 0; p < block + half; p++, k += N / size) {
        const q = p + half
        const x = real[q] * cos[k] - imag[q] * sin[k]
        const y = real[q] * sin[k] + imag[q] * cos[k]
        real[q] = real[p] - x
        imag[q] = imag[p] - y
        real[p] += x
        imag[p] += y
      }
    }
  }
}

function fingerprint(samples: Float32Array, rate: number, segment: Segment): Float32Array[] {
  const start = Math.max(0, Math.round(segment.start * rate))
  const end = Math.min(samples.length, Math.round(segment.end * rate))
  const stride = Math.max(1, rate / 8000)
  const hz = rate / stride
  const audio = new Float32Array(Math.max(0, Math.floor((end - start) / stride)))
  for (let i = 0; i < audio.length; i++) {
    const lo = start + Math.floor(i * stride)
    const hi = start + Math.floor((i + 1) * stride)
    let total = 0
    for (let j = lo; j < hi; j++) total += samples[j]
    audio[i] = total / (hi - lo)
  }

  const mel = Float32Array.from(
    { length: N / 2 },
    (_, i) => ((BANDS + 1) * Math.log1p((i * hz) / N / 700)) / Math.log1p(hz / 1400),
  )
  const real = new Float32Array(N)
  const imag = new Float32Array(N)
  const vectors: Float32Array[] = []
  const powers: number[] = []
  let peak = 0
  for (let offset = 0; offset + N <= audio.length; offset += Math.max(1, Math.round(hz / 40))) {
    imag.fill(0)
    for (let i = 0; i < N; i++) real[reversed[i]] = audio[offset + i] * windowFn[i]
    fft(real, imag)
    const vector = new Float32Array(BANDS)
    let power = 0
    for (let i = 2; i < N / 2; i++) {
      const value = real[i] ** 2 + imag[i] ** 2
      const band = Math.floor(mel[i])
      const fraction = mel[i] - band
      if (band > 0) vector[band - 1] += value * (1 - fraction)
      if (band < BANDS) vector[band] += value * fraction
      power += value
    }
    powers.push(power)
    vectors.push(vector)
    peak = Math.max(peak, power)
  }

  // Compare changes within a phrase. Otherwise two different sentences spoken
  // with the same voice and microphone often look deceptively similar.
  const active = vectors.filter((_, i) => powers[i] > peak * 0.0005)
  const mean = new Float32Array(BANDS)
  for (const v of active) {
    for (let i = 0; i < BANDS; i++) {
      v[i] = Math.log1p((v[i] * 1e5) / peak)
      mean[i] += v[i] / active.length
    }
  }
  for (const v of active) {
    let norm = 0
    for (let i = 0; i < BANDS; i++) {
      v[i] -= mean[i] * 0.94
      norm += v[i] ** 2
    }
    const scale = 1 / Math.sqrt(Math.max(norm, 1e-8))
    for (let i = 0; i < BANDS; i++) v[i] *= scale
  }
  return active
}

// One changed word (e.g. a price) can disappear in a sentence-wide average.
// Reject a sustained mismatch even with the best local alignment available.
function hasMismatch(distances: Float32Array) {
  const span = 7 // ~175 ms of active speech
  let sum = 0
  for (let i = 0; i < distances.length; i++) {
    sum += distances[i]
    if (i >= span) sum -= distances[i - span]
    if (i >= span - 1 && sum > span * 0.22) return true
  }
  return false
}

// Dynamic time warping with cosine distance. Limit drift and penalize repeated
// frames so unrelated phrases cannot match by aligning just a few vowels.
function matches(a: Float32Array[], b: Float32Array[]): boolean {
  const m = a.length
  const n = b.length
  if (Math.min(m, n) < 12 || Math.min(m, n) < Math.max(m, n) * 0.7) return false
  const band = Math.max(6, Math.ceil(n * 0.12))
  const aBest = new Float32Array(m).fill(Infinity)
  const bBest = new Float32Array(n).fill(Infinity)
  let prev = new Float32Array(n + 1).fill(Infinity)
  let row = new Float32Array(n + 1)
  prev[0] = 0
  for (let i = 1; i <= m; i++) {
    row.fill(Infinity)
    const center = Math.round((i * n) / m)
    for (let j = Math.max(1, center - band); j <= Math.min(n, center + band); j++) {
      let dot = 0
      for (let k = 0; k < BANDS; k++) dot += a[i - 1][k] * b[j - 1][k]
      aBest[i - 1] = Math.min(aBest[i - 1], 1 - dot)
      bBest[j - 1] = Math.min(bBest[j - 1], 1 - dot)
      row[j] = 1 - dot + Math.min(prev[j - 1], prev[j] + 0.08, row[j - 1] + 0.08)
    }
    const swap = prev
    prev = row
    row = swap
  }
  return prev[n] / Math.max(m, n) < 0.22 && !hasMismatch(aBest) && !hasMismatch(bBest)
}

/** Suggest adjacent retakes. Each group retains every original time range. */
export function groupSpeech(samples: Float32Array, rate: number, segments: Segment[]): Group[] {
  const groups: Group[] = []
  let reference: Float32Array[] | undefined
  for (const [index, segment] of segments.entries()) {
    const take = { id: 'audio-' + index, start: segment.start, end: segment.end, text: '' }
    const group = groups.at(-1)
    const first = group?.takes[0]
    const duration = segment.end - segment.start
    const prior = first ? first.end - first.start : 0
    if (
      group &&
      first &&
      rate > 0 &&
      Number.isFinite(rate) &&
      Math.min(prior, duration) >= 0.4 &&
      Math.max(prior, duration) <= 20 &&
      Math.min(prior, duration) >= 0.7 * Math.max(prior, duration) &&
      segment.start - group.takes[group.takes.length - 1].end <= 5
    ) {
      // Anchor to the first take to avoid chaining weak matches indefinitely.
      reference ??= fingerprint(samples, rate, first)
      const candidate = fingerprint(samples, rate, segment)
      if (matches(reference, candidate)) {
        group.takes.push(take)
        group.selected = group.takes.length - 1
        continue
      }
      reference = candidate
    } else {
      reference = undefined
    }
    groups.push({ takes: [take], selected: 0, muted: false })
  }
  return groups
}
