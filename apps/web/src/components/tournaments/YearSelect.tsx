'use client';

// src/components/tournaments/YearSelect.tsx
//
// The year filter over the Tournaments results (Figma 253:4830). It lives in
// the URL (?year=2026, ?year=all) like the game-type pills, so a filtered list
// can be linked and survives a reload. The page hands down the rest of its
// query so changing the year keeps the game-type filter.

import { useRouter } from 'next/navigation';

export function YearSelect({ years, value, query, className }: {
    years: number[];
    value: string;
    /** The page's other filters, kept as they are. */
    query: Record<string, string>;
    className?: string;
}) {
    const router = useRouter();

    function choose(year: string) {
        const next = new URLSearchParams(query);
        next.set('year', year);
        next.delete('more');
        router.push(`/tournaments?${next.toString()}`, { scroll: false });
    }

    return (
        <select className={`input ${className ?? ''}`} aria-label="Year" value={value} onChange={(e) => choose(e.target.value)}>
            <option value="all">All years</option>
            {years.map((y) => <option key={y} value={String(y)}>{y}</option>)}
        </select>
    );
}
