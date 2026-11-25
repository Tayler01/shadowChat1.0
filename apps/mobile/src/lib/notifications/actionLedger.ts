// Expo and Notifee can both report the same response on a cold start.
export function createNotificationActionLedger() {
  const completed = new Map<string, number>();
  const active = new Map<string, Promise<void>>();
  return async (key: string, operation: () => Promise<void>) => {
    const now = Date.now();
    for (const [id, time] of completed) if (now - time > 86_400_000) completed.delete(id);
    if (completed.has(key)) return;
    const flight = active.get(key);
    if (flight) return flight;
    const run = Promise.resolve()
      .then(operation)
      .then(() => {
        completed.set(key, Date.now());
        if (completed.size > 128) completed.delete(completed.keys().next().value!);
      })
      .finally(() => active.delete(key));
    active.set(key, run);
    return run;
  };
}
