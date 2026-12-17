import { groupCaptions, parseCaptions } from './captions.ts'
import { MAX_MEDIA, unpack, validateEdit, type Edit } from './edit.ts'
import type { Group } from './types.ts'
declare const WORKER_SOURCE: string, DEMO_MP3: string, DEMO_SRT: string

export type Session = { media: Blob; buffer: AudioBuffer; edit: Edit; demo: boolean }
export type ImportOptions = { pause: number; group: boolean; whole: boolean }

let ctx: AudioContext | undefined
export function audioContext() {
  return (ctx ??= new AudioContext({ sampleRate: 48000 }))
}

async function segment(buffer: AudioBuffer, opt: ImportOptions, signal: AbortSignal): Promise<Group[]> {
  // Speech features don't need a full-rate copy of a stereo input.
  const rate = 12000
  const down = new OfflineAudioContext(1, Math.ceil(rate * buffer.duration), rate)
  const source = down.createBufferSource()
  source.buffer = buffer
  source.connect(down.destination)
  source.start()
  const samples = (await down.startRendering()).getChannelData(0)
  signal.throwIfAborted()
  const url = URL.createObjectURL(new Blob([WORKER_SOURCE], { type: 'text/javascript' }))
  const worker = new Worker(url)
  try {
    const result = await new Promise<Group[]>((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true })
      worker.onerror = () => reject(new Error('未能在浏览器中分析停顿，请改用整段导入。'))
      worker.onmessage = ({ data }) =>
        data.error ? reject(new Error(data.error)) : resolve(data.groups)
      worker.postMessage({ ...opt, samples, rate }, [samples.buffer])
    })
    const last = result.at(-1)!.takes.at(-1)!
    last.end = Math.min(last.end, buffer.duration)
    return result
  } finally {
    worker.terminate()
    URL.revokeObjectURL(url)
  }
}

export async function loadMedia(
  file: File,
  sub: File | undefined,
  opt: ImportOptions,
  signal: AbortSignal,
  progress: (s: string) => void,
): Promise<Session> {
  if (!/\.takefold$/i.test(file.name) && file.size > MAX_MEDIA)
    throw new Error('文件超过 512 MB，请先分段或提取音频。')
  if (sub && sub.size > 4 * 1024 * 1024) throw new Error('字幕超过 4 MB，请分批导入。')
  progress('正在读取音轨…')
  const packed = /\.takefold$/i.test(file.name) ? await unpack(file) : undefined
  const media = packed?.media ?? file
  const buffer = await audioContext()
    .decodeAudioData(await media.arrayBuffer())
    .catch(() => {
      throw new Error('读不到音轨，请选择浏览器可解码的 WAV、MP3 或 M4A 文件。')
    })
  signal.throwIfAborted()
  if (buffer.duration > 1800 || buffer.numberOfChannels > 2)
    throw new Error('请先截为 30 分钟以内的单声道或立体声录音。')
  let edit: Edit
  if (packed) edit = packed.edit
  else {
    let groups: Group[]
    if (sub) {
      const takes = parseCaptions(await sub.text(), buffer.duration)
      groups = opt.group
        ? groupCaptions(takes)
        : takes.map((t) => ({ takes: [t], selected: 0, muted: false }))
    } else if (opt.whole) {
      groups = [
        {
          takes: [{ id: 'whole', text: '', start: 0, end: buffer.duration }],
          selected: 0,
          muted: false,
        },
      ]
    } else {
      progress(opt.group ? '正在查找停顿和相似录音…' : '正在按停顿分句…')
      groups = await segment(buffer, opt, signal)
    }
    edit = { title: file.name.replace(/\.[^.]+$/, '') || '新录音', groups, gap: 180 }
  }
  signal.throwIfAborted()
  validateEdit(edit, buffer.duration)
  return { media, buffer, edit, demo: false }
}

export async function loadDemo(signal: AbortSignal) {
  const media = new File([Uint8Array.from(atob(DEMO_MP3), (c) => c.charCodeAt(0))], '城市醒来之前.mp3')
  const sub = new File([DEMO_SRT], 'demo.srt')
  const data = await loadMedia(media, sub, { pause: 400, group: true, whole: false }, signal, () => {})
  return { ...data, demo: true }
}

export function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name.replace(/[/\\:*?"<>|\x00-\x1f]/g, '_')
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60000)
}
