// lib/i18n/reel/en.ts — the reel's logic and overlays: hand and betting rules, sounds, styles, kits, reads, uploads.
// English, the source every other language in this folder is typed against.
// The poker words themselves (actions, streets, stamps, Pot, You) are in ../poker.ts;
// the hooks and captions a reel writes are in lib/hand/words.ts.

export const en = {
    /** Drawn into the video by components/hand/reel-overlay.tsx and lib/hand/timeline.ts. */
    overlay: {
        /** A seat facing a bet, on its action chip: "7M to call". */
        toCall: (amount: string) => `${amount} to call`,
        /** A seat the user didn't name (stored as 'Opponent'). */
        opponent: 'Opponent',
        /** A further seat the user didn't name (stored as 'Player 3'). */
        player: (n: number) => `Player ${n}`,
    },
    /** The card picker's title for a slot (lib/hand/store slotTitle): "Opponent · card 1", "Board · turn". */
    slot: {
        title: (who: string, what: string) => `${who} · ${what}`,
        board: 'Board',
        card: (n: number) => `card ${n}`,
        flopCard: (n: number) => `flop card ${n}`,
        turn: 'turn',
        river: 'river',
    },
    /** A card read aloud by VoiceOver (lib/hand/cards cardName): "queen of hearts". Ranks 2–9 are said as digits. */
    cards: {
        ranks: { T: 'ten', J: 'jack', Q: 'queen', K: 'king', A: 'ace' },
        suits: { s: 'spades', h: 'hearts', d: 'diamonds', c: 'clubs' },
        name: (rank: string, suit: string) => `${rank} of ${suit}`,
    },
    /** Problems with an entered action, on the betting screen (lib/hand/hand playHand). */
    betting: {
        /** Which action: "Action 3 (Flop, seat 2)". */
        action: (n: number, street: string, seat: number) => `Action ${n} (${street}, seat ${seat})`,
        /** The action, then what's wrong with it. */
        problem: (action: string, problem: string) => `${action}: ${problem}`,
        noSeat: 'no such seat.',
        folded: 'player already folded.',
        cannotCheck: (amount: string) => `cannot check facing ${amount}.`,
        nothingToCall: 'nothing to call.',
        betTooSmall: (to: string, max: string) => `bet to ${to} is not more than ${max}.`,
        raiseTooSmall: (to: string, max: string) => `raise to ${to} is not more than ${max}.`,
        allInBehind: (amount: string) => `only ${amount} behind; treated as all-in.`,
    },
    /** Audio → Sound FX (lib/hand/sfx.ts). */
    sfx: {
        groups: {
            cards: 'Cards and chips',
            moves: 'Pops and transitions',
            hits: 'Hits',
            tension: 'Tension',
            result: 'Win and lose',
            crowd: 'Crowd and memes',
        },
        names: {
            'card-flip': 'Card flip',
            'card-flip-2': 'Card slap',
            'card-flip-3': 'Flop',
            'card-peel': 'Card squeeze',
            'card-shuffle': 'Shuffle',
            'chips': 'Chips all in',
            'chip-riffle': 'Chip riffle',
            'chip-splash': 'Chips in the pot',
            'table-knock': 'Knock',
            'pop': 'Pop',
            'pop-2': 'Blip',
            'pop-3': 'Tock',
            'whoosh': 'Whoosh',
            'whoosh-2': 'Swish',
            'whoosh-3': 'Rush',
            'zoom-whoosh': 'Zoom',
            'glitch': 'Glitch',
            'tape-stop': 'Tape stop',
            'record-scratch': 'Record scratch',
            'shutter': 'Camera',
            'boom': 'Boom',
            'impact-2': 'Hit',
            'impact-3': 'Slam',
            'braam': 'Braam',
            'punch': 'Punch',
            'meme-boom': 'Meme boom',
            'bass-drop': 'Bass drop',
            'thunder': 'Thunder',
            'clang': 'Clang',
            'riser': 'Riser',
            'riser-2': 'Strings riser',
            'reverse-swell': 'Reverse swell',
            'heartbeat': 'Heartbeat',
            'tick-tock': 'Tick tock',
            'tension-strings': 'Tense strings',
            'suspense': 'Suspense',
            'drum-roll': 'Drum roll',
            'dramatic-sting': 'Dun dun dun',
            'win-jingle': 'Win jingle',
            'fanfare': 'Fanfare',
            'level-up': 'Level up',
            'ding': 'Ding',
            'cha-ching': 'Cha-ching',
            'coins': 'Coins',
            'jackpot': 'Jackpot',
            'sad-trombone': 'Sad trombone',
            'sad-violin': 'Sad violin',
            'fail': 'Game over',
            'buzzer': 'Buzzer',
            'crowd-cheer': 'Cheer',
            'applause': 'Applause',
            'crowd-ooh': 'Ooh',
            'crowd-aww': 'Aww',
            'gasp': 'Gasp',
            'laugh': 'Laugh',
            'crickets': 'Crickets',
            'airhorn': 'Airhorn',
        },
        /** A style kit's own sound, after the kit's name: "Chipmon · Win". */
        kit: { pop: 'Pop', whoosh: 'Whoosh', card: 'Card', impact: 'Impact', riser: 'Riser', win: 'Win', lose: 'Lose' },
        loadFailed: 'Could not load that sound.',
    },
    /** The Sounds slider's stops (lib/hand/autosound.ts). */
    sounds: { off: 'Off', subtle: 'Subtle', balanced: 'Balanced', loud: 'Loud' },
    /** The How busy slider's stops (lib/hand/density.ts). */
    density: { clean: 'Clean', balanced: 'Balanced', loud: 'Loud' },
    /** How equity percentages animate (lib/hand/motion.ts). */
    motion: { count: 'Count', roll: 'Roll', pop: 'Pop', fade: 'Fade', none: 'None' },
    /** Built-in reel styles (lib/hand/style.ts); "Poker Creator" is the brand and stays. */
    styles: { stream: 'Stream', midnight: 'Midnight', paper: 'Paper', felt: 'Felt' },
    /** End card templates (components/hand/end-card.tsx). */
    endCards: {
        spotlight: 'Spotlight', black: 'Black', brand: 'Brand', gradient: 'Gradient', card: 'Profile card',
        lower: 'Lower third', poster: 'Poster', split: 'Split', neon: 'Neon',
    },
    /** What the platforms draw over a reel (lib/hand/platforms.ts), as the editor's warnings say it. */
    platforms: {
        zones: { header: 'header', caption: 'caption', buttons: 'buttons', top: 'progress bar', reply: 'reply bar', tabs: 'tabs' },
        /** One platform's zone: "TikTok caption". */
        zone: (platform: string, zone: string) => `${platform} ${zone}`,
        /** Before the last of a list: "TikTok caption and Instagram Reels buttons". */
        and: 'and',
    },
    /** The read (lib/hand/read.ts): its errors and the notification when it's done. */
    read: {
        failed: 'The read failed.',
        dropped: 'The connection dropped while the cards were being read. Try again.',
        unreachable: 'Couldn’t reach the reader. Check your connection and try again.',
        interrupted: 'The read was interrupted. Try again.',
        sessionExpired: 'Your session expired. Sign in again to read the clip.',
        signInAgain: 'Sign in again to read the clip.',
        answered: (status: number) => `The reader answered ${status}.`,
        /** A 429 from the read: the plan's hand reads are used (backend app/lib/usage.ts). Free has them once per account; Pro, when it has a limit, per month. */
        freeReadsUsed: (limit: number) => (limit === 1 ? 'You’ve used your free hand read. Go Pro to read as many as you like.' : `You’ve used your ${limit} free hand reads. Go Pro to read as many as you like.`),
        readsUsed: (limit: number) => `You’ve read this month’s ${limit} clips. More on the 1st.`,
        uploadFailed: (message: string) => `Upload failed: ${message}`,
        readyTitle: 'Your hand reel is ready',
        readyBody: 'The cards are read. Check them and post it.',
        failedTitle: 'We couldn’t read that clip',
        failedBody: 'Open Poker Creator to try again or fill in the cards.',
    },
    /** Errors from video, export and upload that reach a screen. */
    errors: {
        tooShort: 'The clip is too short to read.',
        tooLong: 'The clip is too long to read in one go. Trim it to the hand.',
        noLength: 'Could not read the clip’s length.',
        noSound: 'That video has no sound.',
        photos: 'Allow Poker Creator to add to Photos to save the reel.',
        signInFirst: 'Sign in first.',
    },
};

export type ReelMessages = typeof en;
