import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { wav } from '../src/audio.ts'
import { groupCaptions, parseCaptions, toSrt } from '../src/captions.ts'
import { combine, pack, plan, retime, separate, split, unpack, validateEdit } from '../src/edit.ts'
import type { Group } from '../src/types.ts'

function group(id: string, start: number, end: number): Group {
  return { takes: [{ id, start, end, text: id }], selected: 0, muted: false }
}

test('the bundled recording keeps the selected takes and exports matching subtitles', () => {
  const srt = readFileSync(new URL('../assets/demo.srt', import.meta.url), 'utf8')
  const groups = groupCaptions(parseCaptions(srt, 42))
  assert.deepEqual(
    groups.map((g) => g.takes.length),
    [1, 3, 1, 2, 1, 2, 1],
  )
  const cut = plan(groups, 180, 48000)
  assert.equal(cut.frames, 24490 * 48)
  assert.deepEqual(
    cut.clips.map((c) => c.take.id),
    ['cue-1', 'cue-4', 'cue-5', 'cue-7', 'cue-8', 'cue-10', 'cue-11'],
  )
  const exported = parseCaptions(toSrt(retime(cut)), cut.frames / cut.rate)
  assert.deepEqual(
    exported.map((c) => [c.start, c.end]),
    [
      [0, 3.41],
      [3.59, 7.27],
      [7.45, 10.81],
      [10.99, 14.1],
      [14.28, 17.885],
      [18.065, 20.44],
      [20.62, 24.49],
    ],
  )
  groups[1].selected = 0
  const preview = plan(groups, 180, 48000, 1, 3)
  assert.deepEqual(
    preview.clips.map((c) => [c.group, c.from, c.at]),
    [
      [1, 4045 * 48, 0],
      [2, 16640 * 48, 3345 * 48],
    ],
  )
})

test('splitting, combining and separating preserve source boundaries and history', () => {
  const original = [group('甲', 1, 2)]
  assert.equal(split(original, 0, 1.01, '乙'), original)
  const pair = split(original, 0, 1.25, '乙')
  assert.deepEqual(original, [group('甲', 1, 2)])
  assert.deepEqual(
    pair.map((g) => g.takes[0]),
    [
      { id: '甲', start: 1, end: 1.25, text: '甲' },
      { id: '乙', start: 1.25, end: 2, text: '' },
    ],
  )
  const combined = combine(pair, 0)
  assert.equal(combined.length, 1)
  assert.equal(combined[0].selected, 1)
  assert.equal(split(combined, 0, 1.5, '丙'), combined)
  assert.deepEqual(separate(combined, 0), pair)
  assert.deepEqual(
    separate([{ ...combined[0], muted: true }], 0).map((g) => g.muted),
    [true, true],
  )
})

test('no gaps before, after or around omitted takes, even with fractional sample times', () => {
  const muted = { ...group('mute', 1, 2), muted: true }
  const cut = plan([group('A', 0, 1), muted, group('tiny', 2, 2.000001), group('B', 3, 4)], 15, 44100)
  assert.deepEqual(
    cut.clips.map((c) => [c.group, c.at]),
    [
      [0, 0],
      [3, 44100 + 662],
    ],
  )
  assert.equal(cut.frames, 44100 * 2 + 662)
  assert.deepEqual(plan([], 180, 48000), { clips: [], frames: 0, rate: 48000 })
  assert.deepEqual(retime(plan([muted], 180, 48000)), [])
})

test('WAV contains interleaved signed PCM16, short fades and exact silence between clips', async () => {
  const left = new Float32Array(560).fill(0.5, 80, 240).fill(-1.5, 400)
  const right = new Float32Array(560).fill(-0.5, 80, 240).fill(1.5, 400)
  const source = { numberOfChannels: 2, getChannelData: (c: number) => (c ? right : left) }
  const cut = plan([group('A', 0.01, 0.03), group('B', 0.05, 0.07)], 15, 8000)
  const bytes = Buffer.from(await wav(source, cut).arrayBuffer())
  assert.equal(bytes.length, 44 + 440 * 4)
  assert.equal(bytes.toString('ascii', 0, 4), 'RIFF')
  assert.equal(bytes.readUInt32LE(4), bytes.length - 8)
  assert.equal(bytes.toString('ascii', 8, 16), 'WAVEfmt ')
  assert.equal(bytes.readUInt16LE(20), 1)
  assert.equal(bytes.readUInt16LE(22), 2)
  assert.equal(bytes.readUInt32LE(24), 8000)
  assert.equal(bytes.readUInt32LE(28), 32000)
  assert.equal(bytes.readUInt16LE(32), 4)
  assert.equal(bytes.readUInt16LE(34), 16)
  assert.equal(bytes.toString('ascii', 36, 40), 'data')
  assert.equal(bytes.readUInt32LE(40), 440 * 4)
  const frame = (i: number) => [bytes.readInt16LE(44 + i * 4), bytes.readInt16LE(46 + i * 4)]
  assert.deepEqual(frame(0), [0, 0])
  assert.deepEqual(frame(20), [8192, -8192])
  assert.deepEqual(frame(80), [16384, -16384])
  assert.deepEqual(frame(159), [0, 0])
  assert.deepEqual(bytes.subarray(44 + 160 * 4, 44 + 280 * 4), Buffer.alloc(120 * 4))
  assert.deepEqual(frame(360), [-32768, 32767])
  assert.deepEqual(frame(439), [0, 0])
  assert.throws(() => wav(source, plan([], 0, 8000)), /成片长度/)
})

test('project round-trip preserves Unicode, selection, muted groups and exact media bytes', async () => {
  const groups = combine([group('甲', 0, 1), group('乙', 1, 2), group('丙', 2, 3)], 0)
  groups[1].muted = true
  const edit = { title: '录音 🎙️', groups, gap: 75 }
  const original = new Blob([Uint8Array.of(0, 255, 13, 10, 127)])
  const saved = pack(edit, original)
  const opened = await unpack(saved)
  assert.deepEqual(opened.edit, edit)
  assert.deepEqual(await opened.media.arrayBuffer(), await original.arrayBuffer())
  await assert.rejects(unpack(saved.slice(0, 6)), /工程文件/)
  await assert.rejects(unpack(new Blob(['bad header'])), /工程文件/)
  await assert.rejects(unpack(saved.slice(0, -original.size)), /工程文件/)
  await assert.rejects(unpack(new Blob([saved.slice(0, 8), '!', saved.slice(9)])), /工程文件/)
  assert.throws(() => pack({ ...edit, gap: -1 }, original), /无效/)
})

test('invalid project edits fail before playback or export', () => {
  const a = group('a', 0, 1)
  for (const groups of [
    [],
    [{ ...a, takes: [] }],
    [{ ...a, selected: 1 }],
    [a, group('a', 1, 2)],
    [a, group('b', 0.9, 2)],
    [group('b', 2, 2)],
    [group('b', NaN, 1)],
    [group('b', 0, 3)],
  ]) {
    assert.throws(() => validateEdit({ title: 'bad', groups, gap: 0 }, 2), /无效/)
  }
})

test('never export a project that exceeds the supported take count', () => {
  const groups = Array.from({ length: 2000 }, (_, i) => group(String(i), i / 2, i / 2 + 0.4))
  assert.equal(split(groups, 0, 0.2, 'new'), groups)
  groups.push(group('overflow', 1000, 1001))
  assert.throws(() => pack({ title: 'test', groups, gap: 0 }, new Blob(['audio'])), /2000/)
  assert.throws(() => pack({ title: 'test', groups: [groups[0]], gap: 0 }, new Blob()), /原素材/)
})
