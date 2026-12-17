import { test } from 'node:test'
import assert from 'node:assert/strict'
import { detectSpeech, groupSpeech } from '../src/detect.ts'

const rate = 16000
const silence = (seconds: number) => new Float32Array(Math.round(rate * seconds))
function phrase(notes: number[], seconds = 0.2, gain = 0.25): Float32Array {
  const result = silence(notes.length * seconds)
  const length = Math.round(rate * seconds)
  for (let i = 0; i < result.length; i++) {
    const angle = ((i % length) * Math.PI) / length
    const f = notes[Math.floor(i / length)]
    const phase = (i * 2 * Math.PI * f) / rate
    result[i] = gain * Math.sin(angle) * (Math.sin(phase) + 0.4 * Math.sin(3 * phase))
  }
  return result
}

function join(...clips: Float32Array[]) {
  const pcm = new Float32Array(clips.reduce((size, clip) => size + clip.length, 0))
  let index = 0
  for (const clip of clips) {
    pcm.set(clip, index)
    index += clip.length
  }
  return pcm
}

test('silence, DC offset and isolated clicks do not create steps', () => {
  assert.deepEqual(detectSpeech(silence(2), rate, 300), [])
  const dc = silence(3).fill(0.1)
  dc[rate] = 0.9
  dc[rate * 2] = -0.8
  assert.deepEqual(detectSpeech(dc, rate, 400), [])
  assert.deepEqual(detectSpeech(silence(0), rate, 300), [])
})

test('pause threshold joins short breaths and leaves safe trim margins', () => {
  const note = phrase([230, 320])
  const pcm = join(note, silence(0.2), note, silence(0.6), note)
  const steps = detectSpeech(pcm, rate, 400)
  assert.equal(steps.length, 2)
  assert.equal(steps[0].start, 0)
  assert.ok(steps[0].end > 1 && steps[0].end < 1.15)
  assert.ok(steps[1].start > 1.5 && steps[1].start < 1.6)
  assert.equal(steps[1].end, pcm.length / rate)
  assert.equal(detectSpeech(pcm, rate, 150).length, 3)
  assert.equal(detectSpeech(pcm, rate, 800).length, 1)
})

test('keeps quiet speech above low background and ignores one loud click', () => {
  const quiet = phrase([300, 500, 400], 0.2, 0.015)
  const pcm = join(silence(1), quiet, silence(1), quiet, silence(1))
  for (let i = 0; i < pcm.length; i++) pcm[i] += 0.001 * Math.sin(i * 1.6)
  pcm[rate * 2] = 1
  assert.equal(detectSpeech(pcm, rate, 600).length, 2)
})

test('groups gain and tempo variants, retains IDs and selects the last take', () => {
  const notes = [210, 440, 280, 600, 180, 340]
  const pcm = join(
    phrase(notes),
    silence(0.6),
    phrase(notes, 0.22, 0.12),
    silence(0.6),
    phrase(notes, 0.19, 0.4),
  )
  const segments = detectSpeech(pcm, rate, 350)
  const groups = groupSpeech(pcm, rate, segments)
  assert.deepEqual(
    groups.map((g) => g.takes.length),
    [3],
  )
  assert.equal(groups[0].selected, 2)
  assert.equal(new Set(groups[0].takes.map((t) => t.id)).size, 3)
  assert.ok(groups[0].takes.every((t) => t.text === ''))
  assert.deepEqual(
    groups[0].takes.map(({ start, end }) => ({ start, end })),
    segments,
  )
})

test('different spectral ordering, non-adjacent matches and long gaps stay separate', () => {
  const a = phrase([210, 440, 280, 600, 180, 340])
  const b = phrase([600, 180, 340, 210, 440, 280])
  const pcm = join(a, silence(0.5), b, silence(0.5), a, silence(6), a)
  const groups = groupSpeech(pcm, rate, detectSpeech(pcm, rate, 250))
  assert.deepEqual(
    groups.map((g) => g.takes.length),
    [1, 1, 1, 1],
  )
  assert.ok(groups.every((g) => g.selected === 0 && !g.muted))
})

test('very short, silent and long takes never auto-collapse', () => {
  const clips = [phrase([440]), silence(1), phrase([440], 21)]
  for (const clip of clips) {
    const t = clip.length / rate
    const segments = [
      { start: 0, end: t },
      { start: t, end: 2 * t },
    ]
    assert.equal(groupSpeech(join(clip, clip), rate, segments).length, 2)
  }
})

test('a sustained local substitution prevents merging two otherwise matching phrases', () => {
  const notes = [300, 470, 150, 380, 200, 500, 400, 300, 220, 170, 240, 490, 310]
  const other = [...notes]
  other[6] = 900
  const pcm = join(phrase(notes, 0.25), silence(0.8), phrase(other, 0.25))
  const segments = detectSpeech(pcm, rate, 350)
  assert.equal(groupSpeech(pcm, rate, segments).length, 2)
})
