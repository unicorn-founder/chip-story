// app/event-chart-share.tsx
//
// The stack chart poster is now a template in the editor (app/editor.tsx).
// This route stays so existing links keep working.

import { Redirect, useLocalSearchParams } from 'expo-router';

export default function EventChartShareRedirect() {
    const { id } = useLocalSearchParams<{ id?: string }>();
    return <Redirect href={{ pathname: '/editor', params: { template: 'chart', ...(id ? { eventId: id } : {}) } }} />;
}
