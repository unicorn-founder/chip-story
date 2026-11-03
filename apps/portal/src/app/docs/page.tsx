// src/app/docs/page.tsx
//
// Public API reference. Reachable without a session (see PUBLIC_PATHS in
// src/proxy.ts) so prospective customers can evaluate the API before signing up.

import Link from 'next/link';
import type { ReactNode } from 'react';
import { Card, PageHead } from '../ui';

export const metadata = {
    title: 'API reference',
    description: 'Count and value poker chip stacks from a photograph via a single HTTP call.',
};

// Single source of truth for the hostname in every example on this page.
const API = process.env.NEXT_PUBLIC_API_BASE_URL ?? 'https://api.chipsstory.com';
// Used for the hosted sample photo in the smoke-test curl, so the example is
// runnable without the reader having to find a picture of poker chips first.
const PORTAL = process.env.NEXT_PUBLIC_PORTAL_URL ?? 'https://portal.chipsstory.com';

function Pre({ children }: { children: string }) {
    return (
        <pre className="pre">
            <code>{children}</code>
        </pre>
    );
}

function C({ children }: { children: ReactNode }) {
    return <code className="code">{children}</code>;
}

const CURL = `curl ${API}/api/v1/count \\
  -H "Authorization: Bearer $CHIPS_STORY_API_KEY" \\
  -F "image=@table.jpg" \\
  -F 'denominations=[
        {"value": 25,   "color_name": "green"},
        {"value": 100,  "color_name": "black"},
        {"value": 500,  "color_name": "purple"},
        {"value": 1000, "color_name": "yellow"},
        {"value": 5000, "color_name": "orange"}
      ]'`;

// One reference photo, attached as its own multipart part rather than base64
// inline — cheaper to send and easier to reuse the same file across requests
// for a fixed chip set.
const REFERENCE_CURL = `curl ${API}/api/v1/count \\
  -H "Authorization: Bearer $CHIPS_STORY_API_KEY" \\
  -F "image=@table.jpg" \\
  -F "reference_image_0=@chip-25.jpg" \\
  -F 'denominations=[
        {"value": 25,  "color_name": "green"},
        {"value": 100, "color_name": "black"}
      ]'`;

// Denominations must match the photo this pipes in — pass values the table does
// not contain and you give the reader more chances to pick wrong, which is the
// advice further down this same page. Keep the two in step if the sample changes.
const SMOKE_TEST = `curl -s ${PORTAL}/samples/pokerstars-four.jpg \\
| curl -s ${API}/api/v1/count \\
    -H "Authorization: Bearer $CHIPS_STORY_API_KEY" \\
    -F "image=@-;filename=chips.jpg;type=image/jpeg" \\
    -F 'denominations=[
          {"value": 100,   "color_name": "purple"},
          {"value": 500,   "color_name": "red"},
          {"value": 1000,  "color_name": "orange"},
          {"value": 5000,  "color_name": "blue"}
        ]'`;

// The ordinary outcome: every stack read from its printed face, nothing
// flagged, nothing unvalued. Keep the arithmetic exact — subtotals sum to
// `total`, stack counts sum to `chip_count` — because a reader checking the
// example against their own response is exactly the person you cannot afford
// to confuse.
const RESPONSE = `{
  "object": "chip_count",
  "total": 1203000,
  "chip_count": 73,
  "stack_count": 5,
  "image": { "width": 1600, "height": 1200 },
  "denominations": [
    { "value": 100000, "count": 8,  "subtotal": 800000, "needs_review": false },
    { "value": 25000,  "count": 12, "subtotal": 300000, "needs_review": false },
    { "value": 5000,   "count": 15, "subtotal": 75000,  "needs_review": false },
    { "value": 1000,   "count": 18, "subtotal": 18000,  "needs_review": false },
    { "value": 500,    "count": 20, "subtotal": 10000,  "needs_review": false }
  ],
  "stacks": [
    { "id": 0, "value": 500,    "count": 20, "subtotal": 10000,
      "color_name": "Purple", "resolved_by": "ocr", "needs_review": false },
    { "id": 1, "value": 1000,   "count": 18, "subtotal": 18000,
      "color_name": "Yellow", "resolved_by": "ocr", "needs_review": false },
    { "id": 2, "value": 5000,   "count": 15, "subtotal": 75000,
      "color_name": "Red",    "resolved_by": "ocr", "needs_review": false },
    { "id": 3, "value": 25000,  "count": 12, "subtotal": 300000,
      "color_name": "Green",  "resolved_by": "ocr", "needs_review": false },
    { "id": 4, "value": 100000, "count": 8,  "subtotal": 800000,
      "color_name": "Blue",   "resolved_by": "ocr", "needs_review": false }
  ],
  "unmatched_chips": 0,
  "usage": { "units": 1, "quota_limit": 250, "quota_remaining": 243 }
}`;

