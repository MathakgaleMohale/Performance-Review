'use client'

import { useEffect, useState } from 'react'
import { isAndroid, isIOS, isIPad, isInstalledApp, canPromptInstall, promptInstall, onInstallChange } from '@/lib/appInstall'

// ─────────────────────────────────────────────────────────────────────────────
// Downloads page (sidebar → Downloads; phones: More → Downloads)
// Currently holds the Sosimple mobile app (Android and iPhone/iPad). Add further download cards to this page later.
// ─────────────────────────────────────────────────────────────────────────────

export default function DownloadsPage({ T, cardStyle }) {
  const [installed, setInstalled] = useState(false)
  const [canInstall, setCanInstall] = useState(false)
  const [device, setDevice] = useState('desktop') // android | ios | desktop
  const [ipad, setIpad] = useState(false)
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const [siteUrl, setSiteUrl] = useState('')

  useEffect(() => {
    setDevice(isAndroid() ? 'android' : isIOS() ? 'ios' : 'desktop')
    setIpad(isIPad())
    setSiteUrl(window.location.origin)
    const sync = () => { setInstalled(isInstalledApp()); setCanInstall(canPromptInstall()) }
    sync()
    return onInstallChange(sync)
  }, [])

  async function install() {
    setMsg('')
    if (!canPromptInstall()) {
      setMsg(device === 'android'
        ? 'Use the steps below: open this page in Chrome, tap ⋮, then Install app.'
        : 'Your browser can’t install it from this button. Use the steps below.')
      return
    }
    setBusy(true)
    const r = await promptInstall()
    setBusy(false)
    if (r === 'accepted') setMsg('Installed. Open Sosimple from your home screen or app drawer.')
    else if (r === 'dismissed') setMsg('Install cancelled. You can install it any time from here.')
    else setMsg('Your browser can’t install it from this button. Use the steps below.')
  }

  async function copyLink() {
    try { await navigator.clipboard.writeText(siteUrl); setCopied(true); setTimeout(() => setCopied(false), 2000) } catch { /* clipboard blocked */ }
  }

  const btn = (bg, fg = '#fff', border = 'none') => ({ padding: '10px 16px', background: bg, color: fg, border, borderRadius: '8px', fontSize: '13px', fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '7px' })
  const labelStyle = { fontSize: '10px', fontWeight: 700, color: T.textMuted, textTransform: 'uppercase', letterSpacing: '0.6px', marginBottom: '8px' }

  const status = installed
    ? { text: 'Installed on this device', color: T.green, icon: 'ti-circle-check' }
    : device === 'android'
      ? { text: canInstall ? 'Ready to install' : 'Available for this phone', color: T.blue, icon: 'ti-device-mobile' }
      : device === 'ios'
        ? { text: `Available for ${ipad ? 'iPad' : 'iPhone'} – install with Add to Home Screen`, color: T.blue, icon: 'ti-brand-apple' }
        : { text: 'Open this page on your Android phone or iPhone to install', color: T.textSecondary, icon: 'ti-device-desktop' }

  const steps = device === 'ios'
    ? ['Open the portal in Safari and log in.', `Tap the Share button (square with an up arrow) ${ipad ? 'at the top of the screen' : 'at the bottom of the screen'}.`, 'Scroll down and tap Add to Home Screen, then Add.', 'Open Sosimple from your home screen.']
    : ['Open the portal on your Android phone in Google Chrome.', 'Log in, then tap the ⋮ menu at the top right.', 'Tap Install app (or Add to Home screen), then Install.', 'Open Sosimple from your home screen or app drawer.']

  return (
    <div style={{ maxWidth: '900px' }}>
      <div style={{ fontSize: '20px', fontWeight: 800, color: T.textWhite, marginBottom: '2px' }}>Downloads</div>
      <div style={{ fontSize: '12px', color: T.textSecondary, marginBottom: '18px' }}>Apps and files to download for Sosimple Energy</div>

      <div style={{ ...cardStyle, borderTop: `3px solid ${T.blue}`, padding: '20px 22px' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '18px', alignItems: 'center' }}>
          <img src="/icons/icon-192.png" alt="Sosimple app icon" width={72} height={72} style={{ borderRadius: '16px', border: `1px solid ${T.border}`, background: '#fff', flexShrink: 0 }} />
          <div style={{ flex: '1 1 260px', minWidth: 0 }}>
            <div style={{ fontSize: '17px', fontWeight: 800, color: T.textPrimary }}>Sosimple Energy Portal – mobile app</div>
            <div style={{ fontSize: '12px', color: T.textSecondary, lineHeight: 1.5, marginTop: '3px' }}>
              The full portal on your phone: site performance, reports, projects and engineering tools. Opens full screen from your home screen and always shows live data.
            </div>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', marginTop: '8px', fontSize: '12px', fontWeight: 700, color: status.color }}>
              <i className={`ti ${status.icon}`} />{status.text}
            </div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', flexShrink: 0 }}>
            {!installed && (device === 'android' || canInstall) && (
              <button onClick={install} disabled={busy} style={btn(T.blue)}>
                <i className="ti ti-download" />{busy ? 'Opening…' : device === 'android' ? 'Download app' : 'Install app'}
              </button>
            )}
            {!installed && device === 'ios' && (
              <button onClick={() => setMsg('Follow the steps below: Share → Add to Home Screen.')} style={btn(T.blue)}>
                <i className="ti ti-square-plus" />Add to Home Screen
              </button>
            )}
            {device === 'desktop' && siteUrl && (
              <button onClick={copyLink} style={btn('transparent', T.textSecondary, `1px solid ${T.border}`)} title="Copy the portal link to send to your phone">
                <i className={`ti ${copied ? 'ti-check' : 'ti-link'}`} />{copied ? 'Link copied' : 'Copy link for phone'}
              </button>
            )}
          </div>
        </div>

        {msg && <div style={{ marginTop: '14px', padding: '9px 12px', borderRadius: '7px', background: T.bgRow, color: T.textPrimary, fontSize: '12px', fontWeight: 600 }}>{msg}</div>}

        <div style={{ borderTop: `1px solid ${T.border}`, marginTop: '18px', paddingTop: '16px', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 260px), 1fr))', gap: '18px' }}>
          <div>
            <div style={labelStyle}>{device === 'ios' ? `Install on ${ipad ? 'iPad' : 'iPhone'}` : 'How to install'}</div>
            <ol style={{ margin: 0, paddingLeft: '18px', fontSize: '13px', color: T.textPrimary, lineHeight: 1.8 }}>
              {steps.map(s => <li key={s}>{s}</li>)}
            </ol>
          </div>
          <div>
            <div style={labelStyle}>Good to know</div>
            <ul style={{ margin: 0, paddingLeft: '18px', fontSize: '13px', color: T.textSecondary, lineHeight: 1.8 }}>
              <li>Free – works on Android (Chrome) and iPhone/iPad (Safari), no app store needed.</li>
              <li>Updates install automatically.</li>
              <li>Needs mobile data or Wi-Fi to load site data.</li>
              {siteUrl && <li>Portal address: <b style={{ color: T.textPrimary }}>{siteUrl.replace(/^https?:\/\//, '')}</b></li>}
            </ul>
          </div>
        </div>
      </div>
    </div>
  )
}
