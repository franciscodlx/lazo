/**
 * The staff console's service worker (ADR 0012): the console opens with no connection, and its
 * registrations wait in IndexedDB (lib/outbox.ts). It caches only the console and its own files;
 * it never touches the API, the agent files, the runtime, or any other origin.
 */
declare const __LAZO_BUILD__: string;
declare const __LAZO_SHELL__: string[];

interface ExtendableEvent extends Event {
  waitUntil(promise: Promise<unknown>): void;
}
interface FetchEvent extends ExtendableEvent {
  readonly request: Request;
  respondWith(response: Promise<Response>): void;
}
interface WorkerScope {
  readonly location: Location;
  skipWaiting(): Promise<void>;
  readonly clients: { claim(): Promise<void> };
  addEventListener(type: 'install' | 'activate', listener: (event: ExtendableEvent) => void): void;
  addEventListener(type: 'fetch', listener: (event: FetchEvent) => void): void;
}

const scope = self as unknown as WorkerScope;
const CACHE = `lazo-staff-${__LAZO_BUILD__}`;
const SHELL = __LAZO_SHELL__;
const NEVER = /^\/(api|runtime|bridge)\/|\.network\.json$|agent-manifest\.json$|\.well-known\//;

scope.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(() => scope.skipWaiting()),
  );
});

scope.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith('lazo-staff-') && key !== CACHE)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => scope.clients.claim()),
  );
});

scope.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== scope.location.origin || NEVER.test(url.pathname))
    return;
  if (url.pathname === '/staff' || url.pathname === '/staff.html') {
    // The console: fresh when online, cached when not.
    event.respondWith(
      fetch(event.request)
        .then(async (response) => {
          if (response.ok) await (await caches.open(CACHE)).put('staff', response.clone());
          return response;
        })
        .catch(async () => (await caches.match('staff')) ?? Response.error()),
    );
    return;
  }
  if (/^\/(chunks\/|staff\.js$|styles\.css$|favicon\.svg$|staff\.webmanifest$)/.test(url.pathname)) {
    // The console's own files: cached once seen (chunk names change with every build).
    event.respondWith(
      caches.match(event.request).then(
        (cached) =>
          cached ??
          fetch(event.request).then(async (response) => {
            if (response.ok) await (await caches.open(CACHE)).put(event.request, response.clone());
            return response;
          }),
      ),
    );
  }
});
