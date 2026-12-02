'use client'

import { useEffect, useState } from 'react'
import { isAndroid, isIOS, isIPad, isInstalledApp, canPromptInstall, promptInstall, onInstallChange } from '@/lib/appInstall'

// "Get the Sosimple app" card, shown on Android phones and iPhones/iPads (login page and after login).
// - Chrome on Android: the Download button opens Chrome's own install dialog.
// - Other Android browsers, or before Chrome is ready: the button shows step-by-step instructions.
// - iPhone / iPad: Apple has no install button for websites, so it shows the Add to Home Screen steps.
// - Hidden when the app is already installed / opened as the app, or for 7 days after "Not now".
const DISMISS_KEY = 'sosimple.installPrompt.dismissedAt'
const DISMISS_DAYS = 7
const BLUE = '#0B74D7'

function recentlyDismissed() {
  try {
    const t = Number(localStorage.getItem(DISMISS_KEY) || 0)
    return t && Date.now() - t < DISMISS_DAYS * 86400000
  } catch { return false }
}

export default function InstallAppPrompt() {
  const [show, setShow] = useState(false)
  const [help, setHelp] = useState(false)
  const [installing, setInstalling] = useState(false)
  const [ios, setIos] = useState(false)
  const [ipad, setIpad] = useState(false)

  useEffect(() => {
    if (process.env.NODE_ENV !== 'production') return
    if (!(isAndroid() || isIOS()) || isInstalledApp() || recentlyDismissed()) return
    setIos(isIOS()); setIpad(isIPad())
    const off = onInstallChange(() => {
      if (isInstalledApp()) { setShow(false); setHelp(false) }
      else if (canPromptInstall()) setShow(true)
    })
    if (canPromptInstall()) setShow(true)
    // show the card even if the browser never offers its own install (instructions are used instead)
    const t = setTimeout(() => { if (!isInstalledApp()) setShow(true) }, 2500)
    return () => { clearTimeout(t); off() }
  }, [])

  async function install() {
    if (ios || !canPromptInstall()) { setHelp(true); return }
    setInstalling(true)
    const r = await promptInstall()
    setInstalling(false)
    if (r === 'accepted') setShow(false)
    else if (r === 'unavailable') setHelp(true)
  }

  function dismiss() {
    try { localStorage.setItem(DISMISS_KEY, String(Date.now())) } catch { /* private mode */ }
    setShow(false); setHelp(false)
  }

  if (!show) return null

  return (
    <>
      <div role="dialog" aria-label="Get the Sosimple app" style={{
        position: 'fixed', left: '12px', right: '12px', zIndex: 2000,
        bottom: 'calc(78px + env(safe-area-inset-bottom, 0px))', // clears the phone tab bar
        maxWidth: '460px', margin: '0 auto', background: '#fff', borderRadius: '12px',
        border: '1px solid #dbe3ee', borderTop: `4px solid ${BLUE}`, boxShadow: '0 10px 30px rgba(26,42,74,0.22)',
        padding: '12px 12px 12px 14px', display: 'flex', alignItems: 'center', gap: '12px',
        fontFamily: "Axiforma, Avenir, 'Avenir Next', 'Segoe UI', Arial, sans-serif",
      }}>
        <img src="/icons/icon-192.png" alt="" width={44} height={44} style={{ borderRadius: '10px', border: '1px solid #eef2f8', flexShrink: 0 }} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: '14px', fontWeight: 800, color: '#1a2a4a' }}>Get the Sosimple app</div>
          <div style={{ fontSize: '12px', color: '#4a5f7a', lineHeight: 1.35 }}>{ios ? 'Add the app to your home screen for quick access.' : 'Download the Android app for quick access from your home screen.'}</div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', flexShrink: 0 }}>
          <button onClick={install} disabled={installing} style={{
            background: BLUE, color: '#fff', border: 'none', borderRadius: '8px', padding: '9px 14px',
            fontSize: '13px', fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '6px', whiteSpace: 'nowrap',
          }}><i className="ti ti-download" />{installing ? 'Opening…' : ios ? 'Install' : 'Download'}</button>
          <button onClick={dismiss} style={{ background: 'transparent', border: 'none', color: '#8698ad', fontSize: '11px', cursor: 'pointer', padding: '2px' }}>Not now</button>
        </div>
      </div>

      {help && (
        <div onClick={() => setHelp(false)} style={{ position: 'fixed', inset: 0, zIndex: 2001, background: 'rgba(10,20,35,0.55)', display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}>
          <div onClick={e => e.stopPropagation()} style={{
            background: '#fff', width: '100%', maxWidth: '480px', borderRadius: '16px 16px 0 0', borderTop: `4px solid ${BLUE}`,
            padding: '20px 20px calc(20px + env(safe-area-inset-bottom, 0px))', fontFamily: "Axiforma, Avenir, 'Avenir Next', 'Segoe UI', Arial, sans-serif", color: '#1a2a4a',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '14px' }}>
              <img src="/icons/icon-192.png" alt="" width={36} height={36} style={{ borderRadius: '8px' }} />
              <div style={{ fontSize: '16px', fontWeight: 800, flex: 1 }}>Install the Sosimple app</div>
              <button onClick={() => setHelp(false)} aria-label="Close" style={{ background: 'none', border: 'none', fontSize: '20px', color: '#8698ad', cursor: 'pointer' }}><i className="ti ti-x" /></button>
            </div>
            <ol style={{ margin: 0, paddingLeft: '20px', fontSize: '14px', lineHeight: 1.7 }}>
              {ios ? <>
                <li>Open this page in <b>Safari</b>.</li>
                <li>Tap the <b>Share</b> button <i className="ti ti-share-2" /> {ipad ? 'at the top of the screen' : 'at the bottom of the screen'}.</li>
                <li>Scroll down and tap <b>Add to Home Screen</b>, then <b>Add</b>.</li>
                <li>Open <b>Sosimple</b> from your home screen.</li>
              </> : <>
                <li>Open this page in <b>Google Chrome</b>.</li>
                <li>Tap the <b>⋮</b> menu at the top right.</li>
                <li>Tap <b>Install app</b> (or <b>Add to Home screen</b>), then <b>Install</b>.</li>
                <li>Open <b>Sosimple</b> from your home screen.</li>
              </>}
            </ol>
            <button onClick={() => setHelp(false)} style={{ marginTop: '16px', width: '100%', background: BLUE, color: '#fff', border: 'none', borderRadius: '8px', padding: '11px', fontSize: '14px', fontWeight: 700, cursor: 'pointer' }}>Got it</button>
          </div>
        </div>
      )}
    </>
  )
}
