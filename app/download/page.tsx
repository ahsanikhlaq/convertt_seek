import type { Metadata } from 'next';
import { DownloadPage } from '@/components/seek/pages/DownloadPage';

export const metadata: Metadata = { title: 'Download', description: 'Get Seek on Windows, Mac, iPhone and Android.' };

export default function Page() {
  return <DownloadPage />;
}
