import type { Metadata, Viewport } from 'next';
import { Bricolage_Grotesque, Figtree, Geist_Mono } from 'next/font/google';
import { AppFrame } from '@/components/seek/AppFrame';
import { PopoverProvider } from '@/components/seek/Popovers';
import { SeekProvider } from '@/lib/seek/store';
import './fonts.css';
import './seek.css';
import './seek-a11y.css';
import './seek-chat.css';
import './seek-agents.css';
import './seek-agents-ui.css';
import './seek-connect.css';
import './seek-connect-team.css';
import './seek-account.css';
import './seek-polish.css';
import './seek-meetings.css';
import './seek-clients-polish.css';
import './seek-landing.css';
// last: the shared type scale, gradients and surfaces (Geist, accent-gradient buttons, cards, washes)
import './seek-type.css';
// after everything: the calmer, roomier pass over Apps, Account settings and Clients
import './seek-calm.css';
// very last: Space's design system (switcher, sidebar, cards, chips, inputs, buttons) in Seek's colours
import './seek-space.css';
// after Space's pass: fixes from the 17 December review
import './seek-fixes.css';

// Figtree for text, Bricolage Grotesque for the landing page headlines, Geist Mono for times, counts, shortcuts
// and versions (self-hosted by Next.js at build time).
// The CSS reads them through --font-sans / --font-display / --font-mono (app/seek.css, app/seek-type.css).
const figtree = Figtree({ subsets: ['latin', 'latin-ext'], display: 'swap', variable: '--font-figtree' });
const bricolage = Bricolage_Grotesque({ subsets: ['latin', 'latin-ext'], display: 'swap', variable: '--font-bricolage' });
const geistMono = Geist_Mono({ subsets: ['latin', 'latin-ext'], display: 'swap', variable: '--font-geist-mono' });

export const metadata: Metadata = {
  title: { default: 'Seek by Convertt', template: '%s · Seek' },
  description: 'Team chat with client spaces, decisions, meetings, AI agents and apps.',
  applicationName: 'Seek',
  icons: {
    icon: [
      { url: '/logo.svg', type: 'image/svg+xml' },
      { url: '/icon-192.png', sizes: '192x192', type: 'image/png' },
    ],
    apple: '/apple-icon.png',
  },
  // iPhone/iPad: "Add to Home Screen" opens Seek full-screen like an app, named "Seek"
  appleWebApp: { capable: true, title: 'Seek', statusBarStyle: 'default' },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  // the on-screen keyboard shrinks the page, so the composer and dialogs stay above it
  interactiveWidget: 'resizes-content',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#3f0e40' },
    { media: '(prefers-color-scheme: dark)', color: '#1a1d21' },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // the theme toggles `dark` and colour tokens on <html> at runtime
    <html lang="en" className={`${figtree.variable} ${bricolage.variable} ${geistMono.variable}`} suppressHydrationWarning>
      <body>
        {/* Connect Zoom / Google Calendar started in the desktop app opens in the browser and comes back here with
            ?code&state. This browser didn't start it (no "seek.connecting" note in this tab), so hand it to the app. */}
        <script
          dangerouslySetInnerHTML={{
            // the code is used once: after handing it over, it's removed from this page's address so this tab
            // doesn't try to use it as well
            __html: `(function(){try{var p=location.pathname,q=new URLSearchParams(location.search);if(p.indexOf('/apps')!==0||!q.get('code')||!q.get('state')||window.seekDesktop)return;if(sessionStorage.getItem('seek.connecting'))return;var s=location.search;history.replaceState(null,'',p);location.href='seek://apps'+s;}catch(e){}})();`,
          }}
        />
        <SeekProvider>
          <PopoverProvider>
            <AppFrame>{children}</AppFrame>
          </PopoverProvider>
        </SeekProvider>
      </body>
    </html>
  );
}
