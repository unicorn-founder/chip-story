// lib/i18n/editor/en.ts — the story editor and its stickers.
// English, the source every other language in this folder is typed against.
//
// `art` is what gets drawn onto the image the user posts (stickers, the chart
// poster, the recap collage): it sits in fixed-size boxes, so keep it short.

export const en = {
    /** The three templates, as the Templates panel names them. */
    templates: { story: 'Stack story', chart: 'Stack chart', recap: 'Recap' },
    /** The bottom toolbar. 64pt per tool: keep each to one short word. */
    tools: {
        templates: 'Templates',
        text: 'Text',
        stats: 'Stats',
        stickers: 'Stickers',
        media: 'Media',
        format: 'Format',
    },
    /** The clip toolbar while a layer is selected (Edit, Reset, Delete are common words). */
    clip: { style: 'Style', duplicate: 'Duplicate', forward: 'Forward' },
    /** Tabs and choices in the Templates, Stats and Format panels. Round buttons are 68pt wide. */
    panel: {
        theme: 'Theme',
        result: 'Result',
        aspectRatio: 'Aspect ratio',
        photos: (n: number) => (n === 1 ? '1 photo' : `${n} photos`),
    },
    /** The Stats panel: which numbers the stack sticker shows. */
    stats: { stack: 'Stack', bb: 'Big blinds', players: 'Players', average: 'Average', chart: 'Chart' },
    /** An event's result: the recap picker (`won`), the stamp and the result sticker (`wonIt`). */
    results: {
        cashed: 'Cashed',
        busted: 'Busted',
        won: 'Won',
        wonIt: 'Won it',
        /** The event is still being played. */
        running: 'Running',
        /** Over the chart poster's place and net, for a cash. */
        finished: 'Finished',
    },
    formats: { story: 'Story', post: 'Post', square: 'Square' },
    themes: { ink: 'Ink', paper: 'Paper', night: 'Night', violet: 'Violet', lavender: 'Lavender' },
    fonts: { grotesk: 'Grotesk', serif: 'Serif', mono: 'Mono', marker: 'Marker', bold: 'Bold' },
    /** Ready-made badge stickers, drawn in capitals in a pill. */
    badges: {
        doubledUp: 'Doubled up',
        finalTable: 'Final table',
        itm: 'In the money',
        chipLeader: 'Chip leader',
        bubble: 'Bubble',
        day2: 'Day 2',
        gg: 'GG',
        busted: 'Busted',
    },
    /** Sticker names: the sticker picker's tiles and the timeline's layer bars. */
    kinds: {
        stack: 'Stack',
        bb: 'Big blinds',
        graph: 'Stack graph',
        players: 'Players left',
        strip: 'Stats strip',
        event: 'Event',
        result: 'Result',
        time: 'Time',
        notes: 'Note',
        chips: 'Chip breakdown',
        badge: 'Badge',
    },
    errors: {
        load: 'Could not load this event.',
        nothingToEdit: 'Nothing to edit.',
        gif: 'Could not add that GIF',
        gifBody: 'Check your connection and try again.',
        export: 'Export failed',
        share: 'Share failed',
        render: 'The video could not be rendered.',
    },
    closePreview: 'Close preview',
    /** The editor frame, shared with the hand reel editor. */
    chrome: {
        export: 'Export',
        format: 'Format',
        previewFullScreen: 'Preview full screen',
        preview: 'Preview',
        play: 'Play',
        pause: 'Pause',
        undo: 'Undo',
        redo: 'Redo',
        /** The template's thumbnail at the start of the timeline; 56pt wide at 10pt. */
        cover: 'Cover',
        addSticker: 'Add a sticker',
        addLayer: 'Add text, a sticker or a GIF',
        backToTools: 'Back to tools',
        /** Pinned after the tools when they run past the edge: pages the row on, and at its end goes back. */
        more: 'More',
        back: 'Back',
    },
    /** Accessibility names for a layer's controls; `label` is the layer's text or sticker name. */
    layer: {
        select: (label: string) => `Select ${label}`,
        delete: (label: string) => `Delete ${label}`,
        resize: (label: string) => `Resize ${label}`,
        /** Beside the guide line when a dragged layer snaps to the centre. */
        centered: 'Centered',
    },
    composer: {
        placeholder: 'Type something',
        colour: (hex: string) => `Colour ${hex}`,
        /** Toggles a box behind the text. */
        label: 'Label',
    },
    stickers: {
        title: 'Stickers',
        tabs: { stats: 'Stats', event: 'Event', chips: 'Chips', hands: 'Hands', badges: 'Badges' },
        add: (name: string) => `Add ${name}`,
        handReel: 'Make a hand reel',
        handReelBody: 'Film a hand, get cards, action and equity on it',
        theme: 'Theme',
        themeA11y: (name: string) => `${name} theme`,
    },
    gifs: { search: 'Search GIFs' },
    media: {
        title: 'Media',
        stacks: (event: string) => `Stacks · ${event}`,
        library: 'Photo library',
        denied: 'Allow photo access in Settings to use your own photos.',
    },
    ready: {
        title: 'Ready to post',
        saved: 'Saved to Photos',
        notSaved: 'Not saved: allow Photos access',
        video: 'video',
        shareTo: (target: string) => `Share to ${target}`,
        /** Instagram's feed, for an image (the Reels button). */
        post: 'Post',
        more: 'More',
        watermark: 'Add the Poker Creator watermark',
    },
    rendering: {
        title: 'Rendering your video',
        note: (seconds: number) => `${seconds} s · GIF stickers included · keep the app open`,
    },
    /** Drawn on the image itself. */
    art: {
        /** A tournament day on the event sticker: "Day 2". */
        day: (n: number) => `Day ${n}`,
        /** What follows a finishing place: 1st, 2nd, 3rd, 11th. */
        ordinalSuffix: (n: number) => {
            const v = n % 100;
            return v >= 11 && v <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th';
        },
        currentStack: 'Current stack',
        noStack: 'No stack logged yet',
        /** Pills on the stack sticker, in capitals: "212 LEFT", "AVG 48K". */
        left: (players: string) => `${players} LEFT`,
        avg: (stack: string) => `AVG ${stack}`,
        chips: 'Chips',
        typedNoChips: 'Typed stack, no chip count',
        addNote: 'Add a note to this stack to show it here',
        /** Under a finishing place: "of 1,850". */
        ofField: (field: string) => `of ${field}`,
        /** The story background for a stack typed in without a photo. */
        typedStack: 'TYPED STACK',
        /** The chart poster's stats row (drawn in capitals, three share 260pt with the brand). */
        buyIn: 'Buy-in',
        peak: 'Peak',
        updates: 'Updates',
        /** The recap card: place (or `out`, or `place` under a dash), net, days played. */
        out: 'Out',
        place: 'place',
        net: 'net',
        days: (n: number) => (n === 1 ? '1 day' : `${n} days`),
        /** Under the days; a function so languages that inflect it can agree with the count. */
        played: (n: number) => 'played',
    },
};

export type EditorMessages = typeof en;
