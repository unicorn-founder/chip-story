// lib/i18n/events/en.ts — the Live and Events tabs, creating, running and finishing an event, chip sets and stacks.
// English, the source every other language in this folder is typed against.

/** Two dates of the same month: `from` and `to` as formatDate writes them with month and day ("Oct 24"), and their days. */
type DayRange = { from: string; to: string; fromDay: number; toDay: number };

export const en = {
    /** The tab bar. Live is Live in every language. */
    tabs: { live: 'Live', events: 'Events' },

    /** Words several screens of this area share. */
    shared: {
        errorTitle: 'Something went wrong',
        pleaseTryAgain: 'Please try again.',
        notSignedIn: 'You’re not signed in.',
        couldNotLoadEvent: 'Could not load the event',
        couldNotDelete: 'Could not delete it',
        deletePhoto: 'Delete this photo?',
        deleteNote: 'Delete this note?',
        saveFailed: 'Save failed',
        stats: 'Stats',
        timeline: 'Timeline',
        newEvent: 'New event',
        createEvent: 'Create event',
        finishEvent: 'Finish event',
        whichEvent: 'Which event?',
        addChips: 'Add chips',
        manageChips: 'Manage chips',
        noChipsYet: 'No chips yet',
        noStacksYet: 'No stacks yet',
        typeChipIn: 'Type a chip in',
        handReels: 'Hand reels',
        chipsIntro: 'Photograph each denomination once, so scans can read values. Same casino as before? Reuse your set.',
        chipsWhy: 'Photograph each denomination once, so scans can read values.',
        chips: (n: number) => (n === 1 ? '1 chip' : `${n} chips`),
        /** "Blinds 1K / 2K". */
        blinds: (small: string, big: string) => `Blinds ${small} / ${big}`,
        /** A stack in big blinds, "24.5 BB". */
        bb: (n: string) => `${n} BB`,
        /** "€1,150 buy-in". */
        buyIn: (amount: string) => `${amount} buy-in`,
    },

    gameType: { tournament: 'Tournament', cash: 'Cash game', home: 'Home game' },

    /** How an event ended. */
    result: { busted: 'Busted', cashed: 'Cashed', won: 'Won', wonIt: 'Won it', noResult: 'No result' },

    format: {
        /** A finish place; `formatted` is n grouped for the locale. */
        ordinal: (n: number, formatted: string) => {
            const v = n % 100;
            const suffix = v >= 11 && v <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th';
            return `${formatted}${suffix}`;
        },
        /** `n` is already formatted: "12%". */
        percent: (n: string) => `${n}%`,
        /** Time played: "45m". */
        minutes: (m: number) => `${m}m`,
        /** Time played: "2h 05m". */
        hoursMinutes: (h: number, mm: string) => `${h}h ${mm}m`,
        /** "Oct 24 – 25". */
        sameMonth: (r: DayRange) => `${r.from} – ${r.toDay}`,
    },

    /** The Live tab. */
    live: {
        loadFailed: 'Could not load your events.',
        goodMorning: 'Good morning',
        goodAfternoon: 'Good afternoon',
        goodEvening: 'Good evening',
        timelineEmpty: 'Nothing here yet. Tap + to add a stack, a photo, a hand reel or a note.',
        switchEvent: 'Switch event',
        shareTimeline: 'Share the timeline so far',
        /** After the stack change: "since 21:40". */
        since: (time: string) => `since ${time}`,
        yourStack: 'Your stack',
        now: 'Now',
        chartStarts: 'Your chart starts with your next stack. Tap + to scan or type it.',
        bigBlinds: 'Big blinds',
        avgStack: 'Avg stack',
        /** Under the players left: "Left of 1,850". */
        leftOf: (field: string) => `Left of ${field}`,
        playersLeft: 'Players left',
        openTimeline: 'Open the timeline',
        played: 'Played',
        photos: 'Photos',
        reels: 'Reels',
        notes: 'Notes',
        addOrEditChips: 'Add or edit chips',
        chipsUpTo: (value: string) => `Up to ${value} · add one that came into play`,
        chipsHint: 'Add them so scans can read values',
        noEventRunning: 'No event running',
        playingTonight: 'Playing tonight?',
        startPitch: 'Start an event and Live tracks your stack, the field and every hand you film.',
        startEvent: 'Start an event',
        repeat: (name: string) => `Repeat ${name}`,
        repeatSub: 'Same buy-in, blinds and chip set',
    },

    /** The Events tab. */
    eventsTab: {
        title: 'Events',
        loadFailed: 'Failed to load events.',
        filterAll: 'All',
        filterTournaments: 'Tournaments',
        filterCash: 'Cash',
        filterHome: 'Home',
        teaserLabel: 'Your net, event by event',
        emptyTitle: 'Every buy-in, every result',
        emptyBody: 'Log tournaments, cash sessions and home games. Finish each with a result and Poker Creator keeps your profit, ROI and cashes.',
        addFirst: 'Add your first event',
        addPast: 'Add a past result',
        lifetimeNet: (currency: string) => `Lifetime net · ${currency}`,
        roi: (pct: string) => `${pct} ROI`,
        events: (n: number) => (n === 1 ? '1 event' : `${n} events`),
        cashes: (n: number) => (n === 1 ? '1 cash' : `${n} cashes`),
        bestFinish: (place: string) => `best finish ${place}`,
        finishToSee: 'Finish an event to see your profit',
        noneOfKind: 'No events of this kind yet.',
        /** A stack: "68,200 chips". */
        stackChips: (n: string) => `${n} chips`,
        /** Players left: "120 left". */
        left: (n: string) => `${n} left`,
        liveNowA11y: (name: string) => `${name}, live now. Open Live`,
        liveNow: 'Live now',
        out: (place: string) => `Out ${place}`,
        placeOf: (place: string, field: string) => `${place} of ${field}`,
        /** Under a running event's stack. */
        chipsUnit: 'chips',
    },

    /** Event detail. */
    detail: {
        notFound: 'Event not found.',
        loadFailed: 'Failed to load event.',
        deleteTitle: 'Delete event?',
        deleteBody: (name: string, stacks: number) =>
            `“${name}” will be removed from your events list. ${stacks === 1 ? 'Your stack' : `Your ${stacks} stacks`} will be kept in case you want to restore it later.`,
        deleteFailed: 'Delete failed',
        editResult: 'Edit result',
        deleteEvent: 'Delete event',
        bustRecap: 'Make a bust recap',
        winRecap: 'Make a win recap',
        cashRecap: 'Make a cash recap',
        ofPlayers: (n: string) => `of ${n} players`,
        place: 'place',
        net: 'net',
        prize: 'prize',
        stack: 'stack',
        bigBlinds: 'big blinds',
        leftOf: (n: string) => `left of ${n}`,
        playersLeft: 'players left',
        timelineEmpty: 'Every stack, photo, hand reel and note from this event lands here.',
        stackLabel: 'Stack',
        peak: (n: string) => `Peak ${n}`,
        chartEmpty: 'Scan or type your stack to start the chart.',
        chipsLabel: 'Chips',
        shareChart: 'Share chart',
        more: 'More',
        addToTimeline: 'Add to timeline',
    },

    /** New event. */
    addEvent: {
        step: (n: number, of: number) => `Step ${n} of ${of}`,
        gameSubs: {
            tournament: 'Buy-in, starting stack, field size, finish place',
            cash: 'Buy-in and top-ups, profit per session',
            home: 'Friends and small stakes — mostly for the story',
        },
        locationNeeded: 'Location needed',
        locationNeededBody: 'Please allow location access in Settings.',
        cityFailed: 'Could not resolve city',
        cityFailedBody: 'Try entering the location manually.',
        locationFailed: 'Location failed',
        locationFailedBody: 'Could not detect location. Try again or enter manually.',
        checkDate: 'Check the date',
        /** The date field is always typed day/month/year. */
        checkDateBody: 'Use day/month/year, e.g. 03/11/2026.',
        whatPlaying: 'What are you playing?',
        whatPlayingSub: 'Sets the fields you need and how results are counted.',
        detailsTitle: { tournament: 'Tournament details', cash: 'Cash game details', home: 'Home game details' },
        chips: 'Chips',
        looksRight: 'Looks right?',
        repeatRecent: 'Or repeat a recent one',
        eventName: 'Event name',
        homeGamePlaceholder: 'Friday Home Game',
        location: 'Location',
        useMyLocation: 'Use my location',
        date: 'Date',
        datePlaceholder: 'DD/MM/YYYY',
        currency: 'Currency',
        buyIn: 'Buy-in',
        chipsBought: 'Chips bought',
        /** The field, and the note on the first stack it logs. */
        startingStack: 'Starting stack',
        fieldSize: 'Field size (optional)',
        players: (n: string) => `${n} players`,
        fieldHint: 'Lets the app show average stack and your rank',
        tileChips: 'Chips',
        tileStack: 'Stack',
        tileField: 'Field',
        noChips: 'No chips yet — add them from the event later',
        playingNow: 'I’m playing it now',
        playingNowStack: 'Opens it on Live and adds the starting stack',
        playingNowSub: 'Opens it on Live',
        skipChips: 'Skip — add chips later',
        waitForReads: 'Wait for the reads and fill in any missing values to continue',
    },

    /** Finish event. */
    finish: {
        saveFailed: 'Could not save the result',
        howSession: 'How did the session go?',
        howEnd: 'How did it end?',
        feeds: 'Your result feeds lifetime profit, ROI and cashes.',
        finishPlace: 'Finish place',
        fieldSize: 'Field size',
        cashOut: (currency: string) => `Cash-out (${currency})`,
        payout: (currency: string) => `Payout (${currency})`,
        netResult: 'Net result',
        roi: 'ROI',
        buyIn: (amount: string) => `Buy-in ${amount}`,
        noBuyIn: 'No buy-in recorded',
        cashOutAmount: (amount: string) => `cash-out ${amount}`,
        payoutAmount: (amount: string) => `payout ${amount}`,
        top: (pct: string) => `top ${pct}`,
        bustRecap: 'Make a bust recap',
        recap: 'Make a recap',
        recapSub: 'Opens the recap with your run and result',
        save: 'Save result',
        /** The note on the 0-chip stack a bust logs. */
        bustedNote: 'Busted out',
    },

    /** Type stack / Edit stack. */
    typeStack: {
        title: 'Type stack',
        editTitle: 'Edit stack',
        saveFailed: 'Could not save',
        deleteFailed: 'Could not delete',
        deleteTitle: 'Delete this stack?',
        deleteBody: 'It disappears from the event and its chart.',
        noRunning: 'No running events. Start one first.',
        lastStack: (n: string) => `Last stack ${n}`,
        stack: 'Stack',
        /** "▲ 3,400 vs last". */
        vsLast: (arrow: string, n: string) => `${arrow} ${n} vs last`,
        playersLeft: 'Players left',
        bigBlind: 'Big blind',
        notePlaceholder: 'Add a note — “doubled AK vs QQ”',
        saveChanges: 'Save changes',
        saveStack: 'Save stack',
        deleteStack: 'Delete this stack',
        /** Placeholder for the field size after the players left. */
        total: 'total',
        totalA11y: (label: string) => `${label}, total`,
    },

    /** The event switcher sheet. */
    switcher: {
        nothingRunning: 'Nothing running. Start an event to track it on Live.',
        lastPlayed: (date: string) => `Last played ${date}`,
    },

    /** Select event, the scan flow's picker. */
    select: {
        title: 'Select event',
        noEvents: 'No events yet',
        noEventsBody: 'Create an event to start logging stacks.',
        heading: 'Which event are these chips for?',
        setUpChips: 'Set up chips',
    },

    /** Event — manage chips. */
    eventChips: {
        saveFailed: 'Could not save the chip',
        removeTitle: 'Remove chip?',
        removeBody: 'Scans of this event will no longer read this denomination.',
        error: 'Error',
        deleteFailed: 'Could not delete chip.',
        discardTitle: 'Discard unfinished chips?',
        discardBody: 'Chips the camera could not read are not saved until you fill them in.',
        keepEditing: 'Keep editing',
        discard: 'Discard',
        photograph: 'Photograph a chip',
        /** `set` is chipSets.name: "Saved as “Rozvadov set” — …". */
        savedAsSet: (set: string) => `Saved as “${set}” — offered again next time you play there.`,
        savedWithEvent: 'Saved with this event — offered as a set when you create your next one.',
    },

    /** Alerts from photographing chips. */
    capture: {
        cameraNeeded: 'Camera needed',
        cameraNeededBody: 'Please allow camera access in Settings.',
        oneAtATime: 'One chip at a time',
        oneAtATimeBody: 'We detected more than one chip. Photograph a single chip so the reference stays clean.',
        noChip: 'No chip detected',
        noChipBody: 'We couldn’t find a chip in the photo. Fill the circle with a single chip and try again.',
    },

    /** The chip-face camera. */
    chipCamera: {
        torchOn: 'Torch on',
        torchOff: 'Torch off',
        fillCircle: 'Fill the circle with one chip face',
        chipFace: 'Chip face',
        photograph: 'Photograph chip',
        reading: 'Reading the chip…',
        /** `label` is "Green · 1,000". */
        read: (label: string) => `${label} read from the chip`,
        unread: 'Couldn’t read the value — type it in after',
        multiple: 'More than one chip — one at a time',
        none: 'No chip found — fill the circle',
        failed: 'Couldn’t reach the reader — type it in after',
    },

    /** One chip in a list, and a reusable set. */
    chipRow: {
        reading: 'Reading chip…',
        analysisFailed: 'Analysis failed — type it in',
        unread: 'Couldn’t read this chip — type it in',
        value: 'Value',
        colour: 'Colour',
        remove: 'Remove chip',
        edit: 'Edit chip',
        chip: 'Chip',
        setMeta: (chips: number, events: number) =>
            `${chips === 1 ? '1 chip' : `${chips} chips`} · used in ${events === 1 ? '1 event' : `${events} events`}`,
        added: 'Added',
        use: 'Use',
    },

    /** The chips step of New event and Set up chips. */
    chipsSetup: {
        orPhotograph: 'Or photograph them',
        photographNext: 'Photograph next chip',
        photographFirst: 'Photograph first chip',
        chipN: (n: number) => `Chip ${n}`,
        /** `list` is "White · 100 · Red · 500". */
        done: (list: string) => `${list} done`,
        onePerPhoto: 'One denomination per photo',
    },

    /** A reusable chip set is named after where it was played, or the event. */
    chipSets: { name: (where: string) => `${where} set` },

    /** The stack camera and its permission screen. */
    stackCamera: {
        flashOn: 'Flash on',
        flashOff: 'Flash off',
        retakeAngle: 'Some stacks look closer than others. Line them up at the same distance and retake.',
        blurry: 'It came out blurry. Hold the phone still and retake.',
        hint: 'Lay your stacks in one row, side by side',
        flip: 'Flip camera',
        permTitle: 'Poker Creator needs your camera',
        permBody: 'Photos of your stacks are counted on our server and stored with your event. Nothing is posted anywhere unless you share it.',
        allowCamera: 'Allow camera',
        typeInstead: 'Type your stack instead',
    },

    /** The starting stack on the stack chart: "Start 50,000". */
    chartStart: (n: string) => `Start ${n}`,

    /** The avatar button on Live. */
    profile: 'Profile',

    /**
     * Chip colour names as shown. The data stays English (the server matches
     * colour names in English); keys are the lower-case English name.
     */
    chipColors: {
        'red': 'Red', 'orange': 'Orange', 'pink': 'Pink', 'gold': 'Gold', 'yellow': 'Yellow', 'green': 'Green',
        'blue': 'Blue', 'purple': 'Purple', 'black': 'Black', 'white': 'White', 'gray': 'Gray', 'grey': 'Grey',
        'brown': 'Brown', 'teal': 'Teal', 'navy': 'Navy', 'maroon': 'Maroon', 'lime': 'Lime', 'cyan': 'Cyan',
        'silver': 'Silver', 'beige': 'Beige', 'violet': 'Violet', 'magenta': 'Magenta', 'turquoise': 'Turquoise',
        'cream': 'Cream', 'light blue': 'Light blue', 'dark blue': 'Dark blue', 'light green': 'Light green',
        'dark green': 'Dark green',
    },

    /** Brand colours named from a photo for onboarding's "Is this you?": "Teal and gold". */
    brandColors: {
        hues: {
            red: 'red', orange: 'orange', gold: 'gold', lime: 'lime', green: 'green', teal: 'teal',
            cyan: 'cyan', blue: 'blue', indigo: 'indigo', violet: 'violet', magenta: 'magenta', pink: 'pink',
        },
        pair: (a: string, b: string) => `${a} and ${b}`,
    },
};

export type EventsMessages = typeof en;
