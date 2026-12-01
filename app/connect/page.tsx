import type { Metadata } from 'next';
import { ConnectPage } from '@/components/seek/pages/ConnectPage';

export const metadata: Metadata = { title: 'Accept invitation' };

// the token is read from location.search in the browser (no useSearchParams), like /welcome
export default function Page() {
  return <ConnectPage />;
}
