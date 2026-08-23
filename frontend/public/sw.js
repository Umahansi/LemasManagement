self.addEventListener("push", (event) => {
    const data = event.data ? event.data.json() : {};
    event.waitUntil(
        self.registration.showNotification(data.title || "Lemas Management", {
            body: data.body || "",
            icon: "/favicon.png",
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
