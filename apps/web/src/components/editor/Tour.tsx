'use client';

// src/components/editor/Tour.tsx
//
// The first reel's walkthrough (Figma "First reel with a sample hand": hints
// 402:6847, 402:7376, 402:7770, the last card 402:8434, phone 404:7493). It runs
// on a copy of the sample hand (ReelDoc.sample), once per account — guests
// included, the flag lives in the user's metadata (tour_done), so it survives
// going Pro — and never on anyone's own reels.
//
// Three hints, one at a time, each pointing at the control it is about and
// ringing it: the cards (the Hand panel's players and board; on a phone the
// Tools tab, where they are), Style (the rail's tool; on a phone Tools again)
// and Export. The targets carry data-tour="cards" | "style" | "tools" |
// "export"; a hint follows its target as panels resize or the window changes,
// and sits over the bottom of the screen without a pointer if the target isn't
// on screen. Next moves on, Skip (or Escape) ends it. After the last hint a
// card sends them to their own hand: Choose a video opens the Studio's picker
// (/?upload=1).
//
// Exporting the sample is an ordinary export (it uses the Free plan's one), so
// the export hint says the first one is free; the next one goes to Go Pro.

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { Icon } from '@/components/ui/Icon';
import { createClient } from '@/lib/supabase/browser';
import { track } from '@/lib/analytics';
import { useCompact } from './phone';
import s from './tour.module.css';

type Pointer = 'left' | 'up' | 'down';

interface Step {
    title: string;
    body: string;
    /** The phone's words, where they differ (the Hand panel and Style are under Tools there). */
    phoneBody?: string;
    target: { wide: string; phone: string };
    pointer: { wide: Pointer; phone: Pointer };
    button: string;
}

const STEPS: Step[] = [
    {
        title: 'Check the cards',
        body: 'We read both hands, the board and the equity. Tap any card the read got wrong.',
        phoneBody: 'We read both hands, the board and the equity. Open Tools, then Hand, to fix any card the read got wrong.',
        target: { wide: 'cards', phone: 'tools' },
        pointer: { wide: 'left', phone: 'down' },
        button: 'Next',
    },
    {
        title: 'Make it yours',
        body: 'Style changes the whole look at once: colours, cards, fonts and sounds. Or ask for any change up top.',
        phoneBody: 'Style, under Tools, changes the whole look at once: colours, cards, fonts and sounds. Or ask for any change in Ask.',
        target: { wide: 'style', phone: 'tools' },
        pointer: { wide: 'left', phone: 'down' },
        button: 'Next',
    },
    {
        title: 'Export your reel',
        body: 'Your first export is free, with the watermark. It comes out as an MP4 for TikTok, Reels and Shorts.',
        target: { wide: 'export', phone: 'export' },
        pointer: { wide: 'up', phone: 'up' },
        button: 'Got it',
    },
];

/** Space between a hint and what it points at, and from the window's edges. */
const GAP = 14;
const EDGE = 12;
/** Where the pointer sits along a side-pointing hint: level with its title. */
const SIDE_POINTER_Y = 22;

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi));

/** The box around everything marked data-tour=`name` that's on screen, or null. */
function targetBox(name: string): DOMRect | null {
    const boxes = [...document.querySelectorAll<HTMLElement>(`[data-tour="${name}"]`)]
        .map((el) => el.getBoundingClientRect())
        .filter((r) => r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < window.innerHeight);
    if (!boxes.length) return null;
    const left = Math.min(...boxes.map((r) => r.left)), top = Math.min(...boxes.map((r) => r.top));
    const right = Math.max(...boxes.map((r) => r.right)), bottom = Math.max(...boxes.map((r) => r.bottom));
    return new DOMRect(left, top, right - left, bottom - top);
}

const sameBox = (a: DOMRect | null, b: DOMRect | null) =>
    a === b || (!!a && !!b && Math.abs(a.x - b.x) < 1 && Math.abs(a.y - b.y) < 1 && Math.abs(a.width - b.width) < 1 && Math.abs(a.height - b.height) < 1);

interface Placement { x: number; y: number; pointer: Pointer | null; at: number }

/** Where the hint goes for a target, given its own size and the window's. */
function place(box: DOMRect | null, want: Pointer, w: number, h: number): Placement {
    const vw = window.innerWidth, vh = window.innerHeight;
    if (!box) return { x: clamp((vw - w) / 2, EDGE, vw - w - EDGE), y: vh - h - 24, pointer: null, at: 0 };
    const cx = box.left + box.width / 2;
    let pointer = want;
    // No room beside it: go under it instead.
    if (pointer === 'left' && box.right + GAP + w > vw - EDGE) pointer = 'up';
    if (pointer === 'left') {
        const aim = box.top + Math.min(box.height / 2, 80);
        const y = clamp(aim - SIDE_POINTER_Y - 9, EDGE, vh - h - EDGE);
        return { x: box.right + GAP, y, pointer, at: clamp(aim - y - 9, 12, h - 30) };
    }
    if (pointer === 'down') {
        const x = clamp(cx - 49, EDGE, vw - w - EDGE);
        return { x, y: Math.max(EDGE, box.top - GAP - h), pointer, at: clamp(cx - x - 9, 14, w - 32) };
    }
    const x = clamp(cx - w + 39, EDGE, vw - w - EDGE);
    return { x, y: Math.min(box.bottom + GAP, vh - h - EDGE), pointer: 'up', at: clamp(cx - x - 9, 14, w - 32) };
}

