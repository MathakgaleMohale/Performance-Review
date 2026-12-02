import './globals.css'
import PwaRegister from '@/components/PwaRegister'

export const metadata = {
  title: 'Sosimple Energy Portal',
  description: 'Solar performance monitoring for Sosimple Energy',
  applicationName: 'Sosimple Energy Portal',
  appleWebApp: { capable: true, title: 'Sosimple', statusBarStyle: 'default' },
}

export const viewport = {
  themeColor: '#0B74D7',
  width: 'device-width',
  initialScale: 1,
}

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <head>
        <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@tabler/icons-webfont@2.44.0/tabler-icons.min.css" />
      </head>
      <body>
        {children}
        <PwaRegister />
      </body>
    </html>
  )
}
