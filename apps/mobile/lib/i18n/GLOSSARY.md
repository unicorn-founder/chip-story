# Translating Poker Creator

The app speaks English, German (de), Spanish (es), Italian (it), French (fr) and
Brazilian Portuguese (pt). How the catalogues work is in `index.ts`; this file
is how the words should read.

## Voice

- **Informal everywhere**, as the English is: German *du*, Spanish *tú*, Italian
  *tu*, French *tu*, Portuguese *você*. Never *Sie* / *usted* / *vous*.
- **Short and plain.** The English is terse on purpose; keep the same length
  where the language allows. German and French run longer: buttons, chips,
  tabs and overlay labels have fixed widths, so prefer the shorter synonym.
- **Sentence case** as in the English (German capitalises its nouns as usual).
  English ALL-CAPS labels (stamps) stay all caps.
- Spanish keeps neutral wording (no *vosotros*, no regional slang) that reads
  right in Spain and Latin America. Portuguese is Brazilian.

## Typography

- Apostrophes and quotes are typographic, as in the English (’ not ').
- Quotes: German „…“, Spanish and Italian «…», French « … », Portuguese “…”.
- French puts a narrow no-break space (U+202F) before `! ? : ;` and inside
  « ». Spanish opens questions and exclamations with `¿ ¡`.
- An ellipsis is the single character `…`.

## Never translated

Brand and platform names: Poker Creator, Poker Creator AI, PokerCreator.ai,
Instagram, Reels, Stories, TikTok, YouTube, Shorts, Twitch, App Store,
Google Play, Apple, Giphy. The **Live** tab is called Live in every language.

Also not: code identifiers, route names, AsyncStorage keys, analytics event
names and properties, `console.*` messages, comments, and any string the code
compares or matches (see "Strings the code reads" below).

## Product terms

| English | de | es | it | fr | pt |
| --- | --- | --- | --- | --- | --- |
| hand reel | Hand-Reel | reel de la mano | reel della mano | reel de la main | reel da mão |
| reel | Reel | reel | reel | reel | reel |
| draft | Entwurf | borrador | bozza | brouillon | rascunho |
| clip | Clip | clip | clip | clip | clipe |
| event (a tournament or session being tracked) | Event | evento | evento | événement | evento |
| stack | Stack | stack | stack | stack | stack |
| chips | Chips | fichas | fiches | jetons | fichas |
| chip value | Wert | valor | valore | valeur | valor |
| buy-in | Buy-in | buy-in | buy-in | buy-in | buy-in |
| blinds / big blind | Blinds / Big Blind | ciegas / ciega grande | bui / big blind | blindes / grosse blinde | blinds / big blind |
| field (players left) | Feld | jugadores restantes | giocatori rimasti | joueurs restants | jogadores restantes |
| hook (a reel's opening line) | Hook | hook | hook | hook | hook |
| stamp (WIN, BAD BEAT…) | Stempel | sello | timbro | tampon | selo |
| kit (an AI style kit) | Kit | kit | kit | kit | kit |
| style | Stil | estilo | stile | style | estilo |
| end card | Endcard | tarjeta final | schermata finale | écran de fin | tela final |
| voice-over | Voice-over | voz en off | voce fuori campo | voix off | narração |
| sound FX | Soundeffekte | efectos de sonido | effetti sonori | effets sonores | efeitos sonoros |
| story (Instagram) | Story | historia | storia | story | story |
| sticker | Sticker | sticker | sticker | sticker | figurinha |
| timeline | Timeline | cronología | cronologia | chronologie | linha do tempo |
| your brand | Deine Marke | Tu marca | Il tuo brand | Ta marque | Sua marca |
| free trial | Gratis-Testphase | prueba gratis | prova gratuita | essai gratuit | teste grátis |
| subscription | Abo | suscripción | abbonamento | abonnement | assinatura |

## Poker words

Actions, hand names, streets, stamps, "Pot" and "You" are in `poker.ts`, one
set per language, as players there actually say them. Use those everywhere
(`poker.check`, `poker.hands['Full house']`) rather than translating them
again, so a screen and the reel it makes always agree. Card ranks and the
reel's hooks and captions are in `lib/hand/words.ts`.

## Numbers, dates, plurals

- Never write a number or a date into a string by hand: use `formatNumber`,
  `formatDate` and `formatTime` from `@/lib/i18n`. German writes 12.345,
  French 12 345.
- A phrase with a count is a function: `(n: number) => …`. Plural rules:
  English, German, Spanish, Italian and Portuguese use the singular for exactly
  1; French uses it for 0 and 1 (`n < 2`).
- Currency symbols come from the data (`money()` in services/events.ts), not
  from the catalogue.

## Strings the code reads

Some English strings are data, not display: labels compared with `===`,
server error messages matched with a regex, keys of a lookup. Leave those
values alone and translate where the string is shown instead (that is what
`poker.ts` does for action labels and hand names).
