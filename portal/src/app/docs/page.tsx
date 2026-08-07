// src/app/docs/page.tsx
//
// Public API reference. Deliberately reachable without a session (see
// PUBLIC_PORTAL_PATHS in src/proxy.ts) so prospective customers can evaluate the
// API before signing up.

import Link from 'next/link';
import type { ReactNode } from 'react';
import { Card, SectionTitle } from '../ui';
import { COLORS, MONO_STACK } from '../theme';

export const metadata = {
    title: 'API reference — Chips Story',
    description: 'Count and value poker chip stacks from a photograph via a single HTTP call.',
};

function Code({ children }: { children: string }) {
    return (
        <pre
            style={{
                background: COLORS.bg,
                border: `1px solid ${COLORS.border}`,
                borderRadius: 10,
                padding: 18,
                overflowX: 'auto',
                fontFamily: MONO_STACK,
                fontSize: '0.82rem',
                lineHeight: 1.65,
                color: COLORS.greyLight,
                margin: 0,
            }}
        >
            <code>{children}</code>
        </pre>
    );
}

function Inline({ children }: { children: ReactNode }) {
    return (
        <code
            style={{
                fontFamily: MONO_STACK,
                fontSize: '0.85em',
                background: 'rgba(255,255,255,0.05)',
                padding: '2px 6px',
                borderRadius: 5,
                color: COLORS.white,
            }}
        >
            {children}
        </code>
    );
}

function P({ children }: { children: ReactNode }) {
    return (
        <p style={{ color: COLORS.greyLight, fontSize: '0.92rem', lineHeight: 1.75, fontWeight: 300 }}>
            {children}
        </p>
    );
}

const cell: React.CSSProperties = {
    padding: '10px 14px',
    fontSize: '0.85rem',
    borderBottom: `1px solid ${COLORS.border}`,
    textAlign: 'left',
    verticalAlign: 'top',
    color: COLORS.greyLight,
    lineHeight: 1.6,
};

const head: React.CSSProperties = {
    ...cell,
    color: COLORS.grey,
    fontWeight: 700,
    fontSize: '0.72rem',
    textTransform: 'uppercase',
    letterSpacing: 1,
    whiteSpace: 'nowrap',
};

const CURL = `curl https://api.chipsstory.com/api/v1/count \\
  -H "Authorization: Bearer $CHIPS_STORY_API_KEY" \\
  -F "image=@table.jpg" \\
  -F 'denominations=[
        {"value": 25,    "color_name": "green"},
        {"value": 100,   "color_name": "black"},
        {"value": 500,   "color_name": "purple"},
        {"value": 1000,  "color_name": "yellow"},
        {"value": 5000,  "color_name": "orange"}
      ]'`;

const RESPONSE = `{
  "object": "chip_count",
  "total": 41500,
  "chip_count": 63,
  "stack_count": 5,
  "image": { "width": 1600, "height": 1200 },
  "denominations": [
    { "value": 5000, "count": 4,  "subtotal": 20000, "color": null, "needs_review": false },
    { "value": 1000, "count": 12, "subtotal": 12000, "color": null, "needs_review": false },
    { "value": 500,  "count": 15, "subtotal": 7500,  "color": null, "needs_review": true  },
    { "value": 100,  "count": 18, "subtotal": 1800,  "color": null, "needs_review": false },
    { "value": 25,   "count": 8,  "subtotal": 200,   "color": null, "needs_review": false }
  ],
  "stacks": [
    {
      "id": 0,
      "value": 5000,
      "count": 4,
      "subtotal": 20000,
      "color_name": "Orange",
      "resolved_by": "ocr",
      "needs_review": false
    }
  ],
  "unmatched_chips": 6,
  "usage": { "units": 1, "quota_limit": 250, "quota_remaining": 243 }
}`;

const NODE = `const form = new FormData();
form.append("image", new Blob([bytes], { type: "image/jpeg" }), "table.jpg");
form.append("denominations", JSON.stringify([
  { value: 25, color_name: "green" },
  { value: 100, color_name: "black" },
]));

const res = await fetch("https://api.chipsstory.com/api/v1/count", {
  method: "POST",
  headers: { Authorization: \`Bearer \${process.env.CHIPS_STORY_API_KEY}\` },
  body: form,
});

if (res.status === 429) {
  const wait = Number(res.headers.get("Retry-After") ?? 60);
  // back off and retry after \`wait\` seconds
}

const result = await res.json();
console.log(result.total);`;