export function Tour({ onOwnHand }: { onOwnHand: () => void }) {
    const phone = useCompact();
    const [phase, setPhase] = useState<'wait' | 'hints' | 'turn' | 'gone'>('wait');
    const [index, setIndex] = useState(0);
    const [box, setBox] = useState<DOMRect | null>(null);
    /** The target has been looked for once: the hint appears where it belongs rather than sliding there. */
    const [looked, setLooked] = useState(false);
    const [size, setSize] = useState({ w: 320, h: 180 });
    const bubble = useRef<HTMLDivElement>(null);
    const next = useRef<HTMLButtonElement>(null);
    const ended = useRef(false);
    const step = STEPS[index];
    const target = phone ? step.target.phone : step.target.wide;

    // The editor lays itself out first (panels, the reel's first frame).
    useEffect(() => {
        const t = setTimeout(() => setPhase('hints'), 700);
        return () => clearTimeout(t);
    }, []);

    // Follow the target as panels resize, the window changes or the page scrolls.
    useEffect(() => {
        if (phase !== 'hints') return;
        const look = () => {
            setBox((prev) => { const b = targetBox(target); return sameBox(prev, b) ? prev : b; });
            setLooked(true);
        };
        look();
        const timer = setInterval(look, 250);
        window.addEventListener('resize', look);
        window.addEventListener('scroll', look, true);
        return () => { clearInterval(timer); window.removeEventListener('resize', look); window.removeEventListener('scroll', look, true); };
    }, [phase, target]);

    useLayoutEffect(() => {
        const el = bubble.current;
        if (!el) return;
        const r = el.getBoundingClientRect();
        setSize((prev) => (Math.abs(prev.w - r.width) < 1 && Math.abs(prev.h - r.height) < 1 ? prev : { w: r.width, h: r.height }));
    }, [index, phase, phone, box]);

    useEffect(() => {
        if (phase === 'hints') next.current?.focus({ preventScroll: true });
    }, [phase, index]);

    const end = useCallback((skipped: boolean) => {
        if (ended.current) return;
        ended.current = true;
        track('Tour Finished', { step: index + 1, skipped });
        // Once per account: guests too, and it stays when they go Pro (same user).
        void createClient().auth.updateUser({ data: { tour_done: true } }).catch(() => {});
    }, [index]);

    const skip = useCallback(() => { end(true); setPhase('gone'); }, [end]);

    useEffect(() => {
        if (phase !== 'hints' && phase !== 'turn') return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== 'Escape') return;
            if (phase === 'hints') skip();
            else setPhase('gone');
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [phase, skip]);

    function onNext() {
        if (index < STEPS.length - 1) { setIndex(index + 1); return; }
        end(false);
        setPhase('turn');
    }

    if (phase === 'wait' || phase === 'gone' || (phase === 'hints' && !looked)) return null;

    if (phase === 'turn') {
        return (
            <div className={s.turn} role="dialog" aria-labelledby="tour-turn-title">
                <span className={s.turnOver}>Sample hand · done</span>
                <h2 id="tour-turn-title" className={s.turnTitle}>Now make one from your own hand</h2>
                <p className={s.turnBody}>Drop a clip of a hand you played. We read both hands, the board and the equity, just like this one. It takes about a minute.</p>
                <div className={s.turnActions}>
                    <button type="button" className="btn btn-primary" onClick={() => { setPhase('gone'); onOwnHand(); }}><Icon name="upload" />Choose a video</button>
                    <button type="button" className="btn btn-secondary" onClick={() => setPhase('gone')}>Keep editing</button>
                </div>
            </div>
        );
    }

    const p = place(box, phone ? step.pointer.phone : step.pointer.wide, size.w, size.h);
    const pointerStyle: CSSProperties | undefined = p.pointer === 'left' ? { top: p.at } : p.pointer ? { left: p.at } : undefined;
    return (
        <>
            {box ? <div className={s.ring} style={{ left: box.left - 4, top: box.top - 4, width: box.width + 8, height: box.height + 8 }} aria-hidden /> : null}
            <div ref={bubble} className={s.hint} style={{ left: p.x, top: p.y }} role="dialog" aria-labelledby="tour-title" aria-describedby="tour-body">
                {p.pointer ? <span className={s.pointer} data-side={p.pointer} style={pointerStyle} aria-hidden /> : null}
                <div className={s.head}>
                    <span className={s.step}>{index + 1} of {STEPS.length}</span>
                    <button type="button" className={s.skip} onClick={skip}>Skip</button>
                </div>
                <h2 id="tour-title" className={s.title}>{step.title}</h2>
                <p id="tour-body" className={s.body}>{phone && step.phoneBody ? step.phoneBody : step.body}</p>
                <div className={s.foot}>
                    <button ref={next} type="button" className={s.next} onClick={onNext}>{step.button}</button>
                </div>
            </div>
        </>
    );
}
