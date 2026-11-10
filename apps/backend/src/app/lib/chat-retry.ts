// app/lib/chat-retry.ts
//
// The chats answer in a schema (Output.object). Now and then the model's
// answer doesn't fit it — a required field missing, the JSON cut short — and
// the AI SDK throws NoObjectGeneratedError ("No object generated: response
// did not match schema"). Their fields are loose (end-card-chat `loose`), so a
// wrong value alone no longer does it, and the rest rarely happens twice
// running: the chat asks once more before giving up, and logs how the answer
// that didn't fit began, to see why.

import { NoObjectGeneratedError } from 'ai';

/** `call`, and once more if its answer didn't fit the schema. */
export async function onceMoreIfUnfit<T>(label: string, call: () => Promise<T>): Promise<T> {
    try {
        return await call();
    } catch (e) {
        if (!NoObjectGeneratedError.isInstance(e)) throw e;
        console.warn(`[${label}] the answer didn't fit the schema (${e.finishReason ?? 'no finish reason'}); asking once more. It began: ${e.text?.slice(0, 600) ?? '(no text)'}`);
        return await call();
    }
}

/**
 * What a chat route answers when it fails: never the SDK's own message, which
 * means nothing to a player. Every one of these is worth trying again, and the
 * apps offer to.
 */
export function chatFailure(label: string, e: unknown): Response {
    console.error(`[${label}]`, e);
    const unfit = NoObjectGeneratedError.isInstance(e);
    return Response.json({
        error: unfit ? 'Ask couldn’t work that one out. Try again, or say it another way.' : 'Ask couldn’t answer just now. Try again in a moment.',
        retry: true,
    }, { status: 502 });
}
