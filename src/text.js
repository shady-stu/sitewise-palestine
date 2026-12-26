// English and Palestinian Arabic wording for the Nablus app.
import { BUSINESSES } from './study.js'

export const fmt = (n, d = 0) =>
  n == null
    ? '–'
    : Number(n).toLocaleString('en-US', {
        maximumFractionDigits: d,
        minimumFractionDigits: 0,
      })

export const cat = (k, lang, one = false) =>
  BUSINESSES[k]?.[
    lang === 'ar' ? (one ? 'arOne' : 'ar') : one ? 'one' : 'en'
  ] ?? k

// "3 cafés", with the Arabic dual and plurals.
export function count(k, n, lang) {
  const b = BUSINESSES[k]
  if (lang !== 'ar') return `${fmt(n)} ${n === 1 ? b.one : b.en}`
  if (n === 1) return `${b.arOne} واحد`
  if (n === 2) return b.arTwo
  return n <= 10 ? `${n} ${b.arFew}` : `${fmt(n)} ${b.arOne}`
}

const UI = {
  en: {
    title: 'Sitewise Palestine',
    subtitle: 'Nablus',
    placeholder: 'What do you want to open?',
    send: 'Send',
    language: 'العربية',
    languageLabel: 'Switch to Arabic',
    newChat: 'Start over',
    welcomeTitle: 'What should I open in Nablus?',
    welcomeBody:
      'Cafés and restaurants gather near universities. We found the streets in Nablus that still have room.',
    suggest: 'Suggest a business and a place',
    suggestAsk: 'What should I open, and where?',
    haveIdea: 'I know what I want to open',
    openAsk: (what) => `I want to open a ${what}. Where should I open it?`,
    shops: {
      cafes: 'Café',
      restaurants: 'Restaurant',
    },
    pick: 'What fits a place I pick?',
    pickHint: 'Tap any place on the map',
    askHere: (where) => `What could I open here, at ${where}?`,
    askPlace: (where) => `Tell me about ${where}`,
    source: 'Where does this come from?',
    sourceBody: 'The 2017 business census and public maps from December 2026.',
    keyPlaces: 'suggested places',
    keyMarks: 'what they are near',
    keyShops: (what) => `${what} today`,
    aiOff: 'AI chat is off on this server, so answers are basic.',
    aiSettings: 'Who answers',
    providers: {
      server: ['OpenAI', 'GPT-6 Luna on our key. Ready to use.'],
      openrouter: ['OpenRouter', 'Any model, on your own key.'],
      ollama: ['Ollama', 'A model on this computer.'],
      lmstudio: ['LM Studio', 'A model on this computer.'],
      local: ['No AI', 'Short ready-made answers.'],
    },
    badKey: 'OpenRouter did not accept the key, so this is a basic reply.',
    noCredit:
      'The OpenRouter key has no credit left, so this is a basic reply.',
    stop: 'Stop',
    flat: 'Flat map',
    tilt: '3D map',
    clearSelection: 'Clear selection',
    thinking: 'Looking around Nablus…',
    close: 'Close',
    contextChip: 'About',
    error: 'Something went wrong. Try again.',
    modelFallback: 'The AI did not answer, so this is a basic reply.',
  },
  ar: {
    title: 'سايت وايز فلسطين',
    subtitle: 'نابلس',
    placeholder: 'شو بدك تفتح؟',
    send: 'إرسال',
    language: 'English',
    languageLabel: 'التحويل للإنجليزية',
    newChat: 'من جديد',
    welcomeTitle: 'شو أفتح بنابلس؟',
    welcomeBody:
      'المقاهي والمطاعم بتكثر جنب الجامعات. لقينالك الشوارع بنابلس اللي لسا فيها مجال.',
    suggest: 'اقترح عليّ مشروع ومكان',
    suggestAsk: 'شو أفتح، ووين؟',
    haveIdea: 'بعرف شو بدي أفتح',
    openAsk: (what) => `بدي أفتح ${what}، وين أفتحه؟`,
    shops: {
      cafes: 'مقهى',
      restaurants: 'مطعم',
    },
    pick: 'شو بيزبط بمكان أختاره؟',
    pickHint: 'اكبس على أي مكان بالخريطة',
    askHere: (where) => `شو ممكن أفتح هون، عند ${where}؟`,
    askPlace: (where) => `احكيلي عن ${where}`,
    source: 'من وين هالمعلومات؟',
    sourceBody:
      'من تعداد المصالح سنة 2017 ومن الخرائط العامة بكانون الأول 2026.',
    keyPlaces: 'الأماكن المقترحة',
    keyMarks: 'شو جنبها',
    keyShops: (what) => `${what} اليوم`,
    aiOff: 'الذكاء الاصطناعي مش مفعّل على هالخادم، فالأجوبة بسيطة.',
    aiSettings: 'مين بجاوب',
    providers: {
      server: ['OpenAI', 'GPT-6 Luna على مفتاحنا، جاهز.'],
      openrouter: ['OpenRouter', 'أي نموذج، على مفتاحك إنت.'],
      ollama: ['Ollama', 'نموذج على هالجهاز.'],
      lmstudio: ['LM Studio', 'نموذج على هالجهاز.'],
      local: ['بدون AI', 'أجوبة قصيرة جاهزة.'],
    },
    badKey: 'OpenRouter ما قبل المفتاح، فهاد جواب بسيط.',
    noCredit: 'خلص رصيد مفتاح OpenRouter، فهاد جواب بسيط.',
    stop: 'وقّف',
    flat: 'خريطة مسطّحة',
    tilt: 'خريطة 3D',
    clearSelection: 'إلغاء التحديد',
    thinking: 'عم بدوّر بنابلس…',
    close: 'إغلاق',
    contextChip: 'عن',
    error: 'صار خطأ، جرّب كمان مرة.',
    modelFallback: 'الذكاء الاصطناعي ما ردّ، فهاد جواب بسيط.',
  },
}
export const ui = (lang) => UI[lang === 'ar' ? 'ar' : 'en']
