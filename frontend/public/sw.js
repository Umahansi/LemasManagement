// Browsers only offer to install a web app when its service worker handles
// fetch, so this listener exists to meet that bar. It deliberately does
// nothing: without calling respondWith, every request falls through to the
// network exactly as before.
//
// Caching the app shell here would make it work offline, but it would also
// let a phone keep running a stale build after a deploy, and nothing in this
// app is useful offline anyway - every screen needs the API. Not worth the
// staleness for a benefit that doesn't apply.
self.addEventListener("fetch", () => {});

self.addEventListener("push", (event) => {
    const data = event.data ? event.data.json() : {};
    event.waitUntil(
        self.registration.showNotification(data.title || "Lemas Management", {
            body: data.body || "",
            icon: "/icon-192.png",
            badge: "/icon-192.png",
            data: { url: data.url || "/" },
        })
    );
});

self.addEventListener("notificationclick", (event) => {
    event.notification.close();
    const url = event.notification.data?.url || "/";
    event.waitUntil(
        clients.matchAll({ type: "window", includeUncontrolled: true }).then(async (windowClients) => {
            // Reuse an already-open tab rather than opening a new one - it
            // needs to be explicitly navigated (focus alone leaves it on
            // whatever page it was already showing) since this is a
            // client-side-routed SPA, not separate server-rendered pages.
            const existing = windowClients[0];
            if (existing) {
                if ("navigate" in existing) await existing.navigate(url);
                return existing.focus();
            }
            return clients.openWindow(url);
        })
    );
});
