'use client';

// src/components/shell/OfflineBanner.tsx
//
// A fixed banner while the browser is offline, mounted by the Studio layout.
// Editing is local and keeps working; anything that needs the server (reads,
// exports, Ask) waits. A toast says when the connection is back.

import { useEffect, useSyncExternalStore } from 'react';
import { Icon } from '@/components/ui/Icon';
import { useToast } from '@/components/ui/client';

function subscribe(onChange: () => void) {
    window.addEventListener('online', onChange);
    window.addEventListener('offline', onChange);
    return () => {
        window.removeEventListener('online', onChange);
        window.removeEventListener('offline', onChange);
    };
}

export function OfflineBanner() {
    // The server can't know; it renders "online" and the client corrects it.
    const online = useSyncExternalStore(subscribe, () => navigator.onLine, () => true);
    const toast = useToast();

    useEffect(() => {
        const back = () => toast({ kind: 'success', message: 'Back online' });
        window.addEventListener('online', back);
        return () => window.removeEventListener('online', back);
    }, [toast]);

    if (online) return null;
    return (
        <div
            className="banner banner-warning"
            role="status"
            style={{ position: 'fixed', top: 16, left: '50%', transform: 'translateX(-50%)', zIndex: 70, boxShadow: 'var(--shadow-2)', background: '#FFF6EA', whiteSpace: 'nowrap' }}
        >
            <Icon name="wifi-off" />
            <span className="body"><strong className="title" style={{ fontSize: 13 }}>You’re offline</strong> · keep editing; reads, exports and Ask wait until you’re back</span>
        </div>
    );
}
