// src/app/welcome/page.tsx
//
// Welcome to Pro (Figma 239:908): where RevenueCat's Web Purchase Links send
// people after paying — their success redirect should be set to
// https://app.pokercreator.ai/welcome. Two next steps: drop the first hand clip
// (the Studio opens its file picker for /?upload=1) and get the iPhone app.
//
// Pro can take a moment to show up after the purchase (lib/subscription.ts
// caches RevenueCat's answer for a minute), so this page doesn't gate on the
// plan; it says so instead.

import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getViewer, getViewerPlan } from '@/lib/session';
import { daysUntil, type Plan } from '@/lib/subscription';
import { Icon } from '@/components/ui/Icon';
import { FlowHeader } from '@/components/auth/FlowHeader';
import { AppleGlyph } from '@/components/auth/ProviderIcons';
import { QrCode } from '@/components/auth/QrCode';
import s from './welcome.module.css';

export const metadata: Metadata = { title: 'Welcome to Pro' };

/** No App Store listing link exists in the repo yet; set NEXT_PUBLIC_APP_STORE_URL once it does. */
const APP_STORE_URL = process.env.NEXT_PUBLIC_APP_STORE_URL?.trim() || 'https://apps.apple.com';

function copyFor(plan: Plan | null, first: string): { overline: string; title: string; body: string } {
    if (plan?.status === 'active' && plan.trial) {
        const d = daysUntil(plan.expiresAt) ?? 0;
        const end = plan.expiresAt ? new Date(plan.expiresAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : null;
        return {
            overline: `You’re in · ${d} day${d === 1 ? '' : 's'} free`,
            title: `Welcome to Pro, ${first}`,
            body: end ? `Your free ${d === 7 ? 'week' : 'trial'} runs until ${end}. We’ll email you two days before it ends.` : 'Your free trial has started.',
        };
    }
    if (plan?.status === 'active') {
        return { overline: 'You’re in', title: `Welcome to Pro, ${first}`, body: `${plan.name} is on — here and in the iPhone app.` };
    }
    return { overline: 'Almost there', title: `Thanks, ${first}`, body: 'Pro is switching on — it can take a minute. If the studio asks you to subscribe, give it a moment and try again.' };
}

export default async function WelcomePage() {
    const viewer = await getViewer();
    if (!viewer) redirect('/login?next=/welcome');
    const plan = await getViewerPlan();
    const copy = copyFor(plan, viewer.name.trim().split(/\s+/)[0] || viewer.name);

    return (
        <div className={s.page}>
            <FlowHeader current={4} email={viewer.email} />
            <main className={s.main}>
                <span className={s.burst}><Icon name="sparkles" /></span>
                <span className="overline" style={{ marginTop: 6 }}>{copy.overline}</span>
                <h1 className={s.title}>{copy.title}</h1>
                <p className="body-l">{copy.body}</p>

                <div className={s.cards}>
                    <section className={`card ${s.card} ${s.primary}`}>
                        <span className="tile accent" style={{ width: 46, height: 46, borderRadius: 12 }}><Icon name="upload" /></span>
                        <h2 className="h-2" style={{ marginTop: 14 }}>Drop your first hand clip</h2>
                        <p className={s.text}>We read the cards and the equity, you check them, and the reel is cut for TikTok, Reels and Shorts.</p>
                        <div className="grow" />
                        <Link className="btn btn-primary" href="/?upload=1" style={{ alignSelf: 'flex-start' }}>
                            <Icon name="arrow-right" /> Open the studio
                        </Link>
                    </section>

                    <section className={`card ${s.card}`}>
                        <div className="row gap-16" style={{ alignItems: 'flex-start' }}>
                            <div className="grow stack gap-12">
                                <h2 className="h-2">Get the iPhone app</h2>
                                <p className={s.text}>Film at the table and post from your phone. Same account, same reels.</p>
                            </div>
                            <span className={s.qr}><QrCode text={APP_STORE_URL} size={92} label="QR code for the PokerCreator.ai iPhone app" /></span>
                        </div>
                        <div className="grow" />
                        <div className="row gap-10">
                            <a className="btn btn-secondary" href={APP_STORE_URL} target="_blank" rel="noreferrer"><AppleGlyph /> App Store</a>
                            <span className="body-s">or scan the code</span>
                        </div>
                    </section>
                </div>

                <p className="body-s" style={{ marginTop: 10 }}>
                    Change or cancel your plan any time in <Link className="link" href="/settings#plan">Settings</Link>
                </p>
            </main>
        </div>
    );
}
