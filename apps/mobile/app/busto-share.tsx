// app/busto-share.tsx
//
// The recap collage is now a template in the editor (app/editor.tsx). This
// route stays so existing links keep working.

import { Redirect, useLocalSearchParams } from 'expo-router';

export default function BustoShareRedirect() {
    const { eventId } = useLocalSearchParams<{ eventId?: string }>();
    return <Redirect href={{ pathname: '/editor', params: { template: 'recap', ...(eventId ? { eventId } : {}) } }} />;
}
