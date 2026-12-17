import { useEffect, useState } from 'react'

// Chrome on Android fires beforeinstallprompt; iPhone has no prompt, only Share > Add to Home Screen
type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }

let saved: InstallEvent | null = null
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault() // keep it for our own button instead of Chrome's mini-bar
    saved = e as InstallEvent
  })
}

export function isInstalled(): boolean {
  return window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true
}

export function isIos(): boolean {
  return /iphone|ipad|ipod/i.test(navigator.userAgent)
}

export function useInstallPrompt() {
  const [event, setEvent] = useState<InstallEvent | null>(saved)
  useEffect(() => {
    const onPrompt = (e: Event) => setEvent(e as InstallEvent)
    const onInstalled = () => setEvent(null)
    window.addEventListener('beforeinstallprompt', onPrompt)
    window.addEventListener('appinstalled', onInstalled)
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt)
      window.removeEventListener('appinstalled', onInstalled)
    }
  }, [])

  async function install() {
    if (!event) return
    await event.prompt()
    await event.userChoice
    saved = null
    setEvent(null)
  }

  return { canInstall: event !== null, install }
}
