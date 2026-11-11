'use client';

// src/components/shell/MobileNav.tsx
//
// The Studio's tab bar on phones and small tablets (below 900px, globals.css
// "Phones and small tablets"): Home, Reels, New reel in the middle, Tournaments
// and Brand kit. Everything else the sidebar holds (Templates, the plan,
// support, Settings, the account) is in the sidebar itself, which slides in
// from the top bar's menu button. Hidden on desktop by CSS.

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Icon, type IconName } from '@/components/ui/Icon';
import { fire, SHELL_EVENTS } from './events';

const TABS: { href: string; label: string; icon: IconName }[] = [
    { href: '/', label: 'Home', icon: 'home' },
    { href: '/reels', label: 'Reels', icon: 'film' },
    { href: '/tournaments', label: 'Tournaments', icon: 'trophy' },
    { href: '/brand', label: 'Brand kit', icon: 'palette' },
];

export function MobileNav() {
    const pathname = usePathname();
    const current = (href: string) => (href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(`${href}/`));
    const tab = (t: (typeof TABS)[number]) => (
        <Link key={t.href} href={t.href} className="tab" aria-current={current(t.href) ? 'page' : undefined}>
            <Icon name={t.icon} />{t.label}
        </Link>
    );
    return (
        <nav className="tabbar" aria-label="Studio sections">
            {TABS.slice(0, 2).map(tab)}
            <button type="button" className="tab" onClick={() => fire(SHELL_EVENTS.upload)} aria-label="New reel">
                <span className="tab-new"><Icon name="plus" /></span>
            </button>
            {TABS.slice(2).map(tab)}
        </nav>
    );
}
