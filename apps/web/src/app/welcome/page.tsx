// src/app/welcome/page.tsx
//
// Welcome to Pro (Figma 239:908): where RevenueCat's Web Purchase Links send
// people after paying — their success redirect should be set to
// https://app.pokercreator.ai/welcome. The next step: drop the first hand clip
// (the Studio opens its file picker for /?upload=1). The iPhone app is still in
// App Store review, so its card says it is on the way rather than linking a
// listing that doesn't exist yet.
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
import { TrackSubscribed } from './TrackSubscribed';
import s from './welcome.module.css';

export const metadata: Metadata = { title: 'Welcome to Pro' };

function copyFor(plan: Plan | null, first: string): { overline: string; title: string; body: string } {
    if (plan?.status === 'active' && plan.trial) {
        const d = daysUntil(plan.expiresAt) ?? 0;
        const end = plan.expiresAt ? new Date(plan.expiresAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : null;
        return {
            overline: `You’re in · ${d} day${d === 1 ? '' : 's'} free`,
            title: `Welcome to Pro, ${first}`,
            body: end ? `Your free ${d === 7 ? 'week' : 'trial'} runs until ${end}. Cancel in Settings before then and you pay nothing.` : 'Your free trial has started.',
        };
    }
    if (plan?.status === 'active') {
        return { overline: 'You’re in', title: `Welcome to Pro, ${first}`, body: `${plan.name} is on. Every reel, without the watermark.` };
    }
    return { overline: 'Almost there', title: `Thanks, ${first}`, body: 'Pro is switching on — it can take a minute. If the studio still shows Free, give it a moment and refresh.' };
}

export default async function WelcomePage() {
    const viewer = await getViewer();
    if (!viewer) redirect('/login?next=/welcome');
    const plan = await getViewerPlan();
    const copy = copyFor(plan, viewer.name.trim().split(/\s+/)[0] || viewer.name);

    return (
        <div className={s.page}>
            <FlowHeader current={4} email={viewer.email} />
            {plan?.status === 'active' ? <TrackSubscribed plan={plan.period ?? 'other'} trial={plan.trial} /> : null}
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
                        <span className="tile" style={{ width: 46, height: 46, borderRadius: 12 }}><Icon name="smartphone" /></span>
                        <h2 className="h-2" style={{ marginTop: 14 }}>The iPhone app is on its way</h2>
                        <p className={s.text}>Apple is reviewing it now. Once it’s out, film at the table and post from your phone, with the same account and the same reels.</p>
                    </section>
                </div>

                <p className="body-s" style={{ marginTop: 10 }}>
                    Change or cancel your plan any time in <Link className="link" href="/settings#plan">Settings</Link>
                </p>
            </main>
        </div>
    );
}
