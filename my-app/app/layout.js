import './globals.css'
import PwaRegister from '@/components/PwaRegister'
import InstallAppPrompt from '@/components/InstallAppPrompt'
import { INSTALL_CAPTURE_SCRIPT } from '@/lib/appInstall'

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
        <script dangerouslySetInnerHTML={{ __html: INSTALL_CAPTURE_SCRIPT }} />
        <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@tabler/icons-webfont@2.44.0/tabler-icons.min.css" />
      </head>
      <body>
        {children}
        <PwaRegister />
        <InstallAppPrompt />
      </body>
    </html>
  )
}
