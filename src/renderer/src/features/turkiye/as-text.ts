/** What failed, as text. The console holds on to an error object, and with it to
 *  everything its calls ran on: a whole scene that was closed long ago. */
export const asText = (error: unknown): string =>
  (error instanceof Error && error.stack) || String(error);
