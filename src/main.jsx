import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/dm-sans'
import '@fontsource-variable/noto-sans-arabic'
import {
  ArrowUp,
  Coffee,
  Cpu,
  Languages,
  Lightbulb,
  Map as MapIcon,
  MapPinned,
  MessageSquare,
  Mountain,
  RotateCcw,
  Square,
  Utensils,
  X,
} from 'lucide-react'
import {
  BUSINESS_KEYS,
  DATA_URL,
  LABELS_URL,
  PATTERNS_URL,
  PLACES_URL,
  SPOTS_URL,
  indexStudy,
  placeBare,
  placeTitle,
} from './study.js'
import { initialState } from './tools.js'
import {
  askServer,
  loadSettings,
  runModel,
  isLocal,
  runsInBrowser,
  saveSettings,
} from './model.js'
import { basicAnswer, fromResults, nextSteps } from './plain.js'
import { cat, ui } from './text.js'
import MapView, { focus } from './MapView.jsx'
import { Cards, PlaceCard } from './Cards.jsx'
import Settings from './Settings.jsx'
import './palestine.css'

const KEYS = {
  lang: 'sitewise-nablus-language',
  chat: 'sitewise-nablus-conversation',
  flat: 'sitewise-nablus-flat',
}
const START_VIEW = { picks: [], selected: null, fit: null, fitKey: 0 }
const ICONS = {
  cafes: Coffee,
  restaurants: Utensils,
}
const isArabic = (s) => /[\u0600-\u06FF]/.test(s)

function initialLang() {
  const q = new URLSearchParams(location.search).get('lang')
  if (q === 'ar' || q === 'en') return q
  const s = localStorage.getItem(KEYS.lang)
  if (s === 'ar' || s === 'en') return s
  return navigator.language?.startsWith('ar') ? 'ar' : 'en'
}

function loadChat() {
  try {
    const c = JSON.parse(localStorage.getItem(KEYS.chat))
    if (c && Array.isArray(c.messages)) return c
  } catch {}
  return { messages: [], state: initialState(), view: START_VIEW }
}

// If a model writes a place id, it reads as its street name.
function Text({ text, study, lang, select }) {
  const ids = (s, key) =>
    s.split(/(35\.\d+,32\.\d+)/g).map((p, i) => {
      const c = i % 2 && study?.at(p)
      if (!c) return <React.Fragment key={key + i}>{p}</React.Fragment>
      return (
        <button
          key={key + i}
          type="button"
          className="nb-link"
          onClick={() => select(p)}
        >
          {placeTitle(c, lang)}
        </button>
      )
    })
  return text
    .split(/\*\*(.+?)\*\*/g)
    .map((p, i) =>
      i % 2 ? (
        <strong key={i}>{ids(p, i + 'b')}</strong>
      ) : (
        <React.Fragment key={i}>{ids(p, i + 'p')}</React.Fragment>
      ),
    )
}

