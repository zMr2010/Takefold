import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { Check, Pause, Play, Scissors } from 'lucide-react'
import { clamp, clock, duration, type Plan } from './edit.ts'
import { wave } from './audio.ts'
import { Modal } from './Modals.tsx'
import { useText } from './i18n.ts'
import type { Take } from './types.ts'

function useWidth() {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(400)
  useEffect(() => {
    const observer = new ResizeObserver(([e]) => setWidth(Math.max(1, Math.round(e.contentRect.width))))
    observer.observe(ref.current!)
    return () => observer.disconnect()
  }, [])
  return [ref, width] as const
}

export const Peaks = memo(function Peaks({
  buffer,
  from,
  frames,
}: {
  buffer: AudioBuffer
  from: number
  frames: number
}) {
  const [ref, width] = useWidth()
  const path = useMemo(() => {
    const peaks = wave(buffer.getChannelData(0), from, frames, Math.max(1, Math.round(width / 3.4)))
    let max = 0.04
    for (const p of peaks) max = Math.max(p, max)
    return peaks.reduce((d, n, i) => {
      const h = Math.max(1, Math.round(28 * (n / max) ** 0.72))
      return d + 'M' + (i * 3.4 + 1.5).toFixed(1) + ' ' + (30 - h) + 'v' + h * 2
    }, '')
  }, [buffer, from, frames, width])
  return (
    <div ref={ref} className="peaks">
      <svg
        width="100%"
        height="100%"
        viewBox={`0 0 ${width} 60`}
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <path d={path} stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" />
      </svg>
    </div>
  )
})

export function Wave({
  buffer,
  take,
  pos,
  seek,
}: {
  buffer: AudioBuffer
  take: Take
  pos: number
  seek: (fraction: number) => void
}) {
  const tr = useText()
  return (
    <button
      className="wave"
      aria-label={tr('点击波形定位试听', 'Click the waveform to preview from that point')}
      title={tr('从此处试听', 'Play from here')}
      onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect()
        seek(e.detail ? clamp((e.clientX - r.left) / r.width, 0, 0.999) : 0)
      }}
    >
      <Peaks
        buffer={buffer}
        from={Math.round(take.start * buffer.sampleRate)}
        frames={Math.round(duration(take) * buffer.sampleRate)}
      />
      {pos >= 0 && <span className="played" style={{ width: `${pos * 100}%` }} />}
    </button>
  )
}

export const Montage = memo(function Montage({
  buffer,
  plan,
  focus,
}: {
  buffer: AudioBuffer
  plan: Plan
  focus: number
}) {
  const [ref, width] = useWidth()
  const lines = useMemo(() => {
    const path = ['', '']
    const samples = buffer.getChannelData(0)
    for (const clip of plan.clips) {
      const left = (width * clip.at) / plan.frames
      const count = Math.max(1, Math.floor((width * clip.frames) / plan.frames / 3))
      const peaks = wave(samples, clip.from, clip.frames, count)
      const idx = Number(clip.group === focus)
      for (let i = 0; i < count; i++) {
        const h = Math.round(Math.max(1, Math.min(21, 28 * Math.pow(peaks[i], 0.67))))
        path[idx] += 'M' + (left + i * 3 + 1).toFixed(1) + ' ' + (22 - h) + 'v' + h * 2
      }
    }
    return path
  }, [buffer, plan, width, focus])
  return (
    <div ref={ref} className="montage">
      <svg
        width="100%"
        height="100%"
        viewBox={`0 0 ${width} 44`}
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <path d={lines[0]} stroke="currentColor" strokeWidth="2" />
        <path d={lines[1]} stroke="var(--lime)" strokeWidth="2" />
      </svg>
    </div>
  )
})

