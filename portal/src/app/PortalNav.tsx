'use client';

// src/app/PortalNav.tsx
//
// Client component for the active-route highlight (usePathname) and the
// sign-out submit. The layout that renders it stays a Server Component.

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { signOut } from './actions';

const LINKS = [
    { href: '/', label: 'Overview' },
    { href: '/keys', label: 'API keys' },
    { href: '/usage', label: 'Usage' },
    { href: '/docs', label: 'Docs' },
    { href: '/playground', label: 'Playground' },
];

export function PortalNav({ orgName, email }: { orgName: string | null; email: string | null }) {
    const pathname = usePathname();

    return (
        <nav className="nav">
            <div className="container nav__inner">
                <Link href="/" className="nav__brand">
                    <span className="mark" aria-hidden="true">
                        CS
                    </span>
                    <span>API Portal</span>
                </Link>

                <div className="nav__links">
                    {LINKS.map((l) => {
                        const active = l.href === '/' ? pathname === '/' : pathname.startsWith(l.href);
                        return (
                            <Link
                                key={l.href}
                                href={l.href}
                                className="nav-link"
                                // aria-current drives both the styling and the
                                // screen-reader announcement — one source of truth.
                                aria-current={active ? 'page' : undefined}
                            >
                                {l.label}
                            </Link>
                        );
                    })}
                </div>

                <div className="nav__meta">
                    {orgName && <span className="nav__org">{orgName}</span>}
                    {email && (
                        <form action={signOut}>
                            <button type="submit" className="btn btn--ghost btn--sm">
                                Sign out
                            </button>
                        </form>
                    )}
                </div>
            </div>
        </nav>
    );
}
