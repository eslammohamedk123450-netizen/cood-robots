const ARABIC_DIGITS = "٠١٢٣٤٥٦٧٨٩";
const SPOKEN_NUMBERS = {
  "واحد":"1", "واحدة":"1", "اتنين":"2", "اثنين":"2", "تلاتة":"3", "ثلاثة":"3",
  "اربعة":"4", "أربعة":"4", "خمسة":"5", "خمس":"5", "ستة":"6", "سبعة":"7",
  "تمانية":"8", "تمنية":"8", "ثمانية":"8", "تسعة":"9", "عشرة":"10",
  "حداشر":"11", "احداشر":"11", "اتناشر":"12", "اثناشر":"12", "عشرين":"20", "تلاتين":"30", "ثلاثين":"30", "اربعين":"40", "أربعين":"40", "خمسة واربعين":"45", "خمسة وأربعين":"45", "خمس واربعين":"45", "خمس وأربعين":"45", "خمسين":"50"
};
export function normalizeTaskText(value) {
  return String(value || "").replace(/[٠-٩]/g, digit => String(ARABIC_DIGITS.indexOf(digit)))
    .replace(/[ًٌٍَُِّْـ]/g, "")
    .replace(/[،.!؟?؛,]/g, " ").replace(/\s+/g, " ").trim().toLocaleLowerCase("ar")
    .replace(/(^|\s)(?:سو\s*لينا|سولي\s*نا|سوليينا|سولينه|سولينا|سيلينه|سيلينا|سلينا|سيليا|solina)(?=$|\s)/giu, "$1سولينا")
    .replace(/\s+/g, " ").trim();
}
function nextClockTime(hour, minute, dayPart, explicitDay, now) {
  let hours = hour;
  if (dayPart && /مساء|بالليل|ليل/.test(dayPart) && hours < 12) hours += 12;
  if (dayPart && /صباح|الصبح/.test(dayPart) && hours === 12) hours = 0;
  if (hours > 23 || minute > 59) return null;
  const target = new Date(now);
  target.setSeconds(0, 0);
  target.setHours(hours, minute, 0, 0);
  if (explicitDay === "tomorrow") target.setDate(target.getDate() + 1);
  else if (explicitDay === "afterTomorrow") target.setDate(target.getDate() + 2);
  else if (target.getTime() <= now.getTime() && !dayPart && hours > 0 && hours < 12) {
    const afternoon = new Date(target);
    afternoon.setHours(hours + 12, minute, 0, 0);
    if (afternoon.getTime() > now.getTime()) return afternoon;
    target.setDate(target.getDate() + 1);
  } else if (target.getTime() <= now.getTime()) target.setDate(target.getDate() + 1);
  return target;
}
function parseSchedule(text, now = new Date()) {
  if (/(?:بعد|كمان)\s+شويه|بعد\s+شوية|بعد\s+قليل/.test(text)) return new Date(now.getTime() + 5 * 60 * 1000);
  if (/بعد\s+(?:نص|نصف)\s+(?:ساعه|ساعة)/.test(text)) return new Date(now.getTime() + 30 * 60 * 1000);
  if (/بعد\s+ربع\s+(?:ساعه|ساعة)/.test(text)) return new Date(now.getTime() + 15 * 60 * 1000);
  if (/بعد\s+(?:دقيقتين|دقيقتان)/.test(text)) return new Date(now.getTime() + 2 * 60 * 1000);
  if (/بعد\s+(?:ثلاث\s+دقايق|ثلاث\s+دقائق)/.test(text)) return new Date(now.getTime() + 3 * 60 * 1000);
  const fiveRelative = text.match(/بعد\s+(?:خمس|خمسة)(?:\s+(دقايق|دقائق|دقيقه|دقيقة|ساعات|ساعة|ساعه))?/);
  if (fiveRelative) return new Date(now.getTime() + 5 * (/ساع/.test(fiveRelative[1] || "") ? 60 * 60 * 1000 : 60 * 1000));
  if (/بعد\s+(?:عشر\s+دقايق|عشر\s+دقائق)/.test(text)) return new Date(now.getTime() + 10 * 60 * 1000);
  if (/بعد\s+(?:دقيقه|دقيقة)(?:\s+واحده|\s+واحدة)?/.test(text)) return new Date(now.getTime() + 60 * 1000);
  if (/بعد\s+ساعتين/.test(text)) return new Date(now.getTime() + 2 * 60 * 60 * 1000);
  if (/بعد\s+(?:ساعه|ساعة)/.test(text)) return new Date(now.getTime() + 60 * 60 * 1000);
  const spokenRelative = text.match(/بعد\s+(واحد|واحدة|واحده|اتنين|اثنين|تلاتة|تلاته|ثلاثة|ثلاثه|اربعة|أربعة|اربعه|خمسة|خمس|ستة|سته|سبعة|سبعه|تمانية|تمنية|ثمانية|تسعة|تسعه|عشرة|عشره|حداشر|احداشر|اتناشر|اثناشر)(?:\s+(دقايق|دقائق|دقيقه|دقيقة|ساعات|ساعة|ساعه))?/);
  if (spokenRelative) {
    const amount = Number(SPOKEN_NUMBERS[spokenRelative[1]]);
    const isHours = /ساع/.test(spokenRelative[0]);
    if (amount > 0) return new Date(now.getTime() + amount * (isHours ? 60 * 60 * 1000 : 60 * 1000));
  }
  const relative = text.match(/بعد\s+(\d+)\s*(دقيقه|دقيقة|دقائق|دقايق|ساعه|ساعة|ساعات)/);
  if (relative) {
    const amount = Number(relative[1]);
    const ms = /ساع/.test(relative[2]) ? amount * 60 * 60 * 1000 : amount * 60 * 1000;
    if (amount > 0 && amount <= 10000) return new Date(now.getTime() + ms);
  }
  const clockText = text.replace(/خمسة\s+وأ?ربعين|خمس\s+وأ?ربعين/g, "45").replace(/(^|\s)(واحده|واحد|واحدة|اتنين|اثنين|تلاته|تلاتة|ثلاثه|ثلاثة|ثلاث|اربعه|اربعة|أربعة|خمسه|خمسة|خمس|سته|ستة|سبعه|سبعة|تمانيه|تمانية|تمنية|ثمانية|تسعه|تسعة|عشره|عشرة|حداشر|احداشر|اتناشر|اثناشر|عشرين|تلاتين|ثلاثين|اربعين|أربعين|خمسين)(?=$|\s)/g,
    (all, prefix, word) => prefix + (SPOKEN_NUMBERS[word] || word));
  // Normalize common spoken clock fractions before matching the hour/minute pair.
  let normalizedClock = clockText
    .replace(/(\d{1,2})\s+و?\s*(?:نص|نصف)/g, "$1 و 30")
    .replace(/(\d{1,2})\s+و?\s*ربع/g, "$1 و 15")
    .replace(/(\d{1,2})\s+(?:إلا|الا)\s+(?:ربع|15)/g, (_, hour) => String((Number(hour) + 23) % 24) + " و 45");

  const spokenClock = normalizedClock.match(/(?:الساعه\s*|الساعة\s*)?(\d{1,2})\s+و\s*(\d{1,2})\s*(?:دقيقه|دقيقة)?\s*(صباحا|صباح|الصبح|مساء|بالليل|ليل)?/);
  const match = spokenClock || normalizedClock.match(/(?:الساعه\s*|الساعة\s*)?(\d{1,2})(?::(\d{2}))?\s*(صباحا|صباح|الصبح|مساء|بالليل|ليل)?/);
  if (!match) return null;
  const hour = Number(match[1]), minute = Number(spokenClock ? match[2] : (match[2] || 0)), dayPart = (spokenClock ? match[3] : match[3]) || "";
  if (hour > 23 || minute > 59) return null;
  const day = /بعد بكره|بعد بكرة|بعد غد/.test(text) ? "afterTomorrow" : /بكره|بكرة|غدا/.test(text) ? "tomorrow" : null;
  let date = nextClockTime(hour, minute, dayPart, day, now);
  const weekdays = [
    { pattern: /(?:^|\s)(?:يوم\s+)?(?:ال)?سبت(?=$|\s)/u, day: 6 },
    { pattern: /(?:^|\s)(?:يوم\s+)?(?:الأحد|الاحد|حد)(?=$|\s)/u, day: 0 },
    { pattern: /(?:^|\s)(?:يوم\s+)?(?:الاثنين|الإثنين|الاتنين)(?=$|\s)/u, day: 1 },
    { pattern: /(?:^|\s)(?:يوم\s+)?(?:الثلاثاء|التلات)(?=$|\s)/u, day: 2 },
    { pattern: /(?:^|\s)(?:يوم\s+)?(?:الأربعاء|الاربعاء)(?=$|\s)/u, day: 3 },
    { pattern: /(?:^|\s)(?:يوم\s+)?(?:الخميس)(?=$|\s)/u, day: 4 },
    { pattern: /(?:^|\s)(?:يوم\s+)?(?:الجمعة|جمعه|جمعة)(?=$|\s)/u, day: 5 },
  ];
  const requestedWeekday = weekdays.find((item) => item.pattern.test(text));
  if (date && requestedWeekday) {
    const nowDay = now.getDay();
    let daysAhead;
    if (/(?:الأسبوع|الاسبوع)\s+(?:الجاي|القادم|المقبل)/u.test(text)) {
      const daysToNextSaturday = (6 - nowDay + 7) % 7 || 7;
      const weekdayOffsetFromSaturday = (requestedWeekday.day - 6 + 7) % 7;
      daysAhead = daysToNextSaturday + weekdayOffsetFromSaturday;
    } else {
      daysAhead = (requestedWeekday.day - nowDay + 7) % 7;
      const sameDayCandidate = new Date(now);
      sameDayCandidate.setHours(date.getHours(), date.getMinutes(), 0, 0);
      if (daysAhead === 0 && sameDayCandidate.getTime() <= now.getTime()) daysAhead = 7;
    }
    const weekdayDate = new Date(now);
    weekdayDate.setDate(weekdayDate.getDate() + daysAhead);
    weekdayDate.setHours(date.getHours(), date.getMinutes(), 0, 0);
    date = weekdayDate;
  }
  return date && date > now ? date : null;
}
function stripCommandWords(text) {
  return text.replace(/(?:يا\s*)?(?:سولينا|سيلينا|سلينا|سولينه|سيلينه|سولي\s*نا)/g, " ").replace(/ورايا/g, " ")
    .replace(/^(?:(?:إن|ان)\s+)?(?:أنا|انا)\s+/g, " ")
    .replace(/\b(?:إن|ان)\s+(?:أنا|انا)\b/g, " ")
    .replace(/(^|\s)(?:من\s+فضلك|لو\s+سمحتي|لو\s+سمحت|ممكن|عايزك|عاوزك|اعملي|اعمل|سجلي|سجل|ضيفي|ضيف|فكريني|فكرني|ذكريني|ذكرني|صحيني|صحييني|اصحيني|اصحى|صحينيلي|صحينى|منبه|المنبه|تذكير|تذكيرني|بمعاد|بموعد|معاد|موعد|عندي|بكره|بكرة|غدا|بعد|نص|نصف|ربع|ساعه|ساعة|ساعتين|دقيقتين|دقيقتان|دقيقه|دقيقة|دقائق|دقايق|ثلاث|بالظبط|بالضبط|عشان|علشان|النهارده|اليوم|الساعه|الساعة|صباحا|صباح|الصبح|مساء|بالليل|ليل)(?=$|\s)/gu, " ")
    .replace(/(^|\s)(?:الأسبوع|الاسبوع)\s+(?:الجاي|القادم|المقبل)(?=$|\s)/gu, " ")
    .replace(/(^|\s)(?:يوم\s+)?(?:السبت|سبت|الأحد|الاحد|حد|الاثنين|الإثنين|الاتنين|الثلاثاء|التلات|الأربعاء|الاربعاء|الخميس|الجمعة|جمعه|جمعة)(?=$|\s)/gu, " ")
    .replace(/(^|\s)(واحده|واحد|واحدة|اتنين|اثنين|تلاته|تلاتة|ثلاثه|ثلاثة|اربعه|اربعة|أربعة|خمسه|خمسة|خمس|سته|ستة|سبعه|سبعة|تمانيه|تمانية|تمنية|ثمانية|تسعه|تسعة|عشره|عشرة|حداشر|احداشر|اتناشر|اثناشر)(?=$|\s)/g, " ")
    .replace(/\d{1,2}(?::\d{2})?/g, " ").replace(/\s+/g, " ").trim();
}
export function parseTaskCommand(value, now = new Date()) {
  const text = normalizeTaskText(value);
  if (!text) return null;
  // Do not convert product-design discussions into immediate reminder drafts.
  // The original conversation described a desired interaction, not a scheduled task.
  const conceptualReminderDiscussion = /(?:عايز|عاوز|محتاج).{0,80}(?:فكرة|فكره|حاجة|حاجه|طريقة|مختلفة|مختلف|ازاي|إزاي|اعمل ايه|اعمل إيه)|(?:الفكرة|فكره).{0,100}(?:منبه|تذكير|فكريني|نبهيني)|(?:انا لما بقول|أنا لما بقول).{0,100}(?:تذكير|منبه)/u.test(text);
  const containsExplicitSchedule = /(?:الساعة|الساعه|بعد\s+(?:\d+|دقيقة|دقيقه|دقيقتين|نص|نصف|ربع|عشر)|بكرة|بكره|غدا|النهارده|اليوم|الفجر|الظهر|العصر|المغرب|العشاء)/u.test(text);
  if (conceptualReminderDiscussion && !containsExplicitSchedule) return null;
  const noteCommand = text.match(/^(?:(?:يا\s*)?سولينا\s*)?(?:سجلي|سجل|احفظي|احفظ|اكتبي|اكتب)\s+(?:(?:لي|عندي)\s+)?(?:ملاحظة|ملاحظه|نوتة|نوت)\s+(.+)$/);
  if (noteCommand && noteCommand[1].trim().length >= 2) {
    const note = noteCommand[1].trim().slice(0, 12000);
    return { action: "create_personal_item", type: "note", title: note.slice(0, 160), content: note };
  }
  const taskCommand = text.match(/^(?:(?:يا\s*)?سولينا\s*)?(?:ضيفي|ضيف|سجلي|سجل|اعملي|اعمل)\s+(?:(?:لي|عندي)\s+)?(?:مهمة|مهمه|تاسك)\s+(.+)$/);
  if (taskCommand && taskCommand[1].trim().length >= 2) {
    const title = taskCommand[1].trim().slice(0, 160);
    return { action: "create_personal_item", type: "task", title, content: "" };
  }
  if (/(?:وريني|اعرضي|اعرض|قوليلي|شوفي).*(?:الملاحظات|ملاحظاتي|النوتات|النوت)|(?:الملاحظات|ملاحظاتي|النوتات|النوت).*(?:عندي|المحفوظة|المحفوظ)/.test(text)) return { action: "list_notes" };
  const isFajr = /الفجر|صلاه الفجر/.test(text);
  if (/(?:الصلاحيات|الصلاحية|صلاحيات|صلاحية|الاذن|الإذن).*(?:المنبه|التذكير|الميكروفون|الاشعارات|الإشعارات|سولينا|التطبيق)?/.test(text)
      || /(?:عايز|عاوز|محتاج|ممكن).*(?:اديك|اديلك|أديكي|أديك|اسمحلك|اسمحلكي).*(?:الصلاحية|صلاحية|اذن|إذن)/.test(text)
      || /(?:افتحي|افتح).*(?:صلاحيات|اذونات|أذونات)/.test(text)) return { action: "open_permissions" };
  const settingsCommand = text.match(/^(?:(?:يا\s*)?سولينا\s*)?(?:افتحيلي|افتحلي|افتحي|افتح|شغللي|شغلي|شغل)\s+(?:(?:لي|لنا)\s+)?(?:تطبيق\s+)?(.+)$/);
  if (settingsCommand) {
    const appName = settingsCommand[1].trim();
    if (/^(?:الإعدادات|الاعدادات|اعدادات|الضبط|ضبط|settings)$/i.test(appName)) return { action: "open_settings" };
    if (/^(?:ال)?(?:بلوتوث|واي\s*فاي|وايفاي|فلاش|كشاف)$/i.test(appName)) return { action: "unsupported_device", command: text };
    if (appName.length >= 2 && appName.length <= 60) return { action: "open_app", appName };
  }
  // Event-triggered reminders are stored as tasks with structured metadata,
  // then activated by a later spoken/chat phrase rather than a guessed clock time.
  const conditionalReminder = String(value || "").trim().match(/(?:لما|عندما)\s+(?:(?:انا|أنا)\s*)?(?:أ|ا)قول(?:ك)?\s+(.+?)\s+(?:فكريني|فكرني|ذكريني|ذكرني|نبهيني|نبهني)\s+(.+)$/u);
  if (conditionalReminder) {
    const triggerPhrase = conditionalReminder[1].trim().slice(0, 100);
    const title = conditionalReminder[2].trim().replace(/^(?:إني|اني|إن أنا|ان انا)\s+/, "").slice(0, 160);
    if (triggerPhrase.length >= 2 && title.length >= 2) {
      return { action: "create_conditional_reminder", triggerPhrase, triggerNormalized: normalizeTaskText(triggerPhrase), title };
    }
  }
  const isAlarm = /صحيني|صحييني|اصحيني|اصحى|صحينيلي|صحينى|فوقيني|نبهيني|(?:اعملي|اعمليلي|اعمل|اعمللي|سجلي|سجل|اضبطيلي|اضبطلي|اضبطي|اضبط|ظبطيلي|ظبطلي|ظبطي|ظبط)\s+(?:لي\s+)?(?:منبه|الساعة)|منبه\s+(?:الساعه|الساعة|\d|بعد|بكره|بكرة|الفجر)/.test(text);
  const isReminder = /فكريني|فكرني|ذكريني|ذكرني|نبهيني|نبهني|تذكير|تذكيرني|سجل.*مهمه|سجلي.*مهمه|عندي.*(?:معاد|موعد)|(?:معاد|موعد).*(?:بكره|بكرة|غدا|النهارده|اليوم)/.test(text);
  const isList = /(?:وريني|اعرضي|اعرض|قوليلي|شوفي).*(?:التذكيرات|التذكير|المنبهات|المنبه|المهام)|(?:التذكيرات|التذكير|المنبهات|المنبه|المهام).*(?:عندي|المحفوظ|الموجود)/.test(text);
  const isCancel = /(?:الغي|الغى|احذفي|امسحي|الغاء).*(?:تذكير|منبه|مهمه)|(?:الغى|الغي).*(?:كل|اخر|آخر).*(?:التذكيرات|المنبهات)/.test(text);
  if (isList) return { action: "list" };
  if (isCancel) {
    const asksAlarms = /منبه/.test(text), asksReminders = /تذكير/.test(text);
    return { action: "cancel", all: /كل/.test(text), type: asksAlarms && asksReminders ? null : asksAlarms ? "alarm" : asksReminders ? "reminder" : null };
  }
  if (!isAlarm && !isReminder && /^(?:(?:يا\s*)?سولينا\s*)?(?:شغلي?|اقفلي?|اطفي?|طفي|فعلي?|اتصلي?|اتصل|ابعتي?|ابعت|زودي?|قللي?|وطي|علي)\s+.*(?:البلوتوث|بلوتوث|الواي\s*فاي|وايفاي|الفلاش|الكشاف|الصوت|الموقع|الإنترنت|الانترنت|بيانات الهاتف|الشاشة|رسالة|رسائل|اتصال|مكالمة)/.test(text)) return { action: "unsupported_device", command: text };
  // Prayer-based reminders are resolved from live prayer timings by the app; never ask the owner to supply the clock time.
  const prayerMatch = text.match(/(?:^|\s)(?:(?:صلاه|الصلاه|صلاة|الصلاة|اذان|الأذان)\s+)?(الفجر|فجر|الظهر|ظهر|العصر|عصر|المغرب|مغرب|العشاء|عشا)(?=$|\s)/);
  const prayerKey = prayerMatch ? (/فجر/.test(prayerMatch[1]) ? "fajr" : /ظهر/.test(prayerMatch[1]) ? "dhuhr" : /عصر/.test(prayerMatch[1]) ? "asr" : /مغرب/.test(prayerMatch[1]) ? "maghrib" : "isha") : "";
  const prayerReminderIntent = /فكريني|فكرني|ذكريني|ذكرني|نبهيني|نبهني|تذكير|منبه|اضبطي|اضبط|اعملي|اعمل|سجلي|سجل|صحيني|صحييني|اصحيني|فوقيني/.test(text);
  if (prayerKey && prayerReminderIntent) {
    const before = /قبل.{0,24}(?:عشر|10|خمسه|خمسة|5|ربع|15)\s*(?:دقايق|دقائق|دقيقه|دقيقة)?/.test(text);
    const after = /بعد.{0,24}(?:عشر|10|خمسه|خمسة|5|ربع|15)\s*(?:دقايق|دقائق|دقيقه|دقيقة)/.test(text);
    const offsetMinutes = before ? -(/ربع|15/.test(text) ? 15 : /خمسه|خمسة|5/.test(text) ? 5 : 10)
      : after ? (/ربع|15/.test(text) ? 15 : /خمسه|خمسة|5/.test(text) ? 5 : 10) : 0;
    const cityMatch = text.match(/(?:في|بمدينة|مدينة)\s+([^،,.؟]+?)(?=\s+(?:النهارده|اليوم|بكرة|بكره)|[،,.؟]|$)/);
    return { action: "create_prayer_reminder", prayer: prayerKey, prayerName: ({fajr:"الفجر",dhuhr:"الظهر",asr:"العصر",maghrib:"المغرب",isha:"العشاء"})[prayerKey], offsetMinutes, type: /منبه|صحيني|اصحيني|فوقيني/.test(text) ? "alarm" : "reminder", city: cityMatch?.[1]?.trim() || "المحلة الكبرى" };
  }
  if (!isAlarm && !isReminder) return null;
  const scheduledAt = parseSchedule(text, now);
  if (!scheduledAt) return { action: "needs_time", type: isAlarm ? "alarm" : "reminder" };
  const timeMatch = text.match(/(?:الساعه|الساعة)\s*(\d{1,2}|واحده|واحد|واحدة|اتنين|اثنين|تلاته|تلاتة|ثلاثه|ثلاثة|اربعه|اربعة|أربعة|خمسه|خمسة|خمس|سته|ستة|سبعه|سبعة|تمانيه|تمانية|تمنية|ثمانية|تسعه|تسعة|عشره|عشرة|حداشر|احداشر|اتناشر|اثناشر)/);
  const hasDayPart = /صباحا|صباح|الصبح|مساء|بالليل|ليل/.test(text);
  if (timeMatch && Number(SPOKEN_NUMBERS[timeMatch[1]] || timeMatch[1]) >= 1 && Number(SPOKEN_NUMBERS[timeMatch[1]] || timeMatch[1]) <= 12 && !hasDayPart) return { action: "needs_period", type: isAlarm ? "alarm" : "reminder" };
  const title = isAlarm ? "منبه سولينا" : stripCommandWords(text)
    .replace(/^(?:(?:إن|ان)\s+)?(?:أنا|انا)\s+/g, "")
    .replace(/^(?:إني|اني)\s+/g, "")
    .replace(/^(?:إن|ان)\s+/g, "")
    .replace(/(?:شويه|شوية|قليل|كمان)/g, " ").replace(/\s+/g, " ").trim();
  if (!isAlarm && title.length < 2) return { action: "needs_title", type: "reminder", scheduledAt: scheduledAt.toISOString() };
  return { action: "create", type: isAlarm ? "alarm" : "reminder", title: title.slice(0, 120), scheduledAt: scheduledAt.toISOString() };
}
export function formatTaskDate(value) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "موعد غير صالح";
  return new Intl.DateTimeFormat("ar-EG", { weekday:"short", day:"numeric", month:"short", hour:"numeric", minute:"2-digit" }).format(date);
}
