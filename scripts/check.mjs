import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { classifyMemoryKind, extractMemoryNumberSignature, extractMemoryTokens, parseLabeledMemoryFacts, isCorrectionHistoryRecall, isConversationHistoryRecall, isExplicitMemoryRecall, isMemoryCorrectionIntent, isMemoryTopicSwitch, normalizeMemoryText, parseExplicitMemoryCorrection, parseExplicitMemorySave, classifyMemoryPeriodRequest, getCairoWeekDateKeys, rankMemoryRecallCandidates } from "../supabase/functions/nova-ai/memory-utils.js";
import { buildMemoryGraph, parseMemoryModelJson, resolveMemoryFactIndex, validateSemanticRecallIds, validateMemoryFactDeleteIndexes } from "../supabase/functions/nova-ai/memory-graph.js";
import { prepareConversationRequestMessages, shouldSearchConversationArchive, shouldPlanToolRequest, shouldSearchCurrentInformation } from "../conversation-request.js";
import { SOLINA_CONVERSATION_QUALITY_GUIDANCE } from "../conversation-quality.js";
import { SEMANTIC_TOOL_PLANNING_INSTRUCTION, validateSemanticToolPlan } from "../supabase/functions/nova-ai/semantic-tool-planner.js";
import { validateConversationIntent } from "../supabase/functions/nova-ai/conversation-intent.js";
import { SPEECH_QUOTA_COOLDOWN_MS, isSpeechQuotaCoolingDown, markSpeechQuotaExceeded, clearSpeechQuotaCooldown, speechQuotaCooldownKey } from "../speech-quota.js";
assert.ok(SOLINA_CONVERSATION_QUALITY_GUIDANCE.includes("فرّقي بين سؤال يطلب شرحًا") && SOLINA_CONVERSATION_QUALITY_GUIDANCE.includes("لا تسألي عن موعد أو وقت"), "Conceptual feature discussions must not be misclassified as immediate scheduling commands");
assert.ok(SOLINA_CONVERSATION_QUALITY_GUIDANCE.includes("لا تختلقي مصادر أو تواريخ") && SOLINA_CONVERSATION_QUALITY_GUIDANCE.includes("صفرًا أو غير كافية"), "Research answers must be grounded in actual results and disclose empty searches");
assert.ok(SOLINA_CONVERSATION_QUALITY_GUIDANCE.includes("الإيرادات والأرباح والتدفق النقدي") && SOLINA_CONVERSATION_QUALITY_GUIDANCE.includes("اسم الشركة واسم النموذج"), "Business explanations must distinguish core financial and product concepts");
const serverSource = readFileSync(new URL("../supabase/functions/nova-ai/index.ts", import.meta.url), "utf8");


const normalizedChatFixture = prepareConversationRequestMessages([
  { role: "system", content: "الشخصية الأساسية" },
  { role: "system", content: "توجيه متابعة" },
  { role: "user", content: "سؤال قديم" },
  { role: "assistant", content: "رد قديم" },
  { role: "system", content: "سياق أرشيف" },
  { role: "system", content: "بدائل الصوت" },
  { role: "user", content: "السؤال الحالي" },
]);
assert.equal(normalizedChatFixture.length, 4, "Supplemental system prompts must merge instead of exceeding the chat message limit");
assert.equal(normalizedChatFixture[0].role, "system", "The chat request must start with one system message");
assert.equal(normalizedChatFixture.filter((item) => item.role === "system").length, 1, "The chat API must receive exactly one system message");
assert.match(normalizedChatFixture[0].content, /توجيه متابعة[\s\S]*سياق أرشيف[\s\S]*بدائل الصوت/, "All supplemental guidance must survive system-message merging");
assert.equal(normalizedChatFixture.at(-1).role, "user", "The current user turn must remain the final chat message");
assert.equal(prepareConversationRequestMessages([{ role: "system", content: "base" }, { role: "user", content: "question" }, { role: "assistant", content: "not final user" }]), null, "Invalid message ordering must be rejected before sending");
assert.equal(prepareConversationRequestMessages([{ role: "user", content: "missing system" }]), null, "A request without a system prompt must be rejected");

const oversizedDialogue = [
  { role: "system", content: "s".repeat(5000) },
  ...Array.from({ length: 12 }, (_, index) => [
    { role: "user", content: `turn-${index} ${"u".repeat(12000)}` },
    { role: "assistant", content: `reply-${index} ${"a".repeat(12000)}` },
  ]).flat(),
  { role: "user", content: "latest user turn" },
];
const boundedContextFixture = prepareConversationRequestMessages(oversizedDialogue);
assert.ok(boundedContextFixture, "An oversized transcript must still produce a bounded valid request when the latest turn fits");
assert.equal(boundedContextFixture[1].role, "user", "Budget trimming must not leave an orphaned assistant reply at the start of context");
assert.equal(boundedContextFixture.at(-1).content, "latest user turn", "Context trimming must preserve the current user request");

const countCappedDialogue = [
  { role: "system", content: "system" },
  { role: "user", content: "oldest user turn" },
  ...Array.from({ length: 11 }, (_, index) => [
    { role: "assistant", content: "orphan-boundary-" + index },
    { role: "user", content: "count-turn-" + index },
  ]).flat(),
  { role: "user", content: "latest count-capped user turn" },
];
const countBoundedContextFixture = prepareConversationRequestMessages(countCappedDialogue);
assert.ok(countBoundedContextFixture, "A message-count-capped transcript must still produce a valid request");
assert.equal(countBoundedContextFixture[1].role, "user", "The 23-message cap must not leave an orphaned assistant reply at the start of context");
assert.equal(countBoundedContextFixture.at(-1).content, "latest count-capped user turn", "Message-count trimming must preserve the current user request");

assert.equal(shouldSearchConversationArchive("كملي"), false, "A short continuation must use recent turns without searching the durable archive");
assert.equal(shouldSearchConversationArchive("نكمل من هنا"), false, "A continuation within the current topic must not search old conversations");
assert.equal(shouldSearchConversationArchive("قولي الرد تاني"), true, "An explicit request to repeat an earlier answer must retrieve the stored transcript");
assert.equal(shouldSearchConversationArchive("آخر رد"), true, "An explicit last-reply reference must retrieve the stored transcript");
assert.equal(shouldSearchConversationArchive("فاكرة الرقم؟"), false, "Saved-number recall must not be routed to conversation-history search");
assert.equal(shouldSearchConversationArchive("كملي من آخر مرة"), true, "An explicit previous-session continuation must search the durable transcript");
assert.equal(shouldSearchConversationArchive("فاكرة كنا بنتكلم عن اللاب توب؟"), true, "Explicit references to an earlier topic must search the durable transcript");
assert.equal(shouldSearchConversationArchive("فاكرة لما اتكلمنا عن اللاب توب؟"), true, "Colloquial لما اتكلمنا references must retrieve the prior conversation");
assert.equal(shouldSearchConversationArchive("تفتكري إننا ناقشنا موضوع التذكيرات؟"), true, "إننا ناقشنا references must retrieve the prior conversation");
assert.equal(shouldSearchConversationArchive("وقفنا فين؟"), true, "A request to locate the previous stopping point must search conversation history");
assert.equal(shouldSearchConversationArchive("نرجع لموضوع اللاب توب"), true, "An explicit request to return to an older topic must search conversation history");
assert.equal(shouldSearchConversationArchive("سألتك قبل كده عن الاسم"), true, "Explicit references to an earlier question must search conversation history");
assert.equal(shouldSearchConversationArchive("كنت بسألك قبل كده عن الاسم"), true, "Earlier-question phrasing must survive Arabic normalization");
assert.equal(shouldSearchConversationArchive("قبل ما أقولك الاسم"), true, "Earlier-name references must survive Arabic normalization");
assert.equal(shouldSearchConversationArchive("خلينا نغير الموضوع ونحكي نكتة"), false, "A topic switch must not retrieve unrelated historical context");

assert.equal(shouldPlanToolRequest("كملي"), false, "A short conversational continuation must not pay for semantic tool planning");
assert.equal(shouldPlanToolRequest("قولي الرد تاني"), false, "Repeating a stored answer must not invoke the semantic tool planner");
assert.equal(shouldPlanToolRequest("نكمل من آخر مرة"), false, "Historical transcript lookup alone must not trigger a tool-planning model call");
assert.equal(shouldPlanToolRequest("فاكرة كنا بنتكلم عن اللاب توب؟"), false, "Past-conversation recall must not trigger the saved-memory/tool planner");
assert.equal(shouldPlanToolRequest("تفتكري إحنا كنا بنتكلم عن اللاب توب؟"), false, "Colloquial historical recall must not trigger semantic tool planning");
assert.equal(shouldPlanToolRequest("فاكرة لما اتكلمنا عن اللاب توب؟"), false, "Historical recall must not also trigger saved-memory semantic planning");
assert.equal(shouldPlanToolRequest("تفتكري إننا ناقشنا موضوع التذكيرات؟"), false, "Colloquial historical recall must stay on the archive path without an extra planner call");
assert.equal(shouldPlanToolRequest("فاكرة الرقم؟"), true, "Saved-memory recall must still trigger semantic planning");
assert.equal(shouldPlanToolRequest("افتكري الرقم؟"), true, "Saved-memory recall with the remember verb must still trigger semantic planning");
assert.equal(shouldPlanToolRequest("فكريني بكرة الساعة 8"), true, "Reminder requests must still trigger semantic planning");
assert.equal(shouldPlanToolRequest("ابحثي عن آخر الأخبار"), true, "Explicit web research must still trigger semantic planning");
assert.equal(shouldPlanToolRequest("خلينا نغير الموضوع ونحكي نكتة"), false, "A topic switch must not trigger memory-correction planning");
assert.equal(shouldPlanToolRequest("غيري رقم الحساب وخليه 123"), true, "An explicit saved-value correction must still trigger semantic planning");
assert.equal(shouldPlanToolRequest("سؤال عادي", true), true, "Current business metrics must retain their source-backed research route");
assert.equal(shouldSearchCurrentInformation("أنا دلوقتي في البيت"), false, "A casual statement about now must not trigger live research");
assert.equal(shouldSearchCurrentInformation("النهارده كان يوم طويل"), false, "A casual statement about today must not trigger live research");
assert.equal(shouldSearchCurrentInformation("أخبارك إيه؟"), false, "A greeting about the assistant must not be mistaken for current news");
assert.equal(shouldSearchCurrentInformation("إيه اللي بيحصل في السودان دلوقتي؟"), true, "A current-events question must trigger source-backed research");
assert.equal(shouldSearchCurrentInformation("سعر الدولار النهارده"), true, "A current exchange-rate query must trigger source-backed research");
assert.equal(shouldSearchCurrentInformation("الطقس بكرة"), true, "A weather forecast query must trigger source-backed research");
assert.equal(shouldPlanToolRequest("أنا دلوقتي في البيت"), false, "Casual present-time wording must bypass the semantic tool planner");
assert.equal(shouldPlanToolRequest("النهارده كان يوم طويل"), false, "Casual date wording must bypass the semantic tool planner");
assert.equal(shouldPlanToolRequest("أخبارك إيه؟"), false, "Assistant small talk must not invoke web research planning");
assert.equal(shouldPlanToolRequest("إيه اللي بيحصل في السودان دلوقتي؟"), true, "Current-events questions must invoke semantic planning");


assert.equal(validateConversationIntent({ intent: "save_memory", confidence: 0.98, memory_content: "15/5 15 6 15 1", conversation_relation: "new_topic" }, "طيب احفظي الرقم ده عندك 15/5 15 6 15 1")?.memory_content, "15/5 15 6 15 1", "AI memory saves must preserve an exact source-grounded value");
assert.equal(validateConversationIntent({ intent: "save_memory", confidence: 0.99, memory_content: "98765", conversation_relation: "new_topic" }, "احفظي الرقم 12345"), null, "The AI must not save values that are not present in the user's words");
assert.equal(validateConversationIntent({ intent: "archive_item", confidence: "0.99", target_description: "معلومة مانجو" }, "امسحي معلومة مانجو"), null, "Action intent confidence must be a JSON number, not a numeric string");
assert.equal(validateConversationIntent({ intent: "archive_item", confidence: true, target_description: "معلومة مانجو" }, "امسحي معلومة مانجو"), null, "Boolean confidence must never authorize a personal-data action");
assert.equal(parseExplicitMemorySave("احفظي عندك احمد مرتبط بالرقم 1 2 8 4 3 محمد مرتبط بالرقم 51 9 2 7"), "احمد مرتبط بالرقم 1 2 8 4 3 محمد مرتبط بالرقم 51 9 2 7", "Explicit multi-fact saves must be extracted deterministically when the intent model fails or misclassifies");
assert.equal(parseExplicitMemorySave("احفظي الرقم ده 15 6 1 5"), "الرقم ده 15 6 1 5", "Save fallback must preserve the complete numeric payload without guessing");
assert.equal(parseExplicitMemorySave("خلينا نغير الموضوع احفظي الرقم 1 2 3"), "الرقم 1 2 3", "A save command after topic-switch wording must not be mistaken for memory recall");
assert.equal(validateConversationIntent({ intent: "correct_memory", confidence: 0.95, target_description: "الرقم ده", new_value: "15 1 2 3 4" }, "غيري الرقم ده وخليه 15 1 2 3 4")?.intent, "correct_memory", "AI must recognize contextual memory correction requests");
assert.deepEqual(parseExplicitMemoryCorrection("غيري الرقم ده وخليه 15 1 2 3 4"), { target: "ده", value: "15 1 2 3 4" }, "Explicit number corrections must have a deterministic fallback when the AI intent planner fails");
assert.deepEqual(parseExplicitMemoryCorrection("عايز أغير ميزانية مشروع النور وخليها 6000 جنيه"), { target: "ميزانية مشروع النور", value: "6000 جنيه" }, "Natural correction phrasing must extract a named subject/property target and exact new value");
assert.equal(parseExplicitMemoryCorrection("خلينا نغير الموضوع ونحكي نكتة"), null, "Topic changes must never be parsed as corrections");
assert.equal(validateConversationIntent({ intent: "recall_memory", confidence: 0.96, recall_scope: "recent_conversation" }, "فاكرة كنا بنتكلم عن إيه؟")?.intent, "conversation", "Conversation-history recall must not enter saved-memory retrieval");
assert.equal(validateConversationIntent({ intent: "recall_memory", confidence: 0.96, recall_scope: "saved_memory" }, "فاكرة الرقم؟")?.intent, "recall_memory", "Saved-memory recall must be routed to semantic retrieval");
assert.equal(validateConversationIntent({ intent: "correct_memory", confidence: 0.55, new_value: "123" }, "غيري الرقم وخليه 123")?.intent, "conversation", "Low-confidence memory actions must never execute");
assert.equal(validateConversationIntent({ intent: "confirm_pending", confidence: 0.99 }, "أيوه", false)?.intent, "conversation", "Confirmation must not execute without a pending action");
assert.equal(validateConversationIntent({ intent: "confirm_pending", confidence: 0.99 }, "تمام", true)?.intent, "confirm_pending", "AI confirmation is accepted only when a pending action exists");
assert.equal(validateConversationIntent({ intent: "archive_item", confidence: 0.99, target_description: "معلومة مانجو" }, "امسحي معلومة مانجو", false)?.intent, "archive_item", "Explicit memory deletion must be recognized as an archive action");
assert.equal(validateConversationIntent({ intent: "cancel_reminder", confidence: 0.99, target_description: "تذكير الثلاثاء" }, "الغِي تذكير يوم الثلاثاء", false)?.intent, "cancel_reminder", "Reminder cancellation must remain a separate action");
assert.equal(validateConversationIntent({ intent: "confirm_pending", confidence: 0.99 }, "أيوه", false)?.intent, "conversation", "A deletion must never execute without an active pending confirmation");
assert.match(serverSource, /pending_action: "delete_confirmation"/, "A selected saved memory must enter a confirmation state before archival");
assert.match(serverSource, /if \(affirmative && pendingRows\?\.length === 1\)/, "Deletion executes only after explicit confirmation of one pending item");
assert.match(serverSource, /if \(negative && pendingRows\?\.length\)/, "The user must be able to reject a pending deletion without changing the item");
assert.match(serverSource, /delete_fact_confirmation/, "Partial fact deletion must preserve the other facts in the same saved note");
assert.match(serverSource, /validateMemoryFactDeleteIndexes\(factResolution, graphFacts\.length\)/, "Partial deletion must fail closed on missing, malformed, or low semantic confidence");
assert.match(serverSource, /Choose archive_item for deleting\/forgetting a saved note or task/, "The intent planner must understand natural deletion requests");
assert.match(serverSource, /امسحي المعلومة دي[\s\S]*شيلي كلمة مانجو/, "The intent planner must understand natural Egyptian deletion phrasing");
assert.match(serverSource, /امسحي\|احذف\|احذفي/, "The action interpreter must run for common spoken deletion variants");

assert.equal(validateConversationIntent({ intent: "conversation", confidence: 0.99, conversation_relation: "topic_change" }, "خلينا نغير الموضوع ونحكي نكتة")?.conversation_relation, "topic_change", "AI topic relation must be retained without phrase matching");
assert.equal(validateConversationIntent({ intent: "correct_memory", confidence: 0.99, target_description: "الرقم", new_value: "123" }, "خلينا نغير الموضوع ونحكي نكتة")?.intent, "correct_memory", "The validator must not override the model with phrase-based topic rules");
assert.equal(validateConversationIntent({ intent: "conversation", confidence: 0.99 }, "احفظي الرقم 1 2 3")?.intent, "conversation", "The validator must not force an action based on a save phrase; semantic intent comes from the model");
assert.equal(validateConversationIntent({ intent: "conversation", confidence: 0.99, reasoning_mode: "multi" }, "أي صياغة لطلب معقد")?.reasoning_mode, "multi", "The model may request parallel analysis based on semantic task complexity");
assert.equal(validateConversationIntent({ intent: "conversation", confidence: 0.99, reasoning_mode: "invalid" }, "سؤال عادي")?.reasoning_mode, "single", "Invalid or missing reasoning modes must safely default to one model");

const graphFixture = buildMemoryGraph("المشروع ألف ميزانيته 5000 جنيه وموعده الخميس، والمشروع باء ميزانيته 7000 جنيه.", {
  summary: "مشروعان لكل منهما ميزانية وموعد مختلف",
  topics: ["مشاريع", "ميزانيات"],
  entities: [{ id: "project-a", name: "المشروع ألف", kind: "project" }, { id: "project-b", name: "المشروع باء", kind: "project" }],
  facts: [
    { subject: "المشروع ألف", predicate: "الميزانية", value: "5000", value_type: "money", context: "جنيه", evidence: "ميزانيته 5000 جنيه", confidence: 0.99 },
    { subject: "المشروع ألف", predicate: "موعد التسليم", value: "الخميس", value_type: "date", evidence: "موعده الخميس", confidence: 0.95 },
    { subject: "المشروع باء", predicate: "الميزانية", value: "7000", value_type: "money", context: "جنيه", evidence: "ميزانيته 7000 جنيه", confidence: 0.99 },
  ],
  relations: [{ from: "المشروع ألف", relation: "له ميزانية", to: "5000 جنيه", evidence: "ميزانيته 5000 جنيه" }],
});
assert.equal(graphFixture.source_text, "المشروع ألف ميزانيته 5000 جنيه وموعده الخميس، والمشروع باء ميزانيته 7000 جنيه.", "Semantic indexing must preserve the complete original memory");
assert.equal(buildMemoryGraph("المشروع ألف ميزانيته 5000 جنيه.", { facts: [{ subject: "المشروع ألف", predicate: "الميزانية", value: "5000", evidence: "ميزانيته 5000 جنيه", confidence: "0.99" }] }).facts[0].confidence, 0.5, "Semantic graph confidence must reject numeric strings instead of coercing them");
assert.equal(buildMemoryGraph("المشروع ألف ميزانيته 5000 جنيه.", { facts: [{ subject: "المشروع ألف", predicate: "الميزانية", value: "5000", evidence: "ميزانيته 5000 جنيه", confidence: true }] }).facts[0].confidence, 0.5, "Semantic graph confidence must reject booleans instead of coercing them");
assert.equal(buildMemoryGraph("المشروع ألف ميزانيته 5000 جنيه.", { facts: [{ subject: "المشروع ألف", predicate: "الميزانية", value: "5000", evidence: "ميزانيته 5000 جنيه", confidence: 0.91 }] }).facts[0].confidence, 0.91, "Semantic graph confidence must preserve finite numeric confidence");
assert.equal(buildMemoryGraph("المشروع ألف ميزانيته 5000 جنيه.", { facts: [{ subject: "المشروع ألف", predicate: "الميزانية", value: "5000", evidence: "ميزانيته 5000 جنيه", confidence: Number.POSITIVE_INFINITY }] }).facts[0].confidence, 0.5, "Infinite semantic graph confidence must use the neutral fallback");
assert.equal(buildMemoryGraph("المشروع ألف ميزانيته 5000 جنيه.", { facts: [{ subject: "المشروع ألف", predicate: "الميزانية", value: "5000", evidence: "ميزانيته 5000 جنيه", confidence: Number.NaN }] }).facts[0].confidence, 0.5, "NaN semantic graph confidence must use the neutral fallback");
assert.equal(buildMemoryGraph("المشروع ألف ميزانيته 5000 جنيه.", { facts: [{ subject: "المشروع ألف", predicate: "الميزانية", value: "5000", evidence: "ميزانيته 5000 جنيه", confidence: -0.2 }] }).facts[0].confidence, 0, "Negative semantic graph confidence must clamp to zero");
assert.equal(buildMemoryGraph("المشروع ألف ميزانيته 5000 جنيه.", { facts: [{ subject: "المشروع ألف", predicate: "الميزانية", value: "5000", evidence: "ميزانيته 5000 جنيه", confidence: 1.2 }] }).facts[0].confidence, 1, "Semantic graph confidence above one must clamp to one");

