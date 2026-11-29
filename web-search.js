const SEARCH_INTENT = /ابحث|ابحثي|بحث\s+عن|تبحث|تبحثي|عايز(?:ك)?\s+تبحث|دور(?:ي)?|شوف|شوفي|هات(?:ي)?\s+(?:لي\s+)?مصادر|على\s+(?:النت|الويب|الإنترنت|الانترنت)|اخر\s+(?:الاخبار|التطورات|الاصدارات)|اخبار|التطورات|احدث|اصدارات|سعر|اسعار|بكام|قارن|مقارنة|قارنلي|قارن\s+لي/i;
const RECENT_WINDOW = /اخر\s*(?:سبع(?:ه)?|7)\s*(?:ايام|يوم)|اخر\s*(?:اسبوع)|الاسبوع\s+ده|اخر\s+اسبوع/i;
function normalizeArabic(value) {
  return String(value || "").toLowerCase().normalize("NFKC")
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه")
    .replace(/\s+/g, " ").trim();
}
function detectCompany(value) {
  const text = normalizeArabic(value);
  if (/\bopen\s*ai\b|open\s*اي\s*اي|openai|اوبن\s*اي\s*اي|اوبن\s*ايه\s*اي/.test(text)) return "OpenAI";
  if (/anthropic|انثروبيك/.test(text)) return "Anthropic";
  if (/google|جوجل/.test(text)) return "Google";
  if (/microsoft|مايكروسوفت/.test(text)) return "Microsoft";
  if (/nvidia|نفيديا/.test(text)) return "NVIDIA";
  if (/\bmeta\b|ميتا/.test(text)) return "Meta";
  if (/gemini|جيميناي/.test(text)) return "Gemini";
  if (/claude|كلود/.test(text)) return "Claude";
  return "";
}
export function isLiveSearchRequest(currentText, priorUserTurns = []) {
  const current = normalizeArabic(currentText);
  if (SEARCH_INTENT.test(current)) return true;
  const hasPriorSearch = priorUserTurns.some((turn) => SEARCH_INTENT.test(normalizeArabic(turn)) || RECENT_WINDOW.test(normalizeArabic(turn)));
  return hasPriorSearch && Boolean(detectCompany(current));
}
export function buildLiveSearchQuery(currentText, priorUserTurns = []) {
  const current = String(currentText || "").trim();
  const normalized = normalizeArabic(current);
  const company = detectCompany(current);
  const recent = RECENT_WINDOW.test(normalized) ||
    priorUserTurns.some((turn) => RECENT_WINDOW.test(normalizeArabic(turn)));
  if (company) {
    const asksReleases = /احدث\s+الاصدارات|الاصدارات\s+الجديده|latest\s+release/i.test(normalized);
    const topic = asksReleases ? " latest releases and developments" : " latest news and developments";
    return company + topic + (recent ? " when:7d" : "");
  }
  if (/(?:اي|أي)\s+اخبار|على\s+(?:اي|أي)\s+اخبار|اخبار\s+عامه|اخر\s+الاخبار|احدث\s+الاخبار/.test(normalized)) {
    return "latest news" + (recent ? " when:7d" : "");
  }
  let query = current
    .replace(/^(?:يا\s*)?سولينا[،,: \s]*/i, "")
    .replace(/^(?:انا\s*)?(?:عايز(?:ك)?\s*)?(?:من\s+فضلك\s*)?(?:اعملي?|ابحثي?|ابحث|تبحثي?|تبحث|دوري?|دور|شوفي|شوف)\s*(?:لي\s*)?(?:انت\s*)?/i, "")
    .replace(/^(?:عن|بحث\s+عن|على\s+(?:النت|الويب|الإنترنت|الانترنت))\s*/i, "")
    .replace(/(?:هات(?:ي)?\s+(?:لي\s+)?(?:خمس|خمسة|5)\s+(?:اخبار|أخبار|مصادر)).*$/i, "")
    .replace(/(?:و)?(?:اذكر(?:ي)?|ذكور|قول(?:ي)?)\s+(?:التاريخ|تاريخ).*$/i, "")
    .replace(/(?:واشرح(?:ي)?|اشرح(?:ي)?|اشرحي)\s+لي\s+.*$/i, "")
    .replace(/(?:وعرف(?:ي)?ها\s+لي|وعرفني\s+لي|عرف(?:ي)?ني\s+.*)$/i, "")
    .replace(/^(?:على\s+الويب\s+)?على\s+(?:اي|أي)\s+اخبار$/i, "latest news")
    .replace(/\s+/g, " ").trim();
  if (/^(?:على\s+الويب|على\s+النت|الويب|النت)$/i.test(normalizeArabic(query))) query = "latest news";
  if (recent && !/when:7d/.test(query)) query += " when:7d";
  return query.slice(0, 220) || (recent ? "latest news when:7d" : "latest news");
}
