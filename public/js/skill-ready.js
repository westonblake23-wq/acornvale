/** True only when a slot goes from not-ready to ready. The first paint (previous === null) stays quiet. */
export function skillReadyEvent(previous, ready, slot, skillId, button) {
  if (previous !== false || ready !== true || !skillId) return null;
  return new CustomEvent("acorn:skill-ready", {
    detail: { slot, skillId, button },
  });
}
