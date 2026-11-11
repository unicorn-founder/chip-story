'use client';

// src/components/settings/SectionNav.tsx
//
// Settings' section list (Figma "Web · Settings" → Sections): plain anchors,
// the one in view highlighted as the page scrolls. The sidebar's plan card and
// the bell link straight to #plan and #notifications. On a phone the list is a
// strip that scrolls sideways, so it keeps the highlighted one in sight.

import { useEffect, useRef, useState } from 'react';
import { Icon, type IconName } from '@/components/ui/Icon';
import s from './Settings.module.css';

export function SectionNav({ sections }: { sections: { id: string; label: string; icon: IconName }[] }) {
    const [current, setCurrent] = useState(sections[0]?.id);
    const nav = useRef<HTMLElement>(null);

    useEffect(() => {
        const els = sections.map((x) => document.getElementById(x.id)).filter((e): e is HTMLElement => !!e);
        const seen = new Map<string, number>();
        const io = new IntersectionObserver((entries) => {
            for (const e of entries) seen.set(e.target.id, e.isIntersecting ? e.intersectionRatio : 0);
            // The first section (top down) that is in view.
            const first = sections.find((x) => (seen.get(x.id) ?? 0) > 0);
            if (first) setCurrent(first.id);
        }, { rootMargin: '-10% 0px -55% 0px', threshold: [0, 0.01, 0.5, 1] });
        els.forEach((el) => io.observe(el));
        return () => io.disconnect();
    }, [sections]);

    // Only sideways, and only when the strip scrolls: scrollIntoView would move the page too.
    useEffect(() => {
        const el = nav.current;
        const on = el?.querySelector<HTMLElement>('[aria-current]');
        if (!el || !on || el.scrollWidth <= el.clientWidth) return;
        el.scrollTo({ left: on.offsetLeft - el.offsetLeft - 16, behavior: 'smooth' });
    }, [current]);

    return (
        <nav ref={nav} className={s.nav} aria-label="Settings sections">
            {sections.map((x) => (
                <a key={x.id} href={`#${x.id}`} className="nav-item" aria-current={current === x.id ? 'location' : undefined} onClick={() => setCurrent(x.id)}>
                    <Icon name={x.icon} /> {x.label}
                </a>
            ))}
        </nav>
    );
}
