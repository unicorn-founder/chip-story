// The support page is a Client Component (it holds form state), and Client
// Components cannot export `metadata`. A thin server layout carries it instead.

import type { Metadata } from 'next';
import type { ReactNode } from 'react';

export const metadata: Metadata = {
    title: 'Support',
    description: 'Get help with Chips Story — contact us, report a bug, or request a feature.',
};

export default function SupportLayout({ children }: { children: ReactNode }) {
    return children;
}
