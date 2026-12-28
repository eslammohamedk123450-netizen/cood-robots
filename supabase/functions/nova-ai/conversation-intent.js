const ALLOWED_INTENTS = new Set([
  "conversation",
  "save_memory",
  "recall_memory",
  "correct_memory",
  "archive_item",
  "cancel_reminder",
  "confirm_pending",
  "reject_pending",
]);

const ALLOWED_RELATIONS = new Set([
  "new_topic",
  "follow_up",
  "topic_change",
  "past_conversation",
]);

const ALLOWED_RECALL_SCOPES = new Set([
  "saved_memory",
  "correction_history",
  "recent_conversation",
  "none",
]);

/**
 * Validate the model's intent proposal before any application code can act on it.
 * The model may interpret language, but it cannot invent memory content or IDs.
 */
export function validateConversationIntent(value, latestUserText, hasPendingAction = false) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;

  const intent = String(value.intent || "");
  if (!ALLOWED_INTENTS.has(intent)) return null;

  const confidence = value.confidence;
  if (typeof confidence !== "number" || !Number.isFinite(confidence) || confidence < 0 || confidence > 1) return null;

  const relation = ALLOWED_RELATIONS.has(value.conversation_relation)
    ? value.conversation_relation
    : "new_topic";

  const recallScope = ALLOWED_RECALL_SCOPES.has(value.recall_scope)
    ? value.recall_scope
    : "none";

  // A conversational reference to earlier chat is not a request to search saved notes.
  if (intent === "recall_memory" && recallScope === "recent_conversation") {
    return { intent: "conversation", confidence, conversation_relation: "past_conversation", recall_scope: recallScope };
  }

  // Confirmation words only have meaning while a real pending action exists.
  if ((intent === "confirm_pending" || intent === "reject_pending") && !hasPendingAction) {
    return { intent: "conversation", confidence, conversation_relation: relation, recall_scope: "none" };
  }

  // Low-confidence action proposals are never executed.
  if (intent !== "conversation" && confidence < 0.72) {
    return { intent: "conversation", confidence, conversation_relation: relation, recall_scope: "none", needs_clarification: true };
  }

  const result = {
    intent,
    confidence,
    conversation_relation: relation,
    recall_scope: recallScope,
    reasoning_mode: value.reasoning_mode === "multi" ? "multi" : "single",
    target_description: typeof value.target_description === "string" ? value.target_description.trim().slice(0, 1000) : "",
    new_value: typeof value.new_value === "string" ? value.new_value.trim().slice(0, 1000) : "",
  };

  if (intent === "save_memory") {
    const content = typeof value.memory_content === "string" ? value.memory_content.trim() : "";
    // Exact source grounding prevents a model from saving a paraphrase or invented value.
    if (!content || content.length > 5000 || !String(latestUserText || "").includes(content)) return null;
    result.memory_content = content;
  }

  if (intent === "recall_memory" && !["saved_memory", "correction_history"].includes(recallScope)) {
    return { intent: "conversation", confidence, conversation_relation: relation, recall_scope: recallScope };
  }

  return result;
}


// Fast path for standalone social courtesies. This is deliberately limited to
// complete greetings/farewells; all requests and mixed messages remain semantic-AI driven.
export function getInstantSocialReply(input) {
  const normalized = String(input ?? "")
    .normalize("NFKC")
    .replace(/[\u064B-\u065F\u0670]/g, "")
    .replace(/[ـ]/g, "")
    .replace(/[،,.!؟?؛…]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLocaleLowerCase("ar");
  if (!normalized || normalized.length > 90) return null;
  if (/^(صباح الخير|صباح النور|صباح الفل|صباح الورد)$/.test(normalized)) return "صباح النور، صباحك جميل 😊";
  if (/^(مساء الخير|مساء النور|مساء الفل|مساء الورد)$/.test(normalized)) return "مساء النور، إزيك؟ 😊";
  if (/^(تصبح على خير|تصبحي على خير|تصبحوا على خير|ليلة سعيدة)$/.test(normalized)) return "وأنت من أهل الخير، ليلة هادية وأحلام سعيدة 😊";
  if (/^(السلام عليكم|السلام عليكم ورحمة الله)$/.test(normalized)) return "وعليكم السلام ورحمة الله وبركاته 😊";
  return null;
}
