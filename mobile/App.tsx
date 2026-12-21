import { StatusBar } from 'expo-status-bar';
import React, { useEffect } from 'react';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppProvider, useApp } from './src/context/AppContext';
import ErrorBoundary from './src/components/ErrorBoundary';
import AppNavigator from './src/navigation/AppNavigator';
import { View, Text, ActivityIndicator, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors } from './src/theme';

const FLASH_STYLE = {
  success: { bg: colors.primary, icon: 'checkmark-circle' as const },
  warning: { bg: colors.warning, icon: 'alert-circle' as const },
  error: { bg: colors.danger, icon: 'alert-circle' as const },
};

function Root() {
  const { loading, flash, clearFlash, offline } = useApp();
  const insets = useSafeAreaInsets();

  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(clearFlash, flash.type === 'error' ? 6000 : 3500);
    return () => clearTimeout(t);
  }, [flash, clearFlash]);

  if (loading) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg }}>
        <Text style={{ fontSize: 28, fontWeight: '800', color: colors.primary, marginBottom: 16 }}>
          JJ Fresh
        </Text>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }
  return (
    <View style={{ flex: 1 }}>
      <StatusBar style="light" />
      <AppNavigator />
      {offline ? (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute', top: (insets.top || 10) + 6, alignSelf: 'center', zIndex: 300,
            backgroundColor: colors.warningSoft, borderColor: colors.warning, borderWidth: 1,
            paddingHorizontal: 14, paddingVertical: 6, borderRadius: 20, flexDirection: 'row', alignItems: 'center',
          }}
        >
          <Ionicons name="cloud-offline-outline" size={14} color={colors.warning} style={{ marginRight: 6 }} />
          <Text style={{ color: colors.warning, fontWeight: '700', fontSize: 12 }}>Offline — reconnecting…</Text>
        </View>
      ) : null}
      {flash ? (
        <Pressable
          onPress={clearFlash}
          style={{
            position: 'absolute', top: (insets.top || 10) + 10, left: 14, right: 14, zIndex: 400,
            backgroundColor: FLASH_STYLE[flash.type].bg,
            borderRadius: 12, paddingVertical: 12, paddingHorizontal: 14,
            flexDirection: 'row', alignItems: 'center',
            elevation: 8, shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 8, shadowOffset: { width: 0, height: 2 },
          }}
        >
          <Ionicons name={FLASH_STYLE[flash.type].icon} size={20} color="#fff" style={{ marginRight: 8 }} />
          <Text style={{ color: '#fff', flex: 1, fontWeight: '600', fontSize: 14 }}>{flash.text}</Text>
          <Ionicons name="close" size={20} color="#fff" onPress={clearFlash} />
        </Pressable>
      ) : null}
    </View>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <AppProvider>
        <ErrorBoundary>
          <Root />
        </ErrorBoundary>
      </AppProvider>
    </SafeAreaProvider>
  );
}