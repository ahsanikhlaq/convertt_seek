import type { Metadata } from 'next';
import { FilesPage } from '@/components/seek/pages/FilesPage';

export const metadata: Metadata = { title: 'Files' };

export default function Page() {
  return <FilesPage />;
}
