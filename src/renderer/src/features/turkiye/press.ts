/** Props of a button that can be off. aria-disabled, not disabled: a button that
 *  goes off for the length of a request would otherwise drop the keyboard focus
 *  on every press. */
export const press = (off: boolean, action: () => void) => ({
  "aria-disabled": off || undefined,
  onClick: (): void => {
    if (!off) action();
  },
});
