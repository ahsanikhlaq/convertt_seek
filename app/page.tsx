import type { Metadata } from 'next';
import { Home } from '@/components/seek/pages/LandingPage';

const title = 'Seek by Convertt — your team and your clients, in one place';
const description =
  'Team channels, a shared channel for each client, approvals and meetings in one desktop app for agencies. Clients join with just their email.';

export const metadata: Metadata = {
  title: { absolute: title },
  description,
  openGraph: { title, description, siteName: 'Seek', type: 'website' },
  twitter: { card: 'summary', title, description },
};

export default function Page() {
  return <Home />;
}
