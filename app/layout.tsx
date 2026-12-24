import '@fontsource/barlow/latin-400.css';
import '@fontsource/barlow/latin-ext-400.css';
import '@fontsource/barlow/latin-500.css';
import '@fontsource/barlow/latin-ext-500.css';
import '@fontsource/barlow/latin-600.css';
import '@fontsource/barlow/latin-ext-600.css';
import '@fontsource/barlow/latin-700.css';
import '@fontsource/barlow/latin-ext-700.css';
import '@fontsource/barlow-semi-condensed/latin-600.css';
import '@fontsource/barlow-semi-condensed/latin-ext-600.css';
import '@fontsource/barlow-semi-condensed/latin-700.css';
import '@fontsource/barlow-semi-condensed/latin-ext-700.css';
import './globals.css';
import './home.css';
import './trip.css';
import './pages.css';
import type { Metadata, Viewport } from 'next';
import TopBar from '@/components/TopBar';

export const metadata: Metadata = {
  metadataBase: new URL('https://peregrine.lastivka.dev'),
  title: 'Peregrine: go anywhere, cheaply',
  description:
    'Find cheap, interesting trips from where you are: trains, coaches, flights, ferries and rideshares, with every setting yours to change.',
  openGraph: {
    type: 'website',
    siteName: 'Peregrine',
    title: 'Peregrine: go anywhere, cheaply',
    description:
      'Find cheap, interesting trips from where you are: trains, coaches, flights, ferries and rideshares, with every setting yours to change.',
    images: [{ url: '/opengraph-image.png', width: 1200, height: 630, alt: 'Peregrine, a cheap weekend trip finder' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Peregrine: go anywhere, cheaply',
    description:
      'Find cheap, interesting trips from where you are: trains, coaches, flights, ferries and rideshares, with every setting yours to change.',
    images: ['/opengraph-image.png'],
  },
  icons: { icon: '/icon.svg' },
};

export const viewport: Viewport = {
  viewportFit: 'cover',
  themeColor: '#ffffff',
};

const themeScript = `try{var t=localStorage.getItem('pg:theme');document.documentElement.dataset.theme=t==='"dusk"'||t==='"dark"'?JSON.parse(t):'light'}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>
        <TopBar />
        {children}
      </body>
    </html>
  );
}
