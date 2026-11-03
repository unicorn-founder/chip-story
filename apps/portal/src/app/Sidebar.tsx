'use client';

// src/app/Sidebar.tsx
//
// The portal's one navigation column, signed in or out.
//
// Signed out it carries the two public surfaces and the calls to action;
// signed in it gains the account sections and the org footer. Keeping a single
// component — rather than a sidebar for members and a top bar for visitors —
// means signing up changes what is in the nav, not where the nav is.
//
// The reference's own sections nest under Documentation while you are on that
// page. That is deliberately not a second column: a floating "on this page"
// rail beside a sidebar is two navigation columns competing, and the anchors
// belong in the same place as everything else you navigate with.

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { signOut } from './actions';
import { DOC_SECTIONS } from './docs/sections';

interface NavLink {
    href: string;
    label: string;
}

const BUILD: NavLink[] = [
    { href: '/playground', label: 'Playground' },
    { href: '/docs', label: 'Documentation' },
];

const ACCOUNT: NavLink[] = [
    { href: '/', label: 'Overview' },
    { href: '/keys', label: 'API keys' },
    { href: '/usage', label: 'Usage' },
];

/**
 * Which anchor the reader is in, so the nested list marks a position rather
 * than just listing headings.
 *
 * Position test rather than IntersectionObserver, deliberately: the anchors are
 * zero-height marker divs, so an observer with a narrow band frequently matches
 * NOTHING — jump to the middle of the page and no anchor is inside the band, no
 * callback usefully fires, and the highlight stays wherever it last was. Asking
 * "which anchor is the last one above the reading line" always has an answer.
 */
function useActiveSection(enabled: boolean): string | null {
    const [active, setActive] = useState<string | null>(null);

    useEffect(() => {
        if (!enabled) return;

        let last = 0;
        const measure = () => {
            // The reading line sits a little below the top edge: the heading you
            // are reading under is the last one that has passed it.
            const line = 140;
            let current: string | null = null;
            for (const s of DOC_SECTIONS) {
                const el = document.getElementById(s.id);
                if (el && el.getBoundingClientRect().top <= line) current = s.id;
            }
            // Bottom of the page can never reach the last heading's line, so the
            // final section would otherwise be unreachable.
            const atEnd =
                window.innerHeight + window.scrollY >= document.body.scrollHeight - 2;
            setActive(atEnd ? DOC_SECTIONS[DOC_SECTIONS.length - 1].id : current);
        };
        // Timestamp throttle rather than requestAnimationFrame: eight
        // getBoundingClientRect calls are cheap, and rAF makes the handler
        // dependent on the page being painted — which is not true in every
        // environment, and is impossible to notice until the highlight silently
        // stops updating.
        const onScroll = () => {
            const now = Date.now();
            if (now - last < 80) return;
            last = now;
            measure();
        };

        // Two triggers, because neither alone is reliable. Scroll events are the
        // obvious one but are not emitted for every programmatic scroll — an
        // anchor jump or scrollIntoView can move the page without one. The
        // observer fires on any intersection change however the movement
        // happened; it is used only as "something moved", with the decision
        // still made by the position test above, which always has an answer.
        const observer = new IntersectionObserver(measure, { threshold: [0, 1] });
        for (const s of DOC_SECTIONS) {
            const el = document.getElementById(s.id);
            if (el) observer.observe(el);
        }

        measure();
        window.addEventListener('scroll', onScroll, { passive: true });
        window.addEventListener('resize', onScroll);
        window.addEventListener('hashchange', onScroll);
        return () => {
            observer.disconnect();
            window.removeEventListener('scroll', onScroll);
            window.removeEventListener('resize', onScroll);
            window.removeEventListener('hashchange', onScroll);
        };
    }, [enabled]);

    return active;
}

export function Sidebar({
    signedIn,
    orgName,
    email,
}: {
    signedIn: boolean;
    orgName: string | null;
    email: string | null;
}) {
    const pathname = usePathname();
    const onDocs = pathname.startsWith('/docs');
    const activeSection = useActiveSection(onDocs);

    const isActive = (href: string) =>
        href === '/' ? pathname === '/' : pathname.startsWith(href);

    const group = (heading: string, links: NavLink[]) => (
        <div className="sidebar__group" key={heading}>
            <span className="sidebar__heading">{heading}</span>
            {links.map((l) => (
                <div key={l.href}>
                    <Link
                        href={l.href}
                        className="sidebar__link"
                        // aria-current drives both the styling and the screen-reader
                        // announcement — one source of truth.
                        aria-current={isActive(l.href) ? 'page' : undefined}
                    >
                        {l.label}
                    </Link>

                    {/* The reference's headings, in the nav rather than beside it. */}
                    {l.href === '/docs' && onDocs && (
                        <div className="sidebar__sub">
                            {DOC_SECTIONS.map((s) => (
                                <a
                                    key={s.id}
                                    href={`#${s.id}`}
                                    className="sidebar__sublink"
                                    aria-current={activeSection === s.id ? 'true' : undefined}
                                >
                                    {s.label}
                                </a>
                            ))}
                        </div>
                    )}
                </div>
            ))}
        </div>
    );

    return (
        <aside className="sidebar">
            <Link href={signedIn ? '/' : '/docs'} className="sidebar__brand">
                <span className="mark" aria-hidden="true">
                    CS
                </span>
                <span>Chips Story</span>
            </Link>

            <nav className="sidebar__nav" aria-label="Portal">
                {signedIn && group('Account', ACCOUNT)}
                {group('Build', BUILD)}
            </nav>

            <div className="sidebar__foot">
                {signedIn ? (
                    <>
                        {orgName && <div className="sidebar__org">{orgName}</div>}
                        {email && <div className="sidebar__email">{email}</div>}
                        <form action={signOut}>
                            <button type="submit" className="btn btn--ghost btn--sm btn--block">
                                Sign out
                            </button>
                        </form>
                    </>
                ) : (
                    <>
                        <Link href="/signup" className="btn btn--primary btn--sm btn--block">
                            Get an API key
                        </Link>
                        <Link href="/login" className="btn btn--ghost btn--sm btn--block">
                            Sign in
                        </Link>
                    </>
                )}
            </div>
        </aside>
    );
}
