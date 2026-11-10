-- The end card editor on the web (apps/web, Figma "Web app — Studio (draft)" →
-- End card editor): how the creator's end card moves and sounds — its length,
-- each part's animation and place, extra texts and pictures, the background's
-- motion, a music bed and sound effects (apps/web/src/lib/reel/end-card.ts).
-- Saved with the brand, so every reel ends on it; null until the editor saves.
-- The layout, call to action, line and colours stay in their own columns.
--
-- creator_profiles' own-row RLS policies already cover the new column.

alter table public.creator_profiles
    add column if not exists end_card_design jsonb;

comment on column public.creator_profiles.end_card_design is
    'End card editor design (apps/web/src/lib/reel/end-card.ts EndCardDesign); null = each part fades in for 3 s, silent.';
