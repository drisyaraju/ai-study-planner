/* AdaptiveStudy service worker: Web Push reminders + offline app shell. */
/* global self, clients, caches, fetch */

const CACHE_NAME = "adaptivestudy-v2";
const APP_SHELL = ["/", "/index.html", "/manifest.json", "/logo192.png", "/logo512.png"];

self.addEventListener("install", (event) => {
  if (self.caches) {
    event.waitUntil(
      caches
        .open(CACHE_NAME)
        .then((cache) => cache.addAll(APP_SHELL))
        .catch(() => {})
    );
  }
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    if (self.caches) {
      const keys = await self.caches.keys();
      await Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => self.caches.delete(key)));
    }
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  let url;
  try {
    url = new URL(req.url);
  } catch (e) {
    return;
  }
  if (url.origin !== self.location.origin) return;
  if (!self.caches) return;
  // API answers are private to one user. Never keep them in the shared cache.
  if (url.pathname.startsWith("/api/")) return;

  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          self.caches.open(CACHE_NAME).then((cache) => cache.put("/", copy)).catch(() => {});
          return res;
        })
        .catch(() => self.caches.match("/").then((cached) => cached || self.caches.match("/index.html")))
    );
    return;
  }

  // Get fresh files from the network first, and keep a copy for offline use.
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          self.caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
        }
        return res;
      })
      .catch(() => self.caches.match(req))
  );
});

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (e) {
    data = { title: "AdaptiveStudy reminder", body: event.data ? event.data.text() : "" };
  }
  const title = data.title || "AdaptiveStudy reminder";
  const key = data.tag || "";
  const options = {
    body: data.body || "",
    tag: data.tag || undefined,
    icon: "/logo192.png",
    badge: "/logo192.png",
    data: { url: data.url || "/", key },
    actions: [
      { action: "snooze", title: "Snooze 10 min" },
      { action: "done", title: "Mark done" },
    ],
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const target = data.url || "/";
  const action = event.action || "";
  const key = data.key || "";
  const wantsAction = (action === "snooze" || action === "done") && Boolean(key);
  const actionUrl = wantsAction
    ? `/?reminder_action=${action}&key=${encodeURIComponent(key)}`
    : target;

  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });

    if (wantsAction) {
      for (const client of all) {
        if ("focus" in client) {
          try {
            await client.focus();
            if (client.postMessage) {
              client.postMessage({ type: "reminder-action", action, key });
            }
            return;
          } catch (e) {
            // try the next window
          }
        }
      }
      if (self.clients.openWindow) await self.clients.openWindow(actionUrl);
      return;
    }

    for (const client of all) {
      if ("focus" in client) {
        try {
          await client.focus();
          return;
        } catch (e) {
          // try the next window
        }
      }
    }
    if (self.clients.openWindow) {
      await self.clients.openWindow(target);
    }
  })());
});