export default function DocsPage() {
    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 26, maxWidth: 820 }}>
            <div>
                <h1 style={{ fontSize: '1.9rem', fontWeight: 800, letterSpacing: -1, color: COLORS.white }}>
                    Chips Story API
                </h1>
                <P>
                    Photograph a table of poker chips, get back a denomination-by-denomination count
                    and a total. One endpoint, one call, no setup: you tell us which denominations are
                    in play, we do the rest.
                </P>
                <p style={{ marginTop: 12 }}>
                    <Link
                        href="/signup"
                        style={{ color: COLORS.greenLight, fontWeight: 600, textDecoration: 'none' }}
                    >
                        Create an account to get a key →
                    </Link>
                </p>
            </div>

            <Card>
                <SectionTitle>Authentication</SectionTitle>
                <P>
                    Every request needs an API key in the <Inline>Authorization</Inline> header.{' '}
                    <Inline>X-API-Key</Inline> is accepted as an alternative.
                </P>
                <Code>{`Authorization: Bearer cs_live_xxxxxxxxxxxxxxxxxxxxxxxxxxxx`}</Code>
                <P>
                    Keys are shown once, at creation, and stored only as a hash — if you lose one,
                    revoke it and issue another. There are no CORS headers on this API on purpose:
                    a key in a browser bundle is a key every visitor has. Call it from your server.
                </P>
            </Card>

            <Card>
                <SectionTitle hint="POST /api/v1/count">Count chips</SectionTitle>
                <P>
                    Send the image as <Inline>multipart/form-data</Inline>, or as base64 in a JSON
                    body via <Inline>image_base64</Inline>. Images are capped at 15 MB and downscaled
                    to 1600px on the long edge before analysis — sending anything larger just costs
                    you upload time.
                </P>

                <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 8 }}>
                    <thead>
                        <tr>
                            <th style={head}>Field</th>
                            <th style={head}>Type</th>
                            <th style={head}>Description</th>
                        </tr>
                    </thead>
                    <tbody>
                        <tr>
                            <td style={{ ...cell, fontFamily: MONO_STACK, color: COLORS.white }}>image</td>
                            <td style={cell}>file</td>
                            <td style={cell}>
                                Required. JPEG, PNG, WebP or HEIC. A flat-on view of the stacks, with
                                the printed faces of the top chips visible.
                            </td>
                        </tr>
                        <tr>
                            <td style={{ ...cell, fontFamily: MONO_STACK, color: COLORS.white }}>
                                denominations
                            </td>
                            <td style={cell}>JSON array</td>
                            <td style={cell}>
                                Required. 1–24 entries. Each has a positive integer{' '}
                                <Inline>value</Inline>, and optionally <Inline>color_name</Inline>{' '}
                                (e.g. <Inline>&quot;red&quot;</Inline>) and a hex{' '}
                                <Inline>color</Inline>. Values must be unique.
                            </td>
                        </tr>
                    </tbody>
                </table>

                <div style={{ marginTop: 20 }}>
                    <P>
                        <strong style={{ color: COLORS.white, fontWeight: 600 }}>
                            Supply colour names where you can.
                        </strong>{' '}
                        The value printed on a chip is read directly, but glare, blur and rotation all
                        happen. When a colour name is present it does two jobs: it cross-checks the
                        reading, and it recovers stacks whose faces were unreadable. Denominations
                        resolved that way come back flagged <Inline>needs_review</Inline>.
                    </P>
                </div>

                <div style={{ marginTop: 18 }}>
                    <Code>{CURL}</Code>
                </div>
            </Card>

            <Card>
                <SectionTitle>Response</SectionTitle>
                <Code>{RESPONSE}</Code>
                <div style={{ marginTop: 18 }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                        <thead>
                            <tr>
                                <th style={head}>Field</th>
                                <th style={head}>Meaning</th>
                            </tr>
                        </thead>
                        <tbody>
                            <tr>
                                <td style={{ ...cell, fontFamily: MONO_STACK, color: COLORS.white }}>total</td>
                                <td style={cell}>
                                    Sum of every chip we could both count and value. Chips whose
                                    denomination could not be resolved are excluded — see{' '}
                                    <Inline>unmatched_chips</Inline>.
                                </td>
                            </tr>
                            <tr>
                                <td style={{ ...cell, fontFamily: MONO_STACK, color: COLORS.white }}>
                                    chip_count
                                </td>
                                <td style={cell}>Individual chips detected across all stacks.</td>
                            </tr>
                            <tr>
                                <td style={{ ...cell, fontFamily: MONO_STACK, color: COLORS.white }}>
                                    stacks[].resolved_by
                                </td>
                                <td style={cell}>
                                    <Inline>ocr</Inline> — the printed value was read directly (highest
                                    confidence). <Inline>colorName</Inline> — inferred from the chip&apos;s
                                    colour, which uniquely identified one of your denominations.{' '}
                                    <Inline>colorMatch</Inline> — matched by colour distance as a last
                                    resort. <Inline>null</Inline> — unresolved. Anything other than{' '}
                                    <Inline>ocr</Inline> also sets <Inline>needs_review</Inline>.
                                </td>
                            </tr>
                            <tr>
                                <td style={{ ...cell, fontFamily: MONO_STACK, color: COLORS.white }}>
                                    needs_review
                                </td>
                                <td style={cell}>
                                    We are not confident in this denomination. Surface it for human
                                    confirmation rather than treating it as settled.
                                </td>
                            </tr>
                            <tr>
                                <td style={{ ...cell, fontFamily: MONO_STACK, color: COLORS.white }}>
                                    unmatched_chips
                                </td>
                                <td style={cell}>
                                    Chips counted but not valued — they are in{' '}
                                    <Inline>chip_count</Inline> but not in <Inline>total</Inline>.
                                </td>
                            </tr>
                        </tbody>
                    </table>
                </div>
            </Card>

            <Card>
                <SectionTitle>Rate limits and quota</SectionTitle>
                <P>
                    Two independent limits: requests per minute per key, and billable units per
                    calendar month per organization. Both are reported on every successful response.
                </P>
                <Code>{`X-RateLimit-Limit: 10
X-RateLimit-Remaining: 7
X-RateLimit-Reset: 1786000860     # unix seconds
X-Quota-Limit: 250
X-Quota-Remaining: 243`}</Code>
                <P>
                    Exceeding the per-minute limit returns <Inline>429</Inline> with a{' '}
                    <Inline>Retry-After</Inline> header. Exhausting the monthly quota returns{' '}
                    <Inline>402</Inline> until the next period. A request that fails with a{' '}
                    <Inline>5xx</Inline> is refunded — you are not charged for our failures.
                </P>
            </Card>

            <Card>
                <SectionTitle hint="Every error shares one shape, so you can branch on error.code.">
                    Errors
                </SectionTitle>
                <Code>{`{ "error": { "code": "rate_limited", "message": "Rate limit exceeded. Slow down and retry.", "retry_after": 34 } }`}</Code>
                <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 16 }}>
                    <thead>
                        <tr>
                            <th style={head}>Status</th>
                            <th style={head}>Code</th>
                            <th style={head}>Meaning</th>
                        </tr>
                    </thead>
                    <tbody>
                        {[
                            ['400', 'invalid_request', 'Malformed body, or denominations failed validation.'],
                            ['401', 'missing_api_key', 'No key was sent.'],
                            ['401', 'invalid_key', 'The key does not exist.'],
                            ['401', 'revoked_key', 'The key was revoked in the portal.'],
                            ['401', 'expired_key', 'The key passed its expiry date.'],
                            ['402', 'quota_exceeded', 'Monthly quota exhausted.'],
                            ['403', 'org_suspended', 'The account is suspended.'],
                            ['413', 'payload_too_large', 'Image exceeds 15 MB.'],
                            ['415', 'unsupported_media_type', 'Content-Type was neither multipart nor JSON.'],
                            ['429', 'rate_limited', 'Per-minute limit exceeded. Honour Retry-After.'],
                            ['502', 'upstream_error', 'Counting failed. Safe to retry; not billed.'],
                            ['500', 'internal_error', 'Unexpected failure. Not billed.'],
                        ].map(([status, code, meaning]) => (
                            <tr key={`${status}-${code}`}>
                                <td style={{ ...cell, fontFamily: MONO_STACK, color: COLORS.white }}>{status}</td>
                                <td style={{ ...cell, fontFamily: MONO_STACK }}>{code}</td>
                                <td style={cell}>{meaning}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </Card>

            <Card>
                <SectionTitle>Node example</SectionTitle>
                <Code>{NODE}</Code>
            </Card>

            <Card>
                <SectionTitle>Getting good results</SectionTitle>
                <ul
                    style={{
                        color: COLORS.greyLight,
                        fontSize: '0.92rem',
                        lineHeight: 1.85,
                        fontWeight: 300,
                        paddingLeft: 20,
                        margin: 0,
                    }}
                >
                    <li>Shoot roughly level with the table, not from directly above.</li>
                    <li>Keep the printed face of each stack&apos;s top chip visible and in focus.</li>
                    <li>Avoid direct glare on the top faces — it is the single biggest cause of a
                        stack falling back to colour matching.</li>
                    <li>Leave a little space between stacks; touching stacks are separated
                        automatically, but a gap makes it cleaner.</li>
                    <li>Pass every denomination that could be present, and no more. Extra values the
                        table doesn&apos;t contain give the reader more chances to pick wrong.</li>
                </ul>
            </Card>
        </div>
    );
}
