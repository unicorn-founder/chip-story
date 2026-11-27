// src/app/(studio)/settings/page.tsx
//
// Settings (Figma "Web · Settings"): plan and billing, connected accounts (with
// the directPosting flag only), the account and its sign-in methods,
// notifications, reel defaults and the danger zone, with a section list on the
// left. The sidebar's plan card and the bell link to #plan and #notifications.
// Reads on the server; each section saves on its own.
// A guest (app/try: the Free plan without an account) gets an Account section
// that says the account comes with Pro (GuestAccountSection).

import type { Metadata } from 'next';
import { getViewer, getViewerPlan } from '@/lib/session';
import { isEnabled } from '@/lib/flags';
import { getProfile, listKits } from '@/lib/data/profile';
import type { IconName } from '@/components/ui/Icon';
import { END_CARD_NAME } from '@/components/brand/brand';
import { SectionNav } from '@/components/settings/SectionNav';
import { PlanSection } from '@/components/settings/PlanSection';
import { ConnectedAccounts } from '@/components/settings/ConnectedAccounts';
import { AccountSection } from '@/components/settings/AccountSection';
import { GuestAccountSection } from '@/components/settings/GuestAccountSection';
import { NotificationsSection } from '@/components/settings/NotificationsSection';
import { ReelsSection } from '@/components/settings/ReelsSection';
import { DangerZone } from '@/components/settings/DangerZone';
import s from '@/components/settings/Settings.module.css';

export const metadata: Metadata = { title: 'Settings' };

export default async function SettingsPage() {
    const [viewer, plan, profile, kits] = await Promise.all([getViewer(), getViewerPlan(), getProfile(), listKits()]);
    const direct = isEnabled('directPosting');
    const kit = profile.kitId ? kits.find((k) => k.id === profile.kitId) : null;
    const look = `${kit ? `${kit.name} style` : 'Built-in style'} · ${END_CARD_NAME[profile.endCard]} end card${profile.endCardOn ? '' : ' (off)'} · handle badge ${profile.badgeOn ? 'on' : 'off'}`;

    const sections: { id: string; label: string; icon: IconName }[] = [
        { id: 'plan', label: 'Plan & billing', icon: 'sparkles' },
        ...(direct ? [{ id: 'accounts', label: 'Connected accounts', icon: 'link' as const }] : []),
        { id: 'account', label: 'Account', icon: 'user' },
        { id: 'notifications', label: 'Notifications', icon: 'bell' },
        { id: 'reels', label: 'Reels', icon: 'film' },
        { id: 'danger', label: 'Danger zone', icon: 'alert' },
    ];

    return (
        <>
            <header className="page-head">
                <div className="titles">
                    <span className="overline">Settings</span>
                    <h1 className="h-1">Settings</h1>
                </div>
            </header>
            <div className={s.body}>
                <SectionNav sections={sections} />
                <div className={s.content}>
                    <PlanSection plan={plan!} />
                    {direct ? <ConnectedAccounts /> : null}
                    {viewer!.guest ? (
                        <GuestAccountSection />
                    ) : (
                        <AccountSection name={viewer!.name} email={viewer!.email} providers={viewer!.providers} provider={viewer!.provider} />
                    )}
                    <NotificationsSection notify={profile.notify} posting={direct} />
                    <ReelsSection currency={profile.currency} look={look} />
                    <DangerZone store={plan!.store} />
                </div>
            </div>
        </>
    );
}
