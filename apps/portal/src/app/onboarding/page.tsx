import { redirect } from 'next/navigation';
import { getCurrentOrg } from '../data';
import { OrgForm } from './OrgForm';

export const metadata = { title: 'Set up your organization' };

export default async function OnboardingPage() {
    // Already set up — nothing to do here.
    if (await getCurrentOrg()) redirect('/');

    return (
        <div className="auth">
            <div className="auth__head">
                <span className="mark mark--lg" aria-hidden="true">
                    CS
                </span>
                <h1 className="auth__title">Name your organization</h1>
                <p className="auth__sub">
                    Keys, usage and quota belong to the organization rather than to you personally, so
                    teammates can be added later without reissuing anything.
                </p>
            </div>
            <OrgForm />
        </div>
    );
}