// The other outcome worth showing, because the fields that describe it are
// meaningless without one: a stack recovered from colour rather than from its
// printed face, and a stack that could not be valued at all. Its 11 chips are
// in `chip_count` and out of `total` — which is the single most surprising
// thing about this response shape, so it gets its own example rather than a
// sentence.
const RESPONSE_FLAGGED = `{
  "object": "chip_count",
  "total": 11900,
  "chip_count": 54,
  "stack_count": 3,
  "image": { "width": 1600, "height": 1200 },
  "denominations": [
    { "value": 500, "count": 19, "subtotal": 9500, "needs_review": true  },
    { "value": 100, "count": 24, "subtotal": 2400, "needs_review": false }
  ],
  "stacks": [
    { "id": 0, "value": 100,  "count": 24, "subtotal": 2400,
      "color_name": "Black", "resolved_by": "ocr",       "needs_review": false },
    { "id": 1, "value": 500,  "count": 19, "subtotal": 9500,
      "color_name": "Red",   "resolved_by": "colorName", "needs_review": true  },
    { "id": 2, "value": null, "count": 11, "subtotal": 0,
      "color_name": "Blue",  "resolved_by": null,        "needs_review": true  }
  ],
  "unmatched_chips": 11,
  "usage": { "units": 1, "quota_limit": 250, "quota_remaining": 242 }
}`;

const NODE = `const form = new FormData();
form.append("image", new Blob([bytes], { type: "image/jpeg" }), "table.jpg");
form.append("denominations", JSON.stringify([
  { value: 100,   color_name: "black" },
  { value: 500,   color_name: "purple" },
  { value: 1000,  color_name: "yellow" },
  { value: 5000,  color_name: "red" },
  { value: 25000, color_name: "green" },
]));

const res = await fetch("${API}/api/v1/count", {
  method: "POST",
  headers: { Authorization: \`Bearer \${process.env.CHIPS_STORY_API_KEY}\` },
  body: form,
});

if (res.status === 429) {
  const wait = Number(res.headers.get("Retry-After") ?? 60);
  // back off and retry after \`wait\` seconds
}

const { total, stacks, unmatched_chips } = await res.json();

// Anything we could not read off the printed face is flagged rather than
// guessed — route those to a human instead of treating the total as settled.
const uncertain = stacks.filter((s) => s.needs_review);
if (uncertain.length || unmatched_chips > 0) {
  // e.g. show the operator the stacks in question before booking the total
}`;

const ERRORS: [string, string, string][] = [
    ['400', 'invalid_request', 'Malformed body, or denominations failed validation.'],
    ['401', 'missing_api_key', 'No key was sent.'],
    ['401', 'invalid_key', 'The key does not exist.'],
    ['401', 'revoked_key', 'The key was revoked in the portal.'],
    ['401', 'expired_key', 'The key passed its expiry date.'],
    ['402', 'quota_exceeded', 'Monthly quota exhausted.'],
    ['403', 'org_suspended', 'The account is suspended.'],
    ['413', 'payload_too_large', 'Image exceeds 15 MB.'],
    ['415', 'unsupported_media_type', 'Content-Type was neither multipart nor JSON.'],
    ['422', 'invalid_framing', 'The photo is not a single row of side-by-side stacks. Message says which rule failed.'],
    ['429', 'rate_limited', 'Per-minute limit exceeded. Honour Retry-After.'],
    ['502', 'upstream_error', 'Counting failed. Safe to retry; not billed.'],
    ['500', 'internal_error', 'Unexpected failure. Not billed.'],
];

