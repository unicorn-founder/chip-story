'use client';

// src/app/PortalNav.tsx
//
// Client component purely for the active-route highlight (usePathname) and the
// sign-out submit. The layout that renders it stays a Server Component.

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { signOut } from './actions';
import { COLORS } from './theme';

const LINKS = [
    { href: '/', label: 'Overview' },
    { href: '/keys', label: 'API keys' },
    { href: '/usage', label: 'Usage' },
    { href: '/docs', label: 'Docs' },
];

export function PortalNav({ orgName, email }: { orgName: string | null; email: string | null }) {
    const pathname = usePathname();

    return (
        <nav
            style={{
                borderBottom: `1px solid ${COLORS.border}`,
                background: 'rgba(11,14,15,0.92)',
                backdropFilter: 'blur(20px)',
                position: 'sticky',
                top: 0,
                zIndex: 50,
            }}
        >
            <div
                style={{
                    maxWidth: 1080,
                    margin: '0 auto',
                    padding: '14px 24px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 24,
                    flexWrap: 'wrap',
                }}
            >
                <Link
                    href="/"
                    style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 10,
                        textDecoration: 'none',
                    }}
                >
                    <div
                        style={{
                            width: 30,
                            height: 30,
                            borderRadius: '50%',
                            background: `linear-gradient(135deg, ${COLORS.green}, ${COLORS.greenLight})`,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            fontSize: 11,
                            fontWeight: 800,
                            color: '#fff',
                        }}
                    >
                        CS
                    </div>
                    <span style={{ fontWeight: 700, color: COLORS.white, fontSize: '0.98rem' }}>
                        API Portal
                    </span>
                </Link>

                <div style={{ display: 'flex', gap: 4, flex: 1, flexWrap: 'wrap' }}>
                    {LINKS.map((l) => {
                        const active = l.href === '/' ? pathname === l.href : pathname.startsWith(l.href);
                        return (
                            <Link
                                key={l.href}
                                href={l.href}
                                style={{
                                    padding: '7px 14px',
                                    borderRadius: 8,
                                    fontSize: '0.88rem',
                                    fontWeight: 500,
                                    textDecoration: 'none',
                                    color: active ? COLORS.white : COLORS.grey,
                                    background: active ? 'rgba(255,255,255,0.06)' : 'transparent',
                                }}
                            >
                                {l.label}
                            </Link>
                        );
                    })}
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                    {orgName && (
                        <span style={{ fontSize: '0.82rem', color: COLORS.greyLight }}>{orgName}</span>
                    )}
                    {email && (
                        <form action={signOut}>
                            <button
                                type="submit"
                                style={{
                                    padding: '7px 14px',
                                    borderRadius: 8,
                                    border: `1px solid ${COLORS.border}`,
                                    background: 'transparent',
                                    color: COLORS.grey,
                                    fontSize: '0.82rem',
                                    fontWeight: 500,
                                    cursor: 'pointer',
                                    fontFamily: 'inherit',
                                }}
                            >
                                Sign out
                            </button>
                        </form>
                    )}
                </div>
            </div>
        </nav>
    );
}
