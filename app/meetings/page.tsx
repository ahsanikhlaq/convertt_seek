import type { Metadata } from 'next';
import { MeetingsPage } from '@/components/seek/pages/MeetingsPage';

export const metadata: Metadata = { title: 'Meetings' };

export default function Page() {
  return <MeetingsPage />;
}
