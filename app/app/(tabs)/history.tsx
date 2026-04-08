// app/(tabs)/history.tsx and profile.tsx
import { View } from 'react-native';
import { ThemedText } from '@/components/themed-text';

export default function HistoryScreen() {
    return (
        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
            <ThemedText>History</ThemedText>
        </View>
    );
}