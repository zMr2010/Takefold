import { useEffect, useCallback, useRef, useState } from 'react'
import { schedule } from './audio.ts'
import type { Plan } from './edit.ts'
import { audioContext } from './media.ts'

type Track = { key: string; plan: Plan; seconds: number; playing: boolean }
export function usePlayer(buffer: AudioBuffer, fail: (message: string) => void) {
  const [track, set] = useState<Track>()
  const cleanup = useRef<() => void>(() => {})
  const version = useRef(0)
  function cancel() {
    version.current++
    cleanup.current()
    cleanup.current = () => {}
  }
  useEffect(() => () => cancel(), [])
  const stop = useCallback(() => {
    cancel()
    set(undefined)
  }, [])

  async function play(key: string, plan: Plan, offset?: number) {
    const same = track?.key === key
    cancel()
    const request = version.current
    if (same && track.playing && offset == null) return set({ ...track, playing: false })
    if (!plan.frames) return set(undefined)
    const start = offset ?? (same ? track.seconds : 0)
    try {
      const ctx = audioContext()
      if (ctx.state !== 'running') await ctx.resume()
      if (request !== version.current) return
      const player = schedule(ctx, buffer, plan, start)
      let frame = 0
      cleanup.current = () => {
        cancelAnimationFrame(frame)
        player.stop()
      }
      let last = -1
      function tick() {
        if (request !== version.current) return
        const seconds = player.position()
        if (seconds >= plan.frames / plan.rate) return stop()
        if (seconds - last >= 1 / 30) {
          set({ key, plan, seconds, playing: true })
          last = seconds
        }
        frame = requestAnimationFrame(tick)
      }
      tick()
    } catch {
      stop()
      fail('浏览器未能播放音频，请允许此页面播放声音后重试。')
    }
  }
  return { track, stop, play }
}
