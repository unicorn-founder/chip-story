// src/app/playground/page.tsx
//
// The interactive demo, on its own page. It used to sit at the top of the API
// reference, where it pushed the actual documentation below the fold and had
// nowhere to put an upload form.
//
// Public (see PUBLIC_PATHS in src/proxy.ts) so a prospect can try the thing
// before creating an account — which is the entire point of it.

import Link from 'next/link';
import { Card, PageHead } from '../ui';
import { Playground } from './Playground';
import { SAMPLES } from './samples';

export const metadata = {
    title: 'Playground',
    description: 'Count poker chips from a photograph — run the live API on our samples or your own picture.',
};

const API = process.env.NEXT_PUBLIC_API_BASE_URL ?? 'https://api.chipsstory.com';

export default function PlaygroundPage() {
    return (
        <div className="stack">
            <PageHead
                title="Playground"
                sub="Run the real API on a photo and see what comes back. Our samples are hand-counted, so you can check the answer against ground truth — or upload your own and see how it does."
                actions={
                    <Link href="/docs" className="btn btn--ghost">
                        API reference
                    </Link>
                }
            />

            {/* Renders only once photos are configured — an empty demo on a
                public page is worse than no demo. See samples.ts. */}
            {SAMPLES.length > 0 && <Playground samples={SAMPLES} apiBase={API} />}

            <Card title="Getting a good result from your own photo">
                <ul className="list">
                    <li>
                        <strong>One row of stacks, side by side.</strong> Anything else is rejected
                        with <code className="code">422 invalid_framing</code> rather than counted —
                        the model is calibrated for that arrangement and returns a confident wrong
                        number on others.
                    </li>
                    <li>
                        <strong>Centre the row and fill the frame.</strong> Every photo the model was
                        trained on is composed that way. Shot from across a table, individual chips
                        get too thin to separate and the count comes back low.
                    </li>
                    <li>
                        Shoot roughly level with the table, keep the top chip&apos;s printed face
                        visible and in focus, and avoid direct glare on it — glare is the biggest
                        cause of a stack falling back to colour matching.
                    </li>
                    <li>
                        List every denomination that could be on the table, and no more. Extra values
                        give the reader more chances to pick wrong.
                    </li>
                </ul>
                <p className="prose" style={{ marginTop: 14 }}>
                    Your photo is sent exactly as you chose it — we do not crop, pad or resize it
                    first, because re-framing changes how large the chips appear to the model and
                    moves the count. It is not stored.
                </p>
            </Card>
        </div>
    );
}