export function FineTune({
  take,
  index,
  buffer,
  low,
  high,
  canSplit,
  apply,
  divide,
  close,
  listen,
  pos,
  playing,
}: {
  take: Take
  index: number
  buffer: AudioBuffer
  low: number
  high: number
  canSplit: boolean
  apply: (t: Take) => void
  divide: (n: number, text: string) => void
  close: () => void
  listen: (t?: Take) => void
  pos: number
  playing: boolean
}) {
  const tr = useText()
  const [t, set] = useState(take)
  const [cursor, move] = useState((take.start + take.end) / 2)
  const minLen = Math.min(0.05, duration(take))
  const bounds = { start: Math.max(low, take.start - 2), end: Math.min(high, take.end + 2) }
  const at = (time: number) => ((time - bounds.start) / (bounds.end - bounds.start)) * 100 + '%'
  const changed = t.start !== take.start || t.end !== take.end
  const canCut = canSplit && !changed && duration(t) > 0.101
  function adjust(side: 'start' | 'end', value: number) {
    listen()
    set({
      ...t,
      [side]:
        side === 'start'
          ? clamp(value, bounds.start, t.end - minLen)
          : clamp(value, t.start + minLen, bounds.end),
    })
  }
  return (
    <Modal title={tr(`微调第 ${index + 1} 遍`, `Trim take ${index + 1}`)} close={close}>
      <div className="trimWave">
        <Peaks
          buffer={buffer}
          from={Math.round(bounds.start * buffer.sampleRate)}
          frames={Math.round(duration({ ...t, ...bounds }) * buffer.sampleRate)}
        />
        <div className="shade" style={{ width: at(t.start), left: 0 }} />
        <div className="shade" style={{ left: at(t.end), right: 0 }} />
        {(pos >= 0 || canCut) && <i style={{ left: at(pos >= 0 ? pos + t.start : cursor) }} />}
        {canCut && (
          <input
            aria-label={tr('切分点', 'Split point')}
            type="range"
            step=".001"
            min={bounds.start}
            max={bounds.end}
            value={cursor}
            onChange={(e) => {
              listen()
              move(clamp(+e.target.value, t.start + 0.051, t.end - 0.051))
            }}
          />
        )}
      </div>
      {(['start', 'end'] as const).map((key, i) => (
        <div className="row trim" key={key}>
          <label htmlFor={key}>{i ? tr('结束', 'End') : tr('开始', 'Start')}</label>
          <input
            id={key}
            type="range"
            step=".001"
            value={t[key]}
            min={bounds.start}
            max={bounds.end}
            onChange={(e) => adjust(key, +e.target.value)}
          />
          <button
            className="icon"
            aria-label={key + ' -10ms'}
            onClick={() => adjust(key, t[key] - 0.01)}
          >
            −
          </button>
          <time>{clock(t[key], 3)}</time>
          <button
            className="icon"
            aria-label={key + ' +10ms'}
            onClick={() => adjust(key, t[key] + 0.01)}
          >
            +
          </button>
        </div>
      ))}
      {canCut && (
        <div className="row spread split">
          <small>{tr('点击波形定位切分点', 'Click the waveform to set the split point')}</small>
          <button className="btn" onClick={() => divide(cursor, t.text.trim())}>
            <Scissors />
            {tr(`在 ${clock(cursor, 2)} 切分`, `Split at ${clock(cursor, 2)}`)}
          </button>
        </div>
      )}
      <label className="textLabel" htmlFor="changeText">
        {tr('这一遍的字幕', 'Caption for this take')}
      </label>
      <textarea
        id="changeText"
        rows={2}
        value={t.text}
        maxLength={4096}
        onChange={(e) => set({ ...t, text: e.target.value })}
        placeholder={tr('输入这段录音的文字', 'Enter the words spoken in this take')}
      />
      <div className="row spread">
        <button className="btn" onClick={() => listen(t)}>
          {playing ? <Pause /> : <Play />}
          {playing ? tr('暂停', 'Pause') : tr('试听', 'Preview')} · {duration(t).toFixed(2)}s
        </button>
        <button className="btn lime" onClick={() => apply({ ...t, text: t.text.trim() })}>
          <Check />
          {tr('保存修改', 'Save changes')}
        </button>
      </div>
    </Modal>
  )
}
