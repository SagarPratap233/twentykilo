// Added to the service worker: shows reminders and opens the app when one is tapped
self.addEventListener('push', (event) => {
  let m = {}
  try { m = event.data ? event.data.json() : {} } catch { /* show the default text */ }
  event.waitUntil(self.registration.showNotification(m.title || 'TwentyKilo', {
    body: m.body || 'You have a reminder.', tag: m.tag || 'reminder', icon: '/pwa-192x192.png', badge: '/pwa-64x64.png',
  }))
})
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  event.waitUntil((async () => {
    const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    return open.length > 0 ? open[0].focus() : self.clients.openWindow('/')
  })())
})
