// app/lib/gateway-cost.ts
//
// What one AI Gateway call cost, from the gateway's own figure in the call's
// provider metadata — what we are billed, whatever the model's token pricing.

/** What the gateway says a call cost, in dollars; 0 when it doesn't. */
export function gatewayCost(meta: unknown): number {
    const g = (meta as { gateway?: { cost?: string | number; marketCost?: string | number } } | undefined)?.gateway;
    const v = Number(g?.cost ?? g?.marketCost ?? 0);
    return Number.isFinite(v) ? v : 0;
}
