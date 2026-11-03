import { redirect } from 'next/navigation';
import { getApiKeys, getCurrentOrg } from '../data';
import { PageHead } from '../ui';
import { KeyManager } from './KeyManager';

export const metadata = { title: 'API keys' };

export default async function KeysPage() {
    const org = await getCurrentOrg();
    if (!org) redirect('/onboarding');

    const keys = await getApiKeys(org.id);

    return (
        <div className="stack">
            <PageHead
                title="API keys"
                sub={
                    <>
                        Send a key as <code className="code">Authorization: Bearer &lt;key&gt;</code>. Keep it
                        server-side — anything in a browser bundle is public.
                    </>
                }
            />
            <KeyManager orgId={org.id} keys={keys} />
        </div>
    );
}
