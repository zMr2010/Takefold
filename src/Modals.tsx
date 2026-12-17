import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  ArrowRight,
  AudioLines,
  Captions,
  Check,
  Download,
  FileAudio2,
  FileVideo2,
  FolderOpen,
  LoaderCircle,
  X,
} from 'lucide-react'
import { download, loadMedia, type Session } from './media.ts'
import { clock, pack, retime, type Edit, type Plan } from './edit.ts'
import { toSrt } from './captions.ts'
import { wav } from './audio.ts'
import { explain, useText } from './i18n.ts'

export function Modal({
  title,
  children,
  close,
}: {
  title: string
  children: ReactNode
  close: () => void
}) {
  const t = useText()
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current!
    d.showModal()
    return () => d.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="sheet">
        <div className="row spread">
          <h2>{title}</h2>
          <button className="icon" aria-label={t('关闭', 'Close')} onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}

export function Importer({
  onLoad,
  close,
  dirty,
  initial = [],
}: {
  onLoad: (s: Session) => void
  close: () => void
  dirty: boolean
  initial?: File[]
}) {
  const t = useText()
  const [file, setFile] = useState<File>()
  const [sub, setSub] = useState<File>()
  const [pause, setPause] = useState(420)
  const [group, setGroup] = useState(false)
  const [whole, setWhole] = useState(false)
  const [error, setError] = useState('')
  const [progress, setProgress] = useState('')
  const [drag, setDrag] = useState(false)
  const controller = useRef<AbortController | null>(null)
  const input = useRef<HTMLInputElement>(null)
  function add(files: File[]) {
    if (!files.length || progress) return
    const subs = files.filter((f) => /\.(srt|vtt)$/i.test(f.name))
    const media = files.filter((f) => !subs.includes(f))
    if (media.length > 1 || subs.length > 1)
      return setError(
        t(
          '一次请选择一份录音和至多一份 SRT 或 VTT 字幕。',
          'Choose one recording and up to one SRT or VTT file.',
        ),
      )
    if (media.length) {
      setFile(media[0])
      if (file || /\.takefold$/i.test(media[0].name)) {
        setSub(undefined)
        setGroup(false)
      }
    }
    if (subs.length && /\.takefold$/i.test((media[0] ?? file)?.name ?? ''))
      return setError(
        t(
          '工程自带字幕，请勿同时添加字幕文件。',
          'Projects include their captions. Open one project by itself.',
        ),
      )
    if (subs.length) {
      setSub(subs[0])
      setGroup(true)
      setWhole(false)
    }
    setError('')
  }
  useEffect(() => {
    add(initial)
    return () => controller.current?.abort()
  }, [])
  const project = /\.takefold$/i.test(file?.name || '')
  async function open() {
    if (!file || progress) return
    const ctrl = new AbortController()
    controller.current = ctrl
    setError('')
    try {
      const s = await loadMedia(file, sub, { pause, whole, group }, ctrl.signal, (msg) =>
        setProgress(explain(t, msg)),
      )
      if (!ctrl.signal.aborted) onLoad(s)
    } catch (e) {
      if (!ctrl.signal.aborted) {
        setError(explain(t, (e as Error).message))
        setProgress('')
      }
    }
  }
  return (
    <Modal title={t('导入素材', 'Import media')} close={close}>
      <input
        hidden
        ref={input}
        type="file"
        multiple
        accept="audio/*,video/mp4,video/webm,video/quicktime,.srt,.vtt,.takefold"
        onChange={(e) => {
          add(Array.from(e.target.files || []))
          e.target.value = ''
        }}
      />
      <button
        className={'drop ' + (drag ? 'drag' : '')}
        disabled={!!progress}
        onClick={() => input.current?.click()}
        onDragOver={(e) => {
          e.preventDefault()
          setDrag(true)
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault()
          e.stopPropagation()
          setDrag(false)
          add(Array.from(e.dataTransfer.files))
        }}
      >
        <FolderOpen size={28} />
        <b>{t('拖到这里，或点击选择文件', 'Drop files here or click to browse')}</b>
        <span>
          {t('音频、带声音的视频或 .takefold 工程', 'Audio, video with sound or a .takefold project')}
          <br />
          {t('可同时选择原始 SRT / VTT 字幕', 'You can also include an SRT or VTT file')}
        </span>
      </button>
      {!file && (
        <p className="muted">
          {t(
            '支持浏览器能解码的音轨，建议使用 MP3、WAV 或 M4A。最长 30 分钟，最大 512 MB。素材只在本机处理。',
            'Choose a format your browser can play, such as MP3, WAV or M4A. Up to 30 minutes and 512 MB. Files stay on this device.',
          )}
        </p>
      )}
      {file && (
        <div className="row file">
          <FileAudio2 />
          <span>{file.name}</span>
        </div>
      )}
      {sub && (
        <div className="row file">
          <Captions />
          <span>{sub.name}</span>
          <button
            className="icon"
            disabled={!!progress}
            aria-label={t('移除字幕', 'Remove subtitles')}
            onClick={() => {
              setSub(undefined)
              setGroup(false)
              setError('')
            }}
          >
            <X />
          </button>
        </div>
      )}
      {!project && (
        <fieldset disabled={!!progress}>
          {!sub && (
            <label className="row spread">
              {t('分句方式', 'Split by')}
              <select
                value={whole ? 'whole' : pause}
                onChange={(e) => {
                  const x = e.target.value
                  setWhole(x === 'whole')
                  if (x !== 'whole') setPause(Number(x))
                }}
              >
                {[250, 420, 650, 900].map((ms) => (
                  <option key={ms} value={ms}>
                    {t('按停顿', 'Pause')} · {ms} ms
                  </option>
                ))}
                <option value="whole">{t('整段导入，手动切分', 'Split manually')}</option>
              </select>
            </label>
          )}
          {(!whole || sub) && (
            <label className="row option">
              <input type="checkbox" checked={group} onChange={(e) => setGroup(e.target.checked)} />
              {sub
                ? t('将相邻的相似台词归为多遍', 'Group similar lines as alternate takes')
                : t(
                    '按声音相似度推测相邻重录（实验）',
                    'Group similar adjacent recordings (experimental)',
                  )}
            </label>
          )}
          <p className="muted">
            {sub
              ? t(
                  '只保留字幕时间内的语音，请确认字幕完整、没有重叠。',
                  'Only audio covered by subtitles is kept. Check for missing or overlapping lines.',
                )
              : whole
                ? t(
                    '导入后可在「微调」中切分录音。',
                    'After importing, use Trim to split the recording.',
                  )
                : t(
                    '自动去除长停顿，未提供字幕时需手填台词。',
                    'Long pauses are removed. Without subtitles, you can enter lines by hand.',
                  )}
            {group &&
              (!whole || sub) &&
              t(
                '每组默认采用最后一遍，请试听核对。',
                ' The last take is selected by default. Listen to each group to confirm.',
              )}
          </p>
        </fieldset>
      )}
      {dirty && (
        <p className="warning">
          {t(
            '导入会替换当前编辑。如需保留，请先关闭并导出工程。',
            'Importing replaces your current edit. To keep it, close this dialog and export the project first.',
          )}
        </p>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <div className="row end">
        <button className="btn" onClick={close}>
          {t('取消', 'Cancel')}
        </button>
        <button className="btn lime" disabled={!file || !!progress} onClick={open}>
          {progress ? (
            <>
              <LoaderCircle className="spin" />
              {progress}
            </>
          ) : (
            <>
              {project ? t('打开工程', 'Open project') : t('开始剪辑', 'Start editing')}
              <ArrowRight />
            </>
          )}
        </button>
      </div>
    </Modal>
  )
}

export function Exporter({
  session,
  edit,
  plan,
  close,
  saved,
}: {
  session: Session
  edit: Edit
  plan: Plan
  close: () => void
  saved: () => void
}) {
  const t = useText()
  const { buffer, media } = session
  const [busy, setBusy] = useState(false)
  const [hint, setHint] = useState('')
  const [error, setError] = useState('')
  const subtitle = retime(plan).filter((t) => t.text.trim())
  const options = [
    {
      label: t('成片音频', 'Edited audio'),
      icon: AudioLines,
      ext: 'wav',
      info: `WAV · 48 kHz · ${t('16 位', '16-bit')} · ${clock(plan.frames / plan.rate)}`,
      disabled: !plan.frames,
      make: () => wav(buffer, plan),
    },
    {
      label: t('同步字幕', 'Synced subtitles'),
      icon: Captions,
      ext: 'srt',
      info: subtitle.length
        ? t(
            `SRT · 导出 ${subtitle.length} 条有文字的台词，已重排时间`,
            `SRT · ${subtitle.length} retimed ${subtitle.length === 1 ? 'line' : 'lines'} with text`,
          )
        : t('请先为采用的录音填写台词', 'Enter text for the selected takes first'),
      disabled: !subtitle.length,
      make: () => new Blob([toSrt(subtitle)], { type: 'text/plain;charset=utf-8' }),
    },
    {
      label: t('可编辑工程', 'Editable project'),
      icon: FolderOpen,
      ext: 'takefold',
      info: t(
        '包含原素材及全部备选，下次导入即可继续剪辑',
        'Includes the original media and all takes. Reopen it to keep editing.',
      ),
      make: () => pack(edit, media),
    },
    {
      label: t('视频剪辑清单', 'Video cut list'),
      icon: FileVideo2,
      ext: 'json',
      info: t(
        '保留原片切点，配合仓库中的 render_video.py 生成 MP4',
        'Use these cuts with render_video.py from the repository to create an MP4.',
      ),
      disabled: !plan.frames,
      make: () =>
        new Blob(
          [
            JSON.stringify(
              {
                version: 1,
                gapMs: edit.gap,
                clips: plan.clips.map(({ take }) => ({
                  start: take.start,
                  end: take.end,
                  text: take.text,
                })),
              },
              null,
              2,
            ),
          ],
          { type: 'application/json' },
        ),
    },
  ]
  async function save(item: (typeof options)[number]) {
    setBusy(true)
    setError('')
    setHint('')
    await new Promise((r) => setTimeout(r, 40))
    try {
      const name = edit.title + '.' + item.ext
      download(item.make(), name)
      setHint(t(name + ' 已发起下载', 'Download started for ' + name))
      if (item.ext === 'takefold') saved()
    } catch (e) {
      setError(explain(t, (e as Error).message))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal
      title={t('导出', 'Export')}
      close={() => {
        if (!busy) close()
      }}
    >
      <p className="muted">
        {edit.title} ·{' '}
        {t(
          `${plan.clips.length} 句 · 句间 ${edit.gap} ms`,
          `${plan.clips.length} ${plan.clips.length === 1 ? 'line' : 'lines'} · ${edit.gap} ms gap`,
        )}
      </p>
      {options.map((o) => (
        <button className="export" key={o.ext} onClick={() => save(o)} disabled={busy || o.disabled}>
          <o.icon size={23} />
          <span>
            <b>{o.label}</b>
            <small>{o.info}</small>
          </span>
          <Download />
        </button>
      ))}
      {busy && <p role="status">{t('正在生成文件…', 'Preparing file…')}</p>}
      {hint && (
        <p className="row success" role="status">
          <Check />
          {hint}
        </p>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </Modal>
  )
}

export function Help({ close }: { close: () => void }) {
  const t = useText()
  return (
    <Modal title={t('快捷键', 'Keyboard shortcuts')} close={close}>
      {[
        ['1 – 9', t('试听对应遍，再按暂停', 'Preview a take. Press again to pause.')],
        ['Enter', t('采用刚试听的一遍', 'Choose the take you just played')],
        ['↑   ↓', t('上一句 / 下一句', 'Previous / next line')],
        ['Space', t('播放或暂停成片', 'Play or pause the edit')],
        ['C', t('连听前后句', 'Play in context')],
        ['⌘ / Ctrl + Z', t('撤销', 'Undo')],
        ['⌘ / Ctrl + Shift + Z', t('重做', 'Redo')],
        ['Esc', t('停止播放 / 关闭窗口', 'Stop playback / close dialog')],
      ].map(([k, v]) => (
        <div className="row spread help" key={k}>
          <span>{v}</span>
          <kbd>{k}</kbd>
        </div>
      ))}
      <p className="muted">
        {t(
          '点波形可以从该处试听。重录没有自动归到一起时，选择「与下句成组」。合错了可用「拆为单句」恢复。',
          'Click the waveform to listen from that point. Use “Group with next” to combine retakes, or “Ungroup” to separate them again.',
        )}
      </p>
    </Modal>
  )
}
