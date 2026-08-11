# Demo photos for the docs "Try it" widget

Drop JPEGs here, then register them in `src/app/playground/samples.ts`.

**Only photos you own.** Not user snapshots from the app — see the warning at
the top of `samples.ts`.

Each should satisfy the framing rules the API enforces (one row of stacks, side
by side, even distance from the camera), except any photo you deliberately add
with `expectRejection: true` to demonstrate the `422 invalid_framing` path.

Keep them under ~500 KB. They are fetched server-side on every demo run and
served to every visitor of the docs page.
