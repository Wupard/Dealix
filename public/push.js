self.addEventListener('push', event => {
  const message = event.data?.json().data;
  if (!message?.title || !message?.id) return;
  event.waitUntil(self.registration.showNotification(message.title, {
    body: message.body,
    icon: '/dealix/mark.png',
    tag: message.id,
    data: { id: message.product },
  }));
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  const url = new URL('/dealix/', self.location.origin);
  if (/^[a-z0-9-]{1,64}$/.test(event.notification.data?.id || '')) {
    url.searchParams.set('urun', event.notification.data.id);
  }
  event.waitUntil(clients.openWindow(url.href));
});
