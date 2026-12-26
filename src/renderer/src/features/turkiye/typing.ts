/** Whether a key lands in something that is typed into. What is in the game's own
 *  window is no HTMLElement of this one, so it is asked what it is, not what made it. */
export function typesInto(target: EventTarget | null): boolean {
  const { isContentEditable, tagName } = (target ?? {}) as Partial<HTMLElement>;
  return isContentEditable === true || /^(INPUT|TEXTAREA|SELECT)$/.test(tagName ?? "");
}
