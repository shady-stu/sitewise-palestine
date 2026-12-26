// Everyday wording: the reasons on the cards, the basic answers used when no
// model replies, and the next questions offered under an answer.
import { BUSINESS_KEYS, LANDMARKS, placeBare } from './study.js'
import { findPlace, runTool } from './tools.js'
import { parse } from './parse.js'
import { cat, count, fmt } from './text.js'

export const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1)

export const who = (p, lang) => cat(p.business, lang)
export const nearMany = (p, lang) => LANDMARKS[p.near][lang][1]

// "2.6 times as often" or "50% more often".
function howOften(p, lang) {
  const more = Math.round((p.times - 1) * 100)
  if (lang === 'ar')
    return p.times >= 2
      ? `${fmt(p.times, 1)} ضعف الأماكن اللي بتشبهها`
      : `أكثر بـ${more}% من أماكن بتشبهها`
  return p.times >= 2
    ? `${fmt(p.times, 1)} times as often as in similar places`
    : `${more}% more often than in similar places`
}

export function patternLine(p, lang) {
  if (lang === 'ar')
    return `${who(p, lang)} موجودة جنب ${nearMany(p, lang)} ${howOften(p, lang)}`
  return `${cap(who(p, lang))} are found near ${nearMany(p, lang)} ${howOften(p, lang)}`
}

// What the pattern looks for, at this place.
export function landmarkLine({ pattern, landmark }, lang) {
  const one = LANDMARKS[pattern.near][lang][0]
  const known = landmark[lang] || landmark.ar || landmark.en || one
  // A name in the other script keeps its own direction.
  const own = /[\u0600-\u06ff]/.test(known) === (lang === 'ar')
  const name = own ? known : `\u2068${known}\u2069`
  if (landmark.exact === 0) return lang === 'ar' ? `جوّا ${name}` : `In ${name}`
  return lang === 'ar'
    ? `${name} على بعد ${landmark.metres} متر`
    : `${cap(name)}, ${landmark.metres} m away`
}

export function rivalsLine(business, today, lang) {
  const n = today.within300
  if (lang === 'ar')
    return n
      ? `في ${count(business, n, 'ar')} ضمن 300 متر`
      : `لسا ما في ولا ${cat(business, 'ar', true)} ضمن 300 متر`
  return n
    ? `${cap(count(business, n, 'en'))} within 300 m`
    : `No ${cat(business, 'en', true)} within 300 m yet`
}

// "19 of 26 universities have a café within 250 m."
export function shareLine(p, lang) {
  const what = cat(p.business, lang, true)
  const usual = Math.round(p.usual * 100)
  return lang === 'ar'
    ? `${p.both} من ${p.places} جامعة جنبها ${what} ضمن ${p.metres} متر، يعني ${Math.round(p.rate * 100)}%. بأماكن فيها نفس الحركة بنفس المدينة: ${usual}%.`
    : `${p.both} of ${p.places} universities have a ${what} within ${p.metres} m, which is ${Math.round(p.rate * 100)}%. In places just as busy in the same city it is ${usual}%.`
}

// How the patterns were checked.
export const checkLine = ({ checked, items, sizes }, lang) => {
  const other = sizes.filter((s) => s !== items[0].metres)
  return lang === 'ar'
    ? `فحصنا ${checked} نمط وضل منهم 2 بس. الاثنين طلعوا كمان مع دوائر ${other.join(' و')} متر.`
    : `We checked ${checked} patterns and only 2 stayed. Both also show with circles of ${other.slice(0, -1).join(', ')} and ${other.at(-1)} m.`
}

// What is here already, next to what: the pattern at work.
export function fullLine(full, lang) {
  const { landmark } = full[0].because[0]
  const all = full
    .filter((f) => f.because[0].landmark === landmark)
    .map((f) => count(f.business, f.today.within300, lang))
  const by = landmarkLine(full[0].because[0], lang)
  return lang === 'ar'
    ? `${by}، وهون أصلاً في ${all.join(' و')} ضمن 300 متر`
    : `${by}, and there are already ${all.join(' and ')} within 300 m`
}

const an = (s) => (/^[aeiou]/i.test(s) ? 'an ' : 'a ') + s

function advice(study, it, lang) {
  const c = study.at(it.point)
  const place = placeBare(c, lang)
  const what = cat(it.business, lang, true)
  const { pattern } = it.because[0]
  const line = landmarkLine(it.because[0], lang)
  return lang === 'ar'
    ? `بنصحك تفتح **${what}** عند **${place}**. في ${line}، و${patternLine(pattern, lang)}. ${rivalsLine(it.business, it.today, lang)}.`
    : `Open ${an(what)} ${it.line ? 'on' : 'around'} **${place}**. ${line}. ${patternLine(pattern, lang)}. ${rivalsLine(it.business, it.today, lang)}.`
}

// A busy place for the business, and where to open the same with fewer rivals.
function quieter(study, { full, closest: it }, lang) {
  const place = placeBare(study.at(it.point), lang)
  const what = cat(it.business, lang, true)
  const same = it.sameLandmark
  const by = landmarkLine(it.because[0], lang)
  return lang === 'ar'
    ? `${fullLine(full, lang)}. لمنافسة أقل، بنصحك تفتح **${what}** عند **${place}**${same ? '، ولسا جنب نفس المكان' : `. ${by}`}. ${rivalsLine(it.business, it.today, lang)}.`
    : `${fullLine(full, lang)}. For less competition, open ${an(what)} on **${place}**${same ? ', still near it' : `. ${by}`}. ${rivalsLine(it.business, it.today, lang)}.`
}

