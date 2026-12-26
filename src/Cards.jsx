// Cards under an answer, and the card of a place on the map.
import React from 'react'
import {
  ExternalLink,
  MapPinned,
  MessageCircle,
  Repeat2,
  Store,
  Users,
  X,
} from 'lucide-react'
import { placeSub, placeTitle } from './study.js'
import {
  cap,
  fullLine,
  landmarkLine,
  nearMany,
  patternLine,
  rivalsLine,
  checkLine,
  who,
} from './plain.js'
import { busyness, details } from './tools.js'
import { cat, count, fmt, ui } from './text.js'

const Source = ({ lang, children }) => (
  <details className="nb-source">
    <summary>{ui(lang).source}</summary>
    <p>{ui(lang).sourceBody}</p>
    {children && <p>{children}</p>}
  </details>
)

// Numbered places. The business leads when the list mixes several.
function Picks({ items, lead, lang, act }) {
  return (
    <>
      <ol className="nb-places">
        {items.map((it, i) => {
          const c = act.study.at(it.point)
          const what = cap(cat(it.business, lang, true))
          return (
            <li key={it.point + it.business}>
              <button
                type="button"
                className={
                  'nb-place-row' + (act.selected === it.point ? ' nb-on' : '')
                }
                onClick={() => act.open(items, it.point)}
              >
                <span className="nb-num">{i + 1}</span>
                <span>
                  <b>{lead === 'business' ? what : placeTitle(c, lang)}</b>
                  <small>
                    {lead === 'business' && placeTitle(c, lang) + ' · '}
                    {placeSub(c, lang)}
                  </small>
                  <span className="nb-why">
                    {landmarkLine(it.because[0], lang)}
                    <br />
                    {rivalsLine(it.business, it.today, lang)}
                  </span>
                </span>
              </button>
            </li>
          )
        })}
      </ol>
      <Source lang={lang} />
    </>
  )
}

function Fits({ data, lang, act }) {
  const { items, closest } = data
  return (
    <Picks
      items={items.length ? items : [closest]}
      lead="business"
      lang={lang}
      act={act}
    />
  )
}

// How often it turned up near the landmark, with a line at the usual share.
function PatternBars({ items, lang }) {
  const ar = lang === 'ar'
  const share = (v) => Math.round(v * 100) + '%'
  return (
    <ul className="nb-bars">
      {items.map((p) => (
        <li key={p.id}>
          <span>
            {cap(who(p, lang))} {ar ? 'جنب' : 'near'} {nearMany(p, lang)}
          </span>
          <span
            className="nb-bar"
            role="img"
            aria-label={
              ar
                ? `${share(p.rate)} مقابل ${share(p.usual)} بالعادة`
                : `${share(p.rate)}, against ${share(p.usual)} usually`
            }
            title={
              ar
                ? `${p.both} من ${p.places} جامعة`
                : `${p.both} of ${p.places} universities`
            }
          >
            <i style={{ width: p.rate * 100 + '%' }} />
            <em style={{ insetInlineStart: p.usual * 100 + '%' }} />
          </span>
          <b>{share(p.rate)}</b>
        </li>
      ))}
    </ul>
  )
}

const BarsKey = ({ lang }) => (
  <p className="nb-hint nb-barskey">
    <i /> {lang === 'ar' ? 'جنب الجامعة' : 'near a university'} <em />{' '}
    {lang === 'ar'
      ? 'بأماكن بنفس الحركة بنفس المدينة'
      : 'in places just as busy in the same city'}
  </p>
)

function Patterns({ data, lang }) {
  return (
    <>
      <PatternBars items={data.items} lang={lang} />
      <BarsKey lang={lang} />
      <Source lang={lang}>{checkLine(data, lang)}</Source>
    </>
  )
}

