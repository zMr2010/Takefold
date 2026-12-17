import assert from 'node:assert/strict'
import test from 'node:test'
import { groupCaptions, parseCaptions, toSrt } from '../src/captions.ts'
import type { Take } from '../src/types.ts'

function lines(...texts: string[]): Take[] {
  return texts.map((text, n) => ({ id: String(n), text, start: n * 2, end: n * 2 + 1 }))
}

test('SRT accepts BOM, CRLF, whitespace separators, multiline text and unnumbered cues', () => {
  const input =
    '\ufeff1\r\n00:00:00,125 --> 00:00:01,200\r\n<b>你好</b> &amp; Hello\r\n第二行\r\n \t\r\n00:00:02,000 --> 00:00:04,500\r\n再见\r\n'
  assert.deepEqual(parseCaptions(input, 4.5), [
    { id: 'cue-1', start: 0.125, end: 1.2, text: '你好 & Hello\n第二行' },
    { id: 'cue-2', start: 2, end: 4.5, text: '再见' },
  ])
})

test('WebVTT skips metadata, keeps real cues with repeated IDs and removes formatting', () => {
  const input = `WEBVTT Example

NOTE not a spoken line

STYLE
::cue { color: red; }

REGION
id:one
width:40%

greeting
00:01.600 --> 00:03.000 align:start line:10% region:one
<v Alex><c.green>Ready</c> <00:02.300>to go&#63;</v>

greeting
01:00:00.000 --> 01:00:01.123
<i>你好</i><br/>1 &lt; 2 &#x26; 3 &gt; 2`
  assert.deepEqual(parseCaptions(input, 3602), [
    { id: 'cue-1', start: 1.6, end: 3, text: 'Ready to go?' },
    { id: 'cue-2', start: 3600, end: 3601.123, text: '你好\n1 < 2 & 3 > 2' },
  ])
})

test('only small overlaps and small audio overhangs are corrected', () => {
  const input = '00:00.000 --> 00:01.005\n甲\n\n00:00.990 --> 00:02.020\n乙'
  const takes = parseCaptions(input, 2)
  assert.equal(takes[1].start, takes[0].end)
  assert.equal(takes[1].end, 2)
  assert.throws(() => parseCaptions(input, 1.999), /第 2 条字幕.*超出/)
  assert.throws(() => parseCaptions(input.replace('00:00.990', '00:00.980'), 2.1), /第 2 条字幕.*重叠/)
  assert.throws(() => parseCaptions(input.replace('00:02.020', '00:01.000'), 2), /重叠/)
})

test('malformed captions fail as a whole instead of disappearing from the cut', () => {
  const ok = '1\n00:01.000 --> 00:02.000\ntext'
  assert.throws(() => parseCaptions('', 1), /未找到字幕/)
  assert.throws(() => parseCaptions('WEBVTT\n\nNOTE nothing else', 1), /未找到字幕/)
  assert.throws(() => parseCaptions('WEBVTT\n' + ok, 3), /文件头/)
  assert.throws(
    () => parseCaptions('WEBVTT\nX-TIMESTAMP-MAP=LOCAL:00:00:00.000,MPEGTS:90000\n\n' + ok, 3),
    /偏移/,
  )
  assert.throws(() => parseCaptions(ok, NaN), /音频/)
  assert.throws(() => parseCaptions(ok + '\n\n2\nbad data', 5), /第 2 条字幕.*时间轴/)
  assert.throws(() => parseCaptions(ok + '\n2\n00:02.000 --> 00:03.000\nmore', 4), /空行/)
  assert.throws(() => parseCaptions(ok + '\n\n00:00.000 --> 00:00.500\nearlier', 5), /顺序/)
  assert.throws(() => parseCaptions(ok.replace('00:02', '00:01'), 5), /晚于/)
  assert.throws(() => parseCaptions(ok.replace('00:02', '00:61'), 80), /时间码/)
  assert.throws(() => parseCaptions(ok.replace('text', '<b> </b>'), 5), /没有文字/)
  assert.throws(() => parseCaptions(ok + '\ufffd', 5), /UTF-8/)
})

test('recognises adjacent retakes and keeps originals for review and ungrouping', () => {
  const input = lines(
    '嗯，大家好！今天开始录音。',
    '大家好今天开始录音',
    '那个，大家好，今天就开始录音。',
    'Um, good morning, everyone!',
    'GOOD morning everyone.',
    '再见。',
  )
  const original = structuredClone(input)
  const groups = groupCaptions(input)
  assert.deepEqual(
    groups.map((g) => [g.takes.length, g.selected, g.muted]),
    [
      [3, 2, false],
      [2, 1, false],
      [1, 0, false],
    ],
  )
  assert.deepEqual(
    groups.flatMap((g) => g.takes),
    original,
  )
  assert.deepEqual(input, original)
  assert.deepEqual(groupCaptions([]), [])
})

test('numbers, negation and changed words outweigh a long common prefix', () => {
  const input = lines(
    '这次优惠价格只要 1.5 元',
    '这次优惠价格只要 15 元',
    '嗯，-10 度也适合出门吗？',
    '10 度也适合出门吗？',
    '请在周三回到这个地方。',
    '请在周四回到这个地方。',
    '请到这里集合然后上车。',
    '请不到这里集合然后上车。',
    '今天来学习如何导入文件。',
    '今天来学习如何导出文件。',
    'You should try this at home.',
    'You should not try this at home.',
    'Let us meet here in two weeks.',
    'Let us meet here in three weeks.',
  )
  assert.equal(groupCaptions(input).length, input.length)
})

test('does not join distant repeats, unrelated short phrases or progressively drifting takes', () => {
  const input = lines('Hello', 'Hello', 'Hello there.', 'Hello')
  input[0].start = 0
  input[0].end = 0.5
  for (const take of input.slice(1)) {
    take.start += 8
    take.end += 8
  }
  assert.equal(groupCaptions(input).length, 4)
  const chain = lines('一起出发', '一起出发吧', '一起出发吧啊')
  assert.deepEqual(
    groupCaptions(chain).map((g) => g.takes.length),
    [2, 1],
  )
})

test('SRT export uses the new timeline, carries rounded milliseconds and preserves literal text', () => {
  const input = [
    { id: 'old-3', start: 0.125, end: 59.9996, text: 'A & B\n<example>' },
    { id: 'old-9', start: 60, end: 3600.002, text: '最后一句' },
  ]
  const output = toSrt(input)
  assert.equal(
    output,
    '1\n00:00:00,125 --> 00:01:00,000\nA &amp; B\n&lt;example&gt;\n\n2\n00:01:00,000 --> 01:00:00,002\n最后一句\n',
  )
  assert.deepEqual(
    parseCaptions(output, 3601).map((t) => t.text),
    input.map((t) => t.text),
  )
  assert.throws(() => toSrt([{ ...input[0], end: 0.1251 }]), /过短/)
  assert.throws(() => toSrt([input[1], input[0]]), /重叠/)
  assert.throws(() => toSrt(lines('  ')), /没有文字/)
})
