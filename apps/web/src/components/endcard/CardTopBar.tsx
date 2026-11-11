'use client';

// src/components/endcard/CardTopBar.tsx
//
// The end card editor's top bar (Figma 272:5058, Top bar): back to where it was
// opened from (Brand kit, or the reel's editor), the crumbs, whether it's
// saved, the Ask bar, who the card is for — "Every reel ends on this card"
// from Brand kit, Every reel / Just this reel from a reel — Preview, and Save.
// Leaving with unsaved changes asks first.
//
// On a phone (below 900px) it keeps back, "End card" with whether it's saved
// under it, a ··· menu with who the card is for and Preview, and Save; the
// Ask bar gives way to the Ask tab (components/editor/phone.tsx).

import Link from 'next/link';
import { useCallback, useState } from 'react';
import { Icon } from '@/components/ui/Icon';
import { PhoneMenu } from '@/components/editor/phone';
import { useDictation } from './CardAsk';
import type { Scope } from './model';
import editor from '@/components/editor/editor.module.css';
import styles from './endcard.module.css';

export type SaveState = { kind: 'saved' | 'dirty' | 'saving' | 'failed' | 'demo'; text: string };

export const LEAVE_WARNING = 'Leave without saving? Your changes to the end card will be lost.';

export function CardTopBar({ back, crumbs, save, dirty, onAsk, askDisabled, scope, onScope, fromReel, onPreview, onSave }: {
    back: { href: string; label: string };
    crumbs: { label: string; href?: string }[];
    save: SaveState;
    dirty: boolean;
    onAsk: (text: string) => void;
    askDisabled: string | null;
    scope: Scope;
    onScope: (s: Scope) => void;
    fromReel: boolean;
    onPreview: () => void;
    onSave: () => void;
}) {
    const [ask, setAsk] = useState('');
    const dictation = useDictation(useCallback((t: string) => setAsk((v) => (v ? `${v} ${t}` : t)), []));
    const guard = (e: React.MouseEvent) => { if (dirty && !window.confirm(LEAVE_WARNING)) e.preventDefault(); };

    return (
        <header className={editor.top}>
            <div className={editor.topLeft}>
                <Link href={back.href} className="icon-btn outlined" aria-label={back.label} onClick={guard}><Icon name="chevron-left" /></Link>
                <nav className={editor.crumbs} aria-label="Breadcrumb">
                    {crumbs.map((c, i) => (
                        <span key={c.label} className="row gap-10" style={{ minWidth: 0 }}>
                            {i > 0 ? <span className={editor.crumbSep}>/</span> : null}
                            {c.href ? <Link href={c.href} className={`${editor.crumb} ${styles.crumbText}`} onClick={guard}>{c.label}</Link> : <b className={styles.crumbHere}>{c.label}</b>}
                        </span>
                    ))}
                    <span className={`${editor.saveState} ${styles[`save_${save.kind}`] ?? ''}`} aria-live="polite">
                        {save.kind === 'saved' ? <Icon name="check" /> : save.kind === 'saving' ? <span className="spinner" /> : save.kind === 'failed' ? <Icon name="alert" /> : null}
                        {save.text}
                    </span>
                </nav>
            </div>
            <form
                className={editor.askBar}
                data-disabled={askDisabled ? true : undefined}
                onSubmit={(e) => { e.preventDefault(); if (askDisabled) return; onAsk(ask); setAsk(''); }}
            >
                <Icon name="sparkles" className={editor.askSpark} />
                <input
                    value={ask}
                    onChange={(e) => setAsk(e.target.value)}
                    onFocus={() => { if (!askDisabled && !ask) onAsk(''); }}
                    placeholder={askDisabled ?? 'Ask for a change — “make it a Vegas night”'}
                    aria-label="Ask for a change"
                    disabled={!!askDisabled}
                />
                {dictation.can ? (
                    <button type="button" className={`icon-btn ${styles.mic}`} data-on={dictation.listening || undefined} aria-label={dictation.listening ? 'Stop listening' : 'Speak instead'} onClick={dictation.toggle} disabled={!!askDisabled}>
                        <Icon name="mic" />
                    </button>
                ) : null}
                <button type="submit" className="icon-btn filled round" aria-label="Send" disabled={!!askDisabled || !ask.trim()}><Icon name="arrow-up" /></button>
            </form>
            <div className={editor.topActions}>
                <PhoneMenu label="More: who it’s for, Preview">
                    {(close) => (
                        <>
                            {fromReel ? (
                                <>
                                    <span className={editor.phoneMenuNote}>The change is for</span>
                                    <button type="button" role="menuitemradio" aria-checked={scope === 'every'} className={editor.phoneMenuItem} onClick={() => { onScope('every'); close(); }}>
                                        <Icon name={scope === 'every' ? 'check' : 'film'} />Every reel
                                    </button>
                                    <button type="button" role="menuitemradio" aria-checked={scope === 'reel'} className={editor.phoneMenuItem} onClick={() => { onScope('reel'); close(); }}>
                                        <Icon name={scope === 'reel' ? 'check' : 'film'} />Just this reel
                                    </button>
                                </>
                            ) : <span className={editor.phoneMenuNote}>Every reel ends on this card</span>}
                            <span className={editor.phoneMenuSep} />
                            <button type="button" role="menuitem" className={editor.phoneMenuItem} onClick={() => { close(); onPreview(); }}><Icon name="play" />Preview</button>
                        </>
                    )}
                </PhoneMenu>
                {fromReel ? (
                    <div className={`seg ${styles.scopeSeg} ${editor.wideOnly}`} role="group" aria-label="The change is for">
                        <button type="button" aria-pressed={scope === 'every'} onClick={() => onScope('every')} title="Changes your brand’s card, so every reel ends on it">Every reel</button>
                        <button type="button" aria-pressed={scope === 'reel'} onClick={() => onScope('reel')} title="Copies your card into this reel and changes it there">Just this reel</button>
                    </div>
                ) : (
                    <span className={`${styles.scopePill} ${editor.wideOnly}`}>Every reel ends on this card</span>
                )}
                <button type="button" className={`btn btn-secondary ${editor.wideOnly}`} onClick={onPreview}><Icon name="play" />Preview</button>
                <button type="button" className="btn btn-primary" onClick={onSave} disabled={save.kind === 'saving'}>
                    {save.kind === 'saving' ? <><span className="spinner" />Saving</> : 'Save'}
                </button>
            </div>
        </header>
    );
}
