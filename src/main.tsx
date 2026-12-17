import { Language, useText, chinese, english, explain } from './i18n.ts'
import { useEffect, useRef, useCallback, useState, useMemo, memo, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowUpFromLine,
  AudioLines,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Circle,
  Download,
  FileAudio,
  Keyboard,
  Layers,
  ListMusic,
  LoaderCircle,
  LockKeyhole,
  Menu,
  Pause,
  Pencil,
  Play,
  Redo2,
  Scissors,
  Search,
  Split,
  Undo2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react'
import type { Group, Take } from './types.ts'
import {
  MAX_TAKES,
  clock,
  combine,
  duration,
  picked,
  plan,
  replaceTake,
  separate,
  split,
  type Edit,
} from './edit.ts'
import { loadDemo, type Session } from './media.ts'
import { Exporter, Help, Importer, Modal } from './Modals.tsx'
import { FineTune, Montage, Wave } from './Waves.tsx'
import { usePlayer } from './usePlayer.ts'

const pad = (n: number) => String(n).padStart(2, '0')
const useLabel = () => {
  const tr = useText()
  return (g: Group, i: number) => picked(g).text || tr('片段 ', 'Clip ') + pad(i + 1)
}
function Mark() {
  return (
    <span className="brand">
      <svg
        viewBox="0 0 36 32"
        width="36"
        height="32"
        fill="none"
        stroke="currentColor"
        strokeWidth="4.6"
        strokeLinecap="round"
        aria-hidden="true"
      >
        <path d="M4 15v5m7-11v16M18 4v24m7-19v14m7-10v5" />
      </svg>
      Takefold
    </span>
  )
}
function Tool({
  name,
  children,
  action,
  disabled = false,
  className = '',
}: {
  name: string
  children: ReactNode
  action: () => void
  disabled?: boolean
  className?: string
}) {
  return (
    <button
      className={`icon ${className}`}
      title={name}
      aria-label={name}
      onClick={action}
      disabled={disabled}
    >
      {children}
    </button>
  )
}
function Name({
  initial,
  title,
  apply,
  close,
}: {
  initial: string
  title: string
  apply: (s: string) => void
  close: () => void
}) {
  const tr = useText()
  const [s, set] = useState(initial)
  return (
    <Modal title={title} close={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (s.trim()) apply(s.trim())
        }}
      >
        <input
          aria-label={title}
          type="text"
          autoFocus
          value={s}
          maxLength={100}
          onChange={(e) => set(e.target.value)}
        />
        <div className="row end">
          <button type="button" className="btn" onClick={close}>
            {tr('取消', 'Cancel')}
          </button>
          <button className="btn lime" disabled={!s.trim()}>
            {tr('保存', 'Save')}
          </button>
        </div>
      </form>
    </Modal>
  )
}
const Lines = memo(function Lines({
  groups,
  focus,
  go,
  hide,
  active,
}: {
  groups: Group[]
  focus: number
  go: (n: number) => void
  hide: () => void
  active: number
}) {
  const tr = useText(),
    label = useLabel()
  const [query, setText] = useState('')
  const [multi, set] = useState(false)
  const list = useRef<HTMLDivElement>(null)
  const found = groups
    .map((g, i) => ({ g, i }))
    .filter(
      ({ g, i }) =>
        (!multi || g.takes.length > 1) &&
        (label(g, i) + ' ' + g.takes.map((t) => t.text).join(' '))
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
    )
  useEffect(() => {
    list.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [focus, multi, query])
  return (
    <>
      <div className="listHead">
        <div className="row spread">
          <h2>
            {tr('分句列表', 'Lines')} <em>{groups.length}</em>
          </h2>
          <button
            className={'filter ' + (multi ? 'on' : '')}
            onClick={() => set(!multi)}
            aria-pressed={multi}
          >
            <Layers />
            {tr('仅多遍', 'Retakes')}
          </button>
          <Tool className="mobile" name={tr('收起列表', 'Close list')} action={hide}>
            <X />
          </Tool>
        </div>
        <div className="search">
          <Search />
          <input
            aria-label={tr('搜索台词', 'Search lines')}
            type="search"
            value={query}
            placeholder={tr('搜索台词', 'Search lines')}
            onChange={(e) => setText(e.target.value)}
          />
        </div>
      </div>
      <div ref={list} className="lineList">
        {found.map(({ g, i }) => (
          <button
            className={'line ' + (g.muted ? 'excluded' : '')}
            aria-current={i === focus}
            key={g.takes[0].id}
            onClick={() => go(i)}
          >
            <span className="index">{active === i ? <AudioLines size={17} /> : pad(i + 1)}</span>
            <span className="rowText">{label(g, i)}</span>
            <span className="meta">
              <time>{clock(g.takes[0].start, 0)}</time>
              <span className="dot" />
              <span className={g.takes.length > 1 ? 'many' : ''}>
                {g.takes.length} {tr('遍', g.takes.length === 1 ? 'take' : 'takes')}
              </span>
              {g.muted && (
                <>
                  <VolumeX size={13} />
                  {tr('已跳过', 'Skipped')}
                </>
              )}
            </span>
          </button>
        ))}
        {!found.length && (
          <div className="empty">
            {tr('没有符合条件的句子', 'No matching lines')}
            <br />
            <button
              className="btn"
              onClick={() => {
                setText('')
                set(false)
              }}
            >
              {tr('清除筛选', 'Reset filters')}
            </button>
          </div>
        )}
      </div>
    </>
  )
})

type View = { edit: Edit; focus: number }
type Overlay = 'import' | 'export' | 'help' | 'title' | 'trim' | 'group' | null
function Studio({
  session,
  onLoad,
  toggle,
}: {
  session: Session
  onLoad: (s: Session) => void
  toggle: () => void
}) {
  const tr = useText(),
    label = useLabel()
  const { buffer } = session
  const [view, setView] = useState<View>({
    edit: session.edit,
    focus: Math.max(
      0,
      session.edit.groups.findIndex((g) => g.takes.length > 1),
    ),
  })
  const { edit, focus } = view
  const { groups } = edit
  const g = groups[focus]
  const [saved, setSaved] = useState(edit)
  const [past, history] = useState<View[]>([])
  const [future, ahead] = useState<View[]>([])
  const [overlay, setOverlay] = useState<Overlay>(null)
  const [importFiles, files] = useState<File[]>([])
  const [fine, trim] = useState(0)
  const [heard, hear] = useState<number>()
  const [drawer, show] = useState(false)
  const [toast, notify] = useState('')
  const [drag, setDrag] = useState(false)
  const zone = useRef<HTMLDivElement>(null)
  const { track, play, stop } = usePlayer(buffer, notify)
  const rate = buffer.sampleRate
  const mix = useMemo(() => plan(groups, edit.gap, rate), [groups, edit.gap, rate])
  const mixTime = track?.key === 'mix' ? track.seconds : 0
  const active = track?.plan.clips.find(
    (c) => track.seconds * rate >= c.at && track.seconds * rate < c.at + c.frames,
  )
  const playing = track?.playing
  const context = 'context-' + focus
  const count = groups.reduce((n, g) => n + g.takes.length, 0)
  const dirty = edit !== saved

  function close() {
    stop()
    setOverlay(null)
    files([])
  }
  function open(modal: Overlay) {
    stop()
    setOverlay(modal)
    show(false)
  }
  const hideDrawer = useCallback(() => show(false), [])
  const move = useCallback(
    (i: number) => {
      if (i < 0 || i >= groups.length) return
      stop()
      setView({ edit, focus: i })
      show(false)
      hear(undefined)
      zone.current?.scrollTo(0, 0)
    },
    [edit, groups, stop],
  )
  function change(next: Edit, pos = focus, message = '') {
    stop()
    hear(undefined)
    history([...past.slice(-79), view])
    ahead([])
    setView({ edit: next, focus: pos })
    setOverlay(null)
    notify(message)
  }
  function replace(group: Group, msg = '') {
    change({ ...edit, groups: groups.map((item, n) => (n === focus ? group : item)) }, focus, msg)
  }
  function undo(redo = false) {
    const stack = redo ? future : past
    if (!stack.length) return
    stop()
    hear(undefined)
    setView(stack.at(-1)!)
    if (redo) {
      history([...past, view])
      ahead(future.slice(0, -1))
    } else {
      history(past.slice(0, -1))
      ahead([...future, view])
    }
    notify(redo ? tr('已重做', 'Redone') : tr('已撤销', 'Undone'))
  }
  function choose(i: number) {
    if (!g.takes[i] || (!g.muted && g.selected === i)) return
    replace(
      { ...g, selected: i, muted: false },
      tr('已采用第 ' + (i + 1) + ' 遍', 'Picked take ' + (i + 1)),
    )
  }
  function listen(t: Take, offset?: number, preview = false) {
    const p = plan([{ takes: [t], selected: 0, muted: false }], 0, rate)
    if (!preview) hear(g.takes.indexOf(t))
    void play(preview ? 'preview' : 'take-' + t.id, p, offset)
  }
  function neighbors() {
    if (g.muted) return
    let left = focus - 1,
      right = focus + 1
    while (left >= 0 && groups[left].muted) left--
    while (right < groups.length && groups[right].muted) right++
    void play(context, plan(groups, edit.gap, rate, left, right + 1))
  }
  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => notify(''), 2100)
    return () => clearTimeout(t)
  }, [toast])
  useEffect(() => {
    if (!dirty) return
    const guard = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = true
    }
    window.addEventListener('beforeunload', guard)
    return () => window.removeEventListener('beforeunload', guard)
  }, [dirty])
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (overlay || e.altKey || e.isComposing || e.repeat) return
      const tag = (e.target as HTMLElement).tagName
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) return
      if (e.key === 'Escape') {
        stop()
        show(false)
        return
      }
      if (drawer) return
      if (e.metaKey || e.ctrlKey) {
        if (e.key.toLowerCase() === 'z') {
          e.preventDefault()
          undo(e.shiftKey)
        }
        return
      }
      if (e.key === 'ArrowDown') move(focus + 1)
      else if (e.key === 'ArrowUp') move(focus - 1)
      else if (e.key === ' ' && tag !== 'BUTTON') void play('mix', mix)
      else if (e.key === 'Enter' && heard != null && tag !== 'BUTTON') choose(heard)
      else if (e.key.toLowerCase() === 'c') neighbors()
      else if (/^[1-9]$/.test(e.key) && g.takes[+e.key - 1]) {
        if (tag === 'BUTTON') (e.target as HTMLElement).blur()
        listen(g.takes[+e.key - 1])
      } else return
      e.preventDefault()
    }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  })

  const flat = useMemo(() => groups.flatMap((group) => group.takes), [groups])
  const item = g.takes[fine]
  const at = flat.indexOf(item)
  const low = flat[at - 1]?.end ?? 0
  const high = flat[at + 1]?.start ?? buffer.duration
  const playingMix = playing && track.key === 'mix'
  return (
    <div
      className="app"
      onClickCapture={(e) => {
        // Keep native keyboard activation for Tab users. Pointer actions should not steal Space/Enter.
        if (e.detail && e.target instanceof Element) e.target.closest('button')?.blur()
      }}
      onDragOver={(e) => {
        e.preventDefault()
        if (!overlay) setDrag(true)
      }}
      onDragLeave={(e) => {
        if (!e.relatedTarget) setDrag(false)
      }}
      onDrop={(e) => {
        e.preventDefault()
        setDrag(false)
        if (!overlay) {
          files(Array.from(e.dataTransfer.files))
          open('import')
        }
      }}
    >
      <header>
        <Mark />
        <span className="rule" />
        <button
          className="title"
          title={tr('修改工程名称', 'Rename project')}
          onClick={() => open('title')}
        >
          <span>{edit.title}</span>
          <Pencil />
        </button>
        {session.demo && <span className="badge">{tr('示例', 'Demo')}</span>}
        <div className="spacer" />
        <div className="row tools">
          <Tool name={tr('撤销', 'Undo')} action={() => undo()} disabled={!past.length}>
            <Undo2 />
          </Tool>
          <Tool name={tr('重做', 'Redo')} action={() => undo(true)} disabled={!future.length}>
            <Redo2 />
          </Tool>
          <button className="icon lang" aria-label={tr('English', '切换中文')} onClick={toggle}>
            {tr('EN', '中')}
          </button>
          <Tool name={tr('快捷键', 'Shortcuts')} className="desktop" action={() => open('help')}>
            <Keyboard />
          </Tool>
        </div>
        <span className="rule desktop" />
        <button className="btn importBtn" onClick={() => open('import')}>
          <ArrowUpFromLine />
          {tr('导入', 'Import')}
          <span>{tr('素材', '')}</span>
        </button>
        <button className="btn lime" onClick={() => open('export')}>
          <Download />
          {tr('导出', 'Export')}
        </button>
      </header>
      <div className="work">
        {drawer && (
          <button
            className="scrim"
            aria-label={tr('返回录音', 'Back to takes')}
            onClick={() => show(false)}
          />
        )}
        <aside className={drawer ? 'open' : ''}>
          <Lines
            groups={groups}
            go={move}
            hide={hideDrawer}
            focus={focus}
            active={active && track?.key !== 'preview' && playing ? active.group : -1}
          />
          <div className="local">
            <LockKeyhole />
            {tr('本地处理 · 素材不上传', 'Local only · No uploads')}
          </div>
        </aside>
        <main ref={zone}>
          <div className="desk">
            <div className="row spread topRow">
              <div className="row nav">
                <Tool className="mobile" name={tr('分句列表', 'Lines')} action={() => show(true)}>
                  <Menu />
                </Tool>
                <Tool
                  name={tr('上一句', 'Previous line')}
                  action={() => move(focus - 1)}
                  disabled={focus === 0}
                >
                  <ChevronLeft />
                </Tool>
                <span>
                  {tr('第 ' + pad(focus + 1) + ' 句', 'Line ' + pad(focus + 1))}{' '}
                  <em>/ {pad(groups.length)}</em>
                </span>
                <Tool
                  name={tr('下一句', 'Next line')}
                  action={() => move(focus + 1)}
                  disabled={focus === groups.length - 1}
                >
                  <ChevronRight />
                </Tool>
              </div>
              <button
                className={'btn context ' + (track?.key === context ? 'live' : '')}
                disabled={g.muted}
                onClick={neighbors}
              >
                {playing && track.key === context ? <Pause /> : <ListMusic />}
                {tr('连听前后句', 'In context')}
                <kbd>C</kbd>
              </button>
            </div>
            <div className="headline">
              <h1>{label(g, focus)}</h1>
              <Tool
                name={tr('编辑台词', 'Edit line')}
                action={() => {
                  trim(g.selected)
                  open('trim')
                }}
              >
                <Pencil size={16} />
              </Tool>
            </div>
            <div className="row actions">
              <b>
                {g.takes.length} {tr('遍录音', g.takes.length === 1 ? 'take' : 'takes')}
              </b>
              <span className="rule" />
              <button
                onClick={() =>
                  replace(
                    { ...g, muted: !g.muted },
                    g.muted
                      ? tr('已恢复到成片', 'Restored to cut')
                      : tr('已从成片跳过，可随时恢复', 'Skipped. You can restore this line anytime.'),
                  )
                }
              >
                {g.muted ? <Volume2 /> : <VolumeX />}
                {g.muted ? tr('恢复此句', 'Restore') : tr('跳过此句', 'Skip line')}
              </button>
              <button onClick={() => open('group')} disabled={focus === groups.length - 1}>
                <Layers />
                {tr('与下句成组', 'Group with next')}
              </button>
              {g.takes.length > 1 && (
                <button
                  onClick={() =>
                    change(
                      { ...edit, groups: separate(groups, focus) },
                      focus,
                      tr('已拆开，每遍各自成为一句', 'Each take is now a separate line'),
                    )
                  }
                >
                  <Split />
                  {tr('拆为单句', 'Ungroup')}
                </button>
              )}
            </div>
            <div className="takes">
              {g.takes.map((t, i) => {
                const selected = !g.muted && i === g.selected
                const isHere = active?.take === t
                const live = isHere && playing
                const pos = isHere ? (track!.seconds * rate - active.at) / active.frames : -1
                return (
                  <section
                    key={t.id}
                    className={`take ${selected ? 'chosen' : ''} ${live ? 'audible' : ''}`}
                  >
                    <div className="row">
                      <strong>{tr('第 ' + (i + 1) + ' 遍', 'Take ' + (i + 1))}</strong>
                      <time className="sourceTime">
                        {clock(t.start, 2)} – {clock(t.end, 2)}
                      </time>
                      <div className="spacer" />
                      <button
                        className="adjust"
                        onClick={() => {
                          trim(i)
                          open('trim')
                        }}
                      >
                        <Scissors />
                        {tr('微调', 'Trim')}
                      </button>
                      <button
                        className="pick"
                        aria-label={
                          selected
                            ? tr('已采用第 ' + (i + 1) + ' 遍', 'Picked take ' + (i + 1))
                            : tr('采用第 ' + (i + 1) + ' 遍', 'Pick take ' + (i + 1))
                        }
                        aria-pressed={selected}
                        onClick={() => choose(i)}
                      >
                        {selected ? <CheckCircle2 fill="currentColor" /> : <Circle />}
                        {selected ? tr('已采用', 'Picked') : tr('采用', 'Pick')}
                      </button>
                    </div>
                    {t.text !== picked(g).text && (
                      <p className="variant">{t.text || tr('未填写台词', 'No caption')}</p>
                    )}
                    <div className="row signal">
                      <button
                        className="play"
                        aria-label={tr('试听第 ' + (i + 1) + ' 遍', 'Listen to take ' + (i + 1))}
                        onClick={() => listen(t)}
                      >
                        {playing && track.key === 'take-' + t.id ? (
                          <Pause fill="currentColor" />
                        ) : (
                          <Play fill="currentColor" />
                        )}
                      </button>
                      <Wave
                        buffer={buffer}
                        take={t}
                        pos={pos}
                        seek={(x) => listen(t, duration(t) * x)}
                      />
                      <time>{duration(t).toFixed(2)}s</time>
                    </div>
                  </section>
                )
              })}
            </div>
            <div className="row hints">
              <kbd>1–9</kbd>
              {tr('试听对应遍', 'Audition')} <kbd>Enter</kbd>
              {tr('采用', 'Pick')} <kbd>↑</kbd>
              <kbd>↓</kbd>
              {tr('切换句子', 'Change line')} <kbd>Space</kbd>
              {tr('播放成片', 'Play cut')}
            </div>
          </div>
        </main>
      </div>
      <footer>
        <div className="summary">
          <div className="row">
            <span className="tinyWave">
              <AudioLines size={21} />
            </span>
            <b>{tr('成片试听', 'Rough cut')}</b>
          </div>
          <span>
            {count} {tr('遍原声', 'takes')} <span className="arrow">→</span> {mix.clips.length}{' '}
            {tr('句', 'lines')} · {clock(buffer.duration, 0)} <span className="arrow">→</span>{' '}
            {clock(mix.frames / rate, 0)}
          </span>
        </div>
        <div className="transport">
          <button
            className="play master"
            disabled={!mix.frames}
            aria-label={playingMix ? tr('暂停成片', 'Pause cut') : tr('播放成片', 'Play cut')}
            onClick={() => play('mix', mix)}
          >
            {playingMix ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}
          </button>
          <time>{clock(mixTime)}</time>
          <button
            className="timeline"
            aria-label={tr('定位成片试听', 'Seek in rough cut')}
            disabled={!mix.frames}
            onClick={(e) => {
              const rect = e.currentTarget.getBoundingClientRect()
              void play(
                'mix',
                mix,
                e.detail ? (((e.clientX - rect.left) / rect.width) * mix.frames) / rate : 0,
              )
            }}
          >
            {mix.frames ? (
              <>
                <Montage buffer={buffer} plan={mix} focus={focus} />
                <i style={{ left: ((mixTime * rate) / mix.frames) * 100 + '%' }} />
              </>
            ) : (
              tr('已跳过全部录音', 'All lines skipped')
            )}
          </button>
          <time>{clock(mix.frames / rate)}</time>
          <label className="gap">
            {tr('句间留白', 'Pause')}
            <select
              aria-label={tr('句间留白', 'Pause')}
              value={edit.gap}
              onChange={(e) => change({ ...edit, gap: +e.target.value })}
            >
              {Array.from(new Set([0, 80, 120, 180, 250, 350, 500, 800, 1000, edit.gap]))
                .sort((a, b) => a - b)
                .map((x) => (
                  <option value={x} key={x}>
                    {x} ms
                  </option>
                ))}
            </select>
          </label>
        </div>
      </footer>
      {toast && (
        <div role="status" className="toast">
          {explain(tr, toast)}
        </div>
      )}
      {drag && (
        <div className="cover">
          <FileAudio size={40} />
          {tr('松开导入素材和字幕', 'Drop media and captions here')}
        </div>
      )}
      {overlay === 'import' && (
        <Importer dirty={dirty || !session.demo} initial={importFiles} close={close} onLoad={onLoad} />
      )}
      {overlay === 'help' && <Help close={close} />}
      {overlay === 'title' && (
        <Name
          initial={edit.title}
          title={tr('工程名称', 'Project name')}
          apply={(title) => change({ ...edit, title })}
          close={close}
        />
      )}
      {overlay === 'export' && (
        <Exporter session={session} plan={mix} edit={edit} close={close} saved={() => setSaved(edit)} />
      )}
      {overlay === 'group' && (
        <Modal
          title={tr('将两句设为同一句的多遍录音？', 'Group as takes of the same line?')}
          close={close}
        >
          <div className="quotes">
            {label(g, focus)}
            <br />
            {label(groups[focus + 1], focus + 1)}
          </div>
          <p>
            {tr(
              '合组后只采用下一句选中的那一遍。其余录音仍可试听和重选。',
              'The next line’s chosen take will play in your cut. You can still audition and pick any of the others.',
            )}
          </p>
          <div className="row end">
            <button className="btn" onClick={close}>
              {tr('取消', 'Cancel')}
            </button>
            <button
              className="btn lime"
              onClick={() =>
                change(
                  { ...edit, groups: combine(groups, focus) },
                  focus,
                  tr('已成组，按数字键试听', 'Grouped. Press a number to audition.'),
                )
              }
            >
              {tr('确认为多遍', 'Group takes')}
            </button>
          </div>
        </Modal>
      )}
      {overlay === 'trim' && (
        <FineTune
          buffer={buffer}
          index={fine}
          take={item}
          low={low}
          high={high}
          canSplit={g.takes.length === 1 && count < MAX_TAKES}
          pos={track?.key === 'preview' ? track.seconds : -1}
          playing={!!playing}
          listen={(t) => (t ? listen(t, undefined, true) : stop())}
          close={close}
          apply={(t) => replace(replaceTake(g, fine, t), tr('修改已保存', 'Changes saved'))}
          divide={(time, text) =>
            change(
              {
                ...edit,
                groups: split(
                  groups.map((x, i) => (i === focus ? replaceTake(g, 0, { text }) : x)),
                  focus,
                  time,
                  crypto.randomUUID(),
                ),
              },
              focus,
              tr('已切成两句，原字幕保留在前一句', 'Split. The first half keeps the caption.'),
            )
          }
        />
      )}
    </div>
  )
}