assert.equal(graphFixture.facts.length, 3, "Semantic indexing must preserve distinct facts from one sentence");
assert.equal(graphFixture.facts[0].subject, "المشروع ألف", "Each value must remain attached to its correct subject");
assert.equal(graphFixture.facts[2].subject, "المشروع باء", "Similar properties must not merge facts belonging to different subjects");
const arabicDigitGraph = buildMemoryGraph("ميزانية المشروع ٥٠٠٠ جنيه", {
  facts: [{ subject: "المشروع", predicate: "الميزانية", value: "5000", evidence: "ميزانية المشروع ٥٠٠٠ جنيه" }],
});
assert.equal(arabicDigitGraph.facts.length, 1, "Memory graph evidence must normalize Arabic and Western digits consistently");
assert.deepEqual(validateMemoryFactDeleteIndexes({ selected_fact_indexes: [1, 1, 0, 4, -1, "2"], confidence: 0.9 }, 3), [1, 0], "Partial deletion must deduplicate and validate indexes while preserving model selection order");
assert.deepEqual(validateMemoryFactDeleteIndexes({ selected_fact_indexes: [0], confidence: 0.55 }, 3), [0], "Partial deletion accepts confidence at the explicit threshold");
assert.deepEqual(validateMemoryFactDeleteIndexes({ selected_fact_indexes: [0], confidence: 0.54 }, 3), [], "Low-confidence partial deletion must ask for clarification");
assert.deepEqual(validateMemoryFactDeleteIndexes({ selected_fact_indexes: [0] }, 3), [], "Missing confidence must never stage a partial deletion");
assert.deepEqual(validateMemoryFactDeleteIndexes({ selected_fact_indexes: [0], confidence: "not-a-number" }, 3), [], "Malformed confidence must never stage a partial deletion");
assert.deepEqual(validateMemoryFactDeleteIndexes({ selected_fact_indexes: [0], confidence: "0.99" }, 3), [], "String-coerced confidence must never authorize partial deletion");
assert.deepEqual(validateMemoryFactDeleteIndexes({ selected_fact_indexes: [0], confidence: true }, 3), [], "Boolean-coerced confidence must never authorize partial deletion");
assert.deepEqual(validateMemoryFactDeleteIndexes({ selected_fact_indexes: [0], confidence: 1.01 }, 3), [], "Confidence above the probability range must never authorize partial deletion");
assert.deepEqual(validateMemoryFactDeleteIndexes({ selected_fact_indexes: [0], confidence: Number.POSITIVE_INFINITY }, 3), [], "Infinite confidence must never authorize partial deletion");
assert.deepEqual(validateMemoryFactDeleteIndexes({ selected_fact_indexes: [0], confidence: Number.NaN }, 3), [], "NaN confidence must never authorize partial deletion");
assert.deepEqual(validateMemoryFactDeleteIndexes({ selected_fact_indexes: [0], confidence: 0.9 }, 0), [], "Partial deletion cannot select facts from an empty graph");

assert.equal(resolveMemoryFactIndex(graphFixture.facts, { fact_index: 0, fact_subject: "المشروع ألف", fact_predicate: "الميزانية", old_value: "5000" }), 0, "A fact correction must match its subject, property and previous value");
assert.equal(resolveMemoryFactIndex(graphFixture.facts, { fact_index: 0, fact_subject: "المشروع ألف", fact_predicate: "موعد التسليم", old_value: "5000" }), -1, "A mismatched previous value must block a correction");
assert.equal(resolveMemoryFactIndex(graphFixture.facts, { fact_index: 0 }), -1, "A bare model index must not choose among multiple facts");
assert.equal(resolveMemoryFactIndex([graphFixture.facts[0]], { fact_index: 0 }), 0, "A single-fact note may be corrected without redundant selectors");
assert.equal(resolveMemoryFactIndex(graphFixture.facts, { old_value: "٥٠٠٠" }), 0, "Arabic numeral variants must resolve to the same stored numeric value");
const ambiguousCorrectionFacts = [
  { subject: "المشروع", predicate: "الميزانية", value: "5000" },
  { subject: "المشروع", predicate: "الميزانية", value: "7000" },
];
assert.equal(resolveMemoryFactIndex(ambiguousCorrectionFacts, { fact_subject: "المشروع", fact_predicate: "الميزانية", fact_index: "1" }), -1, "A numeric-string fact index must not resolve an ambiguous correction");
assert.equal(resolveMemoryFactIndex(ambiguousCorrectionFacts, { fact_subject: "المشروع", fact_predicate: "الميزانية", fact_index: true }), -1, "A boolean fact index must not resolve an ambiguous correction");
assert.equal(resolveMemoryFactIndex(ambiguousCorrectionFacts, { fact_subject: "المشروع", fact_predicate: "الميزانية", fact_index: false }), -1, "False must not coerce into the first ambiguous fact index");
assert.equal(resolveMemoryFactIndex(ambiguousCorrectionFacts, { fact_subject: "المشروع", fact_predicate: "الميزانية", fact_index: null }), -1, "Null must not coerce into the first ambiguous fact index");
assert.equal(resolveMemoryFactIndex(ambiguousCorrectionFacts, { fact_subject: "المشروع", fact_predicate: "الميزانية", fact_index: "0" }), -1, "A numeric-string zero must not resolve an ambiguous correction");

assert.equal(resolveMemoryFactIndex(ambiguousCorrectionFacts, { fact_subject: "المشروع", fact_predicate: "الميزانية", fact_index: 1 }), 1, "A valid numeric fact index may resolve an explicitly matched fact");


assert.equal(graphFixture.facts[2].value, "7000", "Exact values must survive semantic graph validation");
const weekClarification = classifyMemoryPeriodRequest("فاكرة اللي حفظته الأسبوع ده");
assert.equal(weekClarification.shouldClarifyWeek, true, "A vague this-week recall must ask whether to select a day or the whole week");
const wholeWeek = classifyMemoryPeriodRequest("فاكرة كل اللي حفظته الأسبوع ده");
assert.equal(wholeWeek.asksWholeWeek, true, "An explicit whole-week request must not ask an unnecessary clarification");
assert.equal(classifyMemoryPeriodRequest("فاكرة كل الأسبوع").asksThisWeek, true, "Whole-week wording must activate the current-week date filter");
assert.equal(wholeWeek.shouldClarifyWeek, false, "An explicit whole-week request must proceed directly");
const thursdayRecall = classifyMemoryPeriodRequest("فاكرة اللي حفظته يوم الخميس الأسبوع ده");
assert.equal(thursdayRecall.requestedWeekday, "الخميس", "A named weekday within this week must be resolved");
assert.equal(thursdayRecall.shouldClarifyWeek, false, "A named weekday must not trigger the whole-week clarification");
assert.equal(classifyMemoryPeriodRequest("فاكرة اللي حفظته النهارده").asksToday, true, "Today recall must be detected");
assert.equal(classifyMemoryPeriodRequest("فاكرة اللي حفظته امبارح").asksYesterday, true, "Yesterday recall must be detected");
const cairoWeekFixture = getCairoWeekDateKeys(new Date("2026-11-27T22:30:00.000Z"));
assert.equal(cairoWeekFixture.todayKey, "2026-11-28", "Relative memory dates must use the Cairo calendar day");
assert.equal(cairoWeekFixture.yesterdayKey, "2026-11-27", "Yesterday must use a Cairo calendar-day rollover, not a fixed 24-hour subtraction");
assert.equal(cairoWeekFixture.weekStartKey, "2026-11-28", "The Egyptian week must start on Saturday in Cairo time");
assert.equal(cairoWeekFixture.weekEndKey, "2026-12-04", "The Egyptian week must end on Friday in Cairo time");
assert.equal(cairoWeekFixture.weekdayKeys["الخميس"], "2026-12-03", "Named weekdays must resolve to their exact date inside the Cairo week");

