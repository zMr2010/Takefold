import type { Group, Take } from './types.ts'

export const MAX_TAKES = 2000
export const MAX_MEDIA = 512 * 1024 * 1024
const MAX_HEADER = 16 * 1024 * 1024
export type Edit = { title: string; groups: Group[]; gap: number }
export type Clip = { take: Take; group: number; from: number; frames: number; at: number }
export type Plan = { clips: Clip[]; frames: number; rate: number }

export const duration = (t: Take) => t.end - t.start
export const picked = (g: Group) => g.takes[g.selected]
export const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x))

export function clock(t: number, digits = 1) {
  const scale = 10 ** digits
  const units = Math.round(Math.max(t, 0) * scale)
  const mins = String(Math.floor(units / (60 * scale))).padStart(2, '0')
  const sec = ((units % (60 * scale)) / scale).toFixed(digits)
  return mins + ':' + sec.padStart(digits ? 3 + digits : 2, '0')
}

// Source and destination boundaries are integers so playback, WAV and subtitles agree.
export function plan(groups: Group[], gap: number, rate: number, first = 0, last = groups.length): Plan {
  const clips: Clip[] = []
  let frames = 0
  for (let i = Math.max(first, 0); i < Math.min(last, groups.length); i++) {
    if (groups[i].muted || !groups[i].takes.length) continue
    const take = picked(groups[i])
    const from = Math.round(take.start * rate)
    const count = Math.round(take.end * rate) - from
    if (count < 1) continue
    if (clips.length) frames += Math.round((gap * rate) / 1000)
    clips.push({ take, group: i, from, frames: count, at: frames })
    frames += count
  }
  return { clips, frames, rate }
}

export function retime({ clips, rate }: Plan): Take[] {
  return clips.map(({ take, at, frames }) => ({ ...take, start: at / rate, end: (at + frames) / rate }))
}

export function combine(groups: Group[], i: number): Group[] {
  if (i < 0 || i + 1 >= groups.length) return groups
  const a = groups[i],
    b = groups[i + 1]
  const joined = { takes: [...a.takes, ...b.takes], selected: a.takes.length + b.selected, muted: false }
  return [...groups.slice(0, i), joined, ...groups.slice(i + 2)]
}
export function separate(groups: Group[], i: number): Group[] {
  const g = groups[i]
  if (g.takes.length === 1) return groups
  return [
    ...groups.slice(0, i),
    ...g.takes.map((t) => ({ takes: [t], selected: 0, muted: g.muted })),
    ...groups.slice(i + 1),
  ]
}

export function split(groups: Group[], i: number, time: number, id: string): Group[] {
  const g = groups[i],
    t = picked(g)
  if (groups.reduce((sum, x) => sum + x.takes.length, 0) >= MAX_TAKES) return groups
  if (g.takes.length !== 1 || time - t.start < 0.05 || t.end - time < 0.05) return groups
  return [
    ...groups.slice(0, i),
    { ...g, takes: [{ ...t, end: time }] },
    { ...g, takes: [{ ...t, id, start: time, text: '' }] },
    ...groups.slice(i + 1),
  ]
}
export function replaceTake(g: Group, index: number, patch: Partial<Take>) {
  return { ...g, takes: g.takes.map((t, n) => (n === index ? { ...t, ...patch } : t)) }
}

// The binary project stores a small edit header followed by the original media bytes.
// Keep the media out of both the undo stack and JSON.
export function pack(edit: Edit, media: Blob) {
  validateEdit(edit)
  if (!media.size || media.size > MAX_MEDIA) throw new Error('原素材为空或超过 512 MB。')
  const bytes = new TextEncoder().encode(JSON.stringify(edit))
  if (bytes.length > MAX_HEADER) throw new Error('编辑记录超过 16 MB，请缩短字幕后再保存。')
  const prefix = new DataView(new ArrayBuffer(8))
  prefix.setUint32(0, 0x54464c31) // TFL1
  prefix.setUint32(4, bytes.length)
  return new Blob([prefix, bytes, media], { type: 'application/octet-stream' })
}
export async function unpack(file: Blob): Promise<{ edit: Edit; media: Blob }> {
  const head = new DataView(await file.slice(0, 8).arrayBuffer())
  const bad = new Error('工程文件损坏或版本不兼容，请选择 Takefold 导出的 .takefold 文件。')
  if (head.byteLength !== 8 || head.getUint32(0) !== 0x54464c31) throw bad
  const end = 8 + head.getUint32(4)
  if (end >= file.size || end > MAX_HEADER + 8 || file.size - end > MAX_MEDIA) throw bad
  let edit: Edit
  try {
    edit = JSON.parse(await file.slice(8, end).text())
  } catch {
    throw bad
  }
  validateEdit(edit)
  return { edit, media: file.slice(end) }
}

export function validateEdit(edit: Edit, limit = Infinity) {
  const bad = new Error('工程中的片段或时间无效，请核对原文件。')
  if (
    !edit ||
    typeof edit.title !== 'string' ||
    !Array.isArray(edit.groups) ||
    !edit.groups.length ||
    !Number.isInteger(edit.gap) ||
    edit.gap < 0 ||
    edit.gap > 2000
  )
    throw bad
  const seen = new Set<string>()
  let prev = 0
  for (const g of edit.groups) {
    if (
      !g ||
      !Array.isArray(g.takes) ||
      typeof g.muted !== 'boolean' ||
      !Number.isInteger(g.selected) ||
      !g.takes[g.selected]
    )
      throw bad
    for (const t of g.takes) {
      if (
        !t ||
        !Number.isFinite(t.start) ||
        !Number.isFinite(t.end) ||
        typeof t.id !== 'string' ||
        typeof t.text !== 'string' ||
        seen.has(t.id) ||
        t.start < prev - 1e-6 ||
        t.start < 0 ||
        t.end <= t.start ||
        t.end > limit + 1e-6
      )
        throw bad
      seen.add(t.id)
      prev = t.end
    }
  }
  if (seen.size > MAX_TAKES) throw new Error('片段超过 2000 条，请分批剪辑或提高停顿阈值。')
}
