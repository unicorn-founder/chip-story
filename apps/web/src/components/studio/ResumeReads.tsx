'use client';

// src/components/studio/ResumeReads.tsx
//
// On the Studio home: collects reads a closed tab left behind (drafts still in
// 'reading'; the server kept their outcome in runout_reads) and refreshes the
// page as each one lands. Renders nothing.

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { resumeReads } from '@/lib/reel/read-pipeline';

export function ResumeReads() {
    const router = useRouter();
    useEffect(() => {
        void resumeReads(() => router.refresh());
    }, [router]);
    return null;
}
