/* Bill550 Service Worker — Real Background Web Push Notifications */
self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("push", (event) => {
  let data = { title: "Bill550", body: "Có cập nhật mới trong nhóm chi tiêu.", url: "./mobile.html", tag: "bill550-push" };
  try {
    if (event.data) {
      const parsed = event.data.json();
      data = { ...data, ...parsed };
    }
  } catch {
    try {
      if (event.data) data.body = event.data.text() || data.body;
    } catch {}
  }

  event.waitUntil(
    self.registration.showNotification(data.title || "Bill550", {
      body: data.body || "",
      icon: "https://vaoviec-dev.github.io/billchung/app-icon-192.png?v=25",
      badge: "https://vaoviec-dev.github.io/billchung/app-icon-192.png?v=25",
      tag: data.tag || "bill550-push",
      data: { url: data.url || "https://vaoviec-dev.github.io/billchung/mobile.html" },
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = event.notification?.data?.url || "./mobile.html";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ("focus" in client) {
          client.focus();
          if ("navigate" in client) {
            return client.navigate(targetUrl).catch(() => {});
          }
          return;
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
    })
  );
});
