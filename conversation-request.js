const PAST_CONVERSATION_REFERENCE_PATTERNS = [
  /(?:كنا\s+(?:بنتكلم|اتكلمنا|نتكلم)|(?:الموضوع|الحوار)\s+(?:اللي\s+)?كنا\s+بنتكلم)/u,
  /(?:المرة\s+(?:اللي\s+)?(?:فاتت|السابقة)|(?:آخر|اخر)\s+مرة)/u,
  /(?:الموضوع|الحوار)\s+(?:اللي\s+)?(?:فات|السابق)/u,
  /(?:آخر|اخر)\s+(?:محادثة|حاجة|رد)/u,
  /(?:قولي|عيدي|اعيدي|كرري|كرر).{0,70}(?:الرد|الكلام).{0,50}(?:تاني|ثاني|مرة\s+تانية|مرة\s+ثانية)|(?:الرد|الكلام).{0,60}(?:اللي\s+فات|السابق|اللي\s+قلتيه|اللي\s+رديتيه)/u,
  /(?:(?:آخر|اخر)\s+محادثة|المحادثة\s+(?:اللي\s+)?(?:فاتت|السابقة))/u,
  /(?:وقفنا\s+(?:فين|عند)|من\s+حيث\s+وقفنا)/u,
  /(?:نرجع|ارجع|ارجعي|رجعني|رجعيني)\s+(?:للموضوع|لموضوع|للمحادثة|لمحادثة)/u,
  /(?:فاكر(?:ة|ه|اه)?|تفتكر(?:ي|ه)?)\s+(?:احنا\s+)?كنا\s+(?:بنتكلم|اتكلمنا|نتكلم)/u,
  /(?:فاكر(?:ة|ه|اه)?|تفتكر(?:ي|ه)?)\s+(?:لما|إننا|اننا)\s+(?:اتكلمنا|كنا\s+بنتكلم|ناقشنا|قولنا)/u,
  /(?:سالتك|سالتيني|قلتلك|قولتلك)\s+(?:قبل|المرة)/u,
  /كنت\s+(?:بسالك|سالتك|بتكلم|بقولك).{0,120}(?:قبل|الاسم|الحاجة)/u,
  /(?:سالتك|سالتيني|قلتلك|قولتلك).{0,100}(?:قبل|الاسم|الحاجة)/u,
  /قبل\s+ما\s+(?:اقولك|اقول\s+لك).{0,100}(?:الاسم|الحاجة|الكلمة)/u,
];

export function shouldSearchConversationArchive(value) {
  const text = String(value ?? "")
    .normalize("NFKC")
    .replace(/[\u064B-\u065F\u0670]/g, "")
    .replace(/[ـ]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/\s+/g, " ")
    .trim();
  return Boolean(text) && PAST_CONVERSATION_REFERENCE_PATTERNS.some((pattern) => pattern.test(text));
}

/**
 * Detect requests that need fresh external facts without treating casual
 * references to today/now as a research request.
 */
export function shouldSearchCurrentInformation(value) {
  const text = String(value ?? "")
    .normalize("NFKC")
    .replace(/[\u064B-\u065F\u0670]/g, "")
    .replace(/[ـ]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/[،,.!؟?؛…]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!text) return false;

  const explicitResearch = /(?<![\p{L}\p{N}_])(?:ابحثي?|بحث|دوري?)(?![\p{L}\p{N}_])|على النت|على الانترنت|الانترنت|اخر الاخبار|احدث الاخبار/u.test(text);
  if (explicitResearch) return true;

  const dynamicDataTopic = /(?:سعر|اسعار|طقس|درجة الحرارة|نتيجة|مباراة|بورصة|دولار|يورو|ذهب|سهم|اسهم)(?![\p{L}\p{N}_])/u.test(text);
  const newsTopic = /(?:اخبار|اخر التطورات|احدث التطورات|اخر المستجدات|احدث المستجدات)(?![\p{L}\p{N}_])/u.test(text);
  const roleQuestion = /(?:رئيس|وزير|محافظ)(?![\p{L}\p{N}_])/u.test(text)
    && /(?:مين|من|ايه|ما|ماذا|هل)(?![\p{L}\p{N}_])/u.test(text);
  const currentTimeCue = /(?:دلوقتي|حاليا|النهارده|اليوم|الان|بكره|غدا|هذا الاسبوع|الاسبوع ده|هذا الشهر|الشهر ده)(?![\p{L}\p{N}_])/u.test(text);
  const questionCue = /(?:مين|من|ايه|ما|ماذا|فين|اين|امتى|متى|كام|كم|قد\s+ايه|ازاي|كيف|هل)(?![\p{L}\p{N}_])/u.test(text);
  const asksWhatIsHappening = /(?:ايه|ماذا).{0,60}(?:اللي\s+)?(?:بيحصل|حصل|يحدث)|(?:بيحصل|حصل|يحدث).{0,60}(?:ايه|ماذا)/u.test(text);

  return dynamicDataTopic || newsTopic || roleQuestion
    || (currentTimeCue && (questionCue || /(?:طقس|جو|حرارة)(?![\p{L}\p{N}_])/u.test(text)))
    || asksWhatIsHappening;
}

