import { isMemoryTopicSwitch, parseExplicitMemorySave } from "./memory-utils.js";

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

  const confidence = Number(value.confidence);
  if (!Number.isFinite(confidence) || confidence < 0 || confidence > 1) return null;

  const relation = ALLOWED_RELATIONS.has(value.conversation_relation)
    ? value.conversation_relation
    : "new_topic";

  const recallScope = ALLOWED_RECALL_SCOPES.has(value.recall_scope)
    ? value.recall_scope
    : "none";

  // Explicitly spoken saves outrank a stale AI action label (e.g. "correct memory").
  const explicitSavePayload = parseExplicitMemorySave(latestUserText);
  if (explicitSavePayload && intent !== "save_memory") {
    return {
      intent: "save_memory",
      confidence: 1,
      conversation_relation: "follow_up",
      recall_scope: "none",
      memory_content: explicitSavePayload,
    };
  }

  // An explicit topic switch wins over a stale model action classification.
  // Preserve a save only when the latest turn contains a source-grounded save payload.
  if (intent !== "conversation" && isMemoryTopicSwitch(latestUserText) && !parseExplicitMemorySave(latestUserText)) {
    return { intent: "conversation", confidence, conversation_relation: "topic_change", recall_scope: "none" };
  }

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