function App() {
  const [session, load] = useState<Session>()
  const [en, switchLanguage] = useState(() => {
    try {
      return localStorage.getItem('takefold-language') === 'en'
    } catch {
      return false
    }
  })
  const tr = en ? english : chinese
  useEffect(() => {
    document.documentElement.lang = tr('zh-CN', 'en')
    document.title = tr('Takefold · 一遍过', 'Takefold · Speech editor')
    try {
      localStorage.setItem('takefold-language', tr('zh', 'en'))
    } catch {}
  }, [tr])
  const [error, fail] = useState('')
  const [importing, open] = useState(false)
  const revision = useRef(0)
  function accept(s: Session) {
    revision.current++
    load(s)
  }
  useEffect(() => {
    const ctrl = new AbortController()
    loadDemo(ctrl.signal)
      .then(accept)
      .catch((e) => fail(e.message))
    return () => ctrl.abort()
  }, [])
  if (session)
    return (
      <Language.Provider value={tr}>
        <Studio
          key={revision.current}
          session={session}
          onLoad={accept}
          toggle={() => switchLanguage(!en)}
        />
      </Language.Provider>
    )
  return (
    <div className="cover">
      <Mark />
      {error ? (
        <>
          <p>{explain(tr, error)}</p>
          <button className="btn lime" onClick={() => open(true)}>
            {tr('导入素材', 'Import')}
          </button>
        </>
      ) : (
        <LoaderCircle className="spin" />
      )}
      {importing && <Importer dirty={false} onLoad={accept} close={() => open(false)} />}
    </div>
  )
}
createRoot(document.querySelector('#root')!).render(<App />)
