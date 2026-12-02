// Web app manifest – makes the portal installable as an app (Android "Install app", desktop Chrome/Edge).
// Next.js serves this at /manifest.webmanifest and adds the <link rel="manifest"> tag automatically.
export default function manifest() {
  return {
    id: '/',
    name: 'Sosimple Energy Portal',
    short_name: 'Sosimple',
    description: 'Solar performance monitoring, reporting and engineering tools for Sosimple Energy',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    orientation: 'any',
    background_color: '#ffffff',
    theme_color: '#0B74D7',
    lang: 'en-ZA',
    categories: ['business', 'productivity', 'utilities'],
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  }
}
