'use client';

// src/components/settings/DangerZone.tsx
//
// Settings → Danger zone: ask for a copy of everything (by email to privacy@,
// as the privacy policy offers), and delete the account. Deleting runs the
// same delete-account edge function as the phone (apps/mobile/services/
// account.ts), then signs out. It can't cancel a store subscription, so the
// confirm says where to cancel first.

import { useState } from 'react';
import { createClient } from '@/lib/supabase/browser';
import type { Store } from '@/lib/subscription';
import { Dialog } from '@/components/ui/client';
import { Icon } from '@/components/ui/Icon';
import s from './Settings.module.css';

const CAVEAT: Partial<Record<Store, string>> = {
    app_store: 'It doesn’t cancel your subscription in the App Store. Cancel it there first, or Apple keeps charging you.',
    play_store: 'It doesn’t cancel your subscription in Google Play. Cancel it there first, or Google keeps charging you.',
    web: 'Cancel your subscription in Plan & billing first: deleting the account doesn’t stop it.',
    unknown: 'It doesn’t cancel a subscription bought in the App Store or Google Play. Cancel that there first.',
};

export function DangerZone({ store }: { store: Store }) {
    const [open, setOpen] = useState(false);
    const [typed, setTyped] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    async function remove() {
        setBusy(true);
        setError(null);
        try {
            const supabase = createClient();
            const { error } = await supabase.functions.invoke('delete-account');
            if (error) throw error;
            await supabase.auth.signOut();
            // A full load, so nothing of the old session stays in memory.
            window.location.assign('/login');
        } catch (e) {
            console.error('[settings] delete account failed', e);
            setError('Your account couldn’t be deleted. Try again, or write to privacy@chipsstory.com and we’ll do it for you.');
            setBusy(false);
        }
    }

    const close = () => { if (!busy) { setOpen(false); setTyped(''); setError(null); } };

    return (
        <section id="danger" className={`card ${s.section} ${s.danger}`} aria-labelledby="danger-title">
            <header className={s.head}><h2 id="danger-title">Danger zone</h2></header>
            <div className={s.row}>
                <div className={s.rowText}>
                    <span className={s.rowTitle}>Download my data</span>
                    <span className={s.rowSub}>Every reel, clip, stack and tournament, as a zip by email</span>
                </div>
                <a className="btn btn-secondary btn-s" href="mailto:privacy@chipsstory.com?subject=Data%20export"><Icon name="download" /> Request download</a>
            </div>
            <div className={s.row}>
                <div className={s.rowText}>
                    <span className={s.rowTitle}>Delete account</span>
                    <span className={s.rowSub}>Removes your reels, clips and tournaments for good. It doesn’t cancel a subscription bought in the App Store or Google Play — cancel that there first.</span>
                </div>
                <button type="button" className="btn btn-danger btn-s" onClick={() => setOpen(true)}>Delete account</button>
            </div>

            <Dialog open={open} onClose={close} width={460} label="Delete your account">
                <form onSubmit={(e) => { e.preventDefault(); if (typed === 'DELETE') void remove(); }}>
                    <div className="dialog-head">
                        <h2 className="h-3 grow">Delete your account?</h2>
                        <button type="button" className="icon-btn" onClick={close} aria-label="Close"><Icon name="x" /></button>
                    </div>
                    <div className={s.dialogBody}>
                        <p className="body-s" style={{ color: 'var(--text-2)', fontSize: 14, lineHeight: '20px' }}>
                            This deletes your reels, clips, stacks and tournaments, on the web and in the app. It can’t be undone.
                        </p>
                        {CAVEAT[store] ? (
                            <div className="banner banner-warning">
                                <Icon name="alert" />
                                <span className="body">{CAVEAT[store]}</span>
                            </div>
                        ) : null}
                        <label className="field">
                            <span className="label">Type DELETE to confirm</span>
                            <input className="input" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" spellCheck={false} autoFocus aria-label="Type DELETE to confirm" />
                        </label>
                        {error ? <span role="alert" style={{ fontSize: 13, color: 'var(--negative)' }}>{error}</span> : null}
                    </div>
                    <div className="dialog-foot">
                        <span className="grow" />
                        <button type="button" className="btn btn-ghost" onClick={close} disabled={busy}>Cancel</button>
                        <button type="submit" className={`btn ${s.dangerButton}`} disabled={typed !== 'DELETE' || busy}>
                            {busy ? <span className="spinner" /> : null} Delete account
                        </button>
                    </div>
                </form>
            </Dialog>
        </section>
    );
}
