import { detectSpeech, groupSpeech } from './detect.ts'
self.onmessage = ({ data }) => {
  const { samples, rate, pause, group } = data
  const segments = detectSpeech(samples, rate, pause)
  if (!segments.length)
    return self.postMessage({ error: '没有找到清晰的语音。请换一份有声音的录音，或使用整段导入。' })
  if (segments.length > 2000)
    return self.postMessage({ error: '超过 2000 段，请调高停顿阈值或分批导入。' })
  const groups = group
    ? groupSpeech(samples, rate, segments)
    : segments.map((s, i) => ({
        takes: [{ ...s, text: '', id: 'speech-' + i }],
        selected: 0,
        muted: false,
      }))
  self.postMessage({ groups })
}
