'use client';

// src/app/PublicNav.tsx
//
// Header for signed-out visitors. /docs is deliberately public so prospects can
// evaluate the API before signing up, but the layout only rendered a nav when a
// user existed — so the docs page had no header, no brand and no way to reach
// sign-up at all. Content floating on a bare background reads like a page you
// weren't meant to find, which is the opposite of the intent.
//
// Client component for the same reason PortalNav is: it needs the pathname.

import Link from 'next/link';
import { usePathname } from 'next/navigation';

const LINKS = [
    { href: '/docs', label: 'Docs' },
    { href: '/playground', label: 'Playground' },
];

export function PublicNav() {
    const pathname = usePathname();

    // The auth pages are self-contained centred cards with their own mark;
    // a second header above them is noise.
    if (pathname === '/login' || pathname === '/signup') return null;

    return (
        <nav className="nav">
            <div className="container nav__inner">
                {/* Brand goes to /docs, not / — for a signed-out visitor the
                    dashboard root just bounces to the login screen. */}
                <Link href="/docs" className="nav__brand">
                    <span className="mark" aria-hidden="true">
                        CS
                    </span>
                    <span>Chips Story API</span>
                </Link>

                {/* Same menu shape as the signed-in nav, so the two do not feel
                    like different products. */}
                <div className="nav__links">
                    {LINKS.map((l) => (
                        <Link
                            key={l.href}
                            href={l.href}
                            className="nav-link"
                            aria-current={pathname.startsWith(l.href) ? 'page' : undefined}
                        >
                            {l.label}
                        </Link>
                    ))}
                </div>

                <div className="nav__meta">
                    <Link href="/login" className="btn btn--ghost btn--sm">
                        Sign in
                    </Link>
                    <Link href="/signup" className="btn btn--primary btn--sm">
                        Get an API key
                    </Link>
                </div>
            </div>
        </nav>
    );
}
