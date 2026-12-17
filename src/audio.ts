import { clamp, type Plan } from './edit.ts'

export function fadeFrames(frames: number, rate: number) {
  return Math.min(Math.round(rate * 0.005), Math.floor(frames / 2))
}

export function wave(samples: Float32Array, from: number, length: number, bars: number) {
  const peaks = new Float32Array(bars)
  const span = length / bars
  const stride = Math.max(1, Math.floor(span / 400))
  for (let i = 0; i < bars; i++) {
    const end = Math.min(samples.length, Math.ceil(from + (i + 1) * span))
    for (let j = Math.floor(from + i * span); j < end; j += stride) {
      peaks[i] = Math.max(peaks[i], Math.abs(samples[j]))
    }
  }
  return peaks
}

export function wav(source: Pick<AudioBuffer, 'getChannelData' | 'numberOfChannels'>, plan: Plan): Blob {
  const { rate, clips, frames } = plan
  const n = source.numberOfChannels
  const channels = Array.from({ length: n }, (_, i) => source.getChannelData(i))
  const bytes = frames * n * 2
  if (!frames || bytes > 0xffffffff - 36) throw new Error('请检查成片长度，再次导出。')
  const h = new DataView(new ArrayBuffer(44))
  h.setUint32(0, 0x52494646)
  h.setUint32(4, 36 + bytes, true)
  h.setUint32(8, 0x57415645)
  h.setUint32(12, 0x666d7420)
  h.setUint32(16, 16, true)
  h.setUint16(20, 1, true)
  h.setUint16(22, n, true)
  h.setUint32(24, rate, true)
  h.setUint32(28, rate * n * 2, true)
  h.setUint16(32, n * 2, true)
  h.setUint16(34, 16, true)
  h.setUint32(36, 0x64617461)
  h.setUint32(40, bytes, true)
  const parts: BlobPart[] = [h]
  let cursor = 0
  for (const clip of clips) {
    if (clip.at > cursor) parts.push(new Uint8Array((clip.at - cursor) * n * 2))
    const fade = fadeFrames(clip.frames, rate)
    for (let start = 0; start < clip.frames; start += 65536) {
      const count = Math.min(65536, clip.frames - start)
      const data = new DataView(new ArrayBuffer(count * n * 2))
      for (let i = 0; i < count; i++) {
        const j = i + start
        const gain = fade ? Math.min(1, j / fade, (clip.frames - 1 - j) / fade) : 1
        for (let c = 0; c < n; c++) {
          const sample = clamp(channels[c][clip.from + j] * gain, -1, 1)
          data.setInt16((i * n + c) * 2, Math.round(sample * (sample < 0 ? 32768 : 32767)), true)
        }
      }
      parts.push(data)
    }
    cursor = clip.at + clip.frames
  }
  return new Blob(parts, { type: 'audio/wav' })
}

// Schedule directly from the decoded source. The browser clock, not UI timers,
// controls splice timing. Replaying a single take never changes the edit.
export function schedule(ctx: AudioContext, buffer: AudioBuffer, plan: Plan, offset: number) {
  const start = ctx.currentTime + 0.025
  const sources: AudioBufferSourceNode[] = []
  for (const c of plan.clips) {
    const skip = Math.max(0, Math.round(offset * plan.rate) - c.at)
    if (skip >= c.frames) continue
    const when = start + Math.max(0, c.at / plan.rate - offset)
    const duration = (c.frames - skip) / plan.rate
    const node = ctx.createBufferSource()
    const gain = ctx.createGain()
    const fade = fadeFrames(c.frames - skip, plan.rate) / plan.rate
    node.buffer = buffer
    node.connect(gain).connect(ctx.destination)
    gain.gain.setValueAtTime(0, when)
    gain.gain.linearRampToValueAtTime(1, when + fade)
    gain.gain.setValueAtTime(1, when + duration - fade)
    gain.gain.linearRampToValueAtTime(0, when + duration)
    node.start(when, (c.from + skip) / plan.rate, duration)
    sources.push(node)
  }
  return {
    position: () => Math.max(0, ctx.currentTime - start) + offset,
    stop: () =>
      sources.forEach((node) => {
        node.stop()
        node.disconnect()
      }),
  }
}