export default function DocsPage() {
    return (
        <>
            <div className="stack stack--prose">
                <PageHead
                    title="Chips Story API"
                    sub="Photograph a table of poker chips, get back a denomination-by-denomination count and a total. One endpoint, one call, no setup: you tell us which denominations are in play, we do the rest."
                    actions={
                        <>
                            <Link href="/playground" className="btn btn--ghost">
                                Try it
                            </Link>
                            <Link href="/signup" className="btn btn--primary">
                                Get an API key
                            </Link>
                        </>
                    }
                />

                <Card title="Authentication" hint="Every request needs a key.">
                    <div id="auth" />
                    <Pre>{`Authorization: Bearer cs_live_xxxxxxxxxxxxxxxxxxxxxxxxxxxx`}</Pre>
                    <p className="prose" style={{ marginTop: 14 }}>
                        <C>X-API-Key</C> is accepted as an alternative. Keys are shown once, at creation,
                        and stored only as a hash — if you lose one, revoke it and issue another.
                    </p>
                    <p className="prose">
                        There are <strong>no CORS headers</strong> on this API, deliberately: a key in a
                        browser bundle is a key every visitor has. Call it from your server.
                    </p>
                </Card>



                <Card
                    title="Test your key"
                    hint="Runnable as-is — it pipes one of our sample photos straight in, so you don't need a picture of poker chips to hand."
                >
                    <div id="test-key" />
                    <p className="prose">
                        Set <C>CHIPS_STORY_API_KEY</C> to the key you copied when you created it,
                        then run:
                    </p>
                    <div style={{ marginTop: 14 }}>
                        <Pre>{SMOKE_TEST}</Pre>
                    </div>
                    <p className="prose" style={{ marginTop: 14 }}>
                        A working key returns a <C>chip_count</C> of 55 across 4 stacks. The count
                        is stable; the <em>values</em> can move a little between runs, because the
                        denomination read is a model output, not a lookup.
                    </p>
                    <p className="prose">
                        <C>401 invalid_key</C> means the key is wrong or was revoked;{' '}
                        <C>402 quota_exceeded</C> means the key is valid but the month&apos;s
                        allowance is gone. Both confirm authentication is wired up correctly.
                    </p>
                    <p className="prose">
                        Note this spends one request against your quota — counting is the only
                        thing the API does, so there is no free way to check a key.
                    </p>
                </Card>

                <Card
                    title="Framing rules"
                    hint="Not style advice — the API rejects photos that break these."
                >
                    <div id="framing" />
                    <p className="prose">
                        The counting model is calibrated for <strong>one horizontal row of
                        side-by-side stacks, photographed side-on at a consistent
                        distance</strong>. That is the arrangement it was trained on, and on
                        anything else it does not fail loudly — it returns a confident,
                        wrong number. So we check the arrangement first and reject the photo
                        rather than hand you a total you cannot trust.
                    </p>

                    <p className="prose">
                        A rejected request returns <C>422</C> with{' '}
                        <C>invalid_framing</C> and a message naming the specific rule that
                        failed, which is safe to show to your end user verbatim.
                    </p>

                    <p className="prose">
                        <strong>Centre the row in the frame.</strong> The training photos all place
                        the stacks in the middle, so a row shoved to one edge is outside what the
                        model has seen. Note this is <em>not</em> enforced by the check above — a
                        badly centred photo returns <C>200</C> and a number, so a <C>200</C> is not
                        confirmation that your camera is aimed well. Worth getting right once when
                        you set a fixed camera up, rather than discovering it in your totals. See{' '}
                        <a href="#quality" className="link">Getting good results</a>.
                    </p>

                    <div className="table-wrap" style={{ marginTop: 16 }}>
                        <table className="table" style={{ minWidth: 520 }}>
                            <thead>
                                <tr>
                                    <th>Rule</th>
                                    <th>Why</th>
                                </tr>
                            </thead>
                            <tbody>
                                <tr>
                                    <td className="td-strong" style={{ whiteSpace: 'normal' }}>
                                        One row, side by side
                                    </td>
                                    <td style={{ whiteSpace: 'normal' }}>
                                        Stack bases must sit on a common line. Stacks arranged in
                                        depth, or in a second row behind the first, are rejected —
                                        the far row is both occluded and at a different scale.
                                    </td>
                                </tr>
                                <tr>
                                    <td className="td-strong" style={{ whiteSpace: 'normal' }}>
                                        Not bunched together
                                    </td>
                                    <td style={{ whiteSpace: 'normal' }}>
                                        Neighbouring stacks may touch but must not substantially
                                        overlap. Each stack is cropped and counted in isolation, and
                                        a stack hidden behind another cannot be.
                                    </td>
                                </tr>
                                <tr>
                                    <td className="td-strong" style={{ whiteSpace: 'normal' }}>
                                        Even distance
                                    </td>
                                    <td style={{ whiteSpace: 'normal' }}>
                                        All stacks roughly the same distance from the camera. Wildly
                                        differing apparent widths mean a receding shot, where the
                                        far stacks are too small to segment reliably.
                                    </td>
                                </tr>
                                <tr>
                                    <td className="td-strong" style={{ whiteSpace: 'normal' }}>
                                        Subject fills the frame
                                    </td>
                                    <td style={{ whiteSpace: 'normal' }}>
                                        Stacks smaller than ~0.4% of the image area are ignored, so
                                        chips on a neighbouring table are not counted as yours.
                                    </td>
                                </tr>
                            </tbody>
                        </table>
                    </div>

                    <p className="prose" style={{ marginTop: 16 }}>
                        A single stack is always accepted — the rules above only apply once
                        there are two or more.
                    </p>

                    <p className="prose">
                        You can opt out with <C>strict_framing=false</C>, which skips the check
                        and counts whatever it finds. Only do this if you are showing the
                        result to a human who will sanity-check it; the totals are not
                        reliable on arrangements the model was not built for.
                    </p>
                </Card>

                <Card title="Count chips" hint="POST /api/v1/count">
                    <div id="count" />
                    <p className="prose">
                        Send the image as <C>multipart/form-data</C>, or as base64 in a JSON body via{' '}
                        <C>image_base64</C>. Images are capped at 15 MB and downscaled to 1600px on the
                        long edge before analysis — sending anything larger only costs you upload time.
                    </p>

                    <div className="table-wrap" style={{ marginTop: 16 }}>
                        <table className="table" style={{ minWidth: 520 }}>
                            <thead>
                                <tr>
                                    <th>Field</th>
                                    <th>Type</th>
                                    <th>Description</th>
                                </tr>
                            </thead>
                            <tbody>
                                <tr>
                                    <td className="mono td-strong">image</td>
                                    <td>file</td>
                                    <td style={{ whiteSpace: 'normal' }}>
                                        Required. JPEG, PNG, WebP or HEIC. A flat-on view of the stacks
                                        with the printed faces of the top chips visible.
                                    </td>
                                </tr>
                                <tr>
                                    <td className="mono td-strong">denominations</td>
                                    <td>JSON array</td>
                                    <td style={{ whiteSpace: 'normal' }}>
                                        Required. 1–24 entries, each with a positive integer{' '}
                                        <C>value</C> and optionally <C>color_name</C>, a hex{' '}
                                        <C>color</C>, and a reference photo (see below). Values must be
                                        unique.
                                    </td>
                                </tr>
                                <tr>
                                    <td className="mono td-strong">denominations[i].image_base64</td>
                                    <td>string</td>
                                    <td style={{ whiteSpace: 'normal' }}>
                                        Optional. A reference photo of that denomination&rsquo;s own chip —
                                        a whole-table shot or a crop is fine. In a{' '}
                                        <C>multipart/form-data</C> request you can send the same photo
                                        as a file part named <C>reference_image_&lt;i&gt;</C> instead
                                        (0-based, matching the denomination&rsquo;s position in the array);
                                        the file part is preferred if both are sent. Same size cap as{' '}
                                        <C>image</C>.
                                    </td>
                                </tr>
                            </tbody>
                        </table>
                    </div>

                    <p className="prose" style={{ marginTop: 16 }}>
                        <strong>Supply colour names where you can.</strong> The value printed on a chip is
                        read directly, but glare, blur and rotation all happen. A colour name does two
                        jobs: it cross-checks the reading, and it recovers stacks whose faces were
                        unreadable. Denominations resolved that way come back flagged{' '}
                        <C>needs_review</C>.
                    </p>

                    <p className="prose">
                        <strong>Attach a reference photo for a bigger accuracy gain.</strong> When a
                        denomination carries a reference photo, its label read compares the chip&rsquo;s
                        whole appearance — rim colour, edge pattern, inlay — against the reference,
                        not just the printed digits. Measured on our labelled set: value accounted
                        for rose from 86.0% to 88.7%, and denomination accuracy from 89.4% to 90.8%,
                        driven mostly by abstentions turning into confident reads. It costs roughly
                        3x the normal label-read time per stack, and only applies to requests that
                        actually attach a reference photo — no flag to opt in, and no cost if you
                        don&rsquo;t use it.
                    </p>

                    <div style={{ marginTop: 16 }}>
                        <Pre>{REFERENCE_CURL}</Pre>
                    </div>

                    <div style={{ marginTop: 16 }}>
                        <Pre>{CURL}</Pre>
                    </div>
                </Card>

                <Card title="Response">
                    <div id="response" />
                    <p className="prose">
                        A clean count: five stacks, every denomination read straight off the
                        printed face. Subtotals sum to <C>total</C> and stack counts sum to{' '}
                        <C>chip_count</C>, always — you can reconcile against either.
                    </p>
                    <div style={{ marginTop: 14 }}>
                        <Pre>{RESPONSE}</Pre>
                    </div>

                    <p className="prose" style={{ marginTop: 18 }}>
                        The same shape when we are less sure. Stack 1 was recovered from its
                        colour rather than its face, so it is flagged. Stack 2 could not be
                        valued at all: its 11 chips are counted in <C>chip_count</C> and{' '}
                        <C>unmatched_chips</C>, and deliberately left out of <C>total</C> —
                        we would rather return a total that is short than one that is invented.
                    </p>
                    <div style={{ marginTop: 14 }}>
                        <Pre>{RESPONSE_FLAGGED}</Pre>
                    </div>

                    <div className="table-wrap" style={{ marginTop: 16 }}>
                        <table className="table" style={{ minWidth: 520 }}>
                            <thead>
                                <tr>
                                    <th>Field</th>
                                    <th>Meaning</th>
                                </tr>
                            </thead>
                            <tbody>
                                <tr>
                                    <td className="mono td-strong">total</td>
                                    <td style={{ whiteSpace: 'normal' }}>
                                        Sum of every chip we could both count and value. Chips whose
                                        denomination could not be resolved are excluded — see{' '}
                                        <C>unmatched_chips</C>.
                                    </td>
                                </tr>
                                <tr>
                                    <td className="mono td-strong">chip_count</td>
                                    <td style={{ whiteSpace: 'normal' }}>
                                        Individual chips detected across all stacks.
                                    </td>
                                </tr>
                                <tr>
                                    <td className="mono td-strong">resolved_by</td>
                                    <td style={{ whiteSpace: 'normal' }}>
                                        <C>ocr</C> — the printed value was read directly, highest
                                        confidence. <C>colorName</C> — inferred from colour, which
                                        uniquely identified one of your denominations. <C>colorMatch</C> —
                                        matched by colour distance, last resort. <C>null</C> — unresolved.
                                        Anything other than <C>ocr</C> also sets <C>needs_review</C>.
                                    </td>
                                </tr>
                                <tr>
                                    <td className="mono td-strong">needs_review</td>
                                    <td style={{ whiteSpace: 'normal' }}>
                                        We are not confident in this denomination. Surface it for human
                                        confirmation rather than treating it as settled.
                                    </td>
                                </tr>
                                <tr>
                                    <td className="mono td-strong">unmatched_chips</td>
                                    <td style={{ whiteSpace: 'normal' }}>
                                        Counted but not valued — included in <C>chip_count</C>, excluded
                                        from <C>total</C>.
                                    </td>
                                </tr>
                            </tbody>
                        </table>
                    </div>
                </Card>

                <Card title="Rate limits and quota" hint="Both are reported on every successful response.">
                    <div id="limits" />
                    <p className="prose">
                        Two independent limits: requests per minute <strong>per key</strong>, and billable
                        units per calendar month <strong>per account</strong>. Several keys share one
                        monthly budget but each get their own per-minute allowance.
                    </p>
                    <div style={{ marginTop: 14 }}>
                        <Pre>{`X-RateLimit-Limit: 10
X-RateLimit-Remaining: 7
X-RateLimit-Reset: 1786000860     # unix seconds
X-Quota-Limit: 250
X-Quota-Remaining: 243`}</Pre>
                    </div>
                    <p className="prose" style={{ marginTop: 14 }}>
                        Exceeding the per-minute limit returns <C>429</C> with a <C>Retry-After</C>{' '}
                        header. Exhausting the monthly quota returns <C>402</C> until the next period. A
                        request that fails with a <C>5xx</C> is refunded — you are not charged for our
                        failures.
                    </p>
                </Card>

                <Card title="Errors" hint="Every error shares one shape, so you can branch on error.code.">
                    <div id="errors" />
                    <Pre>{`{
  "error": {
    "code": "rate_limited",
    "message": "Rate limit exceeded. Slow down and retry.",
    "retry_after": 34
  }
}`}</Pre>
                    <div className="table-wrap" style={{ marginTop: 16 }}>
                        <table className="table" style={{ minWidth: 520 }}>
                            <thead>
                                <tr>
                                    <th>Status</th>
                                    <th>Code</th>
                                    <th>Meaning</th>
                                </tr>
                            </thead>
                            <tbody>
                                {ERRORS.map(([status, code, meaning]) => (
                                    <tr key={`${status}-${code}`}>
                                        <td className="mono td-strong">{status}</td>
                                        <td className="mono">{code}</td>
                                        <td style={{ whiteSpace: 'normal' }}>{meaning}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </Card>

                <Card title="Node example">
                    <Pre>{NODE}</Pre>
                </Card>

                <Card title="Getting good results">
                    <div id="quality" />
                    <ul className="list">
                        <li>
                            <strong>Put the row of stacks in the middle of the frame.</strong> Every
                            photo the model was trained on is composed that way, so a row pushed into
                            a corner or up against an edge is something it has not seen. This is the
                            one to get right in a fixed camera setup: aim it once and every request
                            after that inherits the framing.
                        </li>
                        <li>
                            Fill the frame with the stacks. Accuracy tracks how large the chips are in
                            the picture more than any other single factor — shot from across a table,
                            individual chips get too thin to separate and the count comes back low.
                        </li>
                        <li>Shoot roughly level with the table, not from directly above.</li>
                        <li>Keep the printed face of each stack&apos;s top chip visible and in focus.</li>
                        <li>
                            Avoid direct glare on the top faces — it is the single biggest cause of a stack
                            falling back to colour matching.
                        </li>
                        <li>
                            Leave a little space between stacks. Touching stacks are separated
                            automatically, but a gap makes it cleaner — and heavy overlap is
                            rejected outright, see <a href="#framing" className="link">Framing rules</a>.
                        </li>
                        <li>
                            Pass every denomination that could be present, and no more. Extra values the
                            table doesn&apos;t contain give the reader more chances to pick wrong.
                        </li>
                    </ul>
                </Card>
            </div>
        </>
    );
}