assert.equal(buildMemoryGraph("المشروع ألف ميزانيته 5000 جنيه.", { facts: [{ subject: "المشروع ألف", predicate: "الميزانية", value: "9000", evidence: "ميزانيته 9000 جنيه" }] }).facts.length, 0, "Model-invented facts without matching source evidence must be rejected");
assert.equal(buildMemoryGraph("المشروع ألف ميزانيته 5000 جنيه.", { facts: [{ subject: "المشروع ألف", predicate: "الميزانية", value: "9000", evidence: "ميزانيته 5000 جنيه" }] }).facts.length, 0, "A model must not attach a value that is absent from its quoted evidence");
assert.deepEqual(validateSemanticRecallIds({ selected_ids: ["note-b", "not-real", "note-a", "note-b"] }, ["note-a", "note-b"]), ["note-b", "note-a"], "Semantic retrieval must reject unknown IDs and deduplicate valid candidates");
assert.deepEqual(validateSemanticRecallIds({ selected_ids: ["note-a"] }, null), [], "Semantic retrieval must fail closed when the available-ID collection is malformed");
assert.deepEqual(validateSemanticRecallIds({ selected_ids: ["note-a"] }, "note-a"), [], "Semantic retrieval must not treat a string as an available-ID collection");
assert.deepEqual(parseMemoryModelJson('prefix ```json\\n{"selected_ids":["n1"],"confidence":0.9}\\n``` suffix'), { selected_ids: ["n1"], confidence: 0.9 }, "Model JSON parsing must tolerate fenced JSON and surrounding prose");
assert.equal(buildMemoryGraph("نص أصلي", null).extraction_status, "pending", "Missing model output must never be marked as semantically processed");

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const html = read("../index.html");
const app = read("../app.js");
const conversationRequest = read("../conversation-request.js");
const pin = read("../pin.js");
const edge = read("../supabase/functions/nova-ai/index.ts");
assert.ok(
  edge.includes('import { buildMemoryGraph, parseMemoryModelJson, resolveMemoryFactIndex, validateSemanticRecallIds, validateMemoryFactDeleteIndexes } from "./memory-graph.js";'),
  "The live Edge Function entrypoint must import the partial-fact deletion validator"
);
const partialFactDeleteValidation = edge.indexOf("const indexes = validateMemoryFactDeleteIndexes(");
const partialFactDeleteFailClosed = edge.indexOf("if (!indexes.length)", partialFactDeleteValidation);
const partialFactDeleteStage = edge.indexOf('pending_action: "delete_fact_confirmation"', partialFactDeleteFailClosed);
assert.ok(
  partialFactDeleteValidation >= 0 &&
  partialFactDeleteFailClosed > partialFactDeleteValidation &&
  partialFactDeleteStage > partialFactDeleteFailClosed,
  "Partial-fact deletion must validate selected indexes and fail closed before staging a confirmation"
);
const toolPlanner = read("../supabase/functions/nova-ai/semantic-tool-planner.js");
const memoryUtils = read("../supabase/functions/nova-ai/memory-utils.js");
const taskManager = read("../task-manager.js");
const memoryGraph = read("../supabase/functions/nova-ai/memory-graph.js");
const stopWordsBlock = memoryUtils.match(/const STOP_WORDS = new Set\(\[([\s\S]*?)\]\);/)?.[1] || "";
const stopWordEntries = [...stopWordsBlock.matchAll(/"([^"]*)"/g)].map((entry) => entry[1]);
assert.equal(new Set(stopWordEntries).size, stopWordEntries.length, "The memory stop-word catalog must not contain redundant duplicate entries");
const personalItemsMigration = read("../supabase/migrations/20261127233636_nova_account_synced_personal_items.sql");
assert.match(app, /private AI context without replaying the transcript into the[\s\S]*visible home feed/, "Conversation history must restore private context without rendering the full transcript on startup");
assert.match(app, /async function loadConversationArchive\(\)/, "The full transcript must be accessible from the private notebook");
assert.match(app, /async function replayArchivedSpeech\(/, "Archived assistant replies must offer speech replay");
assert.match(app, /clearTimeout\(timeoutId\).*startedAt = performance\.now\(\)/s, "Native TTS startup watchdog must stop after confirmed start");
assert.match(app, /SOLINA archived audio playback failed; fallback to text TTS/, "Archived audio failure must fall through to live TTS");
assert.match(app, /storeArchivedSpeech\(spokenText, result\)/, "Generated cloud speech must be archived for replay on the same device");
assert.match(html, /id="conversationArchiveList"/, "The memory notebook must contain the conversation archive");
assert.match(html, /id="refreshConversationArchive"/, "The conversation archive must be refreshable from the notebook");
assert.match(html, /app\.js\?v=solina-conversation-context-v42/, "The app bundle cache key must refresh after Android voice shortcut changes");

const css = read("../style.css") + read("../solina-voice.css");
const workflow = read("../.github/workflows/pages.yml");
const androidWorkflow = read("../.github/workflows/android-apk.yml");
assert.ok(workflow.includes("grep -qE 'app\\.js\\?v=") && !workflow.includes("solina-live-progress-v1"), "Pages verification must accept cache-busting app versions without hardcoded obsolete markers");
const checkScript = read("../scripts/check.mjs");
const referencedFixtures = [...checkScript.matchAll(/read\("([^"]+)"\)/g)].map((match) => match[1]);
assert.equal(new Set(referencedFixtures).size, referencedFixtures.length, "Repository regression checks must not load the same fixture file multiple times");
const declaredFunctionNames = (source) => [...source.matchAll(/\bfunction\s+([A-Za-z_$][\w$]*)\s*\(/g)].map((match) => match[1]);
for (const [name, source] of [["app.js", app], ["nova-ai", edge], ["memory-utils", memoryUtils], ["memory-graph", memoryGraph]]) {
  const functionNames = declaredFunctionNames(source);
  assert.equal(new Set(functionNames).size, functionNames.length, name + " must not retain duplicate function declarations");
}
const scheduler = read("../android/app/src/main/java/com/solina/assistant/AlarmScheduler.java");
const receiver = read("../android/app/src/main/java/com/solina/assistant/TaskReceiver.java");
const activity = read("../android/app/src/main/java/com/solina/assistant/AlarmActivity.java");
const service = read("../android/app/src/main/java/com/solina/assistant/AlarmPlaybackService.java");
const androidMain = read("../android/app/src/main/java/com/solina/assistant/MainActivity.java");
const alarmScheduler = scheduler;
const bootReceiver = read("../android/app/src/main/java/com/solina/assistant/BootReceiver.java");
const androidManifest = read("../android/app/src/main/AndroidManifest.xml");
assert.match(bootReceiver, /intent == null \|\| !isSupportedAction\(intent\.getAction\(\)\)/, "The exported restoration receiver must ignore null and unrecognized broadcasts");
assert.match(bootReceiver, /Intent\.ACTION_BOOT_COMPLETED[\s\S]*Intent\.ACTION_TIME_CHANGED[\s\S]*Intent\.ACTION_TIMEZONE_CHANGED[\s\S]*SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED/, "Reminder restoration must remain limited to the four registered system lifecycle actions");
const metricDeclarationIndex = app.indexOf("const asksCurrentBusinessMetrics =");
const toolPlanningGateIndex = app.indexOf("const needsToolPlanning = shouldPlanToolRequest");
assert.ok(metricDeclarationIndex >= 0 && metricDeclarationIndex < toolPlanningGateIndex, "Current business-metric intent must be computed before the tool-planning gate reads it");
assert.match(app, /shouldSearchCurrentInformation\(text\)/, "The fallback search path must use the shared bounded current-information detector");
assert.match(app, /conversation-context-v3/, "The shared conversation-request module cache key must refresh after its research-gating change");

const taskStore = read("../android/app/src/main/java/com/solina/assistant/TaskStore.java");
const taskReceiver = receiver;
const alarmActivity = activity;

assert.ok(taskReceiver.includes("ACTION_COMPLETE.equals(intent.getAction())") && taskReceiver.includes("AlarmScheduler.cancel(context, id)") && taskReceiver.includes("TaskStore.remove(context, id)"), "Completing a reminder from its Android notification must cancel all scheduled stages before deleting its local task");
assert.ok(scheduler.includes('"followup"') && scheduler.includes("PendingIntent.FLAG_NO_CREATE") && scheduler.includes(".cancel(pending)"), "Native cancellation must clear due alarms and pending follow-up stages");
assert.ok(receiver.includes("ACTION_SNOOZE.equals(intent.getAction())") && receiver.includes("scheduleFollowUp(context, id, next)"), "Snoozing a native reminder must schedule a new device-side follow-up");
assert.ok(receiver.includes("due ? AlarmActivity.class : MainActivity.class") && receiver.includes("setFullScreenIntent(openPending, true)"), "Due reminders must open the interactive full-screen SOLINA voice experience");
assert.ok(receiver.includes("Notification.CATEGORY_ALARM") && receiver.includes("solina_reminders_voice_v2"), "Due reminders must use the high-priority audible reminder channel");
assert.ok(receiver.includes("Notification.CATEGORY_REMINDER") && receiver.includes("setFullScreenIntent(openPending, true)"), "Early reminder notices stay normal reminders while due notices can open the voice activity");
assert.ok(scheduler.includes("setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pending)"), "Reminder triggers must remain exact while idle");
assert.match(scheduler, /cancel\(context, id\);[\s\S]*?if \("alarm"\.equals\(task\.optString\("type"\)\)\) \{\s*if \(task\.optLong\("at"\) > now\) schedule\(context, task\);\s*\} else if \(task\.optLong\("at"\) > now\) \{\s*schedule\(context, task\);\s*\} else \{\s*long next = task\.optLong\("nextFollowUpAt"\);\s*scheduleFollowUp\(context, id, next > now \? next : now \+ 1000L\);/, "Restoration must cancel stale stages, keep future alarms/reminders, and recover overdue reminders through their persisted follow-up or one immediate follow-up");
assert.ok(alarmActivity.includes("audible lead-in") && alarmActivity.includes("postDelayed(this::startSpokenPrompt, 1600L)"), "A due reminder must play a short native alarm tone before the spoken prompt");
assert.ok(alarmActivity.includes("handleReminderVoiceCommand") && alarmActivity.includes("isSnoozePhrase") && alarmActivity.includes("snoozeReminderAndClose"), "Voice reminders must accept spoken completion and snooze commands");
assert.ok(alarmActivity.includes("solina_alarm_snooze") && alarmActivity.includes("بعد عشر دقايق") && alarmActivity.includes("snoozeAcknowledgementPending"), "A spoken snooze must be acknowledged by SOLINA and schedule a follow-up without completing the reminder on TTS timeout");
assert.ok(androidMain.includes("pinVoiceShortcut") && androidMain.includes("requestPinShortcut") && androidMain.includes("solina-start-listening"), "Android must expose a pinned home-screen shortcut that starts listening");
assert.ok(app.includes("solina-start-listening") && app.includes("startListening()"), "The web conversation must start listening when launched from the Android shortcut");
assert.ok(html.includes("pinVoiceShortcutButton"), "The settings UI must let the owner request the external voice shortcut");

assert.ok(scheduler.includes("setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pending)"), "Reminder stages must use exact wake-up scheduling while idle");
assert.ok(androidMain.includes("canScheduleExactAlarms()"), "The Android bridge must fail closed when exact-alarm access is not granted");

const ids = [...html.matchAll(/\bid=["']([^"']+)["']/g)].map((m) => m[1]);
const duplicates = ids.filter((id, i) => ids.indexOf(id) !== i);
assert.deepEqual(duplicates, [], "HTML contains duplicate IDs");

const refs = [...app.matchAll(/\$\(["']([^"']+)["']\)/g)].map((m) => m[1]);
const missing = [...new Set(refs.filter((id) => !ids.includes(id)))];
assert.deepEqual(missing, [], "app.js references missing HTML IDs");
assert.match(html, /app\.js\?v=solina-conversation-context-v42/, "The web bundle must use the Android voice shortcut cache key");
assert.doesNotMatch(html, /solina-fast-social-v1/, "HTML must not keep the old social-fast-path bundle key");
assert.match(app, /task-manager\.js\?v=conditional-reminder-v8/, "The reminder parser bundle must receive a fresh cache key after voice shortcut changes");
assert.match(androidMain, /solina-conversation-context-v42/, "Android WebView must request the latest voice shortcut bundle");
assert.doesNotMatch(androidMain, /solina-fast-social-v1/, "Android WebView must not keep the old cached app bundle");
assert.match(androidMain, /setSpeechRate\(1\.05f\)/, "Native Android speech must use the tuned faster playback rate");

assert.match(html, /Content-Security-Policy/, "CSP meta policy must be present");
assert.equal(html.includes("\\n"), false, "HTML must not contain literal escaped newline artifacts");
assert.equal(app.includes("\\n"), false, "app.js must not contain literal escaped newline artifacts");
assert.match(pin, /login_pin/, "Returning owner must authenticate through the server");
assert.match(pin, /check_session/, "Saved owner sessions must be validated server-side on return");
assert.doesNotMatch(pin, /setup_pin|pinSetupForm|check_setup/, "Owner PIN creation flow must not be exposed in the browser");
assert.match(pin, /nova.owner.session.v2/, "Successful PIN login must store the server session token");
assert.doesNotMatch(pin, /PBKDF2|localStorage\.setItem\(["']nova\.owner\.pin\.hash/, "PIN hash must not be stored or derived in the browser");
assert.match(edge, /deriveServerPinHash/, "PIN must be hashed on the server with PBKDF2");
assert.match(edge, /PIN_ITERATIONS = 310000/, "Server-side PIN hashing must use a high iteration count");
assert.match(edge, /nova_record_pin_failure/, "Failed PIN attempts must be counted atomically on the server");
assert.match(edge, /10 دقائق/, "Six failed PIN attempts must trigger a ten-minute lockout");
assert.match(edge, /nova_owner_sessions/, "PIN login must issue a server-validated session");
assert.match(edge, /action === "tts"/, "Server must expose authenticated neural TTS");
assert.match(edge, /requestSonexSpeech/, "Speech must use Sonex Labs through the Supabase Edge Function");
assert.match(edge, /requestTtsForFreeSpeech/, "Speech must support TTSForFree through the existing server-side voice engine");
assert.match(edge, /api\.ttsforfree\.com\/api\/TTS\/CreateBy/, "TTSForFree jobs must be created server-side");
assert.match(edge, /api\.ttsforfree\.com\/api\/TTS\/Status\//, "TTSForFree asynchronous jobs must be polled before fetching audio");
assert.match(edge, /api\.ttsforfree\.com\/api\/Common\/GetListVoice/, "TTSForFree voices must be loaded and verified server-side");
assert.match(edge, /ttsforfree/, "TTSForFree must be an allowed speech provider");
assert.match(edge, /api\.sonexlabs\.com\/v1\/speech/, "Sonex speech must be requested server-side");
assert.match(edge, /api\.sonexlabs\.com\/v1\/voices/, "Sonex voice list must be loaded server-side");
assert.match(edge, /action === "tts_gemini"/, "Server must expose Gemini AI Studio TTS");
assert.match(edge, /requestGeminiTTS/, "Gemini speech must be generated through the server-side TTS helper");
assert.match(edge, /gemini-2\.5-flash-preview-tts/, "Gemini TTS must use a supported audio generation model");
assert.match(edge, /action === "speech_get"/, "Speech settings must be readable through the owner session");
assert.match(edge, /action === "speech_save"/, "Speech API keys must be saved through the secure server");
assert.match(edge, /action === "speech_activate"/, "Selecting a saved speech provider must activate it server-side");
assert.match(edge, /nova_speech_provider_keys/, "Each speech provider must retain its own encrypted Vault credential");
assert.match(edge, /configured_providers: configuredProviders/, "Speech settings must report which providers have saved credentials");
assert.match(edge, /nova_speech_settings/, "Fixed voice configuration must be stored server-side");
assert.match(app, /loadSpeechSettings/, "Client must load fixed voice settings");
assert.match(app, /const voicePrefix = speechVendor \? "nova\." \+ speechVendor \+ "\.voice\." : ""/, "Only the active server speech provider may supply a cloud voice preference namespace");
assert.match(app, /saveSpeechSettings/, "Client must save fixed voice settings");
assert.match(app, /state\.processing/, "Voice turns must be serialized to prevent overlapping conversations");
assert.match(app, /pending\?\.stage === "confirm_cancel"/, "Reminder cancellation must require explicit confirmation");
assert.match(app, /pending\?\.stage === "choose_cancel"/, "Ambiguous reminder cancellation must ask the owner to choose a target");
assert.match(app, /ألغيت اختيار الموعد ومش هلغي أي حاجة/, "The owner must be able to safely abandon a pending cancellation choice");
assert.match(app, /intent\.action === "cancel_confirmed"/, "Only a confirmed cancellation may update saved reminders");
assert.match(app, /قائمة المواعيد اتغيرت من وقت التأكيد/, "Cancellation must revalidate selected reminders before changing them");
assert.match(app, /detail\.requestId[\s\S]*expectedRequestId/, "Late native TTS events must not finish a newer playback");
assert.match(app, /bridge\.speakText\(text, expectedRequestId\)/, "Native speech requests must carry a playback correlation ID");
assert.match(app, /clearTimeout\(timeoutId\)/, "Native speech timeout must be cleared after completion");
assert.match(app, /const rawReply = sanitizeInternalReply\(result\.reply/, "AI reply must be sanitized before emotion parsing");
assert.match(html, /id="testSpeechOutput"/, "Voice settings must expose a direct speaker output test");
assert.match(app, /function runSpeakerOutputTest\(/, "Speaker test must generate a short direct Web Audio tone");
assert.match(app, /صدق الصوت: لا تقولي أبدًا/, "SOLINA must never claim that audio is audible without user confirmation");
assert.match(app, /connectSpeechAnalyser/, "Audio waveform must be analyzed for the orb");
assert.match(app, /function connectSpeechAnalyser\(source\)[\s\S]{0,500}outputGain\.connect\(speechAudioContext\.destination\)/, "Audio must connect to speakers through an explicit unity-gain output before optional waveform analysis");
assert.match(app, /source\.connect\(analyser\)/, "Waveform analysis must tap the audio in parallel without being the speaker output path");
assert.match(app, /\[NOVA_EMOTION:/, "AI must provide emotion markers for speech segments");
assert.match(app, /قسّم ردك إلى أجزاء طبيعية حسب تغيّر المعنى/, "AI prompt must request context-based emotion changes");
assert.match(app, /أنتِ سولينا، بنت مصرية مستقلة الشخصية/, "Solina must have a distinct, consistently feminine identity");
assert.match(app, /هويتك أنثى دائمًا/, "Solina prompt must enforce a single feminine identity");
assert.doesNotMatch(app, /speechMaleVoice|tts_chatterbox|أنت سولي/, "Client must contain no legacy persona or male voice path");
assert.match(app, /getDeviceArabicVoice\(\)/, "Device TTS must select an available Arabic or device voice");
assert.match(app, /مزود الصوت لم يرجع صوتًا نسائيًا موثقًا/, "Cloud provider voices must be validated as female");
assert.match(app, /recognition\.maxAlternatives = 3/, "Speech recognition must collect alternatives for Egyptian Arabic disambiguation");
assert.match(app, /voiceAlternatives/, "Alternative speech transcripts must be passed as context to the AI");
assert.match(app, /Keep a short rolling draft across pauses/, "Speech without the wake word must be held briefly across pauses instead of dropped");
assert.match(app, /8000\)/, "Unaddressed speech drafts must expire after a short silence to avoid ambient capture");
assert.match(app, /Typed input follows the same wake-word rule/, "Typed drafts must wait for the wake word when voice session is not active");
assert.match(app, /تفاصيل النماذج:/, "Provider failures must expose safe model diagnostics to the owner");
assert.match(html, /سولينا/, "The female persona must be named Solina in the UI");
assert.doesNotMatch(html, /سولين(?!ا)/, "The old female persona name must not remain in the UI");
assert.doesNotMatch(app, /Math\.random\(\).*setSpeechMouthLevel/, "Orb audio response must not be random");
assert.match(app, /decodeAudioData/, "Android audio-context playback fallback must remain available");
assert.match(androidMain, /requestIdFromUtterance/, "Android TTS events must preserve the originating utterance ID");
assert.match(androidMain, /pendingTtsRequestId/, "Queued Android TTS must preserve its request ID until engine initialization");
assert.match(html, /id="speechApiKey"/, "The UI must provide a secure speech key entry");
assert.doesNotMatch(html, /label class="field-label">صوت سولي \(رجالي\)/, "Only Solina voice settings may be visible");
assert.match(html, /id="speechFemaleVoice"/, "The UI must provide a female voice selector");
assert.match(html, /ElevenLabs/, "The UI must expose ElevenLabs as a speech provider");
assert.match(html, /id="speechProvider"/, "The UI must allow selecting the speech provider");
assert.match(edge, /api\.elevenlabs\.io\/v1\/text-to-speech/, "ElevenLabs TTS must be called server-side");
assert.match(edge, /api\.elevenlabs\.io\/v1\/models/, "ElevenLabs API keys must be verified before saving");
assert.match(edge, /xi-api-key/, "ElevenLabs credentials must only be sent from the server");
assert.match(app, /invokeNova\(speechAction/, "Client must dispatch TTS to the selected cloud provider");
assert.match(app, /const useGeminiTts = engine === "gemini"/, "Gemini TTS must be explicitly selectable; auto follows the selected provider");
assert.match(app, /const speechAction = useGeminiTts \? "tts_gemini" : "tts"/, "Cloud speech must route to the selected TTS backend");
assert.match(app, /await speakWithDevice\(spokenText, speechSegments\)/, "Cloud TTS failures must fall back to the phone voice");
assert.match(app, /return female\(egyptian\) \|\| egyptian\[0\] \|\| female\(arabic\) \|\| arabic\[0\] \|\| null/, "Device TTS must never bind Arabic text to an unrelated non-Arabic voice");
assert.match(app, /utterance\.lang = \/\^ar\(\?:-\|\$\)\/i\.test\(String\(voice\?\.lang \|\| ""\)\) \? voice\.lang : "ar-EG"/, "Browser TTS must request Egyptian Arabic even when no Arabic voice is enumerated");
assert.match(app, /المتصفح لم يبدأ نطق النص العربي/, "Device TTS must expose a clear timeout when browser speech never starts");
assert.match(app, /Browser TTS audio is not exposed to Web Audio; animate only when the engine reports text boundaries/, "Browser TTS must not animate the orb using estimated time when audio is not available for analysis");
assert.match(app, /testDeviceSpeech/, "A dedicated Arabic speech test must be available separately from the speaker beep");
assert.match(html, /اختبار نطق جملة عربية من الجهاز/, "The UI must expose a real Arabic speech test, not only a tone test");
assert.match(app, /فشل الصوت السحابي:[\s\S]{0,240}وفشل صوت الجهاز:/, "When both cloud and device TTS fail, both root errors must be shown");
assert.match(app, /تم التحويل إلى صوت الجهاز/, "A successful device fallback must be reported transparently");
assert.match(html, /لا يتم الانتقال إلى مزود سحابي آخر تلقائيًا/, "Speech settings must promise no alternate cloud provider fallback");
assert.match(html, /اختيار مزود محفوظ يبدّل خدمة توليد الصوت السحابي فورًا[\s\S]{0,420}مزود الصوت هنا خاص بتحويل الرد المكتوب إلى كلام/, "Speech provider settings must explain immediate activation and distinguish TTS from the AI response provider");
assert.match(html, /بدون صوت — رد مكتوب فقط/, "User must be able to disable speech output");
assert.match(app, /engine === "mute"/, "Mute mode must return text-only replies without invoking TTS");
assert.match(app, /allowedEngines = \["gemini", "server", "device", "mute"\]/, "Only explicitly selected speech engines may be restored");
assert.match(app, /savedEngine = allowedEngines\.includes\(storedEngine\) \? storedEngine : "server"/, "Default speech engine must be explicit cloud selection, never auto");

assert.match(app, /SpeechSynthesisUtterance/, "The optional on-device speech engine must remain available");
assert.match(app, /utterance\.rate = 1\.05;[\s\S]{0,80}utterance\.pitch = 1\.08;/, "Browser TTS must configure the declared utterance object");
assert.doesNotMatch(app, /\butter\.(?:rate|pitch)\s*=/, "Browser TTS must not reference an undefined utter variable");
assert.match(app, /لا تبدأ بسؤاله عن مشاريعه أو شغله/, "NOVA must not steer casual conversation toward projects");
assert.match(app, /الملف الشخصي وسجل المشاريع معلومات خلفية فقط/, "Profile memories must not dominate unrelated conversations");
assert.match(edge, /هذه الذاكرة خلفية اختيارية وليست موضوعًا افتراضيًا/, "Retrieved memory must remain subordinate to the current request");
assert.match(app, /speechAudioCache/, "Neural speech reuse cache must stay memory-only");
assert.match(app, /rememberSpeechAudio/, "Generated neural audio must be cached for exact repeats in the current session");
assert.match(app, /Gemini receives the complete reply in ONE request/, "Gemini TTS must not create a request for every sentence");
assert.match(app, /rememberSpeechAudio\(speechCacheKey, result\)/, "Valid neural speech audio must be cached for the selected provider and voice");
assert.match(html, /عند فشل السحابة تحاول سولينا صوت الجهاز/, "The UI must explain the cloud-to-device fallback policy");
assert.match(html, /لمدة 12 ساعة/, "The UI must disclose the quota cooldown behavior");
assert.match(html, /<option value="gemini">Google Gemini TTS فقط<\/option>/, "The UI must expose Gemini as an explicit speech engine");
const fakeSpeechStorage = (() => { const values = new Map(); return { getItem: (key) => values.has(key) ? values.get(key) : null, setItem: (key, value) => values.set(key, String(value)), removeItem: (key) => values.delete(key) }; })();
assert.equal(isSpeechQuotaCoolingDown("elevenlabs", fakeSpeechStorage, 1000), false, "Speech providers must start without an unnecessary cooldown");
assert.equal(markSpeechQuotaExceeded("elevenlabs", fakeSpeechStorage, 1000), true, "Quota failures must record a provider-specific cooldown");
assert.equal(isSpeechQuotaCoolingDown("elevenlabs", fakeSpeechStorage, 1001), true, "A quota-exhausted provider must not receive repeated requests");
assert.equal(isSpeechQuotaCoolingDown("sonexlabs", fakeSpeechStorage, 1001), false, "One provider quota must not disable a different provider");
assert.equal(isSpeechQuotaCoolingDown("elevenlabs", fakeSpeechStorage, 1000 + SPEECH_QUOTA_COOLDOWN_MS + 1), false, "Provider cooldowns must expire automatically");
assert.equal(clearSpeechQuotaCooldown("elevenlabs", fakeSpeechStorage), true, "A provider cooldown must be clearable after a successful request");
assert.match(speechQuotaCooldownKey("elevenlabs"), /elevenlabs$/, "Cooldown keys must be isolated by provider");
assert.match(app, /SPEECH_QUOTA_EXCEEDED/, "The client must recognize a provider quota response and fall back to device speech");
assert.match(app, /speechQuotaProvider = useGeminiTts \? "gemini" : speechVendor/, "Speech quota cooldowns must be isolated by the actually selected TTS provider");
assert.ok(!app.includes('state.speechProvider || "sonexlabs"'), "Speech playback must never silently default to Sonex Labs");
assert.ok(app.includes('if (engine === "server" && !speechVendor)'), "Server TTS must fail closed when no cloud provider is confirmed active");
assert.ok(app.includes('? { text: spokenText, persona }'), "Gemini TTS must use its own request contract without inheriting another provider's voice ID");
assert.ok(app.includes('speechEngineSelect.value === "server" && state.speechProvider'), "Changing to Gemini must not load the selected server vendor's voice catalog");
assert.match(app, /if \(isSpeechQuotaCoolingDown\(quotaProvider\)\) return null/, "Stop acknowledgements must honor provider cooldowns too");
assert.ok(app.includes("if (!result && isSpeechQuotaCoolingDown(speechQuotaProvider))"), "Provider cooldowns must block uncached TTS requests");
assert.ok(app.includes("if (!result) {") && app.includes("clearSpeechQuotaCooldown(speechQuotaProvider);"), "Provider cooldowns may clear only after an uncached TTS request succeeds");
assert.match(edge, /SPEECH_QUOTA_EXCEEDED/, "The edge function must return a safe quota-specific response");
assert.match(edge, /SPEECH_VOICE_VERIFICATION_TTL_MS/, "Female voice verification must be cached to avoid a provider API call on every reply");

assert.match(app, /audio\/mpeg/, "The client must accept Sonex MP3 audio");
assert.match(app, /nova:authenticated/, "The app must receive the authenticated server session");
assert.doesNotMatch(html, /id="pinSetupForm"|إنشاء كود المالك/, "PIN creation screen must be removed after initial setup");
assert.match(html, /id="pinLoginForm"/, "Returning owner PIN form must exist");
assert.doesNotMatch(html, /id="ownerLoginForm"|id="recoveryCode"/, "Legacy email login and recovery UI must be removed");
assert.doesNotMatch(app, /signInAnonymously|signUp\(/, "Public anonymous or sign-up flow must not return");
assert.doesNotMatch(app, /window\.nova\s*=|supabase\s*\};/, "Supabase client must not be exposed on a global debug object");
assert.match(edge, /sha256Hex\(token\)/, "Edge Function must hash and validate custom session tokens server-side");
assert.match(edge, /action === "check_session"/, "Saved browser sessions must be renewed and validated server-side");
assert.match(edge, /action === "profile_get"|action === "profile_save"/, "Owner profile memory must be stored and loaded server-side");
assert.match(edge, /OWNER_USER_ID/, "Edge Function must enforce the owner allowlist");
assert.match(edge, /readJsonBody\(req\)/, "Edge Function must enforce a bounded request body");
assert.match(app, /prepareConversationRequestMessages\(requestMessages\)/, "Client must normalize the chat context before sending");
assert.match(conversationRequest, /systemParts\.join/, "Supplemental system guidance must be merged into one system message");
assert.match(conversationRequest, /slice\(-23\)/, "Chat context must retain at most 23 dialogue messages plus one system message");
assert.match(edge, /normalizeMessages\(body\?\.messages\)/, "Chat messages must be validated and normalized");
assert.match(edge, /expectedHost && h !== expectedHost/, "Official provider types must be pinned to their official host");
assert.match(edge, /nova_consume_rate_limit/, "Server-side rate limiting must be enforced");
assert.match(edge, /actionLimits/, "Each API action must have an explicit request limit");
assert.doesNotMatch(edge, /SUPABASE_SERVICE_ROLE_KEY\s*=\s*["'][^"']+["']/, "Service-role secrets must not be hard-coded");
assert.match(workflow, /needs: check/, "Pages deployment must depend on the quality check job");
assert.match(workflow, /npm test/, "CI must run repository tests");
assert.doesNotMatch(html + app + css + workflow, /nova-3d\\.js|initNOVACharacter3D|character3D|legacy-mannequin|old-robot-renderer|has-3d/, "Legacy mannequin renderer must stay removed");
assert.doesNotMatch(html, /novaRobot/, "Legacy full avatar must be removed");
assert.doesNotMatch(html, /robot-neck|robot-torso|robot-arm|robot-leg/, "No robot body parts remain");
assert.equal((html.match(/data-settings-page="/g) || []).length, 6, "Settings must expose six independent pages including device permissions");
assert.match(html, /data-settings-home/, "Settings must open on a clear category home");
assert.match(html, /id="settingsBackButton"/, "Settings pages must provide back navigation");
assert.match(html, /data-open-settings-page="memory"/, "The notebook must be reachable from the settings catalog");
assert.match(html, /class="owner-code-input"/, "Owner name must use the technical identity field style");
assert.match(app, /function openSettingsPage\(pageId\)/, "Settings categories must open as separate pages");
assert.match(app, /settingsBackButton.*showSettingsHome|showSettingsHome.*settingsBackButton/s, "Settings must return from a page to the category home");
assert.ok(css.includes("textarea#ownerMemory") && css.includes("repeating-linear-gradient"), "Owner memory must use the ruled notebook presentation");
assert.match(css, /settings-nav-card/, "Settings catalog cards must have dedicated branded styling");
assert.match(html, /id="solinaWaveCanvas"/, "The home screen must show Solina audio sphere");
assert.doesNotMatch(html, /faceScreen|novaFaceMount|novaFaceOnly|faceMouth/, "No robot face markup may remain");
assert.match(app, /window\.solinaWave\?\.setMood\(mood\)/, "The Solina audio orb must follow live conversation states");
assert.match(app, /const analyser = connectSpeechAnalyser\(source\)/, "The decoded cloud audio source must be passed to the audio analyser");
assert.match(app, /source\.start\(0\)/, "Decoded cloud speech must start playback");
assert.match(app, /animateOrbFromAudio/, "The orb must react continuously to actual speech waveform");
assert.match(app, /getByteFrequencyData/, "The orb must react to audio frequencies as well as amplitude");
assert.match(app, /window\.solinaWave\?\.setLevel\(amount, energy\)/, "Measured speech amplitude must drive the Solina orb");
assert.match(css, /solina-wave-canvas/, "Solina waveform canvas must have dedicated styling");
assert.match(css, /solina-wave-canvas/, "Solina orb has its own layered visual styling");
assert.match(css, /solina-breathe/, "Solina orb includes soft pulsing motion");
assert.match(css, /solina-breathe/, "Solina orb animates in listening state");
assert.match(app, /setSpeechSegmentTone\("neutral"\)/, "Speech segment tone must reset when playback ends");
assert.match(app, /function isStopVoiceCommand\(/, "Stop phrases must be detected locally");
assert.match(app, /history_append/, "Every user and assistant message must be persisted independently");
assert.match(app, /historyQueues: \{ soleen: Promise\.resolve\(\) \}/, "Only Solina conversation history may be active");
assert.match(app, /database round trip before NOVA starts thinking/, "Chat processing must not wait for the user-history write");
assert.match(app, /Start speech immediately\. History writes are serialized in the background\./, "Speech playback must begin without waiting for history persistence");
assert.match(app, /history_search/, "Both personas must be able to search persistent conversation history");
assert.match(app, /nova.stopAudio.cache.v1/, "Stop acknowledgement audio must be cached locally");
assert.doesNotMatch(app, /بيتـ?حول لصوت الجهاز|بيتحول لصوت الجهاز/, "Cloud speech failures must not silently switch voice identity");
assert.match(edge, /action === "history_append"/, "Server must append each conversation message");
assert.match(edge, /action === "history_search"/, "Server must search both personas' history under owner scope");



const secretPatterns = [
  /sk-[A-Za-z0-9]{20,}/,
  /sb_secret_[A-Za-z0-9_-]{20,}/,
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
  /eyJ[A-Za-z0-9_-]{30,}\.eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/
];
for (const [name, source] of [["index.html", html], ["app.js", app], ["style.css", css], ["pin.js", pin], ["nova-ai", edge]]) {
  for (const pattern of secretPatterns) assert.doesNotMatch(source, pattern, name + " may contain a committed secret");
}

const prayerReminder = parseTaskCommand("اعملي تذكير بعد صلاة العصر", new Date("2026-11-28T10:00:00+02:00"));
assert.equal(prayerReminder?.action, "create_prayer_reminder", "Prayer reminder requests must not ask the owner for a clock time");
assert.equal(prayerReminder?.prayer, "asr", "Asr prayer intent must be identified deterministically");
assert.equal(prayerReminder?.offsetMinutes, 0, "A prayer reminder defaults to the prayer's actual time");
const beforePrayer = parseTaskCommand("فكريني قبل صلاة العصر بعشر دقايق", new Date("2026-11-28T10:00:00+02:00"));
assert.equal(beforePrayer?.action, "create_prayer_reminder", "Relative prayer reminders must be recognized");
assert.equal(beforePrayer?.offsetMinutes, -10, "Before-prayer offset must be calculated correctly");
const afterPrayer = parseTaskCommand("اعملي تذكير بعد صلاة المغرب بعشر دقائق", new Date("2026-11-28T10:00:00+02:00"));
assert.equal(afterPrayer?.offsetMinutes, 10, "After-prayer offset must be calculated correctly");
const halfPast = parseTaskCommand("فكريني بكرة الساعة تلاتة ونص مساء عشان الاجتماع", new Date("2026-11-28T10:00:00+02:00"));
assert.equal(halfPast?.action, "create", "Spoken half-hour clock expressions must be understood");
assert.equal(new Date(halfPast.scheduledAt).getHours(), 15, "Half-past parsing must preserve the requested PM hour");
assert.equal(new Date(halfPast.scheduledAt).getMinutes(), 30, "Half-past parsing must resolve thirty minutes");
const quarterPast = parseTaskCommand("فكريني بكرة الساعة أربعة وربع صباحا عشان الصلاة", new Date("2026-11-28T10:00:00+02:00"));
assert.equal(new Date(quarterPast.scheduledAt).getHours(), 4, "Quarter-past parsing must preserve the requested hour");
assert.equal(new Date(quarterPast.scheduledAt).getMinutes(), 15, "Quarter-past parsing must resolve fifteen minutes");
const quarterTo = parseTaskCommand("فكريني بكرة الساعة تلاتة إلا ربع مساء عشان الاجتماع", new Date("2026-11-28T10:00:00+02:00"));
assert.equal(new Date(quarterTo.scheduledAt).getHours(), 14, "Quarter-to parsing must roll back to the preceding hour");
assert.equal(new Date(quarterTo.scheduledAt).getMinutes(), 45, "Quarter-to parsing must resolve forty-five minutes");
const cancelBothKinds = parseTaskCommand("الغى كل التذكيرات والمنبهات", new Date("2026-11-28T10:00:00+02:00"));
assert.equal(cancelBothKinds?.action, "cancel", "Canceling all reminders and alarms must be parsed as a combined request");
assert.equal(cancelBothKinds?.type, null, "A combined reminder and alarm request must not accidentally filter out reminders");


assert.ok(edge.includes("runMemoryInterpreter(admin, userId, MEMORY_GRAPH_INSTRUCTION"), "Explicit memory saves must use the configured model to extract general semantic facts");
assert.ok(edge.includes("memory_graph: memoryGraph"), "Structured semantic facts must be persisted alongside the original note");
assert.ok(edge.includes("MEMORY_RECALL_INSTRUCTION"), "Memory retrieval must use meaning and context rather than keyword-only matching");
assert.ok(edge.includes("MEMORY_DELETE_INSTRUCTION"), "Deletion targets must be resolved by meaning before confirmation");
assert.ok(edge.includes("MEMORY_CORRECTION_INSTRUCTION"), "Corrections must identify a fact and property semantically");
assert.ok(edge.includes("correction_evidence: newValueEvidence"), "Corrected values must retain the user's exact evidence");
assert.ok(edge.includes("semantic_graph: item.metadata?.memory_graph"), "Deletion must compare semantic context when available");
assert.ok(edge.includes("selectedCorrectionIds.length === 1"), "Fact correction must bind to one owner-scoped memory before updating");
assert.ok(edge.includes('pending_action: "delete_confirmation"'), "Semantic deletion must remain confirmation-gated");
assert.ok(edge.includes("newValueIsGrounded"), "Fact correction must verify the proposed value against the user's own wording");
assert.ok(edge.includes("correction_history: [...previousHistory, historyEntry]"), "Fact-level corrections must preserve old and new values in history");
assert.ok(edge.includes("const correctedMemories = notes.filter"), "Correction history retrieval must include non-numeric facts as well as references");
assert.ok(edge.includes("change.previous_value") && edge.includes("change.new_value"), "Old and current values must both be answerable after a correction");
assert.ok(edge.includes("if (!pendingWrite)"), "Deletion confirmation must not be offered for an item that ceased to be active");


assert.ok(edge.includes("validateSemanticRecallIds"), "Semantic retrieval must validate model-selected IDs against owner-scoped saved notes");
assert.ok(edge.includes("original_text: String(note.content"), "Semantic retrieval must compare the complete original note as evidence");
assert.ok(edge.includes("validateConversationIntent(proposedIntent, latestUserText"), "The Edge Function must validate an AI-generated semantic intent plan");
assert.equal((edge.match(/const latestUserText =/g) || []).length, 1, "Chat memory context must define the latest user text only once");
assert.ok(edge.includes("extractMemoryTokens(latestUserText)"), "Arabic memory tokenization must use the shared tested helper");
assert.match(edge, /relativeDay !== null \|\| explicitDate/, "History recall must support relative and explicit dates");
assert.match(edge, /timeZone: "Africa\/Cairo"/, "History timestamps must be interpreted in Cairo local time");
assert.match(app, /const asksPastConversation =/, "Chat requests must detect references to previous conversations");
assert.match(app, /searchConversationMemory\(text, signal\)/, "Relevant prior transcript excerpts must be added to the model context");
assert.ok(app.includes("shouldSearchConversationArchive(text)"), "Chat requests must use the explicit historical-reference gate");
assert.ok(app.includes("shouldPlanToolRequest(text, asksCurrentBusinessMetrics)"), "Tool planning must be limited to actual capability requests and source-backed business research");


console.log("NOVA repository checks passed.");



assert.match(app, /messagesByPersona: \{ soleen: \[\] \}/, "The app must keep only Solina persona state");
assert.match(app, /state\.messagesByPersona\[state\.persona\] = state\.messages\.slice\(\)/, "Current persona history must be saved independently");
assert.match(app, /state\.messages = \(state\.messagesByPersona\[persona\] \|\| \[\]\)\.slice\(\)/, "Switching persona must restore only that persona's history");
assert.match(app, /ابدأ محادثة جديدة مع /, "Persona switch must visually separate the conversation");

assert.match(app, /إفيهات مصرية ذكية ومواقف يومية/, "The AI persona must use natural Egyptian humor");
const solinaPromptStart = app.indexOf('      content: "أنتِ سولينا، بنت مصرية مستقلة الشخصية وصاحبة إسلام.');
const solinaPromptEnd = app.indexOf("\n    });", solinaPromptStart);
assert.ok(solinaPromptStart >= 0 && solinaPromptEnd > solinaPromptStart, "A compact Solina system prompt must be present");
assert.ok(solinaPromptEnd - solinaPromptStart < 3200, "The client-side system prompt must stay compact to reduce latency and token cost");
assert.match(app, /الرد على الموضوع الحالي أولًا/, "The current user request must take priority over unrelated memory");
assert.ok(app.includes("إدارة المواضيع: اتبعي الموضوع الحالي") && app.includes("لا تفرضي سؤال متابعة"), "The assistant must stop reviving completed topics and repetitive follow-ups");
assert.match(app, /افهمي العلاقة بين الرسالة الحالية والسياق من المعنى الكامل/, "Solina must not force continuity across unrelated topics");
assert.ok(!app.includes("state.profile ||"), "Owner profile must not be duplicated in the client prompt because the backend injects it");

assert.match(app, /الصدق أساسي/, "The AI persona must explicitly prioritize honesty and uncertainty");

assert.match(app, /function sanitizeInternalReply\(/, "Client must sanitize internal memory tags before display and TTS");
assert.match(app, /sanitizeInternalReply/, "Client reply sanitizer must be used");
assert.match(edge, /function sanitizeInternalReplyText\(/, "Server must sanitize internal memory metadata");
assert.match(edge, /sanitizeInternalReplyText/, "Server reply sanitizer must be used");
assert.match(edge, /ordinary words/, "Server sanitizer must remove plain-text NOVA MEMORY leaks");
assert.match(edge, /NOVA_PROVIDER_TIMING/, "Provider latency must be logged per model without logging prompts or credentials");


assert.match(app, /if \(!state\.voiceSessionActive && !local\.addressed\)/, "Ambient speech must not trigger AI until Solina is addressed");
assert.match(app, /const wakePattern = .*سولينا/, "Only Solina wake word should arm hands-free voice");
assert.ok(app.includes(String.raw`سو\s*إلينا`), "Speech recognition must normalize split Su Elina pronunciations");
assert.match(app, /سولينه\|سولينا\|سيلينه\|سيلينا\|سلينا\|سيليا/, "Speech recognition must normalize common Solina name substitutions");
assert.match(app, /Canonicalize common phonetic spellings/, "Wake-word aliases must be documented and normalized before matching");
assert.match(app, /text: original/, "Wake-word requests must preserve the complete utterance before and after Solina");
assert.match(app, /Wake-word detection is position-independent/, "Solina wake word must be detected anywhere in the utterance");
assert.match(app, /withoutWakeName/, "Stop commands must work even when Solina is spoken mid-sentence");
assert.match(app, /state\.voiceSessionActive = true/, "Solina wake word must keep the voice session armed");
assert.match(app, /const VOICE_TURN_PAUSE_MS = 480/, "Voice turn should use the faster 480ms natural pause");
assert.doesNotMatch(app, /const memoryMatches = await searchConversationMemory\(text, signal\)/, "Memory retrieval must not add a separate browser round trip before chat");
assert.match(app, /exclude_conversation_id: state\.conversationIds\[state\.persona\]/, "Chat request must exclude the active conversation from older-memory retrieval");
assert.match(edge, /سياق مسترجع من محادثات سولينا السابقة/, "Chat endpoint must retrieve only Solina history");
assert.match(edge, /const voiceName = "Kore"/, "Gemini must use the fixed female voice");
assert.match(edge, /ar-EG-SalmaNeural/, "Azure speech must use the female Egyptian voice");
assert.match(edge, /labels\?\.gender.*female/, "ElevenLabs voice lists must be filtered to female voices");
assert.match(edge, /voice\?\.gender.*female/, "Sonex voice lists must be filtered to female voices");
assert.match(edge, /isVerifiedFemale/, "Server must reject any selected voice not verified as female");
assert.doesNotMatch(edge, /\bsoly\b|Puck|ShakirNeural|tts_chatterbox|Chatterbox/, "Server must not retain old persona or unverified TTS service paths");
assert.match(edge, /oldRowsResult\.error/, "Parallel history retrieval errors must be handled explicitly");
assert.match(edge, /const \[\{ data: memoryRow, error: memoryReadError \}, \{ data: models, error \}, \{ data: aiPreference, error: preferenceError \}, oldRowsResult, notesResult\] = await Promise\.all\(/, "Independent memory, model, preference, history, and selective note reads must run concurrently");
assert.match(edge, /const secretEntries = await Promise\.all\(/, "Provider secrets must be fetched concurrently instead of serially");
assert.match(html, /style\.css\?v=solina-voice-orb-v\d+/, "Solina stylesheet must use a versioned cache key");
assert.match(css, /solina-orb-stage/, "Responsive Solina voice-first layout must be present");

assert.match(app, /Keep the dedicated interrupt listener alive during playback/, "Voice interruption listener must remain active while NOVA speaks");
assert.doesNotMatch(app, /if \(state\.listening\) startInterruptRecognition\(\);\s*stopInterruptRecognition\(\)/, "Speech playback must not immediately disable the interrupt listener");

assert.match(app, /راجع ردك مرة أخيرة بصمت من ناحية الإملاء واختيار الكلمات واتساق المعنى/, "NOVA must proofread Egyptian Arabic contextually before replying");
assert.match(app, /كلمة «بكير» تظل كما هي إذا كان معناها مقصودًا/, "Contextual proofreading must preserve valid words instead of blanket replacements");
assert.match(app, /اجعل النص الذي تعرضه هو نفسه النص الذي يُرسل للصوت/, "Displayed and spoken replies must use the same corrected text");

assert.match(app, /window\.solinaWave\?\.setExpression\(state\.replyEmotion\)/, "Speech emotion must reach the Solina waveform");
assert.match(app, /window\.solinaWave\?\.setLevel\(amount, energy\)/, "Wave motion must follow measured audio amplitude");
assert.match(css, /solina-wave-canvas/, "Solina audio orb canvas must be styled");
assert.match(css, /solina-wordmark/, "Solina must be the only visible product identity");

assert.match(html, /id="solinaWaveCanvas"/, "Solina voice orb must be mounted");
assert.match(html, /solina-voice\.css/, "Solina visual layer must be loaded");
assert.match(app, /window\.solinaWave\?\.setLevel\(amount, energy\)/, "Live speech amplitude drives the Solina orb");
assert.match(css, /solina-orb-stage/, "Large central audio visualizer must be present");
assert.match(css, /solina-breathe/, "Solina audio orb must pulse");
assert.match(app, /window\.solinaWave\?\.setLevel\(amount, energy\)/, "Audio orb must follow real playback amplitude");

assert.match(app, /wakePattern = .*سولينا/, "Only the Solina wake word should activate voice turns");
assert.ok(app.includes(String.raw`const wakePattern = /(?:^|\s)`), "Wake-word matching must use a real whitespace boundary");
assert.ok(app.includes(String.raw`normalized.replace(/(?:^|\s)`), "Stop-command matching must use a real whitespace boundary");
assert.doesNotMatch(app, /wakePattern = .*نوفا|wakePattern = .*سولي(?!نا)|wakePattern = .*سولين(?!ا)/, "Old wake-word aliases must not activate the assistant");

assert.doesNotMatch(app, /واجهة NOVA مفتوحة حاليًا في الوضع المحلي/, "Cloud AI must never silently fall back to a fake local reply");
assert.doesNotMatch(app, /async function restoreOwnerSession\(/, "Only pin.js may restore the owner session to prevent competing startup checks");
assert.doesNotMatch(app, /void restoreOwnerSession\(\)/, "The app must not call a removed duplicate session restoration function");
assert.match(app, /حصلت مشكلة ومنعتني من الرد/, "Chat failures must be visible to the owner instead of silently leaving the thinking state");
assert.match(pin, /check_session/, "The single owner-session bootstrap must validate saved sessions server-side");
assert.match(pin, /openApp\(saved\)/, "A valid saved owner session must open the app without another PIN prompt");
assert.doesNotMatch(app, /if \(!state\.session\) throw new Error\("جلسة سولينا غير متصلة/, "Chat requests must let invokeNova recover a stale owner session before failing");
assert.match(app, /await window\.novaEnsureOwnerSession\(\)/, "Chat requests must recover the owner session through the shared API bootstrap");

assert.match(app, /voiceSessionActive: false/, "Voice session must begin disarmed");
assert.match(app, /if \(!state\.voiceSessionActive && !local\.addressed\)/, "Only Solina wake word may arm a hands-free session");
assert.match(app, /state\.voiceSessionActive = true/, "Saying Solina must arm continuous conversational turns");
assert.match(app, /}, VOICE_TURN_PAUSE_MS\);/, "AI turn must use the shared natural-silence threshold");
assert.match(app, /ناديني: سولينا/, "The wake prompt must use Solina, never NOVA");
assert.doesNotMatch(app, /مستني تناديني: نوفا|مستني تناديني يا نوفا/, "No stale NOVA wake prompt may remain");
assert.match(app, /state\.voiceSessionActive = false;\s*cancelCurrentTurn/, "Stopping the microphone must close the armed voice session");

assert.match(app, /function openSettings\(\) \{[\s\S]*?showSettingsHome\(\);[\s\S]*?\$\("settingsDialog"\)\.showModal\(\);[\s\S]*?Promise\.allSettled\(\[loadProviders\(\), loadOwnerMemory\(\), loadPersonalItems\(\), loadSpeechSettings\(\), refreshPermissionCards\(\)\]\);[\s\S]*?\}/, "Opening settings must show the category home and refresh providers, memory, personal items, speech, and device permissions");
assert.match(app, /جاري تحميل مفاتيح API المحفوظة/, "Provider list must show a loading state instead of a false empty state");
assert.match(app, /تعذر تحميل المفاتيح من الخادم:/, "Provider list failures must be shown as errors, not as an empty key list");
assert.match(html, /id="reloadProvidersButton"/, "Settings must provide a manual API key list refresh control");

assert.match(app, /window\.solinaActivateOwnerSession = \(token\) => activateOwnerSession\(token\)/, "The app must expose a direct validated-session handoff callback");
assert.match(app, /const alreadyBootstrapped = activatedOwnerSession === token/, "Session activation must restore state.session even when the same token was previously activated");
assert.match(app, /if \(alreadyBootstrapped\) return/, "Duplicate session handoffs must skip only bootstrap work, not session restoration");
assert.match(app, /activatedOwnerSession = null/, "A rejected session must reset the activation guard before reauthentication");
assert.match(app, /window\.__solinaPendingOwnerToken/, "The app must replay a session token if the auth event arrived before module startup");
assert.match(pin, /window\.solinaActivateOwnerSession\?\.\(token\)/, "PIN bootstrap must call the app directly as well as dispatching the auth event");
assert.match(pin, /window\.novaEnsureOwnerSession = ensureOwnerSession/, "Protected app actions must be able to restore the owner session on demand");
assert.match(pin, /temporary network failure must never erase a still-valid owner token/, "Transient network failures must not destroy the saved owner session");
assert.match(app, /await window\.novaEnsureOwnerSession\(\)/, "Protected API calls must recover a missing owner session before failing");

assert.match(pin, /if \(result\.valid\) \{ openApp\(saved\); return saved; \}/, "Validated owner session restoration must return the token to callers");
assert.doesNotMatch(pin, /payload\.token \? \{ "Authorization": "Bearer "/, "Session validation must send the custom owner token in its JSON body, not as a Supabase JWT");
assert.match(app, /const restoredToken = await window\.novaEnsureOwnerSession\(\);\s*if \(typeof restoredToken === "string" && restoredToken\) state\.session = restoredToken/, "Protected calls must receive the validated owner token directly");

assert.match(app, /localStorage.getItem\("solina.owner.name"\)/, "Owner display name must persist across reloads on this device");
assert.match(app, /localStorage.setItem\("solina.owner.name", state.ownerName\)/, "Owner display name changes must be saved");
assert.match(app, /function updateMemoryMeta\(updatedAt = null\)/, "Memory settings must show last update and saved item count");
assert.match(app, /result.updated_at/, "Memory timestamps returned by the server must be displayed");
assert.match(html, /id="reloadOwnerMemory"/, "Owner must be able to refresh saved memory manually");
assert.match(html, /id="memoryUpdated"/, "Memory panel must display its saved status and timestamp");
assert.match(html, /id="noteTitle"/, "The account notebook must include a note title field");
assert.match(html, /id="noteContent"/, "The account notebook must include a note body field");
assert.match(html, /id="savedNotesList"/, "Saved account notes must be visible in the notebook");
assert.match(html, /id="tasksFeedback"/, "The tasks page must show cloud synchronization status");
assert.match(html, /كل المواعيد والمنبهات والمهام محفوظة في حسابك السحابي/, "The UI must explain that personal items are account-owned");
assert.match(personalItemsMigration, /create table if not exists public\.nova_personal_items/, "Account-owned reminders, alarms, tasks and notes need a dedicated table");
assert.match(personalItemsMigration, /enable row level security/, "Personal items must enable RLS");
assert.match(personalItemsMigration, /using \(false\) with check \(false\)/, "Direct public and authenticated table access must be denied");
assert.match(personalItemsMigration, /grant all on public\.nova_personal_items to service_role/, "Only the authenticated server function should access personal items");
assert.match(edge, /action === "personal_items_list"/, "The owner API must list account-synced personal items");
assert.match(edge, /action === "personal_item_save"/, "The owner API must save personal items");
assert.match(edge, /action === "personal_item_update"/, "The owner API must update completion and snooze state");
assert.match(edge, /action === "personal_item_delete"/, "The owner API must delete notes");
assert.match(app, /name === "device_clock"/, "Clock questions must be routed to the local device clock through semantic planning");
assert.match(toolPlanner, /Use prayer_times only when the intended task/, "Prayer lookup must be selected semantically rather than by phrase precedence");
assert.match(app, /const remainingMinutes = Math\.max\(0, Math\.ceil\(/, "Prayer countdowns must be calculated from the device clock rather than guessed by the model");
assert.match(app, /prayerRemaining = "الوقت المتبقي محسوب برمجيًا/, "The exact prayer countdown must be supplied to the response model");

assert.match(toolPlanner, /ALLOWED_PRAYERS/, "Prayer names must be validated as structured tool arguments after semantic interpretation");

assert.match(app, /فاضل/ , "Remaining-time prayer questions must be recognized");
assert.match(app, /متبقي/ , "Alternative remaining-time prayer wording must be recognized");
assert.match(edge, /item.role === "system" \? 24000 : 12000/, "The system prompt must allow the complete assistant instructions without rejecting normal chats");
assert.match(edge, /total > 220000/, "The chat payload limit must leave room for the system prompt and live tool context");

assert.match(app, /hourCycle: "h12"/, "The live clock response must format the device's local time");
assert.match(app, /name === "device_clock"/, "The app must not require fixed clock phrases to choose the local clock tool");
assert.match(app, /invokeNova\("plan"/, "The client must request an AI-generated semantic tool plan instead of classifying search phrases locally");
assert.match(app, /let delayedProgressTimer = window\.setTimeout/, "Generic progress must be delayed until a turn is actually slow");
assert.match(app, /taskAckSpeech = speak\("حاضر، بنفّذ طلبك دلوقتي\."/ , "Actual task intents must still receive an immediate spoken acknowledgement");
assert.match(app, /onProgress\("حاضر، بدوّر دلوقتي في المصادر الحديثة\."/,"Live web research must show a task-specific progress state after semantic planning");
assert.match(app, /onProgress\("لقيت النتائج، براجع المصادر وبجهّزلك الخلاصة\."/,"Search progress must advance after live results return");
assert.match(app, /removeProgressLine\(\)/, "Transient progress messages must be removed when the final response arrives or the turn is cancelled");
assert.match(css, /\.conversation-progress/, "Live progress messages must have a distinct visual treatment");
assert.match(css, /\.progress-indicator/, "Live progress messages must show an animated activity indicator");
assert.match(edge, /html\.duckduckgo\.com\/html\//, "Live web search must use the server-side search integration");
assert.match(edge, /api\.aladhan\.com\/v1\/timingsByCity/, "Prayer times must come from the live AlAdhan service");

assert.match(edge, /\.eq\("user_id", userId\)/, "Personal item queries must always be scoped to the validated owner");
assert.match(app, /invokeNova\("personal_items_list"\)/, "The app must load items from the account rather than device storage");
assert.match(app, /async function syncNativeTasks\(\)/, "Android alarms must be restored from account data on login");
assert.match(app, /migrated_from_device: true/, "Existing local-only reminders must be migrated into the owner account before reconciliation");
assert.match(app, /Keep overdue native reminders alive/, "Account reconciliation must not cancel due reminders before the owner completes them");
assert.match(app, /setInterval\(\(\) => \{\s*if \(state\.session && !document\.hidden\) void loadPersonalItems\(\);\s*\}, 45000\)/, "Open devices must periodically refresh account items");
assert.match(androidMain, /pendingTaskSyncEvents\(\)/, "Android must expose completion and snooze events to the account sync layer");
assert.match(androidMain, /acknowledgeTaskSyncEvent\(String id\)/, "Native sync events must be acknowledged only after cloud updates succeed");
assert.match(taskStore, /recordPendingSync\(Context context, String id, String status, long scheduledAt\)/, "Native task changes must be queued until account sync succeeds");
assert.match(taskReceiver, /recordPendingSync\(context, id, "completed", 0\)/, "Completing a reminder from its notification must sync to the account");
assert.match(taskReceiver, /recordPendingSync\(context, id, "active", next\)/, "Snoozing from a notification must sync the new time to the account");
assert.match(alarmActivity, /recordPendingSync\(this, taskId, "completed", 0\)/, "Stopping the full-screen alarm must sync completion to the account");

assert.match(app, /savePersonalItem\(\{ item_type: "note"/, "Notes must be saved to the account API");
assert.match(app, /await savePersonalItem\(\{ id, item_type: intent\.type/, "Voice reminders must be saved in the account before native scheduling");
assert.match(app, /التنبيه المحلي هيتفعّل عند فتح نسخة أندرويد/, "Web-created reminders must be honestly described as account-saved pending Android scheduling");
assert.doesNotMatch(app, /قائمة التذكيرات والمنبهات تظهر هنا داخل تطبيق APK/, "Reminder visibility must no longer be APK-only");



import { parseTaskCommand, normalizeTaskText } from "../task-manager.js";
const fixedNow = new Date("2026-11-27T08:00:00+02:00");
assert.equal(parseTaskCommand("سولينا سجلي ملاحظة أراجع فكرة التطبيق", fixedNow)?.action, "create_personal_item", "Voice note requests should route to account storage");
assert.equal(parseTaskCommand("سيلينا سجلي ملاحظة أراجع فكرة التطبيق", fixedNow)?.type, "note", "Alternative wake-name pronunciation should still save notes");
assert.equal(parseTaskCommand("ضيفي مهمة أراجع المحاضرة", fixedNow)?.type, "task", "Spoken task creation should create an account task");
assert.equal(parseTaskCommand("وريني الملاحظات", fixedNow)?.action, "list_notes", "Voice requests to list saved notes should be recognized");
assert.equal(parseTaskCommand("وريني المهام", fixedNow)?.action, "list", "Voice requests to list tasks should read the account list");
assert.equal(parseTaskCommand("طيب أنا لما بقول لك اظبطي لي تذكير أو فكريني انت بتعملي منبه، أنا عايز مثلا حاجة مختلفة إن انت اللي تعملي الصوت وتنبهيني", fixedNow), null, "A product-design discussion mentioning reminders must not be parsed as a scheduling command");
assert.equal(parseTaskCommand("لما أقول هنام فكريني أغسل أسناني", fixedNow)?.action, "create_conditional_reminder", "A clear conditional reminder command must still be recognized");
const conditionalReminder = parseTaskCommand("لما أقول هنام فكريني أغسل أسناني", fixedNow);
assert.equal(conditionalReminder?.action, "create_conditional_reminder", "An event-triggered reminder must be distinguished from a clock-based reminder");
assert.equal(parseTaskCommand("لما أقول هنام فكريني أغسل أسناني", fixedNow)?.action, "create_conditional_reminder", "The conditional parser must inspect raw speech because task normalization removes reminder command verbs");
assert.equal(conditionalReminder?.triggerNormalized, "هنام", "Conditional reminder must preserve the normalized trigger phrase");
assert.match(conditionalReminder?.title || "", /أغسل أسناني/, "Conditional reminder must preserve the requested task");
assert.match(app, /metadata: \{ kind: "conditional_reminder"/, "Conditional reminders must be persisted as structured owner-scoped metadata");
assert.match(app, /pending\?\.stage === "conditional_confirmation" \|\| pending\?\.stage === "conditional_waiting"/, "Conditional reminders must preserve an outstanding completion follow-up");
assert.match(app, /stage: "conditional_waiting"/, "A not-yet-completed reminder must remain pending without hijacking unrelated chat");
assert.match(app, /if \(pending && pending\.stage !== "conditional_waiting"\)/, "Unrelated turns must not clear an outstanding conditional reminder follow-up");
assert.match(app, /intent: \{ action: "cancel_confirmed", ids: \[pending\.taskId\] \}/, "Users must be able to cancel an active conditional reminder");
assert.match(app, /task\.metadata\?\.kind === "conditional_reminder"/, "Conditional reminders must be visible and cancellable as reminders, not ordinary tasks");
assert.match(app, /لما تقولي:.*saved\.metadata\.trigger_phrase/, "The saved reminder list must show the exact phrase that activates each conditional reminder");
assert.match(app, /intent\.type === "reminder" && conditional/, "Voice cancellation of reminders must include phrase-triggered reminders");
const weekdayReminder = parseTaskCommand("فكريني يوم الخميس الساعة 5 مساء أراجع المحاضرة", new Date("2026-11-28T10:00:00+02:00"));
assert.equal(weekdayReminder?.action, "create", "Named weekdays must create a scheduled reminder");
assert.equal(new Date(weekdayReminder.scheduledAt).getDay(), 4, "Thursday reminders must resolve to Thursday");
assert.match(weekdayReminder?.title || "", /أراجع المحاضرة/, "Weekday parsing must preserve the reminder title");
assert.doesNotMatch(weekdayReminder?.title || "", /الأ اء|ربع|الخميس|يوم/, "Date words must not corrupt or leak into the reminder title");
const nextWeekWednesday = parseTaskCommand("فكريني الأسبوع الجاي يوم الأربعاء الساعة 5 مساء أراجع المحاضرة", new Date("2026-11-28T10:00:00+02:00"));
assert.equal(nextWeekWednesday?.action, "create", "Next-week weekday reminders must be schedulable");
assert.equal(new Date(nextWeekWednesday.scheduledAt).getDate(), 9, "Next-week Wednesday must resolve against the Saturday-start Cairo week");
assert.equal(new Date(nextWeekWednesday.scheduledAt).getDay(), 3, "Next-week Wednesday must resolve to Wednesday");
assert.match(nextWeekWednesday?.title || "", /أراجع المحاضرة/, "Next-week date phrases must be removed without damaging the task title");
const sameDayPastWeekday = parseTaskCommand("فكريني يوم السبت الساعة 8 الصبح أراجع المحاضرة", new Date("2026-11-28T10:00:00+02:00"));
assert.equal(new Date(sameDayPastWeekday.scheduledAt).getDate(), 5, "A past time on the named current weekday must roll to its next occurrence");
const reminderIntent = parseTaskCommand("فكريني أراجع المحاضرة الساعة 5 مساء", fixedNow);
assert.equal(reminderIntent?.action, "create", "Arabic reminder command should be recognized");
assert.equal(reminderIntent?.type, "reminder", "Reminder command should create a reminder");
assert.match(reminderIntent?.title || "", /أراجع المحاضرة/, "Reminder title should retain the task description");
assert.equal(new Date(reminderIntent.scheduledAt).getHours(), 17, "An upcoming clock time should use the next occurrence");
const alarmIntent = parseTaskCommand("صحيني الساعة 9", fixedNow);
assert.equal(alarmIntent?.type, "alarm", "Wake-up phrase should create an alarm");
assert.equal(alarmIntent?.action, "needs_period", "Ambiguous alarm time must ask whether it is morning or evening");
const morningAlarm = parseTaskCommand("صحيني الساعة 9 الصبح", fixedNow);
assert.equal(morningAlarm?.action, "create", "Explicit morning alarm should be schedulable");
assert.equal(new Date(morningAlarm.scheduledAt).getHours(), 9, "Morning alarm should preserve the requested hour");
assert.equal(parseTaskCommand("صحيني الفجر", fixedNow)?.action, "create_prayer_reminder", "Fajr alarm must resolve the real prayer time automatically");
assert.equal(parseTaskCommand("صحيني بعد دقيقتين", fixedNow)?.action, "create", "Two-minute wake-up command should be recognized");
assert.match(parseTaskCommand("فكريني بعد ثلاث دقايق إن أنا أغسل سناني", fixedNow)?.title || "", /أغسل سناني/, "Relative reminder titles must remove filler words and preserve the actual task");
assert.doesNotMatch(parseTaskCommand("فكريني بعد ثلاث دقايق إن أنا أغسل سناني", fixedNow)?.title || "", /إن أنا|ثلاث|دقايق|فكريني/, "Reminder title must not contain command words or relative time");
assert.equal(new Date(parseTaskCommand("صحيني بعد دقيقتين", fixedNow).scheduledAt).getTime(), fixedNow.getTime() + 120000, "Two-minute alarm should preserve the relative delay");
assert.equal(parseTaskCommand("ظبطيلي منبه بعد دقيقتين", fixedNow)?.type, "alarm", "Colloquial alarm setup command should be recognized");
assert.equal(parseTaskCommand("صحييني بعد دقيقتين", fixedNow)?.action, "create", "Alternate Egyptian wake-up pronunciation should be recognized");
assert.equal(parseTaskCommand("فوقيني بعد خمس دقايق", fixedNow)?.type, "alarm", "Wake-up synonyms should route to the alarm engine");
assert.equal(parseTaskCommand("افتحي تطبيق واتساب", fixedNow)?.action, "open_app", "Opening an installed app must route to the native command engine");
assert.equal(parseTaskCommand("افتح الإعدادات", fixedNow)?.action, "open_settings", "Phone settings command must route natively");
assert.equal(parseTaskCommand("شغل الفلاش", fixedNow)?.action, "unsupported_device", "Unsupported phone controls must not fall through to AI");

assert.equal(parseTaskCommand("وريني المنبهات", fixedNow)?.action, "list", "Task list command should be recognized");
assert.equal(parseTaskCommand("إيه معنى المنبه؟", fixedNow), null, "Ordinary questions about alarms must go to the AI");
assert.equal(parseTaskCommand("منبه الساعة 10", fixedNow)?.type, "alarm", "Direct alarm scheduling phrase should be recognized");
assert.equal(parseTaskCommand("صحيني الساعة تسعة", fixedNow)?.action, "needs_period", "Spoken ambiguous hour must ask for morning or evening");
assert.equal(parseTaskCommand("اضبطيلي منبه بكرة الساعة اتنين", fixedNow)?.action, "needs_period", "Colloquial set-an-alarm request should ask only for the missing day period");
assert.equal(parseTaskCommand("ظبطيلي منبه بكرة الساعة اتنين الصبح", fixedNow)?.action, "create", "A complete colloquial alarm command should be ready for immediate execution");
assert.equal(new Date(parseTaskCommand("صحيني الساعة تسعة صباحا", fixedNow).scheduledAt).getHours(), 9, "Spoken Egyptian number words should be parsed as clock times");
const spokenMinuteAlarm = parseTaskCommand("صحيني الساعة تمانية وخمسة وأربعين دقيقة الصبح", fixedNow);
assert.equal(spokenMinuteAlarm?.action, "create", "Compound spoken Arabic alarm time should be recognized");
assert.equal(new Date(spokenMinuteAlarm.scheduledAt).getHours(), 8, "Spoken hour should be preserved");
assert.equal(new Date(spokenMinuteAlarm.scheduledAt).getMinutes(), 45, "Spoken minute phrase should parse to 45 minutes");

assert.equal(parseTaskCommand("فكريني بكرة أذاكر الساعة 9 مساء", fixedNow)?.action, "create", "Tomorrow reminders should be recognized");
assert.equal(parseTaskCommand("فكريني بمعاد بكرة", fixedNow)?.action, "needs_time", "Appointment request without a time should ask for the time");
assert.equal(parseTaskCommand("عندي بكرة معاد الساعة أربعة", fixedNow)?.action, "needs_period", "Appointment request with an ambiguous spoken hour should ask AM or PM");
assert.equal(parseTaskCommand("فكريني بمعاد بكرة الساعة عشرة صباحا", fixedNow)?.action, "needs_title", "Appointment without a name should ask what it is for");
const namedAppointment = parseTaskCommand("فكريني بمعاد بكرة الساعة عشرة صباحا كشف دكتور", fixedNow);
assert.equal(namedAppointment?.action, "create", "Named appointment should be ready for confirmation");
assert.match(namedAppointment?.title || "", /كشف دكتور/, "Appointment title should be retained");
assert.equal(parseTaskCommand("فكريني بعد نص ساعة أذاكر", fixedNow)?.action, "create", "Relative reminder durations should be recognized");
const fiveMinuteReminder = parseTaskCommand("فكريني بعد خمس ورايا حاجة مهمة", fixedNow);
assert.equal(fiveMinuteReminder?.action, "create", "A noisy colloquial five-minute reminder must be parsed");
assert.equal(new Date(fiveMinuteReminder.scheduledAt).getTime(), fixedNow.getTime() + 300000,
  "A five-minute reminder must be scheduled exactly five minutes from now");
assert.match(fiveMinuteReminder?.title || "", /حاجة مهمة/, "The reminder title must retain the task and omit the duration");

assert.equal(new Date(parseTaskCommand("فكريني بعد شوية أذاكر", fixedNow).scheduledAt).getTime(), fixedNow.getTime() + 300000, "After a little while should default to five minutes");
assert.equal(parseTaskCommand("الغى كل التذكيرات", fixedNow)?.all, true, "Bulk task cancellation should be recognized");
assert.equal(normalizeTaskText("الساعة ٩:٣٠"), "الساعة 9:30", "Arabic numerals and clock separators should normalize safely");
assert.match(app, /parseTaskCommand\(clean\)/, "Voice and text turns should route task commands locally");
assert.match(app, /function handleTaskDialogue\(clean\)/, "Task setup must support multi-turn conversational slot filling");
assert.match(app, /if \(parsed\?\.action === "create"\)[\s\S]*?return \{ handled: true, intent: parsed \}/, "A clarification answer must execute the completed task immediately");
assert.match(app, /return \{ handled: true, intent \};/, "A complete task command must route directly to native execution");
assert.doesNotMatch(app, /beginTaskConfirmation|stage: "confirm"/, "Task creation must not require a redundant confirmation turn");
assert.match(app, /clockQuestion/, "A current-time question must not be appended to a pending reminder");
assert.match(app, /saved = await savePersonalItem\(\{ id, item_type: intent\.type/, "The account must confirm the reminder save before the app reports success");
assert.match(app, /personalItemDate\(saved\) !== at/, "The app must verify the server saved the exact requested reminder time");
assert.match(app, /pendingTaskPermissionIntent/, "A reminder must be retained while Android permissions are requested");
assert.match(app, /pendingTaskDraft/, "Pending task details must remain available between voice turns");
assert.match(app, /state\.pendingTaskDraft = null;\s*return \{ handled: false \}/, "Unrelated speech must leave a pending task dialogue and reach normal chat");
assert.match(app, /window\.SolinaNative/, "Task actions must use the native Android bridge");
assert.equal(parseTaskCommand("عايز أديك الصلاحية", fixedNow)?.action, "open_permissions", "Permission requests must open the native permission center, not fall through to AI");
assert.equal(parseTaskCommand("افتحي صلاحيات التطبيق", fixedNow)?.action, "open_permissions", "Spoken request to open permissions must be handled locally");
assert.match(html, /data-settings-page="permissions"/, "Settings must include a dedicated device permissions page");
assert.match(html, /data-permission-action="exactAlarms"/, "Exact alarm access must be controllable from the permission center");
assert.match(app, /function refreshPermissionCards\(/, "Permission statuses must be read from the Android bridge");
assert.match(css, /\.solina-transcript\{display:none!important\}/, "Idle voice text must not cover the visible conversation transcript");
assert.match(html, /class="conversation-log solina-conversation-feed" id="conversationLog"/, "Conversation transcript must remain visible below voice controls");
assert.match(html, /id="scheduledTasksList"/, "Settings should expose saved reminders and alarms");
console.log("Arabic task parser checks passed.");


assert.match(androidMain, /permissionInfo\(\)/, "Android bridge must report real device permission state");
assert.match(androidMain, /requestPermission\(String name\)/, "Android bridge must request or open each permission directly");
assert.match(app, /solina-native-speech-result/, "The app must consume Android native speech results");
assert.match(app, /state\.nativeSpeech/, "The app must keep native speech capture active across turns");
assert.match(androidMain, /SpeechRecognizer\.createSpeechRecognizer/, "The Android app must provide native speech recognition");
const alarmService = service;
assert.match(androidMain, /EXTRA_LANGUAGE, "ar-EG"/, "Native speech recognition must prefer Egyptian Arabic");
assert.match(alarmActivity, /TextToSpeech/, "AlarmActivity must use Android TTS for Solina's spoken prompt");
assert.match(alarmActivity, /أنا سولينا\. حان وقت الاستيقاظ\. صحيت\؟/, "Wake-up alarms must speak a direct Solina wake-up prompt");
assert.match(alarmActivity, /solina_alarm_ack/, "Solina must speak a completion acknowledgement before dismissing a voice-confirmed alarm");
assert.match(alarmActivity, /acknowledgementInProgress/, "Repeated partial speech results must not start duplicate alarm acknowledgements");
assert.match(alarmActivity, /acknowledgementTimeout/, "The alarm must not remain silent forever if Android TTS fails to finish its acknowledgement");
assert.match(alarmActivity, /if \(userSpeaking\) \{ alarmHandler\.postDelayed\(this, 5000L\)/, "Spoken prompts must not interrupt the user while they are answering");
assert.match(alarmActivity, /pauseAlarmSound\(\)[\s\S]*?speakAlarmPrompt\(\)/, "The ringtone must pause while Solina speaks to avoid overlapping audio");
assert.match(alarmService, /ACTION_PAUSE[\s\S]*?player\.pause\(\)/, "The alarm foreground service must support pausing ringtone playback during spoken prompts");
assert.match(alarmService, /putExtra\("task_id", activeTaskId\)/, "The foreground alarm notification must reopen its exact task instead of losing its owner task ID");
assert.match(taskReceiver, /AlarmPlaybackService\.ACTION_START\)\.putExtra\("task_id", id\)/, "TaskReceiver must pass the task ID to the foreground audio service");

assert.match(alarmService, /setLooping\(true\)/, "Alarm sound must loop until stopped");
assert.match(alarmActivity, /isStopPhrase/, "Alarm must accept spoken stop commands");
assert.match(alarmActivity, /clean\.contains\("اوقفيالمنبه"\)/, "Alarm stop phrases must match after whitespace compaction");
assert.match(alarmActivity, /clean\.contains\("اوقفيالتذكير"\)/, "Reminder stop phrases must match after whitespace compaction");
assert.doesNotMatch(alarmActivity, /clean\.contains\("اوقفي المنبه"\)/, "Alarm matching must not compare spaced phrases against compact text");
assert.match(androidMain, /onStop\(String id, boolean interrupted\)/, "Native TTS cancellation must settle the active playback promise immediately");
assert.match(androidMain, /activeTtsRequestId/, "Android must track the active TTS request for deterministic cancellation");
assert.match(app, /detail\.event === "cancelled"[\s\S]{0,100}finish\(new Error/, "Client TTS promises must settle on native cancellation without waiting for timeout");
assert.match(alarmActivity, /انا قمت|قمت/, "Alarm must recognize the user confirming they woke up");
assert.match(alarmActivity, /صحيت|صاحي/, "Alarm must also stop when the user says «أنا صحيت» or «أنا صاحي»");
assert.match(alarmScheduler, /at - DAY/, "Reminders must schedule a one-day advance notification");
assert.match(alarmScheduler, /at - HOUR/, "Reminders must schedule a one-hour advance notification");
assert.match(alarmScheduler, /at - TEN_MINUTES/, "Reminders must schedule a ten-minute advance notification");
assert.match(alarmScheduler, /scheduleFollowUp/, "Reminder follow-ups must survive process restarts");
assert.match(taskReceiver, /FOLLOW_UP_INTERVAL = 60L \* 60L \* 1000L/, "Unfinished reminders must repeat hourly");
assert.match(taskReceiver, /ACTION_COMPLETE/, "Reminder notifications must offer a completion action");
assert.match(taskReceiver, /ACTION_SNOOZE/, "Reminder notifications must offer a snooze action");
assert.match(taskReceiver, /بعد 10 دقايق/, "Reminder notifications must expose a ten-minute snooze");
assert.match(taskStore, /setNextFollowUp/, "The next follow-up time must be persisted");
assert.doesNotMatch(androidMain, /notification_permission_required/, "A disabled notification permission must not block native alarm scheduling");
assert.match(scheduler, /manager\.setAlarmClock\(new AlarmManager\.AlarmClockInfo\(at, show\), pending\)/, "Reminder due times must be registered as Android alarm-clock alarms");
assert.match(receiver, /due \? AlarmActivity\.class : MainActivity\.class/, "Due reminders must open the interactive native SOLINA reminder activity");
assert.match(receiver, /if \(due\) builder\.setOngoing\(true\)\.setFullScreenIntent\(openPending, true\)/, "Due reminders must request the full-screen alarm experience");
assert.match(receiver, /context\.stopService\(new Intent\(context, AlarmPlaybackService\.class\)\)/, "Completing or snoozing a reminder must stop its ringing audio");
assert.match(activity, /خلصت — إيقاف التذكير/, "Reminder alarm screen must provide a clear completion action");
assert.match(activity, /clean\.contains\("خلصت"\)/, "Saying «خلصت» must stop an audible reminder");
assert.match(service, /USAGE_ALARM/, "Reminder sound must use the device alarm audio stream");
assert.match(androidMain, /completeTask\(String id\)/, "Solina must be able to complete reminders from voice chat");
assert.match(androidMain, /snoozeTask\(String id, int minutes\)/, "Solina must be able to snooze reminders from voice chat");
assert.match(app, /Do not let unrelated conversation be trapped in the confirmation flow|state\.pendingTaskDraft = null;/, "A new question must not be trapped behind an old confirmation");
assert.match(app, /complete_task/, "The spoken «خلصت» command must complete the active reminder");
assert.match(app, /snooze_task/, "The spoken snooze command must defer the active reminder");
assert.match(app, /answerFits = pending\.stage === "needs_period"/, "Morning/evening answers must resolve the pending time-period question without another confirmation");
assert.doesNotMatch(app, /const ready = info\.notifications && info\.exactAlarms/, "Notification permission must not block native task persistence");
assert.doesNotMatch(app, /if \(!info\.notifications\)/, "Task creation must not wait for optional notification permission");
assert.equal(parseTaskCommand("ذكريني بعد ثلاث دقائق بالظبط عشان اغسل اسناني", new Date("2026-11-28T00:00:00")).title, "اغسل اسناني", "Three-minute reminder title must exclude timing/filler words");
assert.equal(parseTaskCommand("سيلينا ذكريني بعد خمس دقائق عشان اغسل سناني", new Date("2026-11-28T00:00:00")).title, "اغسل سناني", "Five-minute reminder title must exclude wake word and filler");

console.log("Native Android speech recognition and reminder follow-up checks passed.");

assert.match(app, /answerFits = pending\.stage === "needs_period"/, "Clarification answers must be interpreted against the pending question");
assert.equal(parseTaskCommand("فكريني بعد دقيقتين بالظبط عشان اقوم اغسل سناني", new Date("2026-11-28T00:00:00")).title, "اقوم اغسل سناني", "Two-minute reminder title must exclude dual-minute timing and filler words");

assert.match(androidMain, /TextToSpeech/, "Android APK must provide native text-to-speech output");
assert.match(androidMain, /setLanguage\(new Locale\("ar", "EG"\)\)/, "Native speech must prefer Egyptian Arabic");
assert.match(androidMain, /speakText\(String text, String requestId\)/, "Native Android speech must carry a playback correlation ID");
assert.match(androidMain, /solina-native-tts/, "Native TTS playback status must be returned to the web app");
assert.match(app, /speakWithNativeDevice\(text, segments, speechPlaybackId\)/, "Android app must pass the active playback generation into native TTS");
assert.match(app, /let speechPlaybackId = 0/, "Audio output must have a single latest-playback generation guard");
assert.match(app, /window\.SolinaNative\?\.stopSpeaking\?\.\(\)/, "Every new speech turn must stop native TTS before starting");
assert.match(app, /playbackId !== speechPlaybackId/, "Late speech responses and stale cleanup must not restart or silence the newest turn");
assert.match(app, /speechPlaybackId \+= 1/, "Explicit stop/cancel must invalidate pending cloud TTS before it can play");
assert.match(edge, /AlAdhan coordinates backup/, "Prayer-time lookup must retry AlAdhan by coordinates if city endpoint fails");
assert.match(edge, /esalah\.com\/api\/v1\/times/, "Prayer-time lookup must have an independent provider backup");

assert.match(app, /waitForDeviceVoice\(3000\)/, "Web TTS fallback must allow mobile browsers enough time to populate Arabic voice inventory");
assert.match(app, /voiceschanged/, "Web TTS must handle browsers that load voices asynchronously");
assert.match(app, /تعذر تشغيل صوت سولينا من الجهاز/, "Device speech failure must be visible instead of silently dropping audio");
assert.match(app, /فشل الصوت السحابي:/, "Cloud speech failure must be visible when device fallback also fails");

assert.equal(normalizeTaskText("سِيْلينا"), "سولينا", "Common Solina name pronunciations must normalize consistently");
assert.equal(parseTaskCommand("سيلينا افتحي فيسبوك لايت", fixedNow)?.appName, "فيسبوك لايت", "Lite app command with alternate wake name must preserve the exact app variant");
assert.equal(parseTaskCommand("سلينا افتحيلي فيسبوك", fixedNow)?.appName, "فيسبوك", "Colloquial open-me command and shortened wake name must be recognized");
assert.equal(parseTaskCommand("سولي نا شغلي واتساب", fixedNow)?.action, "open_app", "Split wake-name recognition must route app commands locally");
assert.match(androidMain, /facebooklite/, "Android app resolver must recognize Facebook Lite separately");
assert.match(androidMain, /Never mistake Facebook Lite for Facebook/, "Android app resolver must prevent Lite/standard cross-launch");
assert.match(app, /فيسبوك العادي وفيسبوك لايت تطبيقان مختلفان/, "AI system prompt must understand distinct app variants");
assert.match(app, /محرك أوامر الجهاز المحلي/, "AI system prompt must know app opening is a real local capability");

assert.match(edge, /intentPlan\?\.intent === "save_memory" \? intentPlan\.memory_content : null/, "Only source-grounded AI save proposals may create notes");
assert.match(edge, /explicit_save: true/, "Explicitly saved memories must be tagged for traceability");
assert.match(edge, /asksRecall/, "Memory recall phrases must be detected");
assert.match(edge, /recalled_notes/, "Recall must report a deterministic note result");
assert.match(edge, /nova_personal_items/, "Saved memories must use the existing unified personal-items table, not another storage system");
assert.match(edge, /const memoryKind = memoryGraph\.memory_kind/, "Newly saved memories must use the AI-classified semantic category");
assert.match(memoryUtils, /return "project"/, "Project facts must have a stable memory category");
assert.match(edge, /"decision".*"task".*"reference"/s, "Decisions, open tasks and reference numbers must have stable memory categories");
assert.match(edge, /memoryGraphMetadata/, "Explicit memory metadata must persist source and semantic graph provenance");
assert.match(edge, /memory_graph: memoryGraph/, "Memory category and semantic graph must be persisted with the original note");
assert.match(edge, /if \(itemType === "note" && typeof metadata\.memory_kind !== "string"\)/, "Manually saved notebook entries must receive the same category organization");
assert.match(edge, /resolveMemoryFactIndex\(facts, semanticCorrection\)/, "AI correction must resolve the exact fact before updating a multi-fact note");
assert.match(edge, /const confidence = semanticCorrection\?\.confidence;/, "Memory correction must preserve the raw model confidence type instead of coercing strings or booleans");
assert.match(edge, /selectedCorrectionIds\.length === 1 && typeof confidence === "number" && Number\.isFinite\(confidence\) && confidence >= 0\.55/, "Memory correction must execute only with a finite numeric confidence at or above the existing threshold");
assert.match(edge, /selectedCorrectionIds\.length !== 1/, "AI correction must stop and ask when it cannot resolve exactly one target memory");
assert.match(edge, /usableModels\.slice\(0, Math\.max\(1, Math\.min\(2, maxAttempts\)\)\)/, "Memory interpretation must support one fast preferred-model attempt and a bounded fallback over usable providers");
assert.match(edge, /AbortSignal\.timeout\(timeoutMs\)/, "Memory interpretation must use its configurable latency budget");
assert.match(edge, /interpreterContextCache, 5000\)/, "Ordinary conversation intent planning must have a five-second cap");

assert.ok(edge.includes('timeZone: "Africa/Cairo"'), "Conversation recall must interpret relative dates in the owner's Egypt timezone");
assert.match(edge, /hourMatch/, "Conversation recall must narrow historical results by a requested hour");
assert.match(edge, /requestedNoteDate/, "Saved personal notes must be retrievable by relative Cairo date");
assert.match(edge, /requestedNoteHour/, "Saved personal notes must be retrievable by requested hour");
assert.equal(extractMemoryTokens("الساعة ٨ مساء").length, 0, "Clock-only requests must skip note retrieval and must not match personal numeric references");
assert.match(edge, /Promise\.allSettled\(\[/, "Independent agents must execute concurrently and tolerate one worker failure");
assert.match(edge, /function buildSynthesisMessages/, "A synthesis agent must reconcile parallel worker outputs into one answer");
assert.match(edge, /agent_mode: agentMode/, "Agent execution mode must be observable for diagnostics");
assert.match(edge, /usableModels\.length >= 2/, "Multi-agent mode must fall back safely when fewer than two enabled models exist");
assert.match(edge, /nova_ai_preferences/, "Agent routing must respect the owner's configured preferred model");
assert.match(edge, /orderedModels\.unshift/, "The preferred model must lead the agent roster deterministically");
assert.match(edge, /aiPreference\?\.routing_mode === "multi"/, "Multi-agent mode must require explicit user configuration");

assert.match(edge, /order\("created_at", \{ ascending: true \}\)/, "Fallback agent order must be stable across requests");

assert.match(edge, /single-agent-fallback/, "One successful worker must still return a useful answer when its parallel peer fails");


assert.match(edge, /note\.metadata\?\.memory_kind/, "Relevant categorized notes must carry their category into model context");
assert.match(edge, /افهم الكلام المصري الطبيعي مع التردد والتلعثم وإعادة صياغة الكلمة داخل نفس الرسالة/, "Context-aware Egyptian speech instructions must be present");
assert.match(edge, /لا تعرض تفاصيل التحليل أو الفهرسة أو عدد الحقائق أو الخطوات الداخلية/, "Memory confirmations should be concise and hide internal system details");
assert.match(app, /memoryLabels = \{ project: "مشروع", decision: "قرار", task: "مهمة مفتوحة", reference: "رقم \/ معلومة مرجعية", note: "ملاحظة" \}/, "Personal notebook must display project, decision, open-task and reference categories");


console.log("SOLINA explicit memory save and recall checks passed.");

const correctionByTopic = parseExplicitMemoryCorrection("صححي الرقم الخاص بالحساب وخليه 987654");
assert.deepEqual(correctionByTopic, { target: "الحساب", value: "987654" }, "Correction commands must target the intended saved reference when the user identifies it");
assert.deepEqual(parseExplicitMemoryCorrection("الرقم القديم غلط، الصحيح 123456"), { target: "", value: "123456" }, "A clear correction must extract the new exact value");
assert.deepEqual(parseExplicitMemoryCorrection("صححي الرقم المحفوظ: 555666"), { target: "", value: "555666" }, "A direct saved-number correction must be recognized");
assert.deepEqual(parseExplicitMemoryCorrection("صححي الرقم المحفوظ وخليه 9 8 7 6 5"), { target: "", value: "9 8 7 6 5" }, "Generic descriptors such as saved number must not become literal search targets");
assert.equal(parseExplicitMemoryCorrection("الرقم ده غلط"), null, "Incomplete corrections must not modify saved memory");
const spokenNumberMemory = parseExplicitMemorySave("خليكي فاكرة عندك الرقم ده، واحد اثنين ثلاثة أربعة خمسة");
assert.equal(spokenNumberMemory, "الرقم ده، واحد اثنين ثلاثة أربعة خمسة", "Explicit remember phrases must preserve the complete spoken number payload exactly");
assert.equal(isExplicitMemoryRecall("خليكي فاكرة الرقم ده 1 2 3"), false, "A direct save command must not be treated as a recall question");
assert.equal(isExplicitMemoryRecall("سولينا فاكره الرقم اللي انا قلت لك خليكي حافظاه او خليكي فاكراه"), true, "Egyptian colloquial recall with embedded quoted save wording must be recognized");
assert.equal(parseExplicitMemorySave("سولينا فاكره الرقم اللي انا قلت لك خليكي حافظاه او خليكي فاكراه"), null, "A recall question that mentions a save phrase must never create another note");
assert.equal(parseExplicitMemorySave("سولينا خليكي فاكره الرقم ده 1 2 3"), "الرقم ده 1 2 3", "Egyptian colloquial save pronunciation must be recognized");
assert.equal(parseExplicitMemorySave("لينا خليكي فاكره الرقم ده 1 2 3 4 5 سولينا خليكي فاكره الرقم ده 1 2 3 4 5"), "الرقم ده 1 2 3 4 5", "Repeated voice save commands must keep only the final clean payload");
assert.equal(classifyMemoryKind(spokenNumberMemory), "reference", "Spoken number sequences must be categorized as reference memories");
assert.equal(parseExplicitMemorySave("افتكري الرقم اللي قولتهولك"), null, "A recall request must not be misclassified as a new memory save");
assert.equal(parseExplicitMemorySave("احفظي رقم الحساب 123456789"), "رقم الحساب 123456789", "Direct save commands must capture numeric reference values");
assert.equal(parseExplicitMemorySave("عدلي ميزانية مشروع النور خليها 6000 جنيه واحفظيه بالقيمة القديمة واحتفظي بالقيمة القديمة"), null, "A save-like verb embedded in a correction must not create a garbage memory");
assert.match(edge, /const saveReply = memoryKind === "project"/, "Successful saves must return a short human confirmation instead of exposing graph internals");
assert.match(edge, /correctionHistoryRecall \? correctedMemoriesForQuery : notes/, "Old/new-value recall must semantically rank only subject-matched corrected memories");
assert.match(edge, /MEMORY_FACT_DELETE_INSTRUCTION/, "Partial deletion must resolve exact facts inside a combined memory");
assert.match(edge, /pending_fact_deletions/, "Partial deletion must persist the exact selected facts for confirmation");
assert.match(edge, /personal_fact_archived/, "Confirming a partial deletion must archive only the selected facts");
assert.match(edge, /correctedMemoriesForQuery/, "Correction-history recall must be scoped to the subject named by the user");
assert.match(edge, /provenance=user_correction has value as the current truth and previous_value as historical only/, "Semantic recall must prefer corrected current facts over stale original note text");
assert.match(edge, /أجب بالقيمة الحالية المطابقة للموضوع والخاصية فقط/, "Memory prompt must favor a precise property answer over dumping an entire saved note");
assert.match(edge, /memory_content must be an exact contiguous substring copied from the latest user turn/, "AI save extraction must be grounded in the original utterance");
assert.equal(parseExplicitMemorySave("احفظي ميزانية مشروع النور 5000 جنيه"), "ميزانية مشروع النور 5000 جنيه", "A normal direct save must remain supported after save-trigger boundary hardening");
assert.equal(classifyMemoryKind("رقم الحساب ١٢٣٤٥٦"), "reference", "Arabic-Indic numeric references must be categorized correctly");
assert.equal(classifyMemoryKind("الرقم ده 1 2 3 4 5"), "reference", "Digit-by-digit references must be categorized as reference memories");
assert.equal(extractMemoryNumberSignature("الرقم ده 1 2 3 4 5"), "12345", "Spaced digit-by-digit numbers must yield one stable memory key");
assert.equal(extractMemoryNumberSignature("ه الرقم ده 1 2 3 4 5 سولينا خليكي فاكره الرقم ده 1 2 3 4 5"), "12345", "Repeated ASR copies of the same number must share one stable key");
const lexicalMemoryCandidates = [
  { id: "melon", title: "معلومة تجريبية", content: "الكلمة السرية هي بطيخ", created_at: "2026-11-20T10:00:00Z" },
  { id: "number", title: "مرجع حساب", content: "رقم الحساب 1 2 3 4 5", created_at: "2026-11-21T10:00:00Z" },
  { id: "unrelated", title: "معلومة أخرى", content: "اسم المشروع هو النور", created_at: "2026-11-22T10:00:00Z" },
];
assert.deepEqual(rankMemoryRecallCandidates(lexicalMemoryCandidates, "هات المعلومة اللي فيها كلمة بطيخ").map((item) => item.id), ["melon"], "Memory recall must fall back to exact user words when semantic ranking yields no usable IDs");
assert.deepEqual(rankMemoryRecallCandidates(lexicalMemoryCandidates, "فاكرة الرقم ١ ٢ ٣ ٤ ٥؟").map((item) => item.id), ["number"], "Memory recall fallback must match Arabic spoken digit sequences exactly");
assert.deepEqual(rankMemoryRecallCandidates(lexicalMemoryCandidates, "فاكرة معلومة مش موجودة؟"), [], "Memory recall fallback must never return an unrelated note when no exact lexical match exists");
assert.deepEqual(rankMemoryRecallCandidates(lexicalMemoryCandidates, "فاكرة؟"), [], "Memory recall fallback must not guess when the query has no identifying words or number");

assert.deepEqual(parseExplicitMemoryCorrection("عايزك تصححي الرقم اللي انت حفظتيه خليه 9 8 7 6 5 سولينا"), { target: "", value: "9 8 7 6 5" }, "Colloquial correction requests with filler and wake words must be accepted");

assert.equal(isExplicitMemoryRecall("فاكرة الرقم؟"), true, "Natural vague recall must activate deterministic memory retrieval");
assert.equal(isExplicitMemoryRecall("سولينا فاكره الرقم"), true, "A wake word before a vague memory question must not block recall");
assert.equal(isCorrectionHistoryRecall("سولينا فاكره الرقم اللي انا قلت لك صححيه"), true, "Wake-word-prefixed correction-history recall must be recognized");

assert.equal(isCorrectionHistoryRecall("فاكر الرقم اللي انا قلت لك صححيه"), true, "Recall of a previously corrected number must target correction history");
assert.equal(isCorrectionHistoryRecall("فاكرة الميزانية القديمة؟"), true, "Old-value recall must work for any corrected property, not only numbers");
assert.equal(isExplicitMemoryRecall("فاكرة الميزانية القديمة؟"), true, "Generic old-value questions must enter correction-history retrieval");
assert.equal(isCorrectionHistoryRecall("فاكره الرقم اللي انا قلت لك صححيه"), true, "Feminine colloquial recall must target correction history");
assert.equal(isCorrectionHistoryRecall("فاكره الرقم اللي قلت لك صححيه"), true, "Shortened spoken correction recall must target correction history");
assert.equal(isExplicitMemoryRecall("هات الرقم اللي حفظته"), true, "Direct requests to retrieve a saved number must be recognized");
assert.equal(isExplicitMemoryRecall("هات كل المعلومات اللي عندك فيها كلمة بطيخ"), true, "General requests to list all saved information by context must enter semantic recall");
assert.equal(isConversationHistoryRecall("فاكره كنا بنتكلم عن ايه في موضوع اللاب توب"), true, "Conversation-history recall must be distinguished from saved-note recall");
assert.equal(isExplicitMemoryRecall("فاكره كنا بنتكلم عن ايه في موضوع اللاب توب"), false, "Recent conversation recall must not be hijacked by saved-note recall");
assert.equal(isMemoryCorrectionIntent("خلينا نغير الموضوع ونحكي نكتة"), false, "نغير in a topic switch must never trigger memory correction");
assert.equal(isMemoryTopicSwitch("خلينا نغير الموضوع ونحكي نكتة"), true, "The backend must recognize the same topic switch without importing frontend modules");
assert.equal(isMemoryCorrectionIntent("غيري رقم الحساب وخليه 123456"), true, "A direct imperative memory correction must still be recognized");
assert.equal(isMemoryCorrectionIntent("عايز أغير رقم الحساب إلى 123456"), true, "A colloquial correction with a verb prefix must still be recognized");
assert.equal(isMemoryCorrectionIntent("نغير الموضوع ونحكي نكتة"), false, "A topic-switch phrase must not be reclassified as a memory correction");
assert.equal(isExplicitMemoryRecall("تفتكري إيه رأيك في الفيلم؟"), false, "Ordinary conversational questions must not trigger memory recall");
assert.deepEqual(extractMemoryTokens("الساعة ٨ مساء"), [], "Clock-only questions must not trigger personal-note searches");
assert.deepEqual(extractMemoryTokens("فاكرة الرقم ١٢٣؟"), ["123"], "Arabic digits must normalize for exact reference matching");
assert.deepEqual(extractMemoryTokens("فاكرة الكلمة اللي قلت لك تحفظيها"), [], "Vague word recall must not treat save-command wording as a keyword");
assert.equal(classifyMemoryKind("ان كلمه السر التجريبيه هي بطيخ والرقم التجريبي 1 2 3 4 5"), "reference", "Mixed word-and-number notes must retain their exact-number index");
assert.deepEqual(extractMemoryTokens("سولينا فاكره الرقم اللي انا قلت لك خليكي حافظاه او خليكي فاكراه"), [], "Colloquial vague recall must not treat memory-command words as search keywords");
assert.equal(normalizeMemoryText("إسلام ١٢٣"), "اسلام 123", "Arabic spelling and digit normalization must be stable");
assert.match(edge, /duplicateReadError/, "Repeated explicit memory saves must be deduplicated");
assert.match(edge, /correction_history/, "Memory corrections must preserve a short history of replaced values");
assert.match(edge, /intentPlan\?\.intent === "archive_item"/, "AI semantic intent must route archive requests without fixed Arabic trigger phrases");
assert.match(edge, /uniqueReferenceNotes/, "Reference recall and correction must deduplicate repeated voice-recognition copies");
assert.ok(edge.includes('const signature = "text:" + normalizeMemoryText(content)'), "Memory deduplication must compare the complete note, not a shared numeric value");
assert.doesNotMatch(edge, /const previousSignature = normalizeMemoryText\(previousContent\)/, "AI fact correction must not broadly supersede other notes based on a shared old value");

assert.match(edge, /extractMemoryNumberSignature/, "Digit-by-digit references must be detected consistently in recall and correction paths");
assert.match(edge, /superseded_by/, "Duplicate reference notes must be retained but excluded after a correction");

assert.match(edge, /correction_needs_clarification/, "Ambiguous reference corrections must ask before changing stored data");
assert.match(edge, /memory_found: false/, "A missing saved memory must return an explicit no-match result instead of asking a model to guess");
assert.match(app, /result\.saved_note[\s\S]*?loadPersonalItems\(\)/, "The notebook must refresh immediately after an explicit personal-note save");
assert.match(app, /else if \(result\.memory_saved\)[\s\S]*?loadOwnerMemory\(\)/, "Automatic profile-memory updates must refresh the profile memory panel, not masquerade as notebook notes");
assert.match(app, /result\.memory_corrected[\s\S]*?loadPersonalItems\(\)/, "The notebook must refresh immediately after a memory correction");
assert.match(edge, /notesPromise/, "Relevant note retrieval must run concurrently with independent chat context reads");
assert.match(edge, /const interpreterContextCache = new Map<string, Promise<any>>\(\)/, "AI interpreter credentials and model configuration must be cached only for one request");
assert.match(edge, /requestContextCache\?\.get\(userId\)/, "Repeated semantic operations in one request must reuse the same resolved AI context");
assert.match(edge, /requestContextCache\?\.delete\(userId\)/, "A transient context-loading failure must not poison the rest of the request");
assert.equal((edge.match(/, interpreterContextCache\)/g) || [] ).length, 7, "Every semantic interpreter call must share the request-scoped context cache");
assert.match(edge, /const interpreterContextPromise = interpreterContextCache\.get\(userId\)/, "The main chat path must reuse the interpreter's model and provider snapshot");
assert.match(edge, /interpreterContextPromise\s*\?\s*interpreterContextPromise\.then\(\(context\) => \(\{ data: context\.ordered, error: null \}\)\)/, "The main chat path must not re-query enabled models after intent planning");
assert.match(edge, /const cachedProviderContext = interpreterContextPromise \? await interpreterContextPromise : null/, "The main chat path must reuse provider records and resolved credentials");
assert.match(edge, /select\("id,label,provider,base_url,secret_id,is_active"\)/, "The shared provider snapshot must include the provider label required by model routing");
assert.match(edge, /select\("selected_model_id,routing_mode"\)/, "The shared preference snapshot must preserve routing mode");
assert.match(edge, /traceChatPhase\("pending_confirmation_read"/, "Chat timing must measure pending-action lookup");
assert.match(edge, /traceChatPhase\("intent_interpretation"/, "Chat timing must measure semantic intent interpretation");
assert.match(edge, /traceChatPhase\("memory_profile_models_history_reads"/, "Chat timing must measure context and memory reads");
assert.match(edge, /traceChatPhase\("request_total_before_response"/, "Chat timing must report total backend time without user content");
assert.match(edge, /const shouldSearchConversationArchive = intentPlan\?\.conversation_relation === "past_conversation"/, "Archived conversation retrieval must be driven by the AI relation decision");
assert.match(edge, /shouldSearchConversationArchive && escapedTokens\.length/, "Ordinary chat must skip archived-message full-text queries");

assert.match(edge, /NOVA_CHAT_COMPLETED/, "Successful chat turns must emit structured completion telemetry");
assert.match(app, /SOLINA_API_TIMING/, "The client must measure API response latency");
assert.match(app, /headers_ms:[\s\S]*total_ms:/, "Client timing must distinguish response-header wait from full response parsing");



assert.match(edge, /noteTokens\.length >= 2/, "Ordinary greetings and short turns must skip personal-note database queries");
assert.match(edge, /targetMinute !== null && noteMinute !== targetMinute/, "Memory recall must distinguish exact minute timestamps when supplied");


assert.ok(memoryUtils.includes("خلي(?:كي|ك)") && memoryUtils.includes("\\s+"), "Explicit remember phrase matcher must include the Arabic trigger and whitespace token");
assert.match(edge, /ملاحظات المستخدم الشخصية المحفوظة/, "Saved notes must be injected into the model context when relevant");
assert.match(edge, /intentPlan\?\.intent === "correct_memory"/, "Correction routing must be controlled by AI intent");
assert.match(edge, /intentPlan\?\.intent === "recall_memory"/, "Memory recall routing must be controlled by AI intent");
assert.match(edge, /intentPlan\?\.intent === "save_memory"/, "Memory save routing must be controlled by AI intent");
assert.match(edge, /intentPlan\?\.conversation_relation === "topic_change"/, "Pending actions must be abandoned using AI topic understanding");
assert.match(edge, /intentPlan\?\.intent === "archive_item"/, "Archive routing must be controlled by AI intent");
assert.ok(!edge.includes("const reminderIntent = /") && !edge.includes("const deleteIntent = /"), "Memory action routing must not depend on hardcoded Arabic trigger lists");
assert.match(edge, /CONVERSATION_INTENT_INSTRUCTION/, "The backend must include the semantic intent planning prompt");
assert.match(edge, /Include all requested facts and their identifying subjects/, "AI memory extraction must preserve the label and value, not only bare digits");
assert.match(edge, /if \(asksRecall\)/, "Personal note retrieval should be deterministic and recall-aware");
assert.match(edge, /correctionHistoryRecall[\s\S]{0,500}correction_history/, "Recall must search corrected-number history");
assert.match(edge, /seenRecallValues/, "Vague number recall must deduplicate repeated saved values");
assert.match(edge, /const correctionHistoryRecall = intentPlan\?\.recall_scope === "correction_history"/, "Correction history must be selected by AI semantic intent");
assert.match(edge, /semanticResult = await runMemoryInterpreter\(admin, userId, MEMORY_RECALL_INSTRUCTION/, "Saved-memory matching must use the semantic model");
assert.match(edge, /parseLabeledMemoryFacts\(saveNotePayload\)/, "Explicitly separate facts must be stored as independent memory rows");
assert.match(edge, /memory_bundle_id: bundleId/, "Independent facts must retain a shared bundle identity for complete recall");
assert.match(edge, /asksForFactSet && selectedBundleIds\.has/, "Recall of a multi-fact set must expand to every fact in the same saved bundle");
assert.ok(edge.includes('candidates.join("\\n")'), "Memory recall must render real line breaks rather than literal slash-n text");
assert.match(edge, /newsQuery = providerQuery/, "Recent Google News searches must not send the internal freshness token as query text");
assert.ok(edge.includes('q: providerQuery + (requiresRecentSources ? " when:"'), "Bing News fallback must search the cleaned query with the requested freshness window");
assert.match(toolPlanner, /prefer a concise English search query/, "Arabic current-research requests must be translated for broader international search coverage");
assert.match(app, /تاريخ النشر كما ورد واسم الناشر ورابط الخبر/, "Research answers must show publication dates, publishers, and links");

assert.match(edge, /let recallPool = asksToday \|\| asksYesterday \|\| asksThisWeek \? matchedNotes : \[\]/, "Non-date memory recall must not fall back to keyword-selected notes");
assert.doesNotMatch(edge, /const numberRecall =|const wordRecall =|const genericKeywordRecall =/, "Memory retrieval must not route by hardcoded number or word keywords");
console.log("SOLINA memory-context integration checks added.");


// Spoken Arabic digit sequences are indexed like typed digits.
assert.equal(extractMemoryNumberSignature("الرقم واحد اثنين ثلاثة أربعة خمسة"), "12345");
assert.equal(extractMemoryNumberSignature("الرقم واحد واثنين وتلاتة وأربعة"), "1234");
assert.equal(extractMemoryNumberSignature("الكود صفر سبعة خمسة تسعة"), "0759");
assert.equal(extractMemoryNumberSignature("ميزانية عشرين ألف جنيه"), "");
assert.equal(extractMemoryNumberSignature("الرقم ١٢٣٤٥"), "12345");
const separateMemoryBundle = parseLabeledMemoryFacts("احفظي للاختبار الكلمه مانجو والرقم 71385 موعد يوم الثلاثاء الساعه 6:00 مساء اعتبريها ثلاثه معلومات منفصله");
assert.deepEqual(separateMemoryBundle, [
  { label: "الكلمة", value: "مانجو", kind: "word" },
  { label: "الرقم", value: "71385", kind: "reference" },
  { label: "الموعد", value: "يوم الثلاثاء الساعه 6:00 مساء", kind: "appointment" },
], "Explicitly separate word, number, and appointment memories must become three typed facts");
assert.equal(classifyMemoryKind("الموعد: يوم الثلاثاء الساعة 6 مساء"), "appointment", "Appointment facts must retain their own type");
assert.match(toolPlanner, /last_5_days/, "The search planner must preserve an explicit five-day freshness window");
assert.match(app, /fallbackFreshness = .*last_5_days/, "Search fallback must not silently widen an explicit five-day request");
assert.match(app, /fallbackSearchQuery[\s\S]*artificial intelligence/, "Arabic AI-news fallback must be translated into an international search phrase");
assert.match(edge, /when:\(5d\|7d\|30d\|1y\)/, "The backend must parse five-day freshness markers");
assert.match(edge, /providerQuery \+ \(requiresRecentSources \? " when:" \+ freshnessMatch!\[1\]\.toLowerCase\(\)/, "Bing News fallback must honor the same freshness window");

assert.deepEqual(parseLabeledMemoryFacts("احفظي كلمة السر التجريبية هي بطيخ ورقم التجريبي 1 2 3 4 5"), [], "Ordinary password notes must not be split unless the user explicitly requests separate facts");
assert.deepEqual(extractMemoryTokens("احذفي المعلومة التجريبية اللي فيها كلمة بطيخ"), ["التجريبية", "بطيخ"], "Natural deletion descriptions must retain only meaningful target terms");

// Semantic graph labels and fact subjects must be grounded in the original note.
const groundedGraph = buildMemoryGraph("مشروع النور ميزانيته 5000 جنيه.", {
  memory_kind: "project",
  entities: [
    { id: "real", name: "مشروع النور", kind: "project" },
    { id: "invented", name: "مشروع القمر", kind: "project" }
  ],
  facts: [
    { subject: "مشروع النور", predicate: "الميزانية", value: "5000", evidence: "ميزانيته 5000 جنيه" },
    { subject: "مشروع القمر", predicate: "الميزانية", value: "5000", evidence: "ميزانيته 5000 جنيه" }
  ],
  relations: [
    { from: "مشروع النور", relation: "له ميزانية", to: "5000 جنيه", evidence: "ميزانيته 5000 جنيه" },
    { from: "مشروع القمر", relation: "له ميزانية", to: "5000 جنيه", evidence: "ميزانيته 5000 جنيه" }
  ]
});
assert.equal(groundedGraph.memory_kind, "project", "AI memory categories must be validated and persisted in the semantic graph");
assert.deepEqual(groundedGraph.entities.map((item) => item.name), ["مشروع النور"]);
assert.equal(groundedGraph.facts.length, 1);
assert.equal(groundedGraph.relations.length, 1);

// Multi-item due-task actions must never select the oldest reminder by accident.
assert.match(app, /stage === "choose_due_action"/, "Multiple due items must ask the owner to select one");
assert.match(app, /dueItems\.length > 1/, "Ambiguous due-task actions must present choices instead of selecting the first record");
assert.match(app, /pending\.action === "complete"/, "The selected due item must preserve the requested completion or snooze action");
assert.doesNotMatch(app, /dueReminders\[0\]/, "The app must not silently act on the first due reminder when several exist");
assert.match(app, /name === "device_clock"/, "The client must execute the local clock only when the model selects it");
assert.match(edge, /action === "plan"/, "The edge function must expose an authenticated semantic planning action");
assert.match(edge, /SEMANTIC_TOOL_PLANNING_INSTRUCTION/, "The edge function must use the semantic tool planner prompt");
assert.match(edge, /validateSemanticToolPlan/, "Tool proposals must be validated server-side before execution");
assert.ok(edge.includes('response_format: { type: "json_object" }'), "OpenAI-compatible planner requests must enforce JSON output");
assert.ok(edge.includes('responseMimeType: "application/json"'), "Gemini planner requests must enforce JSON output");
assert.match(edge, /req.signal, 2, interpreterContextCache/, "Semantic planning must have one bounded fallback model when the first output is invalid");
assert.match(edge, /const usableModels = context\.ordered\.filter/, "Interpreter fallback candidates must be filtered to enabled providers with usable secrets");
assert.ok(edge.indexOf("const usableModels = context.ordered.filter") < edge.indexOf("usableModels.slice("), "Inactive older providers must not consume the bounded semantic-planner fallback attempts");
assert.match(edge, /plan: 30/, "Semantic planning must be rate limited");
assert.match(app, /invokeNova\("plan"/, "The client must ask the backend model to select tools");
assert.match(app, /name === "web_search"/, "The client must execute only a server-planned web search");
assert.match(app, /name === "prayer_times"/, "The client must execute only a server-planned prayer-time lookup");
assert.match(toolPlanner, /ALLOWED_TOOLS/, "The planner must enforce a strict server-side tool allowlist");
assert.match(edge, /intentPlan\?\.reasoning_mode === "multi"/, "Parallel reasoning must be selected by semantic model judgment, not phrase rules");
assert.match(edge, /reasoning_mode \(single or multi\)/, "The intent model must decide whether independent reasoning is useful");

assert.ok(app.includes("state.historyRestorePromise = loadConversationHistory(false)"), "A validated owner session must restore private context without displaying the transcript");
assert.match(app, /loadConversationArchive\(\)/, "The permanent transcript must be opened from the memory notebook");
assert.ok(["قولي","عيدي","اعيدي","كرري","كرر"].every(value => conversationRequest.includes(value)), "Requests to repeat a previous answer must retrieve the original conversation context");
assert.ok(conversationRequest.includes("اقول\\s+لك"), "Egyptian Arabic spaced forms of 'before I tell you' must trigger archive recall");
assert.match(app, /أعيدي نص آخر رد فعلي لك من سجل الرسائل كما هو/, "The assistant must repeat its stored prior answer instead of denying it");
assert.ok(!app.includes('$("speechEngine").value = "server"'), "Saving a provider credential must not reset the independent speech engine selection");
assert.match(app, /minimumSpeechDuration/, "Implausibly short generated audio must fall back to device speech instead of playing a chirp");
assert.match(app, /speechAudioContext\.decodeAudioData\(bytes\.buffer\.slice\(bytes\.byteOffset, bytes\.byteOffset \+ bytes\.byteLength\)\)/, "Cloud speech must decode through the AudioContext unlocked by the user gesture so mobile Chrome can play delayed replies");
assert.match(app, /speechAudioContext\.state !== "running"[\s\S]{0,100}await speechAudioContext\.resume\(\)/, "Cloud speech must resume the audio output context before starting playback");
assert.match(app, /source\.start\(0\);[\s\S]{0,100}storeArchivedSpeech\(spokenText, result\)/, "Successfully decoded cloud audio must start playback and preserve the exact generated audio in the archive");
assert.match(app, /source\.connect\(outputGain\)[\s\S]{0,100}outputGain\.connect\(speechAudioContext\.destination\)/, "Speech must use an explicit unity-gain direct speaker output path");
assert.match(app, /measuredRms < 0\.00001/, "Silent provider audio must be detected and reported instead of animating as successful speech");
assert.match(app, /HTTP\\\\s\*\(\?:402\|429\).*markSpeechQuotaExceeded|markSpeechQuotaExceeded\(speechQuotaProvider\)/, "Provider balance and quota failures must be cooled down before using device speech");
assert.ok(app.includes("state.speechProvider = result.configured ? (result.provider || null) : null"), "The backend-confirmed TTS provider must be the single source of truth");
assert.ok(app.includes("const speechVendor = useGeminiTts ? null : selectedSpeechProvider"), "Speech requests must honor the selected provider and never default to Sonex");
assert.ok(app.includes('speechEngineSelect.value === "server" && state.speechProvider && state.speechProvider === $("speechProvider")?.value'), "Only server TTS may load the backend-confirmed cloud provider voice catalog; Gemini uses its own route");
assert.match(app, /async function activateSpeechProvider\(provider\)/, "Selecting an already saved provider must activate it immediately");

assert.ok(app.includes("غير مفعّل بعد. الخدمة النشطة تظل ") || app.includes('" غير محفوظ بعد. الخدمة النشطة تظل "'), "Unconfigured TTS provider changes must not alter the active service");
assert.ok(app.includes('localStorage.setItem("nova.speech.provider", provider);') && app.includes('const validPreference = ["elevenlabs", "sonexlabs", "ttsforfree"].includes(savedPreference) ? savedPreference : null;'), "The requested speech provider preference must persist across settings reloads without overriding the backend-confirmed active provider");
assert.ok(app.includes('const preferencePending = selectedProvider !== state.speechProvider;'), "The UI must distinguish a saved provider preference from the actually active backend provider");


assert.ok(conversationRequest.includes("كنت\\s+(?:بسالك|سالتك|بتكلم|بقولك)"), "Natural Egyptian references to what was discussed before a name must trigger archive context retrieval");

// Conversation context is interpreted semantically by the active AI model, not a client keyword classifier.
assert.match(app, /استنتجي من كامل الحوار هل الرسالة متابعة أم موضوع مستقل أم انتقال لموضوع جديد/, "The AI prompt must infer conversation relation from full context");
assert.match(app, /لا تعتمدي على كلمات مفتاحية ثابتة لتحديد قصد المستخدم/, "The client must not use fixed keyword lists for conversational intent");
assert.equal(app.includes("\\\\s"), false, "Client regexes must not contain double-escaped whitespace tokens");
assert.equal(edge.includes("\\\\s"), false, "Edge regexes must not contain double-escaped whitespace tokens");

assert.match(app, /speechCacheKey = JSON\.stringify\(\[persona, speechAction, speechQuotaProvider, speechCacheVoiceId, spokenText\]\)/, "Neural speech cache must be keyed by the actual provider, engine, voice and exact text");
assert.match(app, /getSpeechAudioCache\(speechCacheKey\)/, "Repeated speech must reuse cached audio within the current page session");
assert.match(app, /rememberSpeechAudio\(speechCacheKey, result\)/, "Successful speech responses must enter the bounded in-memory cache");

assert.ok(app.indexOf("at.setMinutes(at.getMinutes() + offsetMinutes);") < app.indexOf("if (at.getTime() <= now.getTime())"), "Prayer reminder offsets must be applied before deciding whether to roll to tomorrow");
assert.ok(app.includes("date_offset: 1") && app.includes("const tomorrowRaw") && app.includes("at.setMinutes(at.getMinutes() + offsetMinutes);"), "A missed prayer lead-time must resolve against tomorrow's verified prayer timing");

assert.match(edge, /seenResultUrls/, "Live research must deduplicate repeated source URLs");
assert.match(edge, /sourceUrl\.username \|\| sourceUrl\.password/, "Search results must reject credential-bearing URLs");
assert.ok(edge.includes("utm_.+") && edge.includes("fbclid") && edge.includes("gclid"), "Search links must remove common tracking parameters");

assert.match(app, /alternatives: candidates\.slice\(0, 3\)/, "Speech alternatives must remain grouped by recognition segment");
assert.match(app, /المقطع \" \+ \(index \+ 1\)/, "ASR corrections must compare alternatives within each spoken segment");
assert.doesNotMatch(app, /voiceAlternatives\.map\(\(item\) => String\(item\.text/, "Separate ASR segments must never be flattened into competing whole-utterance candidates");

assert.doesNotMatch(app, /isLiveSearchRequest|buildLiveSearchQuery|const asksPrayer =|const asksClock =/, "The client must not contain fixed phrase-based web, prayer or clock intent discovery");
assert.match(app, /قاعدة إخراج النص[\s\S]{0,400}OpenAI[\s\S]{0,200}folder وfile/, "Every turn must preserve English names and technical words in Latin script");
assert.match(edge, /NOVA_SEARCH_PRIMARY_UNAVAILABLE/, "A blocked primary search endpoint must fall through to the independent lightweight search endpoint");
assert.match(edge, /results\.length < 4/, "The lightweight search fallback must supplement sparse primary search results");
assert.match(edge, /results\.length < 4 \|\| requiresRecentSources/, "Recent-only search must always query RSS even when DuckDuckGo has results");
assert.match(edge, /NOVA_LIVE_SEARCH_RESULT/, "Live search must log provider and verified result counts");
assert.match(edge, /publishedTime < cutoff/, "Recent-only search must reject undated and out-of-window results");
assert.match(edge, /searchSource = "DuckDuckGo Lite"/, "The lightweight endpoint must identify itself as the active search source");

assert.match(edge, /NOVA_SEARCH_NEWS_FALLBACK_UNAVAILABLE/, "A third independent news RSS provider must be tried when both DuckDuckGo endpoints return too few results");
assert.ok(edge.includes("https://news.google.com/rss/search"), "Live research must have a Google News RSS fallback with Arabic/Egypt localization");
assert.match(edge, /source: searchSource/, "The search response must report the actual provider that returned results");

assert.match(SEMANTIC_TOOL_PLANNING_INSTRUCTION, /Do not use fixed keyword lists/, "Tool planning must rely on semantic understanding rather than phrase dictionaries");
assert.match(SEMANTIC_TOOL_PLANNING_INSTRUCTION, /recent dialogue/, "Tool planning must resolve follow-ups using recent dialogue");
const semanticResearchPlan = validateSemanticToolPlan({ confidence: 0.96, tools: [{ name: "web_search", query: "latest OpenAI product releases and research updates", freshness: "last_7_days" }] });
assert.deepEqual(semanticResearchPlan.tools, [{ name: "web_search", query: "latest OpenAI product releases and research updates", freshness: "last_7_days" }], "The semantic planner must preserve an AI-selected research query and time window");
assert.equal(validateSemanticToolPlan({ confidence: "0.99", tools: [{ name: "web_search", query: "latest news" }] }), null, "Semantic tool plans must reject numeric-string confidence");
assert.equal(validateSemanticToolPlan({ confidence: true, tools: [{ name: "web_search", query: "latest news" }] }), null, "Boolean confidence must never authorize an external tool call");
const semanticClockPlan = validateSemanticToolPlan({ confidence: 0.99, tools: [{ name: "device_clock" }] });
assert.equal(semanticClockPlan.tools[0].name, "device_clock", "Current local time must be selected as a device tool by semantic intent");
const semanticPrayerPlan = validateSemanticToolPlan({ confidence: 0.94, tools: [{ name: "prayer_times", city: "المحلة الكبرى", prayer: "fajr", answer_mode: "countdown" }] });
assert.equal(semanticPrayerPlan.tools[0].answer_mode, "countdown", "The semantic planner must preserve prayer-time task intent");
assert.equal(validateSemanticToolPlan({ confidence: 0.99, tools: [{ name: "delete_database", query: "drop all" }] }).tools.length, 0, "The server must reject tools outside the allowlist");
assert.equal(validateSemanticToolPlan({ confidence: 0.3, tools: [{ name: "web_search", query: "anything", freshness: "any" }] }).tools.length, 0, "Low-confidence plans must not execute tools");
assert.equal(validateSemanticToolPlan({ confidence: 0.99, needs_clarification: true, clarification: "تقصد أنهي مدينة؟", tools: [] }).needs_clarification, true, "Ambiguous tool requests must return a clarification rather than guessing");



assert.match(app, /const needsToolPlanning = shouldPlanToolRequest/, "Routine chat must bypass semantic tool-planning round trips through the tested capability gate");
assert.match(conversationRequest, /const newsTopic = \/.*اخبار.*اخر التطورات.*احدث التطورات.*اخر المستجدات.*احدث المستجدات/s, "The shared research gate must retain its implemented current-news and developments vocabulary");
assert.ok(app.includes("let semanticPlan = { tools: [], planning_available: true }"), "A turn that did not request planning must not be marked as a failed search");
assert.ok(app.includes("needsToolPlanning && semanticPlan?.planning_available === false"), "A planner failure warning must only be injected when planning was actually attempted");
assert.ok(app.includes("إدارة المواضيع: اتبعي الموضوع الحالي") && app.includes("لا تفرضي سؤال متابعة"), "Conversation style must avoid stale-topic callbacks and repetitive follow-up questions");
assert.match(app, /if \(needsToolPlanning\) \{[\s\S]{0,180}invokeNova\("plan"/, "Explicit tool-related messages still use semantic planning");
assert.match(edge, /const needsIntentInterpretation = Boolean\(pendingRows\?\.length\)/, "Pending confirmations still trigger server intent interpretation");
assert.match(edge, /if \(needsIntentInterpretation\) try \{/, "Routine server chat skips the intent classifier model");
assert.match(html, /app\.js\?v=solina-conversation-context-v42/, "Web client cache key refreshes for voice-first composer behavior");
assert.match(html, /<form class="text-entry solina-text-entry hidden" id="textForm" aria-hidden="true">/, "Web text composer must start hidden");
assert.match(html, /id="drawerTextButton" type="button" aria-controls="textForm" aria-expanded="false"/, "The drawer must expose an accessible control for opening the text composer");
assert.match(css, /\.solina-text-entry\.hidden\s*\{\s*display:none!important/, "The hidden composer must remain hidden despite its visible layout rules");
assert.match(app, /const setTextComposerVisible = \(visible\) =>/, "The composer must have one explicit visibility controller");
assert.match(app, /setTextComposerVisible\(Boolean\(showComposer\)\)/, "The drawer action must be the only entry point that reveals the composer");
assert.match(app, /void submitText\(message\);\s*setTextComposerVisible\(false\)/, "The composer must close after sending a typed message");
assert.match(css, /padding-top:env\(safe-area-inset-top\)/, "Top controls must respect mobile safe-area insets");
assert.match(css, /--solina-visual-height:100dvh/, "The app must have a dynamic visual viewport fallback");
assert.match(css, /height:var\(--solina-visual-height,100dvh\)/, "The shell must size itself to the visible browser viewport");
assert.match(css, /position:fixed;inset:var\(--solina-visual-top\) 0 auto/, "The app shell must not slide under mobile browser chrome");
assert.match(css, /body\.solina-keyboard-open \.solina-text-entry:not\(\.hidden\)/, "The typed composer must stay available above the keyboard");
assert.match(app, /window\.visualViewport\?\.addEventListener\("resize", syncSolinaViewport/, "Visual viewport resize must update the layout when browser chrome or keyboard changes");
assert.match(app, /scrollIntoView\(\{ block: "nearest", behavior: "auto" \}\)/, "The focused composer must scroll into the visible viewport");
assert.match(androidMain, /SOFT_INPUT_ADJUST_RESIZE/, "Android WebView must resize above the soft keyboard");
assert.match(html, /viewport-fit=cover, interactive-widget=resizes-content/, "Viewport metadata must support safe areas and keyboard resizing");
assert.match(css, /\.settings-dialog\[open\]\s*\{\s*display:block/, "Settings dialog remains explicitly visible when opened");
assert.match(androidMain, /solina-conversation-context-v42/, "Android cache key refreshes for latency optimization");

// Greetings and ordinary talk must use the same natural AI conversation path, not canned replies.
assert.doesNotMatch(app, /getInstantSocialReply\s*\(/, "The client must not shortcut conversational greetings into canned replies");
assert.doesNotMatch(edge, /getInstantSocialReply\s*\(/, "The server must not shortcut greetings around the natural AI conversation pipeline");
assert.match(html, /app\.js\?v=solina-conversation-context-v42/, "The app bundle cache key must change so devices load the fixed conversational flow");
assert.match(app, /let delayedProgressTimer = window\.setTimeout/, "Generic progress must be delayed until a turn is actually slow");
assert.doesNotMatch(app, /const acknowledgement = "حاضر، خليني أراجع طلبك\."/ , "Ordinary conversation must not play a filler acknowledgement");
assert.doesNotMatch(edge, /getInstantSocialReply\s*\(/, "The server must send greetings through the normal conversational AI route instead of canned shortcuts");
assert.match(edge, /AbortSignal\.timeout\(15000\)/, "Each main model attempt must have a bounded deadline");
assert.match(edge, /usableModels\.slice\(0, 2\)/, "Chat fallback must be bounded to two usable models");
assert.match(edge, /aiPreference\?\.routing_mode === "multi"/, "Multi-agent calls must require explicit opt-in instead of running automatically");

assert.match(edge, /if \(req\.signal\.aborted\) return json\(\{ error: "تم إلغاء الطلب\."/ , "Internal provider timeouts must fall through to the next model; only user cancellation stops the turn");
assert.match(edge, /outcome: "failure"/, "Provider timeout and failure telemetry must be recorded without exposing credentials");

// Permanent conversation and actual speech-provider routing regressions.
assert.ok(app.includes("content: SOLINA_CONVERSATION_QUALITY_GUIDANCE"), "The shared conversation-quality policy must be injected into every model turn");
assert.ok(app.includes("shouldSearchCurrentInformation(text) || asksCurrentBusinessMetrics"), "Fallback search must use the shared current-information detector instead of a duplicate phrase regex");
assert.equal(shouldPlanToolRequest("ما هو الذكاء الاصطناعي؟"), false, "Routine conceptual AI questions must not invoke the extra tool-planning model call");
assert.equal(shouldPlanToolRequest("ما هي تقنيات الذكاء الاصطناعي؟"), false, "Routine technology explanations must not invoke the extra tool-planning model call");
assert.match(app, /const asksCurrentBusinessMetrics = /, "Specific annual spending, revenue, profit, and investment questions must invoke source-backed research");
assert.match(app, /: "any";\s+const fallbackSearchQuery/, "Fallback web search must not silently impose a seven-day filter when the user gave no date range");
assert.ok(app.includes("historyRestorePromise = loadConversationHistory(false)"), "Restore the permanent transcript privately before accepting a new turn");
assert.ok(app.includes("canonical.id"), "Always select the canonical permanent transcript");
assert.ok(!app.includes('localStorage.removeItem("nova.activeConversation.'), "Do not clear the active transcript to create a new session");
assert.ok(app.includes("trying browser/device speech"), "Native Android TTS failures must fall back to browser/device speech");
assert.ok(app.includes("const speechVendor = useGeminiTts ? null : selectedSpeechProvider"), "Cloud speech must honor the provider selected in settings");
assert.ok(app.includes("state.speechProviders.includes(speechVendor)") && app.includes("state.speechProvider !== speechVendor"), "Cloud speech must fail closed unless the selected provider is configured and active on the backend");
assert.ok(app.includes("const speechVendor = useGeminiTts ? null : selectedSpeechProvider"), "TTS routing must honor the selected cloud provider and keep Gemini isolated");
assert.ok(app.includes("state.speechProviders.includes(speechVendor)") && app.includes("state.speechProvider !== speechVendor"), "TTS must fail closed unless the selected provider is configured and active on the backend");
assert.ok(androidMain.includes("AudioAttributes.USAGE_MEDIA"), "Native speech must use the media audio stream");
assert.ok(androidMain.includes("ttsInitializationFailed"), "Native TTS initialization failures must be reported immediately");
assert.match(html, /solina-conversation-context-v42/, "Invalidate stale web assets after the fix");
assert.ok(edge.includes("requestedProvider !== settings.region"), "Reject a mismatched TTS provider instead of silently using the previous provider");

// Exact-alarm permission recovery: never call exact scheduling APIs while access is revoked,
// and rebuild the existing schedule when Android reports that access was granted again.
assert.match(alarmScheduler, /Build\.VERSION\.SDK_INT < 31 \|\| \(manager != null && manager\.canScheduleExactAlarms\(\)\)/, "Exact alarm scheduling must be guarded on Android 12+ when special access is revoked");
assert.match(alarmScheduler, /if \(!canScheduleExactAlarms\(context, manager\)\) return;/, "Reminder stages and wake-up alarms must fail closed without exact-alarm access");
assert.match(androidManifest, /android\.app\.action\.SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED/, "Register the system event emitted when exact-alarm access is granted again");
assert.match(androidManifest, /<receiver android:name="\.BootReceiver"[^>]*>[\s\S]*SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED/, "Reuse the existing schedule-restoration receiver instead of adding a duplicate receiver");
assert.match(bootReceiver, /AlarmScheduler\.rescheduleAll\(context\)/, "Permission recovery must rebuild schedules through the existing restoration path");

// A malformed/null broadcast must not crash the non-exported task receiver.
assert.match(taskReceiver, /@Override public void onReceive\(Context context, Intent intent\) \{\s*if \(intent == null\) return;\s*String id = intent\.getStringExtra\("task_id"\);/, "TaskReceiver must ignore a null broadcast before reading extras");

// Reminder lifecycle ordering: validate the stored reminder before side effects,
// persist the snooze state before scheduling its follow-up, and cancel all stages
// before removing a completed item from local storage.
const snoozeStart = taskReceiver.indexOf('if (ACTION_SNOOZE.equals(intent.getAction()))');
const snoozeFind = taskReceiver.indexOf('JSONObject task = TaskStore.find(context, id);', snoozeStart);
const snoozeGuard = taskReceiver.indexOf('if (task == null || !"reminder".equals(task.optString("type"))) return;', snoozeStart);
const snoozeStop = taskReceiver.indexOf('context.stopService(new Intent(context, AlarmPlaybackService.class));', snoozeStart);
const snoozePersist = taskReceiver.indexOf('TaskStore.recordPendingSync(context, id, "active", next);', snoozeStart);
const snoozeFollowUpState = taskReceiver.indexOf('TaskStore.setNextFollowUp(context, id, next);', snoozeStart);
const snoozeSchedule = taskReceiver.indexOf('AlarmScheduler.scheduleFollowUp(context, id, next);', snoozeStart);
const snoozeNotificationCancel = taskReceiver.indexOf('manager.cancel(id.hashCode());', snoozeStart);
assert.ok(
  snoozeStart >= 0 && snoozeFind > snoozeStart && snoozeGuard > snoozeFind &&
  snoozeStop > snoozeGuard && snoozePersist > snoozeStop &&
  snoozeFollowUpState > snoozePersist && snoozeSchedule > snoozeFollowUpState &&
  snoozeNotificationCancel > snoozeSchedule,
  "Snooze must validate an existing reminder, stop audio, persist active/follow-up state, schedule once, then dismiss the old notification"
);

const completionStart = taskReceiver.indexOf('if (ACTION_COMPLETE.equals(intent.getAction()) || ACTION_STOP.equals(intent.getAction()))');
const completionStop = taskReceiver.indexOf('context.stopService(new Intent(context, AlarmPlaybackService.class));', completionStart);
const completionCancelStages = taskReceiver.indexOf('AlarmScheduler.cancel(context, id);', completionStart);
const completionCancelNotification = taskReceiver.indexOf('manager.cancel(id.hashCode());', completionStart);
const completionSync = taskReceiver.indexOf('TaskStore.recordPendingSync(context, id, "completed", 0);', completionStart);
const completionRemove = taskReceiver.indexOf('TaskStore.remove(context, id);', completionStart);
assert.ok(
  completionStart >= 0 && completionStop > completionStart &&
  completionCancelStages > completionStop &&
  completionCancelNotification > completionCancelStages &&
  completionSync > completionCancelNotification && completionRemove > completionSync,
  "Completion must stop audio, cancel scheduled stages and notification, queue cloud sync, then remove the local reminder"
);

