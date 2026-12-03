import '@fontsource-variable/roboto';
import './style.css';

export const metadata = {
  title: 'Dealix · Wupard',
  description: 'Bilgisayar ve elektronik fırsatlarını gerçek piyasa fiyatlarıyla takip et.',
  manifest: '/dealix/manifest.webmanifest',
  icons: { icon: '/dealix/mark.png', apple: '/dealix/mark.png' },
};

export default function Layout({ children }) {
  return <html lang="tr" suppressHydrationWarning>
    <head><script dangerouslySetInnerHTML={{ __html: "try{document.documentElement.dataset.theme=localStorage.getItem('dealix-theme')||'system'}catch{}" }} /></head>
    <body>{children}</body>
  </html>;
}
