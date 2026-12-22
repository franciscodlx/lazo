/**
 * Registrations made without a connection (ADR 0012): kept in this device's IndexedDB, each with
 * a clientId the server uses to register it once, and sent when the connection returns.
 */
import { ApiError, call } from './api.ts';

export interface QueuedRegistration {
  readonly clientId: string;
  readonly body: Record<string, unknown>;
  readonly savedAt: string;
}

const DB = 'lazo-staff';
const STORE = 'outbox';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(STORE, { keyPath: 'clientId' });
    };
    request.onsuccess = () => {
      resolve(request.result);
    };
    request.onerror = () => {
      reject(request.error ?? new Error('IndexedDB unavailable'));
    };
  });
}

async function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const request = work(db.transaction(STORE, mode).objectStore(STORE));
    request.onsuccess = () => {
      resolve(request.result);
    };
    request.onerror = () => {
      reject(request.error ?? new Error('IndexedDB failed'));
    };
  });
}

export const Outbox = {
  pending: () =>
    run<QueuedRegistration[]>('readonly', (store) => store.getAll() as IDBRequest<QueuedRegistration[]>),
  put: (item: QueuedRegistration) => run('readwrite', (store) => store.put(item)),
  remove: (clientId: string) => run('readwrite', (store) => store.delete(clientId)),
};

export function newClientId(): string {
  return `dev-${crypto.randomUUID()}`;
}

export type Registered =
  { readonly queued: false; readonly lookingForThem: number } | { readonly queued: true };

/**
 * Registers now when the shelter answers; keeps it on this device when it does not. A refusal
 * (bad input) is not queued: it is shown, as before.
 */
export async function registerOrQueue(body: Record<string, unknown>): Promise<Registered> {
  const item: QueuedRegistration = {
    clientId: newClientId(),
    body: { ...body, clientId: undefined },
    savedAt: new Date().toISOString(),
  };
  if (navigator.onLine) {
    try {
      const made = await call<{ lookingForThem: unknown[] }>('POST', '/api/staff/residents', {
        ...body,
        clientId: item.clientId,
      });
      return { queued: false, lookingForThem: made.lookingForThem.length };
    } catch (error) {
      if (error instanceof ApiError) throw error;
    }
  }
  await Outbox.put(item);
  return { queued: true };
}

/** Sends what waits on this device. Returns how many were sent and how many still wait. */
export async function flushOutbox(): Promise<{ sent: number; waiting: number }> {
  let sent = 0;
  for (const item of await Outbox.pending()) {
    try {
      await call('POST', '/api/staff/residents', { ...item.body, clientId: item.clientId });
      await Outbox.remove(item.clientId);
      sent++;
    } catch (error) {
      // A refusal will not get better by retrying: drop it from the queue but keep the others.
      if (error instanceof ApiError && error.status === 400) await Outbox.remove(item.clientId);
      else break;
    }
  }
  return { sent, waiting: (await Outbox.pending()).length };
}