export function shouldPlanToolRequest(value, hasCurrentBusinessMetrics = false) {
  if (hasCurrentBusinessMetrics) return true;
  const text = String(value ?? "");
  if (!text.trim()) return false;

  const refersToPastConversation = shouldSearchConversationArchive(text);
  const asksSavedMemory = !refersToPastConversation && /(?:فاكر(?:ة|ه|اه)?|تفتكر(?:ي|ه)?|افتكر(?:ي)?)(?![\p{L}\p{N}_])(?!\s+(?:كنا|احنا|إحنا|الموضوع|المرة|آخر|اخر|وقفنا|اللي\s+كنا|(?:ايه|إيه)\s+كنا))/iu.test(text);
  const asksExplicitTool = !refersToPastConversation && /(?:الوقت|الساعة|التاريخ|مواقيت|صلاة|الفجر|الظهر|العصر|المغرب|العشاء|ذكرين[ىي]|فكرين[ىي]|منبه|تذكير|احفظ|خلي(?:كي)? فاكر|سجلي|امسح|احذف|الغ[ىي]|الغي|إلغاء|عدل|صحح|غير(?:ي)?\s+(?:الرقم|رقم|الميزانية|ميزانية|المعلومة|المعلومات|القيمة|القيمه|اسم|الاسم|العنوان|كلمة|الكلمة|الملاحظة|الملاحظات|المشروع))/iu.test(text);
  return asksSavedMemory || asksExplicitTool || shouldSearchCurrentInformation(text);
}

/**
 * Convert the UI's rich prompt stack into the strict chat API contract:
 * exactly one leading system message, at most 23 dialogue messages, and a user
 * message last. Supplemental system guidance is merged instead of rejected.
 */
export function prepareConversationRequestMessages(input) {
  if (!Array.isArray(input)) return null;
  const systemParts = [];
  const dialogue = [];

  for (const item of input) {
    if (!item || typeof item !== "object" || typeof item.content !== "string") return null;
    if (item.role === "system") {
      if (item.content.trim()) systemParts.push(item.content);
      continue;
    }
    if (item.role !== "user" && item.role !== "assistant") return null;
    const content = item.content.slice(-12000);
    if (item.role === "user" && !content.trim()) return null;
    if (content.trim()) dialogue.push({ role: item.role, content });
  }

  if (!systemParts.length || !dialogue.length) return null;
  const systemContent = systemParts.join("\n\n").slice(0, 24000);
  const recentDialogue = dialogue.slice(-23);
  if (recentDialogue[recentDialogue.length - 1]?.role !== "user") return null;

  let total = systemContent.length + recentDialogue.reduce((sum, item) => sum + item.content.length, 0);
  while (total > 220000 && recentDialogue.length > 1) {
    total -= recentDialogue.shift().content.length;
  }
  // The message-count cap or character-budget trim can drop a user's turn
  // while leaving its assistant reply at the front. Always keep the window user-first.
  while (recentDialogue.length > 1 && recentDialogue[0].role === "assistant") {
    total -= recentDialogue.shift().content.length;
  }
  if (total > 220000) return null;

  return [{ role: "system", content: systemContent }, ...recentDialogue];
}
