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
  let trimmedForBudget = false;
  while (total > 220000 && recentDialogue.length > 1) {
    total -= recentDialogue.shift().content.length;
    trimmedForBudget = true;
  }
  // A size trim may drop a user's turn but leave its assistant reply at the front.
  // Remove that orphaned reply so the retained context starts with a user turn.
  if (trimmedForBudget) {
    while (recentDialogue.length > 1 && recentDialogue[0].role === "assistant") {
      total -= recentDialogue.shift().content.length;
    }
  }
  if (total > 220000) return null;

  return [{ role: "system", content: systemContent }, ...recentDialogue];
}