export function Cards({ blocks, lang, act }) {
  const last = (type) => blocks.findLast((b) => b.type === type)?.data
  const places = last('places')
  const ideas = last('suggestions')
  const fits = last('fits')
  const patterns = last('patterns')
  return (
    <>
      {ideas && (
        <Picks items={ideas.items} lead="business" lang={lang} act={act} />
      )}
      {places && <Picks items={places.items} lang={lang} act={act} />}
      {fits && <Fits data={fits} lang={lang} act={act} />}
      {patterns && <Patterns data={patterns} lang={lang} />}
    </>
  )
}

const LEVEL = {
  few: ['A quiet spot', 'منطقة هادية'],
  some: ['Some businesses', 'فيها شوية مصالح'],
  many: ['A busy area', 'منطقة فيها حركة'],
  most: ['One of the busiest areas', 'من أكثر المناطق حركة'],
}

export function PlaceCard({ study, id, business, lang, number, ...on }) {
  const c = study.at(id)
  if (!c) return null
  const ar = lang === 'ar'
  const d = details(study, id)
  const fits = d.fits.sort(
    (a, b) =>
      (b.business === business) - (a.business === business) ||
      b.because[0].pattern.times - a.because[0].pattern.times,
  )
  const [best, ...rest] = fits
  const [full] = d.full
  const today = Object.entries(d.today)
  const Fact = ({ icon: Icon, children }) => (
    <li>
      <Icon size={17} aria-hidden="true" />
      <span>{children}</span>
    </li>
  )
  const level = LEVEL[busyness(d.locations)][ar ? 1 : 0]
  return (
    <aside className="nb-spot" aria-label={placeTitle(c, lang)}>
      <header>
        {number > 0 && <span className="nb-num">{number}</span>}
        <div>
          <h2>{placeTitle(c, lang)}</h2>
          <p>{placeSub(c, lang)}</p>
        </div>
        <button
          type="button"
          className="nb-icon"
          onClick={on.onClose}
          aria-label={ui(lang).close}
        >
          <X size={18} />
        </button>
      </header>
      {best && (
        <p className="nb-best">
          {ar ? 'بنصحك تفتح هون ' : 'Open here: '}
          <b>{cat(best.business, lang, true)}</b>
        </p>
      )}
      <ul className="nb-facts">
        {best?.because.slice(0, 2).map((r) => (
          <Fact key={r.pattern.id} icon={Repeat2}>
            {landmarkLine(r, lang)}
            <em>{patternLine(r.pattern, lang)}</em>
          </Fact>
        ))}
        {!best && full && (
          <Fact icon={Repeat2}>
            {fullLine(d.full, lang)}
            <em>{patternLine(full.because[0].pattern, lang)}</em>
          </Fact>
        )}
        {best && (
          <Fact icon={Store}>
            {rivalsLine(best.business, best.today, lang)}
          </Fact>
        )}
        <Fact icon={Users}>
          {level}
          {d.residents500m > 0 && (
            <em>
              {ar
                ? `حوالي ${fmt(Math.round(d.residents500m / 100) * 100)} ساكن ضمن 500 متر`
                : `About ${fmt(Math.round(d.residents500m / 100) * 100)} people live within 500 m`}
            </em>
          )}
        </Fact>
        {today.length > 0 && (
          <Fact icon={MapPinned}>
            {ar ? 'موجود هون اليوم: ' : 'Here today: '}
            {today.map(([k, n]) => count(k, n, lang)).join(ar ? '، ' : ', ')}
          </Fact>
        )}
      </ul>
      {rest.length > 0 && (
        <p className="nb-also">
          {ar ? 'وبيزبط كمان: ' : 'Also fits: '}
          {rest.map((f) => cat(f.business, lang, true)).join(ar ? '، ' : ', ')}
        </p>
      )}
      <div className="nb-actions">
        <button
          type="button"
          className="nb-secondary"
          onClick={() => on.onAsk(id)}
        >
          <MessageCircle size={16} /> {ar ? 'اسأل عنه' : 'Ask about it'}
        </button>
        <a
          className="nb-secondary"
          href={`https://www.google.com/maps/search/?api=1&query=${c.lat},${c.lon}`}
          target="_blank"
          rel="noreferrer"
        >
          Google Maps <ExternalLink size={14} />
        </a>
      </div>
    </aside>
  )
}
