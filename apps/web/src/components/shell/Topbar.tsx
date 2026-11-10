'use client';

// src/components/shell/Topbar.tsx
//
// The Studio's top bar: search (⌘K), Upload clip, notifications.

import { useEffect } from 'react';
import { Icon } from '@/components/ui/Icon';
import { fire, SHELL_EVENTS } from './events';
import { Notifications, type Note } from './Notifications';

export function Topbar({ notes }: { notes: Note[] }) {
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); fire(SHELL_EVENTS.search); }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, []);
    return (
        <div className="topbar">
            <button type="button" className="search-pill" onClick={() => fire(SHELL_EVENTS.search)}>
                <Icon name="search" />
                <span className="grow">Search reels, hands and tournaments</span>
                <span className="kbd">⌘K</span>
            </button>
            <div className="grow" />
            <button type="button" className="btn btn-secondary" onClick={() => fire(SHELL_EVENTS.upload)}><Icon name="upload" /> Upload clip</button>
            <Notifications notes={notes} />
        </div>
    );
}
