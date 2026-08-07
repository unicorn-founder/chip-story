import { redirect } from 'next/navigation';
import { getCurrentOrg } from '../data';
import { COLORS } from '../theme';
import { OrgForm } from './OrgForm';

export const metadata = { title: 'Set up your organization — Chips Story API' };

export default async function OnboardingPage() {
    // Already set up — nothing to do here.
    if (await getCurrentOrg()) redirect('/');

    return (
        <div style={{ maxWidth: 440, margin: '48px auto 0' }}>
            <h1
                style={{
                    fontSize: '1.6rem',
                    fontWeight: 800,
                    letterSpacing: -0.6,
                    color: COLORS.white,
                    marginBottom: 8,
                }}
            >
                Name your organization
            </h1>
            <p style={{ color: COLORS.grey, fontSize: '0.92rem', marginBottom: 28, fontWeight: 300 }}>
                API keys, usage and quota all belong to the organization rather than to you
                personally, so teammates can be added later without reissuing anything.
            </p>
            <OrgForm />
        </div>
    );
}