function App() {
  const [lang, setLang] = useState(initialLang)
  const [study, setStudy] = useState(null)
  const [loadError, setLoadError] = useState(null)
  const [chat, setChat] = useState(loadChat)
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [live, setLive] = useState('')
  const [settings, setSettings] = useState(loadSettings)
  const [aiReady, setAiReady] = useState(true)
  const [showSettings, setShowSettings] = useState(false)
  const [flat, setFlat] = useState(
    () => localStorage.getItem(KEYS.flat) === 'on',
  )
  const [pane, setPane] = useState('chat')
  // Waiting for a tap on the map to say what could open there.
  const [picking, setPicking] = useState(false)
  const list = useRef(null)
  const abort = useRef(null)
  const t = ui(lang)
  const { messages, state, view } = chat

  useLayoutEffect(() => {
    document.documentElement.lang = lang
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr'
    document.title =
      lang === 'ar'
        ? 'سايت وايز فلسطين · شو تفتح بنابلس ووين'
        : 'Sitewise Palestine · What to open in Nablus, and where'
    localStorage.setItem(KEYS.lang, lang)
  }, [lang])

  useEffect(() => {
    const load = (url) =>
      fetch(url).then((r) => {
        if (!r.ok) throw Error('HTTP ' + r.status)
        return r.json()
      })
    Promise.all(
      [DATA_URL, PLACES_URL, PATTERNS_URL, LABELS_URL, SPOTS_URL].map(load),
    )
      .then((files) => setStudy(indexStudy(...files)))
      .catch((e) => setLoadError(e.message))
    load('/api/chat')
      .then((s) => setAiReady(s.ready === true))
      .catch(() => setAiReady(false))
  }, [])

  useEffect(() => {
    try {
      localStorage.setItem(KEYS.chat, JSON.stringify(chat))
    } catch {}
  }, [chat])

  // Show the start of a new answer, not its end.
  useEffect(() => {
    const el = list.current
    if (!el) return
    const last = [...el.querySelectorAll('.nb-msg')].at(-1)
    if (
      last?.classList.contains('nb-assistant') &&
      !last.classList.contains('nb-busy')
    )
      el.scrollTo({
        top: (last.previousElementSibling || last).offsetTop - el.offsetTop - 8,
      })
    else if (last) el.scrollTo({ top: el.scrollHeight })
  }, [messages.length, busy])

  const applyView = (v, base) =>
    !v
      ? base
      : {
          picks: v.picks || base.picks,
          selected: v.select !== undefined ? v.select : base.selected,
          fit: v.fit,
          fitKey: (base.fitKey || 0) + 1,
        }

  // Opens a place, with the list it came from if there is one.
  const select = useCallback((id, items) => {
    setChat((c) => ({
      ...c,
      state: { ...c.state, selected: id },
      view: {
        ...c.view,
        ...(items && {
          picks: items.map(({ point, business }) => ({ point, business })),
        }),
        selected: id,
        ...(id && { fit: [id], fitKey: (c.view.fitKey || 0) + 1 }),
      },
    }))
    if (id) setPane('map')
  }, [])

  async function send(text, at) {
    const state = at ? { ...chat.state, selected: at } : chat.state
    const message = text.trim()
    if (!message || !study || busy) return
    setInput('')
    setLive('')
    setPicking(false)
    const id = crypto.randomUUID?.() || String(Date.now())
    const say = isArabic(message) ? 'ar' : lang
    setChat((c) => ({
      ...c,
      messages: [...c.messages, { id, role: 'user', text: message }],
    }))
    setBusy(true)
    abort.current = new AbortController()
    const { signal } = abort.current
    let reply
    try {
      const direct = runsInBrowser(settings)
      if (direct || (settings.provider === 'server' && aiReady)) {
        const ask = {
          study,
          message,
          history: messages.slice(-8).map((m) => ({
            role: m.role,
            content: (m.role === 'user' ? m.text : m.text.join('\n\n')).slice(
              0,
              4500,
            ),
          })),
          state,
          lang: say,
        }
        try {
          const out = direct
            ? await runModel({
                ...ask,
                settings,
                signal: AbortSignal.any([
                  signal,
                  AbortSignal.timeout(isLocal(settings) ? 180000 : 60000),
                ]),
              })
            : await askServer({ ...ask, signal, onText: setLive })
          const r = fromResults(out.results, state)
          reply = {
            ...r,
            text: out.text.split(/\n{2,}/).filter(Boolean),
            lang: say,
          }
        } catch (e) {
          if (signal.aborted) throw e
          reply = {
            ...basicAnswer(study, message, state, lang),
            notice:
              direct && [401, 402, 403].includes(e.status)
                ? ui(say)[e.status === 402 ? 'noCredit' : 'badKey']
                : ui(say).modelFallback,
          }
        }
      } else reply = basicAnswer(study, message, state, lang)
      const { state: next, ...msg } = reply
      setChat((c) => ({
        messages: [...c.messages, { id: id + '-a', role: 'assistant', ...msg }],
        state: next,
        view: applyView(reply.view, c.view),
      }))
    } catch {
      if (!signal.aborted)
        setChat((c) => ({
          ...c,
          messages: [
            ...c.messages,
            {
              id: id + '-e',
              role: 'assistant',
              text: [t.error],
              blocks: [],
              lang,
            },
          ],
        }))
    } finally {
      // A newer question may already be running after a reset.
      if (abort.current?.signal === signal) {
        setBusy(false)
        setLive('')
        abort.current = null
      }
    }
  }

  function stop() {
    abort.current?.abort()
  }

  function reset() {
    abort.current?.abort()
    abort.current = null
    setBusy(false)
    setPicking(false)
    setLive('')
    setChat({
      messages: [],
      state: initialState(),
      view: { ...START_VIEW, fitKey: (view.fitKey || 0) + 1, fit: null },
    })
    setInput('')
  }

  function toggleTilt() {
    localStorage.setItem(KEYS.flat, flat ? 'off' : 'on')
    setFlat(!flat)
  }

  const act = useMemo(
    () => ({
      study,
      selected: state.selected,
      open: (items, id) => select(id, items),
    }),
    [study, select, state.selected],
  )

  const mapView = useMemo(
    () => ({ ...view, selected: state.selected }),
    [view, state.selected],
  )

  const last = messages.at(-1)
  const steps =
    last?.role === 'assistant' && !busy ? nextSteps(last.blocks, last.lang) : []
  const selectedPlace = state.selected && study?.at(state.selected)
  const ask = (id) => {
    setPane('chat')
    send(t.askPlace(placeBare(study.at(id), lang)), id)
  }
  const openHere = (id) => {
    setPane('chat')
    send(t.askHere(placeBare(study.at(id), lang)), id)
  }
  const tapMap = (id, drawn) => (picking ? openHere(id) : select(drawn || id))
  const shown = focus(study, mapView)
  const pick = view.picks.findIndex((p) => p.point === state.selected)

  if (loadError)
    return (
      <div className="nb-fatal" role="alert">
        <h1>{t.title}</h1>
        <p>
          {lang === 'ar'
            ? 'ما قدرت أحمّل البيانات.'
            : 'Could not load the data.'}{' '}
          ({loadError})
        </p>
      </div>
    )

  return (
    <div className={`nb-app nb-pane-${pane}`}>
      <header className="nb-top">
        <a className="nb-brand" href="/" aria-label={t.title}>
          <span className="nb-logo" aria-hidden="true">
            <MapPinned size={18} />
          </span>
          <span>
            <b>{t.title}</b>
            <small>{t.subtitle}</small>
          </span>
        </a>
        <nav className="nb-top-actions">
          <button
            type="button"
            className="nb-ghost nb-who"
            onClick={() => setShowSettings(true)}
            aria-label={t.aiSettings}
            title={t.aiSettings}
          >
            <Cpu size={16} aria-hidden="true" />{' '}
            <span>{t.providers[settings.provider][0]}</span>
          </button>
          <button
            type="button"
            className="nb-ghost"
            onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}
            aria-label={t.languageLabel}
            lang={lang === 'ar' ? 'en' : 'ar'}
          >
            <Languages size={16} /> {t.language}
          </button>
        </nav>
      </header>

      <div
        className="nb-switch"
        role="tablist"
        aria-label={lang === 'ar' ? 'العرض' : 'View'}
      >
        <button
          type="button"
          role="tab"
          aria-selected={pane === 'chat'}
          onClick={() => setPane('chat')}
        >
          <MessageSquare size={16} /> {lang === 'ar' ? 'المحادثة' : 'Chat'}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={pane === 'map'}
          onClick={() => setPane('map')}
        >
          <MapIcon size={16} /> {lang === 'ar' ? 'الخريطة' : 'Map'}
        </button>
      </div>

      <main className="nb-main">
        <section
          className="nb-chat"
          aria-label={lang === 'ar' ? 'المحادثة' : 'Conversation'}
        >
          {messages.length > 0 && (
            <div className="nb-chat-head">
              <button
                type="button"
                className="nb-ghost nb-small"
                onClick={reset}
              >
                <RotateCcw size={14} /> {t.newChat}
              </button>
            </div>
          )}
          <div className="nb-messages" ref={list} aria-live="polite">
            {!messages.length && (
              <div className="nb-welcome">
                <h1>{t.welcomeTitle}</h1>
                <p>{t.welcomeBody}</p>
                <button
                  type="button"
                  className="nb-primary nb-big"
                  onClick={() => send(t.suggestAsk)}
                  disabled={!study}
                >
                  <Lightbulb size={20} aria-hidden="true" /> {t.suggest}
                </button>
                <h2>{t.haveIdea}</h2>
                <div className="nb-shops">
                  {BUSINESS_KEYS.map((k) => {
                    const Icon = ICONS[k]
                    return (
                      <button
                        key={k}
                        type="button"
                        onClick={() => send(t.openAsk(cat(k, lang, true)))}
                        disabled={!study}
                      >
                        <Icon size={20} aria-hidden="true" />
                        {t.shops[k]}
                      </button>
                    )
                  })}
                </div>
                <div className="nb-explore">
                  <button
                    type="button"
                    aria-pressed={picking}
                    onClick={() => {
                      setPicking(!picking)
                      setPane('map')
                    }}
                    disabled={!study}
                  >
                    <MapPinned size={18} aria-hidden="true" />
                    {t.pick}
                  </button>
                </div>
              </div>
            )}
            {messages.map((m) =>
              m.role === 'user' ? (
                <div key={m.id} className="nb-msg nb-user" dir="auto">
                  <p>{m.text}</p>
                </div>
              ) : (
                <article
                  key={m.id}
                  className="nb-msg nb-assistant"
                  lang={m.lang}
                  dir={m.lang === 'ar' ? 'rtl' : 'ltr'}
                >
                  {m.notice && <p className="nb-notice">{m.notice}</p>}
                  {m.text.map((x, i) => (
                    <p key={i}>
                      <Text
                        text={x}
                        study={study}
                        lang={m.lang}
                        select={select}
                      />
                    </p>
                  ))}
                  {study && (
                    <Cards blocks={m.blocks || []} lang={m.lang} act={act} />
                  )}
                </article>
              ),
            )}
            {busy && (
              <div
                className="nb-msg nb-assistant nb-busy"
                role="status"
                dir="auto"
              >
                {live ? (
                  <p>
                    <Text
                      text={live}
                      study={study}
                      lang={isArabic(live) ? 'ar' : 'en'}
                      select={select}
                    />
                  </p>
                ) : (
                  <>
                    <span className="nb-dots">
                      <i />
                      <i />
                      <i />
                    </span>{' '}
                    {t.thinking}
                  </>
                )}
              </div>
            )}
          </div>
          {steps.length > 0 && (
            <div
              className="nb-suggest"
              aria-label={lang === 'ar' ? 'اقتراحات' : 'Suggestions'}
            >
              {steps.map((s) => (
                <button
                  key={s}
                  type="button"
                  dir="auto"
                  onClick={() => send(s)}
                >
                  {s}
                </button>
              ))}
            </div>
          )}
          <form
            className="nb-composer"
            onSubmit={(e) => {
              e.preventDefault()
              send(input)
            }}
          >
            {selectedPlace && (
              <div className="nb-context">
                <span>
                  {t.contextChip}: <b>{placeTitle(selectedPlace, lang)}</b>
                </span>
                <button
                  type="button"
                  className="nb-icon"
                  onClick={() => select(null)}
                  aria-label={t.clearSelection}
                >
                  <X size={14} />
                </button>
              </div>
            )}
            <div className="nb-input">
              <textarea
                dir={input ? 'auto' : undefined}
                rows={1}
                value={input}
                maxLength={2000}
                placeholder={t.placeholder}
                aria-label={t.placeholder}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (
                    e.key === 'Enter' &&
                    !e.shiftKey &&
                    !e.nativeEvent.isComposing
                  ) {
                    e.preventDefault()
                    send(input)
                  }
                }}
              />
              {busy ? (
                <button
                  type="button"
                  className="nb-send"
                  onClick={stop}
                  aria-label={t.stop}
                >
                  <Square size={14} fill="currentColor" />
                </button>
              ) : (
                <button
                  type="submit"
                  className="nb-send"
                  disabled={!input.trim() || !study}
                  aria-label={t.send}
                >
                  <ArrowUp size={18} />
                </button>
              )}
            </div>
            {settings.provider === 'server' && !aiReady && (
              <p className="nb-ai-off">{t.aiOff}</p>
            )}
          </form>
        </section>

        <section
          className="nb-mapwrap"
          aria-label={lang === 'ar' ? 'الخريطة' : 'Map'}
        >
          {study ? (
            <MapView
              study={study}
              view={mapView}
              lang={lang}
              onSelect={tapMap}
              tilt={!flat}
            />
          ) : (
            <div className="nb-map nb-loading" role="status">
              {t.thinking}
            </div>
          )}
          {study && (
            <button
              type="button"
              className="nb-tilt"
              aria-pressed={!flat}
              onClick={toggleTilt}
            >
              <Mountain size={16} aria-hidden="true" /> {flat ? t.tilt : t.flat}
            </button>
          )}
          {picking ? (
            <p className="nb-maphint nb-picking" role="status">
              {t.pickHint}
            </p>
          ) : (
            view.picks.length > 0 &&
            !selectedPlace && (
              <p className="nb-maphint">
                <span>
                  <i style={{ background: '#1f5f52' }} /> {t.keyPlaces}
                </span>
                <span>
                  <i style={{ background: '#2c5fb3' }} /> {t.keyMarks}
                </span>
                {shown.business && (
                  <span>
                    <i style={{ background: '#d2601a' }} />{' '}
                    {t.keyShops(cat(shown.business, lang))}
                  </span>
                )}
              </p>
            )
          )}
          {selectedPlace && (
            <PlaceCard
              study={study}
              id={state.selected}
              business={view.picks[pick]?.business || state.business}
              lang={lang}
              number={pick + 1}
              onClose={() => select(null)}
              onAsk={ask}
            />
          )}
        </section>
      </main>
      {showSettings && (
        <Settings
          lang={lang}
          value={settings}
          aiReady={aiReady}
          onClose={() => setShowSettings(false)}
          onSave={(s) => {
            setSettings(s)
            saveSettings(s)
            setShowSettings(false)
          }}
        />
      )}
    </div>
  )
}

createRoot(document.getElementById('root')).render(<App />)
