import type { Group, Take } from './types.ts'

const rounding = 0.02 + 1e-9 // seconds, with a small floating-point margin

function seconds(stamp: string, index: number): number {
  const match = /^(?:(\d+):)?([0-5]\d):([0-5]\d)[,.](\d{1,3})$/.exec(stamp)
  if (!match)
    throw new Error('第 ' + index + ' 条字幕的时间码格式有误，请使用 00:00:00,000 或 00:00.000。')
  const whole = Number(match[1] || 0) * 3600 + Number(match[2]) * 60 + Number(match[3])
  return (whole * 1000 + Number(match[4].padEnd(3, '0'))) / 1000
}

const entities: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  nbsp: ' ',
  quot: '"',
  apos: "'",
  lrm: '\u200e',
  rlm: '\u200f',
}

// Parse as text only. Never create DOM nodes from an imported cue.
function plainText(input: string): string {
  return input
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?[a-z][^<>\n]*>|<[\d:.]+>|\{\\[^}\n]*\}/gi, '')
    .replace(/&(amp|lt|gt|nbsp|quot|apos|lrm|rlm|#\d+|#x[\da-f]+);/gi, (raw, name: string) => {
      if (!name.startsWith('#')) return entities[name.toLowerCase()] ?? raw
      const n = Number(name.slice(1).replace(/^x/i, '0x'))
      return n >= 32 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : raw
    })
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n')
}

/** Read a single sequential, non-overlapping narration track. Times are seconds. */
export function parseCaptions(input: string, duration: number): Take[] {
  if (!Number.isFinite(duration) || duration <= 0) throw new Error('请先载入有时长的音频。')
  const body = input.replace(/\r\n?/g, '\n').trim()
  if (body.includes('\u0000') || body.includes('\ufffd'))
    throw new Error('字幕含有无法读取的字符，请另存为 UTF-8 后再导入。')
  const blocks = body ? body.split(/\n(?:[ \t]*\n)+/) : []
  const vtt = /^WEBVTT(?:\s|$)/.test(body)
  if (vtt) {
    const header = blocks.shift()!
    if (header.includes('-->')) throw new Error('请在 WEBVTT 文件头和第一条字幕之间加入空行。')
    if (/^X-TIMESTAMP-MAP\s*=/im.test(header))
      throw new Error('字幕含有时间轴偏移，请先转换为与音频对齐的独立字幕。')
  }

  const takes: Take[] = []
  for (const block of blocks) {
    const lines = block.trim().split('\n')
    if (vtt && /^(?:NOTE(?:[ \t]|$)|STYLE$|REGION$)/.test(lines[0]) && !block.includes('-->')) continue
    const index = takes.length + 1
    const error = (reason: string) => new Error('第 ' + index + ' 条字幕' + reason)
    if (!lines[0].includes('-->') && (vtt || /^\d+\s*$/.test(lines[0]))) lines.shift()
    const timing = /^(\S+)\s*-->\s*(\S+)(?:\s+[\w-]+:\S+)*$/.exec(lines.shift()?.trim() ?? '')
    if (!timing) throw error('缺少有效时间轴，请检查 SRT 或 WebVTT 格式。')
    if (lines.some((line) => line.includes('-->'))) throw error('包含多条时间轴，请用空行分隔每条字幕。')
    const text = plainText(lines.join('\n'))
    if (!text) throw error('没有文字，请补上内容或删除该字幕块。')

    let start = seconds(timing[1], index)
    let end = seconds(timing[2], index)
    if (end <= start) throw error('结束时间必须晚于开始时间。')
    if (start >= duration || end > duration + rounding)
      throw error('超出音频时长，请确认音频与字幕匹配。')
    end = Math.min(end, duration)
    const previous = takes.at(-1)
    if (previous) {
      if (start < previous.start) throw error('时间顺序有误，请按开始时间排列。')
      if (start + rounding < previous.end || end <= previous.end)
        throw error('与上一条重叠，请先合并或调整时间轴。')
      start = Math.max(start, previous.end)
    }
    takes.push({ id: 'cue-' + index, start, end, text })
  }
  if (takes.length === 0) throw new Error('未找到字幕，请导入有时间码和文字的 SRT 或 WebVTT 文件。')
  return takes
}

