// Reads a question in English or Palestinian Arabic without a language model.
// Used only for the basic answers.

// Arabic letter variants are folded the same way in questions and patterns.
const fold = (s) =>
  s
    .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/é/g, 'e')
const R = (re) => new RegExp(fold(re.source), 'i')

const BUSINESS_WORDS = {
  cafes: R(
    /\b(cafes?|coffee ?(shops?|houses?)?)\b|كافيه|كافي|كوفي|قهوة|مقهى|مقاهي/,
  ),
  restaurants: R(
    /\b(restaurants?|diners?|falafel|shawarma)\b|مطعم|مطاعم|فلافل|شاورما/,
  ),
}
// Common businesses the page does not suggest.
const UNSUPPORTED = R(
  /\b(shoes?|footwear|sneakers|cloth(es|ing)|boutiques?|fashion|gyms?|fitness|pharmac(y|ies)|baker(y|ies)|sweets?|grocer(y|ies)|supermarkets?|mini ?markets?|book ?(shop|store)s?|stationery|juice|print(ing)?|salons?|barbers?|phones?|mobiles?|clinics?|jewel+ery|car (wash|repair)|hardware|training|tutoring|language (school|cent(er|re))|courses?|law(yers?)?|engineer(s|ing)?|architects?|real estate|property office|realtors?)\b|أحذي|حذاء|كندر|كنادر|بوط|شوزات|ملابس|أواعي|تياب|ثياب|بوتيك|جيم|نادي|نوادي|لياقة|صيدلي|مخبز|فرن|حلويات|بقال|سوبر ?ماركت|ميني ?ماركت|دكان|مكتبة|قرطاسي|عصير|طباعة|تصوير|صالون|حلاق|كوافير|جوالات|موبايل|عيادة|ذهب|مجوهرات|كراج|ميكانيك|مواد بناء|تدريب|دورات|مركز تعليم|تدريس|لغات|محام|هندس|عقار/,
)
const ORDERS = {
  fewer_competitors: R(
    /\b(few(er)?|less|low|no|avoid|without)\b[^.?!]*\b(compet\w*|rivals?)\b|منافسة أقل|منافسين أقل|(قليل|أقل|بدون|بلا|بعيد عن)[^.؟?]*منافس/,
  ),
  more_residents: R(/\b(residents|population|people live)\b|سكان|ساكنين/),
  busy_area: R(
    /\b(bus(y|ier)|crowded|downtown|cent(er|re)|market)\b|حركة|مزدحم|زحمة|عجقة|وسط البلد|السوق/,
  ),
}
const OPEN = R(
  /\b(open|start|suggest|recommend|idea|business|shop|worth)\b|أفتح|تفتح|نفتح|مشروع|محل|اقترح|تنصح|فكرة|شو ناقص/,
)
const HOW = R(
  /\bhow (do|did|does|sure|reliable)\b|\bpatterns?\b|\bwhy\b|\bproof\b|\bnear (a |the )?(universit|bank|mall|hospital|pharmac)|كيف عرفت|كيف بتعرف|من وين|أنماط|نمط|ليش|متأكد|(جنب|قرب) (الجامع|البن|المول|المستشف|الصيدلي)/,
)
const HELLO = R(/^(hi|hello|hey|salam|marhaba)\b|^(مرحبا|أهلا|هلا|السلام)/)
const HERE = R(
  /\b(here|this (place|spot|area))\b|هون|هالمكان|هالمنطقة|هاد المكان/,
)
// "Tell me about X", "What could I open here, at X?"
const PLACE = R(
  /(?:\b(?:about|at|around|on|in)\s+(?!nablus)|احكيلي عن\s+|عند\s+|بشارع\s+|قرب\s+)([^?؟.,،]{3,60})/,
)

export function parse(message) {
  const text = fold(message)
  const find = (all) => Object.keys(all).find((k) => all[k].test(text)) || null
  const business = find(BUSINESS_WORDS)
  return {
    arabic: /[\u0600-\u06FF]/.test(message),
    business,
    unsupported: !business && UNSUPPORTED.test(text),
    order: find(ORDERS),
    open: OPEN.test(text),
    how: HOW.test(text),
    hello: HELLO.test(text),
    here: HERE.test(text),
    place: text.match(PLACE)?.[1].trim() || null,
  }
}
