/** What a free flier does: up or down, and where it heads (nowhere: it hangs where it is). */
export interface SoarFlight {
  on: boolean;
  x?: number;
  z?: number;
}

/**
 * Tells the table of a free flight without flooding it: one request at a time,
 * `gap` ms apart at the least, and what changed meanwhile goes out once, as
 * where it ended. Nothing is retried: the next change is the correction.
 */
export const createSoarSender = (
  send: (flight: SoarFlight) => Promise<unknown>,
  gap = 200,
): ((flight: SoarFlight) => void) => {
  let next: SoarFlight | null = null;
  let last = "";
  let busy = false;

  const pump = (): void => {
    const flight = next;
    if (busy || flight === null) {
      return;
    }
    next = null;
    const key = JSON.stringify(flight);
    if (key === last) {
      return;
    }
    last = key;
    busy = true;
    const pause = new Promise((resolve) => setTimeout(resolve, gap));
    // In the executor: it goes out now, and a send that throws is only a failed one.
    const going = new Promise((resolve) => resolve(send(flight)));
    void Promise.allSettled([going, pause]).then(() => {
      busy = false;
      pump();
    });
  };

  return (flight) => {
    next = flight;
    pump();
  };
};