// Normalize for comparison only. Keep the original text for audition and export.
const openingFillers =
  /^(?:(?:嗯+|呃+|额+|[啊哦]+|(?:那个|这个|好的?|就是说|再来一遍|重来)(?=[\s,。.!、])|(?:uh+|um+|erm+|ah+|well|okay|ok)\b)[\s,。.!、…]*)+/
// Keep punctuation in numbers, so "15" and "1.5" remain distinct. An added
// number or negation changes meaning even if the rest of the words match.
const protectedTerms =
  /[+-]?\d+(?:[.,:]\d+)*%?|[零〇一二三四五六七八九十百千万亿两不没无别未禁勿否]|(?:\b(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|hundred|thousand|million|billion|percent|no|not|never|cannot)|n't)\b/g

function signature(text: string) {
  const normalized = text.normalize('NFKC').trim().toLowerCase().replace(/’/g, "'")
  const line = normalized.replace(openingFillers, '') || normalized
  const fixed = line.match(protectedTerms)
  const words = line.match(/[\p{Script=Latin}\p{M}]+(?:'[a-z]+)?|\p{N}+|\p{L}/gu) ?? []
  return { fixed: fixed?.join('|'), words }
}

type Signature = ReturnType<typeof signature>

// Allow a short insertion (hesitation, repeated words, fuller ending).
// Replacing a word can change meaning, even when most of the line is identical.
function similar(a: Signature, b: Signature): boolean {
  if (a.fixed !== b.fixed) return false
  const [short, long] = a.words.length <= b.words.length ? [a.words, b.words] : [b.words, a.words]
  if (!short.length || short.length < long.length * 0.8) return false
  let i = 0
  for (const word of long) {
    if (word === short[i]) i++
  }
  return i === short.length
}

export function groupCaptions(takes: Take[]): Group[] {
  const groups: Group[] = []
  let first: Signature | undefined
  let last: Signature | undefined
  for (const take of takes) {
    const group = groups.at(-1)
    const current = signature(take.text)
    const gap = group ? take.start - group.takes.at(-1)!.end : Infinity
    // Check the group's first take too, so small changes cannot accumulate.
    if (
      group &&
      gap >= 0 &&
      gap <= 8 &&
      first &&
      last &&
      similar(first, current) &&
      similar(last, current)
    ) {
      group.takes.push(take)
      group.selected = group.takes.length - 1
    } else {
      groups.push({ takes: [take], selected: 0, muted: false })
      first = current
    }
    last = current
  }
  return groups
}

function timestamp(ms: number): string {
  const two = (n: number) => String(Math.floor(n)).padStart(2, '0')
  return (
    two(ms / 3600000) +
    ':' +
    two((ms / 60000) % 60) +
    ':' +
    two((ms / 1000) % 60) +
    ',' +
    String(ms % 1000).padStart(3, '0')
  )
}

/** The caller has already placed the chosen takes on the new timeline. */
export function toSrt(takes: Take[]): string {
  let previous = 0
  return takes
    .map((take, i) => {
      const start = Math.round(take.start * 1000)
      const end = Math.round(take.end * 1000)
      if (
        !Number.isSafeInteger(start) ||
        !Number.isSafeInteger(end) ||
        start < previous ||
        end <= start
      ) {
        throw new Error('第 ' + (i + 1) + ' 条字幕时间无效、过短或有重叠，请调整后再导出。')
      }
      previous = end
      const text = take.text
        .trim()
        .replace(/\r\n?/g, '\n')
        .replace(/\n(?:[ \t]*\n)+/g, '\n')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
      if (!text) throw new Error('第 ' + (i + 1) + ' 条字幕没有文字，请补上内容再导出。')
      return [String(i + 1), timestamp(start) + ' --> ' + timestamp(end), text, ''].join('\n')
    })
    .join('\n')
}
