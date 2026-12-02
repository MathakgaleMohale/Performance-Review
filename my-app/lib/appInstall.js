// Shared "install the app" state. The browser's install offer (beforeinstallprompt) is caught
// early by a small script in app/layout.js and kept on window.__sosBIP, so both the
// download card (components/InstallAppPrompt.js) and the Downloads page can use it.
export const isAndroid = () => typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent)
// iPadOS 13+ reports itself as a Mac, so also check for a touch screen
export const isIOS = () => typeof navigator !== 'undefined' &&
  (/iPhone|iPad|iPod/i.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 0))
export const isIPad = () => isIOS() && !/iPhone|iPod/i.test(navigator.userAgent)

export function isInstalledApp() {
  if (typeof window === 'undefined') return false
  return window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true || !!window.__sosInstalled
}

export const canPromptInstall = () => typeof window !== 'undefined' && !!window.__sosBIP

// Opens the browser's install dialog. Returns 'accepted', 'dismissed' or 'unavailable'.
export async function promptInstall() {
  const ev = typeof window !== 'undefined' ? window.__sosBIP : null
  if (!ev) return 'unavailable'
  try {
    ev.prompt()
    const choice = await ev.userChoice
    window.__sosBIP = null // an offer can only be used once
    window.dispatchEvent(new Event('sos-bip'))
    return choice?.outcome === 'accepted' ? 'accepted' : 'dismissed'
  } catch {
    return 'unavailable'
  }
}

// Calls fn whenever the install offer appears, is used, or the app gets installed.
export function onInstallChange(fn) {
  window.addEventListener('sos-bip', fn)
  return () => window.removeEventListener('sos-bip', fn)
}

// Inline script for <head>: must run before React loads, or the offer can be missed.
export const INSTALL_CAPTURE_SCRIPT =
  "window.addEventListener('beforeinstallprompt',function(e){e.preventDefault();window.__sosBIP=e;window.dispatchEvent(new Event('sos-bip'))});" +
  "window.addEventListener('appinstalled',function(){window.__sosBIP=null;window.__sosInstalled=true;window.dispatchEvent(new Event('sos-bip'))});"
