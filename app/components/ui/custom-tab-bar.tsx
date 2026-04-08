// components/custom-tab-bar.tsx
import React, {useRef} from 'react';
import {View, Pressable, StyleSheet, Dimensions, Animated} from 'react-native';
import {BottomTabBarProps} from '@react-navigation/bottom-tabs';
import Svg, {Path} from 'react-native-svg';
import {useRouter} from 'expo-router';
import {IconSymbol} from '@/components/ui/icon-symbol';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {useColorScheme} from '@/hooks/use-color-scheme';
import {Colors} from '@/constants/theme';
import * as Haptics from 'expo-haptics';

const {width: SCREEN_WIDTH} = Dimensions.get('window');
const TAB_BAR_HEIGHT = 48;
const FAB_SIZE = 56;
const NOTCH_RADIUS = FAB_SIZE / 2 + 9;
const RAMP = 20;
const LIFT = 18;
const HALF_CHORD = Math.sqrt(NOTCH_RADIUS ** 2 - LIFT ** 2);
const ARC_DEPTH = NOTCH_RADIUS - LIFT;
const DEPTH_OFFSET = 5; // how tall the "coin" depth is

function getTabBarPath(width: number, height: number) {
    const mid = width / 2;
    const r = NOTCH_RADIUS;
    const hc = HALF_CHORD;
    const d = ARC_DEPTH;

    return `
    M 0 0
    L ${mid - hc - RAMP} 0
    Q ${mid - hc} 0 ${mid - hc} ${d}
    A ${r} ${r} 0 0 0 ${mid + hc} ${d}
    Q ${mid + hc} 0 ${mid + hc + RAMP} 0
    L ${width} 0
    L ${width} ${height}
    L 0 ${height}
    Z
  `;
}

const TAB_CONFIG = [
    {name: 'index', icon: 'house.fill'},
    {name: 'profile', icon: 'person.fill'},
];

export function CustomTabBar({state, navigation}: BottomTabBarProps) {
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const colorScheme = useColorScheme();
    const totalHeight = TAB_BAR_HEIGHT + insets.bottom;

    const isDark = colorScheme === 'dark';
    const barColor = isDark ? '#1e211e' : '#efefef';
    const activeColor = '#D4E815';
    const inactiveColor = isDark ? Colors.dark.tabIconDefault : Colors.light.tabIconDefault;

    // Animated value: 0 = resting, 1 = pressed
    const pressAnim = useRef(new Animated.Value(0)).current;

    const handleFabPressIn = () => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
        Animated.spring(pressAnim, {
            toValue: 1,
            useNativeDriver: true,
            speed: 40,
            bounciness: 0,
        }).start();
    };

    const handleFabPressOut = () => {
        Animated.spring(pressAnim, {
            toValue: 0,
            useNativeDriver: true,
            speed: 30,
            bounciness: 4,
        }).start();
    };

    const handleFabPress = () => {
        router.push('/chipstack-modal');
    };

    // FAB translates DOWN by DEPTH_OFFSET when pressed (sinks into the depth layer)
    const fabTranslateY = pressAnim.interpolate({
        inputRange: [0, 1],
        outputRange: [0, DEPTH_OFFSET],
    });

    // Depth layer shrinks to invisible height when pressed
    const depthTranslateY = pressAnim.interpolate({
        inputRange: [0, 1],
        outputRange: [DEPTH_OFFSET, 0],
    });
    const depthOpacity = pressAnim.interpolate({
        inputRange: [0, 1],
        outputRange: [1, 0],
    });

    const visibleRoutes = state.routes.filter((r) =>
        TAB_CONFIG.some((t) => t.name === r.name)
    );

    function renderTab(route: (typeof visibleRoutes)[0]) {
        const config = TAB_CONFIG.find((t) => t.name === route.name);
        if (!config) return null;
        const isFocused = state.index === state.routes.findIndex((r) => r.name === route.name);

        return (
            <Pressable
                key={route.key}
                style={styles.tab}
                onPress={() => navigation.navigate(route.name)}
            >
                <IconSymbol
                    size={26}
                    name={config.icon}
                    color={isFocused ? activeColor : inactiveColor}
                />
            </Pressable>
        );
    }

    const fabTop = -(FAB_SIZE / 2) + 2;

    return (
        <View style={[styles.container, {height: totalHeight}]}>
            <Svg width={SCREEN_WIDTH} height={totalHeight} style={StyleSheet.absoluteFill}>
                <Path d={getTabBarPath(SCREEN_WIDTH, totalHeight)} fill={barColor} />
            </Svg>

            <View style={[styles.fabWrapper, {top: fabTop}]}>
                {/* Depth "coin" — fades+slides away on press */}
                <Animated.View
                    style={[
                        styles.fabDepth,
                        {
                            transform: [{translateY: depthTranslateY}],
                            opacity: depthOpacity,
                        },
                    ]}
                />
                {/* FAB slides down on press to sit flush with depth layer */}
                <Animated.View style={{transform: [{translateY: fabTranslateY}]}}>
                    <Pressable
                        style={styles.fab}
                        onPress={handleFabPress}
                        onPressIn={handleFabPressIn}
                        onPressOut={handleFabPressOut}
                    >
                        <IconSymbol size={28} name="plus" color="#000" />
                    </Pressable>
                </Animated.View>
            </View>

            <View style={[styles.tabRow, {marginBottom: insets.bottom}]}>
                {visibleRoutes[0] && renderTab(visibleRoutes[0])}
                <View style={{width: (HALF_CHORD + RAMP) * 2}} />
                {visibleRoutes[1] && renderTab(visibleRoutes[1])}
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    container: {
        position: 'absolute',
        bottom: 0,
        left: 0,
        right: 0,
    },
    fabWrapper: {
        position: 'absolute',
        left: SCREEN_WIDTH / 2 - FAB_SIZE / 2,
        zIndex: 10,
        alignItems: 'center',
    },
    fabDepth: {
        position: 'absolute',
        top: 0,
        width: FAB_SIZE,
        height: FAB_SIZE,
        borderRadius: FAB_SIZE / 2,
        backgroundColor: '#8aac00',
    },
    fab: {
        width: FAB_SIZE,
        height: FAB_SIZE,
        borderRadius: FAB_SIZE / 2,
        backgroundColor: '#D4E815',
        justifyContent: 'center',
        alignItems: 'center',
        shadowColor: '#000',
        shadowOffset: {width: 0, height: 4},
        shadowOpacity: 0.35,
        shadowRadius: 6,
        elevation: 10,
    },
    tabRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        height: TAB_BAR_HEIGHT,
        paddingHorizontal: 24,
    },
    tab: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
    },
});