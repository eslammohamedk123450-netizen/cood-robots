import { extractMemoryNumberSignature, normalizeMemoryText } from "./memory-utils.js";

const MAX_FACTS = 48;
const MAX_ENTITIES = 32;
const MAX_RELATIONS = 48;

function clean(value, max = 500) {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

function normalizeEvidence(value) {
  return normalizeMemoryText(String(value ?? ""));
}
function sameMemoryFactValue(left, right) {
  const a = normalizeMemoryText(String(left ?? ""));
  const b = normalizeMemoryText(String(right ?? ""));
  if (a === b) return true;
  const aNumber = extractMemoryNumberSignature(String(left ?? ""));
  const bNumber = extractMemoryNumberSignature(String(right ?? ""));
  return Boolean(aNumber && bNumber && aNumber === bNumber);
}

/**
 * Resolve a correction against the fact's identity and previous value.
 * A bare model-proposed index is never trusted when a note contains multiple facts.
 */
export function resolveMemoryFactIndex(facts, selection) {
  if (!Array.isArray(facts) || !facts.length || !selection || typeof selection !== "object") return -1;
  const subject = normalizeMemoryText(String(selection.fact_subject ?? ""));
  const predicate = normalizeMemoryText(String(selection.fact_predicate ?? ""));
  const oldValue = String(selection.old_value ?? "").trim();
  const hasSelector = Boolean(subject || predicate || oldValue);
  if (!hasSelector && facts.length > 1) return -1;

  const matches = facts.map((fact, index) => ({ fact, index })).filter(({ fact }) =>
    (!subject || normalizeMemoryText(String(fact?.subject ?? "")) === subject) &&
    (!predicate || normalizeMemoryText(String(fact?.predicate ?? "")) === predicate) &&
    (!oldValue || sameMemoryFactValue(fact?.value, oldValue))
  );
  const requestedIndex = Number(selection.fact_index);
  if (Number.isInteger(requestedIndex) && requestedIndex >= 0 && requestedIndex < facts.length &&
      matches.some((match) => match.index === requestedIndex)) return requestedIndex;
  return matches.length === 1 ? matches[0].index : -1;
}

function uniqueRows(rows, keyOf, limit) {
  const seen = new Set();
  const result = [];
  for (const row of rows) {
    const key = keyOf(row);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    result.push(row);
    if (result.length >= limit) break;
  }
  return result;
}

/**
 * Validate model-selected facts before staging a partial-memory deletion.
 * Missing, malformed, or low confidence must fail closed to clarification.
 */
export function validateMemoryFactDeleteIndexes(proposed, factCount) {
  const confidence = proposed?.confidence;
  if (!Array.isArray(proposed?.selected_fact_indexes) ||
      !Number.isInteger(factCount) || factCount < 1 ||
      typeof confidence !== "number" || !Number.isFinite(confidence) || confidence < 0.55 || confidence > 1) return [];
  const indexes = proposed.selected_fact_indexes.filter((index) =>
    Number.isInteger(index) && index >= 0 && index < factCount
  );
  return uniqueRows(indexes, (index) => String(index), Math.min(factCount, MAX_FACTS));
}

/**
 * A memory graph is a semantic index over the original note, not a replacement
 * for it. The model proposes facts; this boundary validates and bounds them.
 */
export function buildMemoryGraph(originalText, proposed) {
  const source = clean(originalText, 12000);
  const data = proposed && typeof proposed === "object" && !Array.isArray(proposed) ? proposed : {};
  const normalizedSource = normalizeEvidence(source);
  // Entity labels must be grounded in the user's original note.
  const entities = (Array.isArray(data.entities) ? data.entities : []).map((item) => ({
    id: clean(item?.id, 80),
    name: clean(item?.name, 180),
    kind: clean(item?.kind, 80),
    context: clean(item?.context, 240),
  })).filter((item) => item.name && normalizedSource.includes(normalizeEvidence(item.name)));
  const facts = (Array.isArray(data.facts) ? data.facts : []).map((item) => ({
    subject: clean(item?.subject, 180),
    predicate: clean(item?.predicate, 120),
    value: clean(item?.value, 500),
    value_type: clean(item?.value_type, 80),
    context: clean(item?.context, 300),
    qualifiers: Array.isArray(item?.qualifiers) ? item.qualifiers.map((v) => clean(v, 120)).filter(Boolean).slice(0, 8) : [],
    evidence: clean(item?.evidence, 500),
    confidence: typeof item?.confidence === "number" && Number.isFinite(item.confidence) ? Math.max(0, Math.min(1, item.confidence)) : 0.5,
  })).filter((item) => item.subject && item.predicate && item.value && item.evidence &&
    normalizedSource.includes(normalizeEvidence(item.subject)) &&
    normalizedSource.includes(normalizeEvidence(item.evidence)) &&
    normalizeEvidence(item.evidence).includes(normalizeEvidence(item.value)));
  const relations = (Array.isArray(data.relations) ? data.relations : []).map((item) => ({
    from: clean(item?.from, 180),
    relation: clean(item?.relation, 120),
    to: clean(item?.to, 180),
    context: clean(item?.context, 240),
    evidence: clean(item?.evidence, 500),
  })).filter((item) => item.from && item.relation && item.to && item.evidence &&
    normalizedSource.includes(normalizeEvidence(item.from)) &&
    normalizedSource.includes(normalizeEvidence(item.to)) &&
    normalizedSource.includes(normalizeEvidence(item.evidence)));
  const topics = uniqueRows((Array.isArray(data.topics) ? data.topics : []).map((v) => clean(v, 100)).filter(Boolean), (v) => v, 16);
  const allowedMemoryKinds = new Set(["project", "decision", "task", "reference", "word", "appointment", "note"]);
  const memoryKind = allowedMemoryKinds.has(data.memory_kind) ? data.memory_kind : "note";
  return {
    version: 1,
    memory_kind: memoryKind,
    source_text: source,
    summary: clean(data.summary, 700),
    entities: uniqueRows(entities, (v) => (v.id || v.name).toLocaleLowerCase(), MAX_ENTITIES),
    facts: uniqueRows(facts, (v) => [v.subject, v.predicate, v.value, v.context].join("|").toLocaleLowerCase(), MAX_FACTS),
    relations: uniqueRows(relations, (v) => [v.from, v.relation, v.to].join("|").toLocaleLowerCase(), MAX_RELATIONS),
    topics,
    extraction_status: proposed && typeof proposed === "object" && !Array.isArray(proposed) ? "complete" : "pending",
  };
}

export function parseMemoryModelJson(value) {
  if (value && typeof value === "object" && !Array.isArray(value)) return value;
  const text = String(value ?? "").trim().replace(/^\uFEFF/, "");
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  const candidate = fenced ? fenced[1] : text;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const parsed = JSON.parse(candidate.slice(start, end + 1));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function validateSemanticRecallIds(proposed, availableIds) {
  if (!Array.isArray(availableIds)) return [];
  const allowed = new Set(availableIds.filter((id) => typeof id === "string"));
  const ids = Array.isArray(proposed?.selected_ids) ? proposed.selected_ids : [];
  return uniqueRows(ids.filter((id) => typeof id === "string" && allowed.has(id)), (id) => id, 8);
}
