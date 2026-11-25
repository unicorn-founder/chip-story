// lib/i18n/replay/en.ts
//
// Table replays: Tell a hand (app/hand/tell.tsx), Check the hand
// (app/hand/told.tsx), and the replay's own tools in the hand editor
// (app/hand/editor.tsx) with their sheets (components/replay/*). English is the source; the other languages are typed
// against it. The table the replay draws speaks English for now (the web
// studio's renderer draws it).

export const en = {
    add: {
        tile: 'Tell a hand',
        tileSub: 'Say it, get a table replay',
        new: 'NEW',
    },
    tell: {
        title: 'Tell the hand',
        intro: 'Say it like you would tell a friend: positions, stacks, sizes, the board. We fill in what’s missing and show you what we assumed.',
        placeholder: 'Blinds 500/1000/1000. HJ opens 2bb at 30bb effective and I call 66 in the BB. Flop 762 rainbow…',
        hold: 'Hold to talk',
        listening: 'Listening… let go when you’re done',
        writing: 'Writing it down…',
        example: 'Try an example',
        build: 'Build the replay',
        reading: 'Reading the hand…',
        tooShort: 'Tell the hand in a sentence or two: positions, cards, the board and the betting.',
        micDenied: 'Allow the microphone in Settings to tell the hand aloud.',
        failed: 'That didn’t come through. Check your connection and try again.',
    },
    check: {
        title: 'Check the hand',
        you: 'You',
        board: 'Board',
        addCards: 'Add cards',
        notTold: (n: number) => (n === 1 ? '1 thing wasn’t in your text' : `${n} things weren’t in your text`),
        allTold: 'Everything came from your text.',
        change: 'Change',
        add: 'Add',
        apply: 'Use this',
        labels: {
            blinds: 'Blinds', stacks: 'Stacks', others: 'Other players', seat: 'Your seat', open: 'Open size',
            size: 'Bet sizes', suits: 'Suits', cards: 'Villain’s cards', table: 'Table',
        },
        fields: {
            sb: 'Small blind', bb: 'Big blind', ante: 'Ante',
            youBb: 'You, in big blinds',
            themBb: (who: string) => `${who}, in big blinds`,
            openBb: 'Open to, in big blinds',
            cardsHint: 'AJs, or Ah Js',
            players: 'Players dealt in',
            headsUp: 'Heads-up',
            handed: (n: number) => `${n}-handed`,
        },
        noBetting: 'No betting',
        make: 'Make the replay',
        saveHand: 'Save the hand',
        cantPlay: 'We couldn’t play that hand through. Add who acted and how.',
        gone: 'There’s no hand to check. Tell it first.',
    },
    replay: {
        look: 'Table',
        players: 'Players',
        sounds: 'Sounds',
        hand: 'Hand',
        exportFailed: 'The export didn’t finish. Try again.',
    },
    look: {
        title: 'How the table looks',
        felt: 'Felt',
        rail: 'Rail',
        room: 'Room',
        backs: 'Card backs',
        plates: 'Seat plates',
        light: 'Light',
        dark: 'Dark',
        fourColour: 'Four-colour deck',
        hero: 'Your colour',
        fromStyles: 'From your styles',
        reset: 'Back to the brand look',
        draw: 'Draw your own',
        drawHint: 'Deep green velvet with gold trim, a casino at night, a dragon pattern…',
        drawGo: 'Draw it',
        drawing: 'Drawing… about 15 s',
        drawFailed: 'That couldn’t be drawn. Try other words.',
        drawn: 'Drawn',
        remove: 'Remove',
        feltName: 'Tournament name',
        feltNameHint: (title: string) => `On the felt instead of “${title}”.`,
        place: 'Where it sits',
        move: 'Move the table',
        moveHint: 'Drag it on the reel. Pinch, or pull the corner, to make it bigger or smaller.',
        resetPlace: 'Back in place',
        lookTool: 'Look',
        colours: {
            brand: 'Brand', green: 'Green', blue: 'Blue', red: 'Red', black: 'Black', teal: 'Teal', wood: 'Wood', cream: 'Cream',
            wine: 'Wine', night: 'Night', midnight: 'Midnight', smoke: 'Smoke', orange: 'Orange', pink: 'Pink', gold: 'Gold', white: 'White',
        },
    },
    names: {
        title: 'Players',
        hint: 'A name shows on the seat instead of the position.',
        you: 'You',
        placeholder: (pos: string) => pos,
    },
    sounds: {
        title: 'Sounds',
        hint: 'Each moment of the hand has its own sound. Tap one to hear it.',
        silent: 'Silent',
        allOn: 'Sounds on',
        none: 'None',
        kinds: {
            deal: 'Deal', chips: 'Chips in', check: 'Check', allin: 'All in', board: 'Board card', collect: 'Pot collected', reveal: 'Cards turned',
        },
    },
    errors: {
        signedOut: 'You’re signed out. Sign in again to make replays.',
        limit: 'That’s the Free plan’s limit. Go Pro for more.',
        network: 'No connection. Try again when you’re online.',
    },
};

export type ReplayMessages = typeof en;