export function nextSteps(blocks, lang) {
  const ar = lang === 'ar'
  const has = (type) => blocks?.some((b) => b.type === type)
  const T = (en, arabic) => (ar ? arabic : en)
  const steps = []
  const places = blocks?.find((b) => b.type === 'places')?.data
  if (places && places.order !== 'fewer_competitors')
    steps.push(T('I want fewer competitors', 'بدي منافسة أقل'))
  if (places && places.order !== 'busy_area')
    steps.push(T('I prefer a busier area', 'بفضّل منطقة فيها حركة أكثر'))
  if (!has('suggestions'))
    steps.push(T('What should I open, and where?', 'شو أفتح، ووين؟'))
  if (!has('patterns')) steps.push(T('How do you know?', 'كيف عرفت؟'))
  if (has('suggestions') || has('patterns'))
    steps.push(T('I want to open a café', 'بدي أفتح مقهى'))
  return steps.slice(0, 3)
}

const list = (keys, lang) =>
  keys.map((k) => cat(k, lang)).join(lang === 'ar' ? '، ' : ', ')

// Answers by fixed rules, for when no model is available.
export function basicAnswer(study, message, prior, uiLang) {
  const q = parse(message)
  const lang = q.arabic ? 'ar' : /[a-z]/i.test(message) ? 'en' : uiLang
  const T = (en, arabic) => (lang === 'ar' ? arabic : en)
  const reply = (text, name, args) => {
    const results = name ? [{ name, args, ...runTool(study, name, args) }] : []
    return {
      text: [typeof text === 'function' ? text(results[0].data) : text],
      lang,
      ...fromResults(results, prior),
    }
  }
  // "Here, at Rafidia Street" is the tapped point, not the whole street.
  const tapped = q.here && prior.selected
  const named =
    !tapped && q.place && findPlace(study, q.place, 1).items?.[0].point
  const here = tapped || named

  if (q.unsupported)
    return reply(
      T(
        `I don't suggest places for that one. I can for these: ${list(BUSINESS_KEYS, lang)}.`,
        `هاد النوع ما بقترح إله أماكن. بقدر أساعدك بهدول: ${list(BUSINESS_KEYS, lang)}.`,
      ),
    )
  if (q.how)
    return reply(
      (d) =>
        T(
          `We drew a 250 m circle around every university in ${d.cities} cities. ${shareLine(d.items[0], lang)}`,
          `رسمنا دائرة 250 متر حوالين كل جامعة بـ${d.cities} مدينة. ${shareLine(d.items[0], lang)}`,
        ),
      'patterns',
      q.business ? { business: q.business } : {},
    )
  if (here && (q.open || q.here || named) && !q.business)
    return reply(
      (d) =>
        d.items.length
          ? advice(study, d.items[0], lang)
          : d.full.length
            ? quieter(study, d, lang)
            : T(
                `Nothing stands out right here. The closest good spot is ${d.closest.metres} m away. ${advice(study, d.closest, lang)}`,
                `هون بالزبط ما طلع إشي قوي. أقرب مكان منيح على بعد ${d.closest.metres} متر. ${advice(study, d.closest, lang)}`,
              ),
      'what_fits_here',
      { point: here },
    )
  const business = q.business || (q.order && prior.business)
  if (business)
    return reply(
      (d) => advice(study, d.items[0], lang),
      'places_for_business',
      {
        business,
        ...(q.order && { order: q.order }),
      },
    )
  if (q.hello)
    return reply(
      T(
        'Hi! Tell me what you want to open, or ask me to suggest something.',
        'أهلين! احكيلي شو بدك تفتح، أو خليني أقترح عليك.',
      ),
    )
  if (q.open)
    return reply((d) => advice(study, d.items[0], lang), 'suggest_business', {})
  return reply(
    T(
      `I can suggest what to open and where, or find places for one of these: ${list(BUSINESS_KEYS, lang)}.`,
      `بقدر أقترح عليك شو تفتح ووين، أو ألاقيلك مكان لواحد من هدول: ${list(BUSINESS_KEYS, lang)}.`,
    ),
  )
}

// Turns lookups into cards, the map view and what the next question builds on.
export function fromResults(results, state) {
  const blocks = []
  let next = { ...state }
  let view = null
  for (const { name, data, view: shown } of results) {
    if (data.error) continue
    // Looking a place up is a step on the way, not an answer.
    if (shown && (name !== 'find_place' || !view))
      view = name === 'find_place' ? shown : { ...shown }
    const points = data.items?.map((i) => i.point)
    if (name === 'suggest_business') {
      blocks.push({ type: 'suggestions', data })
      next = { business: null, shortlist: points, selected: null }
    } else if (name === 'places_for_business') {
      blocks.push({ type: 'places', data })
      next = { business: data.business, shortlist: points, selected: null }
    } else if (name === 'what_fits_here') {
      blocks.push({ type: 'fits', data })
      next = { ...next, selected: data.point }
    } else if (name === 'patterns') blocks.push({ type: 'patterns', data })
    else if (name === 'place_details') next = { ...next, selected: data.point }
  }
  return { blocks, view, state: next }
}
