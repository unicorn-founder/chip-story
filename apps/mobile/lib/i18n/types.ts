// lib/i18n/types.ts
//
// The languages the app speaks. Portuguese is written Brazilian and used for
// every Portuguese phone.

export const LANGS = ['en', 'de', 'es', 'it', 'fr', 'pt'] as const;

export type Lang = (typeof LANGS)[number];
