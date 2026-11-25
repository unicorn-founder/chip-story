// src/lib/stills.ts
//
// The images made from a tournament (event_stills, supabase/app/migrations/
// 20261124120000_event_stills.sql): a Stack story poster or a Stack update,
// drawn in the browser. Where they're kept, shared by the browser that
// uploads them and the server that lists them.
//
//   stills/{user_id}/{event_id}/{still_id}.png        the image, as saved
//   stills/{user_id}/{event_id}/{still_id}.thumb.jpg  360 wide, for the library grid

export const STILLS_BUCKET = 'stills';

export type StillKind = 'stack_story' | 'stack_update';

/** A row of event_stills. */
export interface Still {
    id: string;
    event_id: string;
    kind: StillKind;
    snapshot_id: string | null;
    /** The PNG in the stills bucket; null when its upload failed. */
    path: string | null;
    created_at: string;
}

export const STILL_LABEL: Record<StillKind, string> = { stack_story: 'Stack story', stack_update: 'Stack update' };
export const STILL_FORMAT: Record<StillKind, '4:5' | '9:16'> = { stack_story: '4:5', stack_update: '9:16' };

export const stillPath = (userId: string, eventId: string, stillId: string) => `${userId}/${eventId}/${stillId}.png`;
export const thumbPath = (path: string) => path.replace(/\.png$/, '.thumb.jpg');

/** A still as the Reels library shows it. */
export interface LibraryStill {
    id: string;
    eventId: string;
    kind: StillKind;
    format: '4:5' | '9:16';
    /** "Stack update · 68,200", "Stack story, Main Event". */
    title: string;
    eventName: string;
    /** The big number drawn on it, for the stand-in when there's no image to show. */
    headline: string | null;
    createdAt: string;
    /** Signed for an hour; null in demo mode or when signing failed. */
    thumbUrl: string | null;
    url: string | null;
    fileName: string;
}
