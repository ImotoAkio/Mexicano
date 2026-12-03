/* Handler de Notificações Push nativas do PWA (importado pelo service worker do Workbox) */

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (e) {
    data = { title: 'Vila Náutica', body: event.data ? event.data.text() : '' };
  }

  event.waitUntil(
    (async () => {
      if (data.suppressIfFocused) {
        try {
          const allClients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
          const hasFocusedAdminClient = allClients.some((c) => {
            try {
              const parsed = new URL(c.url);
              return (
                parsed.origin === self.location.origin &&
                parsed.pathname.startsWith('/admin') &&
                c.focused === true &&
                c.visibilityState === 'visible'
              );
            } catch {
              return false;
            }
          });
          if (hasFocusedAdminClient) {
            return;
          }
        } catch {}
      }

      const title = data.title || 'Vila Náutica';
      const options = {
        body: data.body || '',
        icon: '/icons/icon-192x192.png',
        badge: '/icons/icon-96x96.png',
        tag: data.tag || 'vila-nautica',
        renotify: data.renotify !== false,
        requireInteraction: !!data.requireInteraction,
        vibrate: Array.isArray(data.vibrate) ? data.vibrate : [250, 100, 250],
        data: {
          url: data.url || '/portal',
          notificationId: data.notificationId || null,
          reservationId: data.reservationId || null,
          boatCode: data.boatCode || null
        }
      };

      await self.registration.showNotification(title, options);
    })()
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const notifData = event.notification.data || {};
  const rawUrl = notifData.url || '/portal';
  const targetUrlObj = new URL(rawUrl, self.location.origin);
  const targetUrl = targetUrlObj.href;
  const isAdminTarget = targetUrlObj.pathname.startsWith('/admin');

  event.waitUntil(
    (async () => {
      const allClients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of allClients) {
        try {
          const clientUrl = new URL(client.url);
          if (clientUrl.origin !== self.location.origin || !('focus' in client)) continue;
          const isClientAdmin = clientUrl.pathname.startsWith('/admin');
          if (isAdminTarget !== isClientAdmin) continue;

          await client.focus();
          if (isAdminTarget) {
            client.postMessage({
              type: 'MARINA_NOTIFICATION_CLICK',
              notificationId: notifData.notificationId || null,
              reservationId: notifData.reservationId || null,
              boatCode: notifData.boatCode || null,
              url: rawUrl
            });
          } else if ('navigate' in client) {
            await client.navigate(targetUrl);
          }
          return;
        } catch (e) {
          // segue para tentar outro client ou abrir nova janela
        }
      }
      if (self.clients.openWindow) {
        await self.clients.openWindow(targetUrl);
      }
    })()
  );
});
