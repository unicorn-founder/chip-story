import { redirect } from 'next/navigation';
import { getApiKeys, getCurrentOrg } from '../data';
import { COLORS } from '../theme';
import { KeyManager } from './KeyManager';

export const metadata = { title: 'API keys — Chips Story API' };

export default async function KeysPage() {
    const org = await getCurrentOrg();
    if (!org) redirect('/onboarding');

    const keys = await getApiKeys(org.id);

    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
            <div>
                <h1 style={{ fontSize: '1.6rem', fontWeight: 800, letterSpacing: -0.6, color: COLORS.white }}>
                    API keys
                </h1>
                <p style={{ color: COLORS.grey, fontSize: '0.9rem', marginTop: 6, fontWeight: 300 }}>
                    Send a key as <code>Authorization: Bearer &lt;key&gt;</code>. Keep it server-side —
                    anything in a browser bundle is public.
                </p>
            </div>

            <KeyManager orgId={org.id} keys={keys} />
        </div>
    );
}
