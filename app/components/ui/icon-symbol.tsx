import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { SymbolWeight } from 'expo-symbols';
import { ComponentProps } from 'react';
import { OpaqueColorValue, Platform, type StyleProp, type TextStyle } from 'react-native';
import { SymbolView, SymbolViewProps } from 'expo-symbols';

type IconMapping = Record<string, ComponentProps<typeof MaterialIcons>['name']>;
export type IconSymbolName = keyof typeof MAPPING;

const MAPPING = {
  // Navigation
  'house.fill': 'home',
  'person.fill': 'person',
  'chevron.left': 'chevron-left',
  'chevron.right': 'chevron-right',
  'chevron.down': 'expand-more',
  'xmark': 'close',
  'plus': 'add',

  // Actions
  'paperplane.fill': 'send',
  'square.and.arrow.up': 'share',
  'trash': 'delete',
  'camera.fill': 'camera-alt',
  'checkmark': 'check',

  // Status / Info
  'exclamationmark.circle': 'error-outline',
  'questionmark.circle': 'help-outline',
  'circle.grid.3x3': 'grid-on',
  'trophy.fill': 'emoji-events',
  'arrow.triangle.2.circlepath.camera': 'flip-camera-ios',
  'message': 'chat-bubble-outline',
  'arrow.right.square': 'logout',
  'creditcard': 'credit-card',

  // Legacy
  'chevron.left.forwardslash.chevron.right': 'code',
} as IconMapping;

export function IconSymbol({
                             name,
                             size = 24,
                             color,
                             style,
                           }: {
  name: IconSymbolName;
  size?: number;
  color: string | OpaqueColorValue;
  style?: StyleProp<TextStyle>;
  weight?: SymbolWeight;
}) {
  if (Platform.OS === 'ios') {
    return (
        <SymbolView
            name={name as SymbolViewProps['name']}
            size={size}
            tintColor={color as string}
            style={style}
        />
    );
  }

  const materialName = MAPPING[name];
  if (!materialName) {
    console.warn(`IconSymbol: no mapping for "${name}"`);
    return <MaterialIcons color={color} size={size} name="help-outline" style={style} />;
  }

  return <MaterialIcons color={color} size={size} name={materialName} style={style} />;
}