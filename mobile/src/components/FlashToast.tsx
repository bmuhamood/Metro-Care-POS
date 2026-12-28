import React, { useEffect, useState } from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../theme';
import { FlashItem, publishFlash, subscribeFlash } from '../lib/flashStore';

const STYLE = {
  success: { bg: '#0f766e', icon: 'checkmark-circle' as const },
  warning: { bg: colors.warning, icon: 'alert-circle' as const },
  error: { bg: colors.danger, icon: 'alert-circle' as const },
};

/**
 * Modal-safe toast banner. Rendered both at the app root and inside open RN <Modal> sheets
 * so success/error feedback is never hidden behind a bottom sheet.
 * pointerEvents="box-none" on the wrapper means it never blocks form buttons underneath.
 */
export default function FlashToast({ topOffset }: { topOffset?: number }) {
  const insets = useSafeAreaInsets();
  const [item, setItem] = useState<FlashItem | null>(null);

  useEffect(() => subscribeFlash(setItem), []);

  useEffect(() => {
    if (!item) return;
    const t = setTimeout(() => publishFlash(null), item.type === 'error' ? 7000 : 4000);
    return () => clearTimeout(t);
  }, [item]);

  if (!item) return null;
  const s = STYLE[item.type] || STYLE.warning;

  return (
    <View
      pointerEvents="box-none"
      style={[StyleSheet.absoluteFill, { zIndex: 9999, elevation: 99 }]}
    >
      <Pressable
        onPress={() => publishFlash(null)}
        style={{
          position: 'absolute',
          top: topOffset ?? ((insets.top || 10) + 6),
          left: 12,
          right: 12,
          backgroundColor: s.bg,
          borderRadius: 12,
          paddingVertical: 11,
          paddingHorizontal: 13,
          flexDirection: 'row',
          alignItems: 'center',
          elevation: 100,
          shadowColor: '#000',
          shadowOpacity: 0.25,
          shadowRadius: 8,
          shadowOffset: { width: 0, height: 2 },
        }}
      >
        <Ionicons name={s.icon} size={20} color="#fff" style={{ marginRight: 8 }} />
        <Text style={{ color: '#fff', flex: 1, fontWeight: '600', fontSize: 13, lineHeight: 18 }}>{item.text}</Text>
        <Ionicons name="close" size={20} color="#fff" style={{ marginLeft: 6 }} />
      </Pressable>
    </View>
  );
}
