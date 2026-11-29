const SEARCH_INTENT = /ابحث|بحث\\s+عن|دور(?:ي)?|شوف|شوفي|هات(?:ي)?\\s+(?:لي\\s+)?مصادر|على\\s+(?:النت|الويب|الإنترنت|الانترنت)|آخر\\s+(?:الأخبار|الاخبار|التطورات)|اخر\\s+(?:الأخبار|الاخبار|التطورات)|اخبار|أخبار|التطورات|سعر|أسعار|اسعار|بكام|قارن|مقارنة|قارنلي|قارن\\s+لي/i;
const RECENT_WINDOW = /(?:آخر|اخر)\\s*(?:سبع(?:ة)?|7)\\s*(?:أيام|ايام|يوم)|(?:آخر|اخر)\\s*(?:أسبوع|اسبوع)|الأسبوع\\s+ده|الاسبوع\\s+ده|آخر\\s+أسبوع/i;
function normalizeArabic(value) {
  return String(value || "").toLowerCase()
    .normalize("NFKC")
    .replace(/[\\u064B-\\u065F\\u0670\\u0640]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/\\s+/g, " ")
    .trim();
}
function detectCompany(value) {
  const text = normalizeArabic(value);
  if (/\\bopen\\s*ai\\b|openai|اوبن\\s*اي\\s*اي|اوبن\\s*ايه\\s*اي/.test(text)) return "OpenAI";
  if (/anthropic|انثروبيك/.test(text)) return "Anthropic";
  if (/google|جوجل/.test(text)) return "Google";
  if (/microsoft|مايكروسوفت/.test(text)) return "Microsoft";
  if (/nvidia|نفيديا/.test(text)) return "NVIDIA";
  if (/\\bmeta\\b|ميتا/.test(text)) return "Meta";
  return "";
}
export function isLiveSearchRequest(currentText, priorUserTurns = []) {
  if (SEARCH_INTENT.test(normalizeArabic(currentText))) return true;
  const hasPriorSearch = priorUserTurns.some((turn) => SEARCH_INTENT.test(normalizeArabic(turn)) || RECENT_WINDOW.test(normalizeArabic(turn)));
  return hasPriorSearch && Boolean(detectCompany(currentText));
}
export function buildLiveSearchQuery(currentText, priorUserTurns = []) {
  const current = String(currentText || "").trim();
  const company = detectCompany(current);
  const recent = RECENT_WINDOW.test(normalizeArabic(current)) ||
    priorUserTurns.some((turn) => RECENT_WINDOW.test(normalizeArabic(turn)));
  if (company) return company + " latest news" + (recent ? " when:7d" : "");
  let query = current
    .replace(/^(?:يا\\s*)?سولينا[،,: \\s]*/i, "")
    .replace(/^(?:من فضلك\\s*)?(?:اعملي?|ابحثي?|ابحث|دوري?|دور|شوفي|شوف)\\s*(?:لي\\s*)?(?:انت\\s*)?/i, "")
    .replace(/^(?:عن|بحث\\s+عن|على\\s+(?:النت|الويب|الإنترنت|الانترنت))\\s*/i, "")
    .replace(/(?:هات(?:ي)?\\s+(?:لي\\s+)?(?:خمس|خمسة|5)\\s+(?:اخبار|أخبار|مصادر)).*$/i, "")
    .replace(/(?:و)?(?:اذكر(?:ي)?|ذكور|قول(?:ي)?)\\s+(?:التاريخ|تاريخ).*$/i, "")
    .replace(/(?:واشرح(?:ي)?|اشرح(?:ي)?|اشرحي)\\s+لي\\s+.*$/i, "")
    .replace(/\\s+/g, " ")
    .trim();
  if (recent && !/when:7d/.test(query)) query += " when:7d";
  return query.slice(0, 220) || current.slice(0, 220);
}
