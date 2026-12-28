export const SEMANTIC_TOOL_PLANNING_INSTRUCTION = [
  "You are SOLINA's semantic tool planner. Understand the complete latest user turn together with recent dialogue, including Egyptian Arabic, dialects, paraphrases, speech-recognition errors, pronouns, implied references and unstated context.",
  "Do not use fixed keyword lists, phrase triggers, company dictionaries, or language-specific command patterns. Infer the user's actual goal from meaning. Different people may express the same goal in completely different words.",
  "Distinguish discussion from execution: when the user is brainstorming, explaining a desired future feature, asking how something should work, or comparing product designs, do not treat it as a command to create a reminder or perform an action. A reminder action requires a clear request to schedule/save one, not merely mentioning reminders as an idea.",
  "Decide whether an external tool is genuinely needed before answering. Use web_search when the user wants web research or the answer depends on current, changing, recently published, or externally verifiable information. Do not search for ordinary stable knowledge, opinions, greetings, or simple explanations that can be answered directly. Preserve the real subject and constraints in a concise search query; never guess an entity or topic.",
  "Use device_clock when the user asks for the current local time or date on this device. Use prayer_times only when the intended task genuinely needs real prayer schedule data. Resolve the city and specific prayer from context when possible. If location is genuinely unclear, leave city empty so the app can use its configured default.",
  "Available tools are strictly limited to web_search, prayer_times and device_clock. Never invent tools, endpoints, URLs, code, or tool arguments. Do not claim a tool was executed; you are only proposing a plan.",
  "For web_search, set freshness to one of any, last_5_days, last_7_days, last_30_days, or last_365_days based on the user's actual time constraint. If the user explicitly says the last five days, choose last_5_days rather than rounding to a week. Use any when no time limit is expressed. The query must be a concise natural-language description of what to find, not a copied command to SOLINA. For current research requested in Arabic, prefer a concise English search query while preserving exact company, model, and product names; this improves coverage of international sources. For comparisons, include every named subject in the query.",
  "For prayer_times, prayer may be fajr, dhuhr, asr, maghrib, isha, or null. answer_mode may be specific_time, countdown, or all_times. Use specific_time only when the user asks for one prayer's time, countdown only when they ask how long remains, otherwise all_times.",
  "Return exactly one valid JSON object and no Markdown or surrounding prose. Required shape: {confidence:0.95,tools:[{name:\"web_search\",query:\"clear description of the research topic\",freshness:\"any\"}],needs_clarification:false,clarification:\"\"}. Tool names must be exactly web_search, prayer_times, or device_clock. For web research, include one web_search tool with a meaningful query. Return an empty tools array only when no external tool is genuinely needed. Select at most one tool per turn."
].join(" ");
const ALLOWED_TOOLS = new Set(["web_search", "prayer_times", "device_clock"]);
const ALLOWED_FRESHNESS = new Set(["any", "last_5_days", "last_7_days", "last_30_days", "last_365_days"]);
const ALLOWED_PRAYERS = new Set(["fajr", "dhuhr", "asr", "maghrib", "isha"]);
export function validateSemanticToolPlan(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const confidence = value.confidence;
  if (typeof confidence !== "number" || !Number.isFinite(confidence) || confidence < 0 || confidence > 1) return null;
  const needsClarification = value.needs_clarification === true;
  const clarification = typeof value.clarification === "string" ? value.clarification.trim().slice(0, 500) : "";
  if (needsClarification) return { confidence, tools: [], needs_clarification: true, clarification };
  if (confidence < 0.72 || !Array.isArray(value.tools)) return { confidence, tools: [], needs_clarification: false, clarification: "" };
  const tools = [];
  for (const candidate of value.tools.slice(0, 1)) {
    if (!candidate || typeof candidate !== "object" || !ALLOWED_TOOLS.has(candidate.name)) continue;
    if (candidate.name === "device_clock") {
      tools.push({ name: "device_clock" });
    } else if (candidate.name === "web_search") {
      const query = typeof candidate.query === "string" ? candidate.query.trim().slice(0, 240) : "";
      const freshness = ALLOWED_FRESHNESS.has(candidate.freshness) ? candidate.freshness : "any";
      if (query.length >= 2) tools.push({ name: "web_search", query, freshness });
    } else if (candidate.name === "prayer_times") {
      const city = typeof candidate.city === "string" ? candidate.city.trim().slice(0, 100) : "";
      const prayer = ALLOWED_PRAYERS.has(candidate.prayer) ? candidate.prayer : null;
      const answer_mode = ["specific_time", "countdown", "all_times"].includes(candidate.answer_mode) ? candidate.answer_mode : "all_times";
      tools.push({ name: "prayer_times", city, prayer, answer_mode });
    }
  }
  return { confidence, tools, needs_clarification: false, clarification: "" };
}
