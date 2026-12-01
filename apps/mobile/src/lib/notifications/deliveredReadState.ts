export type DeliveredNotification = {
  eventIds: string[];
  dismiss: () => Promise<void>;
};

// Realtime read events are hints. A cold/resumed transport may have missed
// them entirely, while a grouped tray item can still contain unread siblings.
export async function reconcileDeliveredReadState(options: {
  notifications: DeliveredNotification[];
  current: () => boolean;
  read: (ids: string[]) => Promise<string[]>;
}) {
  const { notifications, current, read } = options;
  const ids = [...new Set(notifications.flatMap(item => item.eventIds))];
  const terminal = new Set<string>();
  for (let offset = 0; offset < ids.length && current(); offset += 64) {
    const batch = ids.slice(offset, offset + 64);
    for (const id of await read(batch)) terminal.add(id);
  }
  if (!current()) return;
  await Promise.allSettled(notifications.map(async item => {
    if (current() && item.eventIds.length && item.eventIds.every(id => terminal.has(id))) {
      await item.dismiss();
    }
  }));
}
