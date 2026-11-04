// app/snapshot-detail.tsx
//
// The story editor moved to app/editor.tsx, which also hosts the chart poster
// and the recap. This route stays so existing links keep working: the stack
// confirm flow, event history, and the App Store capture script
// (marketing/app-store/.../capture-app-screens.sh opens it with `&sheet=`).

import { Redirect, useLocalSearchParams } from 'expo-router';

export default function SnapshotDetailRedirect() {
    const { snapshotId, sheet } = useLocalSearchParams<{ snapshotId?: string; sheet?: string }>();
    return <Redirect href={{ pathname: '/editor', params: { template: 'story', ...(snapshotId ? { snapshotId } : {}), ...(sheet ? { sheet } : {}) } }} />;
}
