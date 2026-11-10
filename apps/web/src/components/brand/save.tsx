'use client';

// src/components/brand/save.tsx
//
// Autosave for creator_profiles, shared by the brand kit and Settings: changes
// are merged and sent after a short pause (or at once), the latest answer sets
// the status, and a failed change can be sent again. Also the small "Saved"
// indicator, and the development banner for a profile table that isn't there
// yet (the migration is applied by hand; see supabase/app/migrations).

import { useCallback, useEffect, useRef, useState } from 'react';
import { saveProfile } from '@/app/(studio)/brand/actions';
import { useToast } from '@/components/ui/client';
import { Icon } from '@/components/ui/Icon';
import { Banner } from '@/components/ui/primitives';
import type { ProfilePatch } from './brand';

export type SaveState = 'idle' | 'saving' | 'saved' | 'error';

export function useProfileSave(delay = 600) {
    const toast = useToast();
    const [state, setState] = useState<SaveState>('idle');
    const [missingTable, setMissingTable] = useState(false);
    const pending = useRef<ProfilePatch | null>(null);
    const failed = useRef<ProfilePatch | null>(null);
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const seq = useRef(0);
    const lastState = useRef<SaveState>('idle');

    const flush = useCallback(async () => {
        timer.current = null;
        const patch = pending.current;
        pending.current = null;
        if (!patch) return;
        const mine = ++seq.current;
        const res = await saveProfile(patch).catch(() => ({ ok: false as const, error: 'Couldn’t reach the server. Try again.', missingTable: false }));
        if (res.ok) {
            failed.current = null;
        } else {
            failed.current = { ...failed.current, ...patch };
            if (res.missingTable) setMissingTable(true);
            // One toast per run of failures, not one per keystroke.
            if (lastState.current !== 'error' && !(res.missingTable && process.env.NODE_ENV === 'development')) toast({ kind: 'error', message: res.error });
        }
        if (mine !== seq.current || pending.current) return;
        lastState.current = res.ok ? 'saved' : 'error';
        setState(lastState.current);
    }, [toast]);

    const save = useCallback((patch: ProfilePatch) => {
        // What failed before goes again with the next change.
        pending.current = { ...failed.current, ...pending.current, ...patch };
        setState('saving');
        if (timer.current) clearTimeout(timer.current);
        if (delay <= 0) void flush();
        else timer.current = setTimeout(() => void flush(), delay);
    }, [delay, flush]);

    const retry = useCallback(() => {
        if (failed.current) save(failed.current);
    }, [save]);

    // Leaving the page mid-pause still sends the last change.
    useEffect(() => () => {
        if (timer.current) {
            clearTimeout(timer.current);
            void flush();
        }
    }, [flush]);

    return { state, missingTable, save, retry };
}

export function SaveStatus({ state, onRetry }: { state: SaveState; onRetry: () => void }) {
    if (state === 'idle') return <span className="body-s">Changes save as you go</span>;
    if (state === 'saving') return <span className="body-s row gap-6"><span className="spinner" style={{ width: 12, height: 12 }} /> Saving…</span>;
    if (state === 'saved') return <span className="body-s row gap-6" style={{ color: 'var(--positive)' }}><Icon name="check" size={14} /> Saved</span>;
    return (
        <span className="body-s row gap-6" style={{ color: 'var(--negative)' }} role="alert">
            <Icon name="alert-circle" size={14} /> Not saved
            <button type="button" className="link" onClick={onRetry}>Try again</button>
        </span>
    );
}

/** Development only: the save failed because creator_profiles doesn't exist on this project yet. */
export function MissingTableBanner({ show }: { show: boolean }) {
    if (!show || process.env.NODE_ENV !== 'development') return null;
    return (
        <Banner kind="warning" title="creator_profiles isn’t on this Supabase project yet">
            Apply supabase/app/migrations/20261110120000_web_studio.sql to Chip Story App. Until then nothing here is saved, and the page shows the defaults.
        </Banner>
    );
}
