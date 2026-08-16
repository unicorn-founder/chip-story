'use client';

// src/app/Sidebar.tsx
//
// Persistent navigation for the signed-in portal, replacing the top nav bar.
// A console gets a sidebar for the same reason a top bar stops working: the
// list of sections only grows, and horizontal space is where the content wants
// to be, not the navigation.
//
// Client component for the active-route highlight (usePathname) and the
// sign-out submit. The layout that renders it stays a Server Component.

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { signOut } from './actions';

const SECTIONS: { heading: string; links: { href: string; label: string }[] }[] = [
    {
        heading: 'Account',
        links: [
            { href: '/', label: 'Overview' },
            { href: '/keys', label: 'API keys' },
            { href: '/usage', label: 'Usage' },
        ],
    },
    {
        heading: 'Build',
        links: [
            { href: '/playground', label: 'Playground' },
            { href: '/docs', label: 'Documentation' },
        ],
    },
];

export function Sidebar({ orgName, email }: { orgName: string | null; email: string | null }) {
    const pathname = usePathname();

    return (
        <aside className="sidebar">
            <Link href="/" className="sidebar__brand">
                <span className="mark" aria-hidden="true">
                    CS
                </span>
                <span>Chips Story</span>
            </Link>

            <nav className="sidebar__nav" aria-label="Portal">
                {SECTIONS.map((section) => (
                    <div key={section.heading} className="sidebar__group">
                        <span className="sidebar__heading">{section.heading}</span>
                        {section.links.map((l) => {
                            // "/" would otherwise match every route.
                            const active =
                                l.href === '/' ? pathname === '/' : pathname.startsWith(l.href);
                            return (
                                <Link
                                    key={l.href}
                                    href={l.href}
                                    className="sidebar__link"
                                    // aria-current drives both the styling and the
                                    // screen-reader announcement — one source of truth.
                                    aria-current={active ? 'page' : undefined}
                                >
                                    {l.label}
                                </Link>
                            );
                        })}
                    </div>
                ))}
            </nav>

            <div className="sidebar__foot">
                {orgName && <div className="sidebar__org">{orgName}</div>}
                {email && <div className="sidebar__email">{email}</div>}
                {email && (
                    <form action={signOut}>
                        <button type="submit" className="btn btn--ghost btn--sm btn--block">
                            Sign out
                        </button>
                    </form>
                )}
            </div>
        </aside>
    );
}
