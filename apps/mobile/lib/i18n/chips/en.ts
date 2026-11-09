// lib/i18n/chips/en.ts — chip photos and counts, capture, moments, the shareable timeline.
// English, the source every other language in this folder is typed against.

/** 1st, 2nd, 3rd, 11th, 21st: the suffix only, the number arrives formatted. */
const ordinalSuffix = (n: number) => {
    const v = n % 100;
    return v >= 11 && v <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th';
};

export const en = {
    pleaseTryAgain: 'Please try again.',
    saving: 'Saving…',
    retakePhoto: 'Retake photo',
    takePhoto: 'Take photo',
    changeEvent: 'Change event',
    /** A stack in big blinds, the number already formatted: "61.3 BB". */
    bigBlinds: (n: string) => `${n} BB`,

    /** app/chip-detail.tsx: confirm a count, or edit a saved stack. */
    confirm: {
        title: 'Confirm count',
        titleEdit: 'Edit stack',
        savedAt: (time: string) => `Saved ${time}`,
        loading: 'Loading…',
        selectAnEvent: 'Select an event',
        noEventsYet: 'No events yet — ',
        createOneFirst: 'create one first',
        total: 'Total',
        totalAi: 'Total · AI count',
        totalEdited: 'Total · edited',
        editTotal: 'Edit total',
        stacksToCheck: (n: number) => (n === 1 ? '1 stack to check' : `${n} stacks to check`),
        toCheck: (n: number) => `${n} to check`,
        aiSaid: (total: string) => `AI said ${total}`,
        aiCounted: (total: string) => `AI counted ${total} — tap to use`,
        bigBlind: 'Big blind',
        playersLeft: 'Players left',
        playersRemaining: 'Players remaining',
        totalPlayers: 'Total players',
        setUpChipsTitle: 'Set up chip types first',
        setUpChipsBody: 'This event has no chips configured. Add them to start tracking.',
        breakdown: 'Chip breakdown',
        chipCount: (n: number) => (n === 1 ? '1 chip' : `${n} chips`),
        useTotal: 'Use total',
        editedFrom: (count: string) => `Edited from ${count}`,
        checkCount: 'Check count',
        chipMissing: 'Chip missing? Add it to this event',
        addNote: 'Add a note',
        enterValue: 'Enter stack value',
        saveChanges: 'Save changes',
        saveTotal: (total: string) => `Save ${total}`,
        saveAndShare: 'Save & share',
        deleteStack: 'Delete this stack',
        selectEvent: 'Select event',
        feedbackTitle: 'Quick feedback?',
        feedbackBody: 'Takes 30 seconds, helps a lot',
        loadFailed: 'Could not load this stack',
        stackNotFound: 'Stack not found',
        notSignedIn: 'Not authenticated',
        saveFailed: 'Save failed',
        deleteTitle: 'Delete this stack?',
        deleteBody: 'It disappears from the event and its chart.',
        deleteFailed: 'Could not delete',
        /** Stepper buttons and the count field, for VoiceOver; the chip's value arrives formatted. */
        oneFewer: (value: string) => `One fewer ${value} chip`,
        oneMore: (value: string) => `One more ${value} chip`,
        chipsOf: (value: string) => `${value} chips`,
    },

    /** app/chip-processing.tsx: the counting sheet and the count error. */
    processing: {
        title: 'Counting your chips',
        uploading: 'Uploading photo',
        uploaded: 'Photo uploaded',
        checkingFraming: 'Checking the framing',
        stacksInFrame: (n: number) => (n === 1 ? '1 stack in frame' : `${n} stacks in frame`),
        stacksInFrameUnknown: 'Stacks in frame',
        countingStacks: 'Counting chips per stack',
        readingValues: 'Reading chip values',
        errorTitle: 'We couldn’t count this one',
        errorBody: 'Something went wrong reading this photo. Retake it, or type the number — it takes three seconds.',
        typeNumber: 'Type the number',
        tryPhotoAgain: 'Try this photo again',
        missingInput: 'Missing photo or event. Please retake.',
        requestFailed: (status: number) => `Request failed (${status})`,
        noResult: 'No result returned.',
        /** Shown on the camera when the framing check bounced the shot without saying why. */
        retakeDefault: 'Line your stacks up in one row, side by side, then retake.',
    },

    /** app/capture.tsx: the Add sheet. */
    add: {
        title: 'Add to timeline',
        pickEventNext: 'Pick the event next',
        scan: 'Scan your stack',
        scanSub: 'Counted in about 6 seconds',
        type: 'Type stack',
        typeSub: 'Just the number',
        photo: 'Photo',
        photoSub: 'Table, board, people',
        reel: 'Hand reel',
        reelSub: 'Cards and equity',
        note: 'Note',
        noteSub: 'Reads and thoughts',
        needsEvent: 'Start an event first',
        newEvent: 'Start a new event',
    },

    /** app/add-moment.tsx: a photo or a note on the timeline. */
    moment: {
        photoTitle: 'Add a photo',
        noteTitle: 'Add a note',
        takePhoto: 'Take a photo',
        fromLibrary: 'Choose from library',
        chooseAnother: 'Choose another photo',
        captionPlaceholder: 'Add a caption (optional)',
        notePlaceholder: 'Seat 4 limps every button…',
        addPhoto: 'Add photo',
        addNote: 'Add note',
        cameraOffTitle: 'Camera access is off',
        cameraOffBody: 'Allow camera access in Settings to take a photo.',
        photoFailed: 'Could not add the photo',
        noteFailed: 'Could not add the note',
        notSwitchedOn: 'Photos and notes aren’t switched on for your account yet.',
        checkConnection: 'Please check your connection and try again.',
    },

    /** app/share-timeline.tsx and components/timeline/share.ts: Share from Live. */
    share: {
        loadFailed: 'Could not load the event',
        nothingTitle: 'Nothing to share yet',
        nothingBody: 'Stacks, photos and hand reels from this event show up here.',
        graph: 'Stack graph',
        storyImage: 'Story image, 9:16',
        handReels: 'Hand reels',
        photos: 'Photos',
        stackPhotos: 'Stack photos',
        all: 'All',
        none: 'None',
        editedReel: 'Edited reel',
        originalClip: 'Original clip',
        reels: (n: number) => (n === 1 ? '1 reel' : `${n} reels`),
        photoCount: (n: number) => (n === 1 ? '1 photo' : `${n} photos`),
        stackPhotoCount: (n: number) => (n === 1 ? '1 stack photo' : `${n} stack photos`),
        updates: (n: number) => (n === 1 ? '1 update' : `${n} updates`),
        shareItems: (n: number) => (n === 1 ? 'Share 1 item' : `Share ${n} items`),
        pickSomething: 'Pick something to share',
        shareFailed: 'Could not share',
        nothingLoaded: 'None of the picked items could be loaded.',
    },

    /** components/scan/camera-chrome.tsx: what lies over the stack camera. */
    camera: {
        event: 'Event',
        goodAngle: 'good angle',
        tiltDown: 'tilt the phone down',
        tiltUp: 'tilt the phone up',
        /**
         * The framing check's reasons are the server's English. English titles the
         * banner with the reason's first sentence; the other languages title it
         * needsRetake and show the reason whole.
         */
        lastPhoto: (problem: string) => `Last photo: ${problem}`,
        needsRetake: 'Last photo needs a retake',
        dismissHint: 'Dismisses the message',
        modes: { chipFace: 'Chip face', stack: 'Stack', hand: 'Hand', type: 'Type' },
        tipTitle: 'Three things for a good count',
        tips: [
            'One row, side by side — no stacks hiding behind others',
            'Phone tilted about 30°, so the chip edges show',
            'The whole row inside the brackets',
        ],
        gotIt: 'Got it',
        dismissTip: 'Dismiss tip',
    },

    /** components/chip-reference.tsx: chip-face camera and chip cards. */
    chipSetup: {
        closeCamera: 'Close camera',
        cameraTitle: 'Photograph chip face',
        goodAngle: (deg: number) => `${deg}° — good angle`,
        pointDown: (deg: number) => `${deg}° — point down more`,
        cameraHint: 'Fill the frame · value must be visible',
        value: 'Value',
        color: 'Color',
        analyzing: 'Analyzing chip…',
        unreadable: 'Could not read chip — enter manually',
        failed: 'Analysis failed — enter manually',
        /** Digits as typed: the field reads it back with parseInt, so no grouping. */
        valuePlaceholder: 'e.g. 5000',
        colorPlaceholder: 'e.g. Yellow',
        new: 'New',
        removeChip: 'Remove chip',
        emptyTitle: 'No chips added yet',
        photographFirst: 'Photograph first chip',
        addAnother: 'Add another chip',
    },

    /** components/timeline/*: an event's timeline on Live and Event detail. */
    timeline: {
        filters: { all: 'All', stacks: 'Stacks', photos: 'Photos', reels: 'Reels', notes: 'Notes' },
        empty: 'Nothing here yet.',
        busted: 'Busted',
        stackTyped: 'Stack typed',
        stackScanned: 'Stack scanned',
        outOfChips: 'Out of chips',
        blindsUp: (small: string, big: string) => `Blinds up to ${small} / ${big}`,
        startedWith: (stack: string) => `Started with ${stack}`,
        started: 'Started',
        finished: 'Finished',
        won: 'Won',
        cashed: 'Cashed',
        /** "3rd of 1,850": the place as a number (for its ordinal) and formatted, and the field size formatted. */
        finishPlace: (n: number, place: string, of: string | null) => `${place}${ordinalSuffix(n)}${of ? ` of ${of}` : ''}`,
        photo: 'Photo',
        note: 'Note',
        handReel: 'Hand reel',
        reading: 'Reading the cards…',
        readFailed: 'Couldn’t read it',
        wonPot: 'Won the pot',
        lostPot: 'Lost the pot',
        splitPot: 'Split pot',
        vs: 'vs',
        /** A reel's title when it has no hook. */
        hand: 'Hand',
    },
};

export type ChipsMessages = typeof en;
