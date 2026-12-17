import { createContext, useContext } from 'react'

export type Translate = (chinese: string, english: string) => string
export const chinese: Translate = (zh) => zh
export const english: Translate = (_, en) => en
export const Language = createContext<Translate>(chinese)
export function useText() {
  return useContext(Language)
}

// Only translate our own diagnostics. Imported user content stays untouched.
const messages: [RegExp, string][] = [
  [/正在读取/, 'Decoding audio…'],
  [/正在查找/, 'Finding pauses and similar takes…'],
  [/正在按/, 'Splitting at pauses…'],
  [/未能播放/, 'Allow audio playback in your browser and try again.'],
  [/成片长度/, 'Check the duration of your cut and retry.'],
  [/分析停顿/, 'Pause detection failed. Try importing as one clip.'],
  [/512 MB/, 'Please choose a non-empty file up to 512 MB.'],
  [/4 MB/, 'Choose a caption file up to 4 MB.'],
  [/读不到音轨/, 'Cannot decode this audio. Try a WAV, MP3 or M4A file supported by your browser.'],
  [/30 分钟/, 'Use a mono or stereo recording of 30 minutes or less.'],
  [/2000/, 'Over 2,000 takes. Increase the pause threshold or work in smaller batches.'],
  [/16 MB/, 'Edit data exceeds 16 MB. Shorten your captions before saving.'],
  [/工程/, 'Invalid or incompatible project. Check the original .takefold file.'],
  [/清晰的语音/, 'No speech detected. Try importing as one clip.'],
  [/时间码格式/, 'Use timestamps like 00:00:00,000 or 00:00.000.'],
  [/有时长/, 'Load a valid audio file first.'],
  [/UTF-8/, 'Save your captions as UTF-8 and retry.'],
  [/文件头/, 'Insert a blank line after the WEBVTT header.'],
  [/时间轴偏移/, 'Remove time offsets and align the caption file to this recording.'],
  [/缺少有效/, 'Missing timestamps. Check the SRT or VTT format.'],
  [/多条时间轴/, 'Separate cues with a blank line.'],
  [/没有文字/, 'Add text or remove the empty subtitle.'],
  [/结束时间/, 'End time must be after start time.'],
  [/超出音频/, 'Cue exceeds the recording. Check that the files match.'],
  [/时间顺序/, 'Sort cues by start time.'],
  [/重叠/, 'Check for overlapping or invalid cue times.'],
  [/未找到字幕/, 'No cues found. Choose a timed SRT or WebVTT file.'],
]
export function explain(t: Translate, message: string) {
  if (!message) return ''
  const match = messages.find(([pattern]) => pattern.test(message))
  const cue = message.match(/^第 (\d+) 条字幕/)
  return match ? t(message, (cue ? 'Cue ' + cue[1] + '. ' : '') + match[1]) : message
}
