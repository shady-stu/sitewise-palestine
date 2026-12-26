import React, { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { PROVIDERS, isLocal, listModels } from './model.js'
import { ui } from './text.js'

// What to switch on before a page in the browser may talk to a local model.
const ALLOW = {
  ollama: {
    en: 'Start Ollama with this, so it lets this page in:',
    ar: 'شغّل Ollama بهالأمر عشان يسمح لهالصفحة:',
    code: () => `OLLAMA_ORIGINS=${location.origin} ollama serve`,
  },
  lmstudio: {
    en: 'In LM Studio, start the server and turn on CORS.',
    ar: 'شغّل السيرفر بـLM Studio وفعّل خيار CORS.',
  },
}

export default function Settings({ lang, value, aiReady, onSave, onClose }) {
  const T = (en, ar) => (lang === 'ar' ? ar : en)
  const t = ui(lang)
  const [s, set] = useState(value)
  const [status, setStatus] = useState(null)
  const p = PROVIDERS[s.provider]
  const allow = ALLOW[s.provider]
  const change = (k) => (e) => {
    set({ ...s, [k]: e.target.value })
    if (k === 'key') setStatus(null)
  }
  const missing = p.url && (!s.model.trim() || (p.needsKey && !s.key.trim()))

  useEffect(() => {
    const close = (e) => e.key === 'Escape' && onClose()
    addEventListener('keydown', close)
    return () => removeEventListener('keydown', close)
  }, [onClose])

  async function test() {
    setStatus({ busy: true })
    try {
      const list = await listModels(s)
      if (!s.model && list[0]) set({ ...s, model: list[0] })
      setStatus({ ok: true, list })
    } catch (e) {
      setStatus({
        error: [401, 403].includes(e.status)
          ? T('OpenRouter did not accept this key.', 'المفتاح مش مقبول.')
          : isLocal(s)
            ? T(
                `${t.providers[s.provider][0]} did not answer. Is it running?`,
                `${t.providers[s.provider][0]} ما ردّ. هو شغّال؟`,
              )
            : T('Could not connect. Try again.', 'ما زبط الاتصال، جرّب كمان.'),
      })
    }
  }

  return (
    <div
      className="nb-dialog-back"
      role="presentation"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <form
        className="nb-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="nb-settings-title"
        onSubmit={(e) => {
          e.preventDefault()
          if (!missing) onSave({ ...s, key: s.key.trim() })
        }}
      >
        <header className="nb-panel-head">
          <h2 id="nb-settings-title">{T('Who answers?', 'مين بجاوب؟')}</h2>
          <button
            type="button"
            className="nb-icon"
            onClick={onClose}
            aria-label={t.close}
          >
            <X size={18} />
          </button>
        </header>
        <fieldset className="nb-radios" aria-labelledby="nb-settings-title">
          {Object.keys(PROVIDERS).map((k) => (
            <label key={k}>
              <input
                type="radio"
                name="provider"
                value={k}
                checked={s.provider === k}
                onChange={() => {
                  set({ ...s, provider: k, model: PROVIDERS[k].model })
                  setStatus(null)
                }}
              />
              <span>
                <b>{t.providers[k][0]}</b>
                <small>{t.providers[k][1]}</small>
              </span>
            </label>
          ))}
        </fieldset>
        {s.provider === 'server' && !aiReady && (
          <p className="nb-warn">{t.aiOff}</p>
        )}
        {p.url && (
          <div className="nb-form">
            {allow && (
              <p className="nb-muted">
                {T(allow.en, allow.ar)}
                {allow.code && <code dir="ltr">{allow.code()}</code>}
              </p>
            )}
            {p.needsKey && (
              <label>
                {T('Your OpenRouter key', 'مفتاحك من OpenRouter')}
                <input
                  type="password"
                  dir="ltr"
                  autoComplete="off"
                  spellCheck={false}
                  value={s.key}
                  onChange={change('key')}
                  placeholder="sk-or-…"
                />
                <small>
                  {T(
                    'Kept in this tab only. ',
                    'بيضل بهالصفحة بس، وبينمسح لما تسكّرها. ',
                  )}
                  <a
                    href="https://openrouter.ai/keys"
                    target="_blank"
                    rel="noreferrer"
                  >
                    {T('Get a key', 'جيب مفتاح')}
                  </a>
                </small>
              </label>
            )}
            <label>
              {T('Model', 'النموذج')}
              <input
                dir="ltr"
                autoComplete="off"
                spellCheck={false}
                value={s.model}
                onChange={change('model')}
                list="nb-models"
              />
              <datalist id="nb-models">
                {status?.list?.map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
            </label>
            <div className="nb-actions">
              <button
                type="button"
                className="nb-secondary"
                onClick={test}
                disabled={status?.busy || (p.needsKey && !s.key.trim())}
              >
                {T('Test connection', 'فحص الاتصال')}
              </button>
              {status?.ok && (
                <span className="nb-good" role="status">
                  {T('Connected', 'متصل')}
                </span>
              )}
              {status?.error && (
                <span className="nb-warn" role="alert">
                  {status.error}
                </span>
              )}
            </div>
          </div>
        )}
        <div className="nb-actions nb-end">
          <button type="button" className="nb-secondary" onClick={onClose}>
            {T('Cancel', 'إلغاء')}
          </button>
          <button type="submit" className="nb-primary" disabled={!!missing}>
            {T('Save', 'حفظ')}
          </button>
        </div>
      </form>
    </div>
  )
}
