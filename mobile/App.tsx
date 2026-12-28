import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useState } from 'react';
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppProvider, useApp } from './src/context/AppContext';
import ErrorBoundary from './src/components/ErrorBoundary';
import AppNavigator from './src/navigation/AppNavigator';
import SubscriptionPaymentForm from './src/components/SubscriptionPaymentForm';
import CameraScannerModal from './src/components/CameraScannerModal';
import FlashToast from './src/components/FlashToast';
import { navigationRef } from './src/navigation/navigationRef';
import { registerBatchScanner, registerScannerFallback } from './src/lib/barcodeScanner';
import { View, Text, ActivityIndicator, Pressable, ScrollView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors } from './src/theme';
import { LanguageProvider, useT } from './src/lib/i18n';

const SUB_DISMISS_KEY = 'mcpos-sub-warning-dismissed';
const todayKey = () => new Date().toISOString().slice(0, 10);

function SubscriptionGate() {
  const { refreshSubscription, logout } = useApp();
  const t = useT();
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView contentContainerStyle={{ padding: 18, paddingBottom: 40 }}>
          <View style={{ alignItems: 'center', marginBottom: 12 }}>
            <View style={{ width: 62, height: 62, borderRadius: 18, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name="lock-closed" size={28} color="#fff" />
            </View>
            <Text style={{ fontSize: 21, fontWeight: '800', color: colors.primary, marginTop: 12 }}>{t('subscription_ended')}</Text>
            <Text style={{ color: colors.sub, textAlign: 'center', marginTop: 6, fontSize: 13 }}>
              {t('subscription_ended_msg')}
            </Text>
          </View>
          <SubscriptionPaymentForm />
          <Pressable
            onPress={() => void refreshSubscription()}
            style={{ alignSelf: 'center', paddingVertical: 12, marginTop: 6 }}
          >
            <Text style={{ color: colors.primary, fontWeight: '700' }}>{t('already_paid_check')}</Text>
          </Pressable>
          <Pressable onPress={logout} style={{ alignSelf: 'center', paddingVertical: 8 }}>
            <Text style={{ color: colors.sub }}>{t('logout')}</Text>
          </Pressable>
        </ScrollView>
    </SafeAreaView>
  );
}

function Root() {
  const { loading, offline, subscriptionWarning, subscriptionBlocked, catchErr } = useApp();
  const insets = useSafeAreaInsets();
  const [scannerResolve, setScannerResolve] = useState<((code: string | null) => void) | null>(null);
  const [batchScan, setBatchScan] = useState<{ onCode: (code: string) => void; onClose: () => void } | null>(null);
  const [dismissedTag, setDismissedTag] = useState<string | null>(null);

  const warningTag = subscriptionWarning ? `${todayKey()}|${subscriptionWarning}` : null;
  useEffect(() => {
    AsyncStorage.getItem(SUB_DISMISS_KEY).then((v) => { if (v) setDismissedTag(v); }).catch(() => {});
  }, []);

  const showSubBanner = !!subscriptionWarning && dismissedTag !== warningTag;
  const dismissSubWarning = () => {
    if (!warningTag) return;
    setDismissedTag(warningTag);
    AsyncStorage.setItem(SUB_DISMISS_KEY, warningTag).catch(() => {});
  };
  const openSubscription = () => {
    if (navigationRef.isReady()) {
      navigationRef.navigate('Subscription');
      dismissSubWarning();
    }
  };

  useEffect(() => {
    registerScannerFallback(() => new Promise<string | null>((resolve) => setScannerResolve(() => resolve)));
    registerBatchScanner((onCode, onClose) => setBatchScan({ onCode, onClose }));
    return () => {
      registerScannerFallback(null);
      registerBatchScanner(null);
    };
  }, []);

  const finishFallbackScan = (code: string | null) => {
    scannerResolve?.(code);
    setScannerResolve(null);
  };

  useEffect(() => {
    const g: any = globalThis as any;
    const original = g.ErrorUtils?.getGlobalHandler?.();
    if (g.ErrorUtils?.setGlobalHandler) {
      g.ErrorUtils.setGlobalHandler((error: any, isFatal: boolean) => {
        catchErr(error, isFatal ? 'A system problem occurred' : 'Something went wrong');
        original?.(error, isFatal);
      });
    }
    const onRejection = (event: any) => {
      catchErr(event?.reason || 'Unexpected error', 'System failure');
    };
    g.addEventListener?.('unhandledrejection', onRejection);
    return () => {
      if (original && g.ErrorUtils?.setGlobalHandler) g.ErrorUtils.setGlobalHandler(original);
      g.removeEventListener?.('unhandledrejection', onRejection);
    };
  }, [catchErr]);

  const t = useT();
  if (loading) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary }}>
        <Text style={{ fontSize: 28, fontWeight: '900', color: '#fff', marginBottom: 6 }}>Metro Care POS</Text>
        <Text style={{ color: '#c7d8ee', marginBottom: 18, fontSize: 13 }}>{t('loading_business')}</Text>
        <ActivityIndicator color="#fff" />
      </View>
    );
  }

  if (subscriptionBlocked) return <SubscriptionGate />;

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <StatusBar style="light" />
      {showSubBanner && subscriptionWarning ? (
        // In normal layout flow at the TOP of the screen: never covers bottom tabs,
        // phone navigation buttons, or Save buttons.
        <View style={{ backgroundColor: colors.primary, paddingTop: insets.top || 24 }}>
          <View
            style={{
              backgroundColor: colors.warningSoft, borderBottomColor: colors.warning, borderBottomWidth: 1,
              paddingHorizontal: 12, paddingVertical: 8, flexDirection: 'row', alignItems: 'center',
            }}
          >
            <Ionicons name="alert-circle" size={18} color={colors.warning} style={{ marginRight: 8 }} />
            <Pressable onPress={openSubscription} style={{ flex: 1 }} hitSlop={4}>
              <Text style={{ color: colors.text, fontWeight: '700', fontSize: 12, lineHeight: 17 }}>{subscriptionWarning}</Text>
              <Text style={{ color: colors.sub, fontWeight: '700', fontSize: 11, marginTop: 2 }}>Tap to open Subscription</Text>
            </Pressable>
            <Pressable onPress={dismissSubWarning} hitSlop={12} accessibilityLabel="Close subscription warning" style={{ padding: 6, marginLeft: 6 }}>
              <Ionicons name="close" size={20} color={colors.text} />
            </Pressable>
          </View>
        </View>
      ) : null}
      <View style={{ flex: 1 }}>
        <AppNavigator />
      </View>
      <CameraScannerModal
        visible={!!scannerResolve}
        onScan={(code) => finishFallbackScan(code)}
        onClose={() => finishFallbackScan(null)}
      />
      <CameraScannerModal
        visible={!!batchScan}
        continuous
        onScan={(code) => batchScan?.onCode(code)}
        onClose={() => { batchScan?.onClose(); setBatchScan(null); }}
      />
      {offline ? (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute', top: showSubBanner ? (insets.top || 24) + 66 : (insets.top || 10) + 6, alignSelf: 'center', zIndex: 300,
            backgroundColor: colors.warningSoft, borderColor: colors.warning, borderWidth: 1,
            paddingHorizontal: 14, paddingVertical: 6, borderRadius: 20, flexDirection: 'row', alignItems: 'center',
          }}
        >
          <Ionicons name="cloud-offline-outline" size={14} color={colors.warning} style={{ marginRight: 6 }} />
          <Text style={{ color: colors.warning, fontWeight: '700', fontSize: 12 }}>{t('offline_reconnecting')}</Text>
        </View>
      ) : null}
      <FlashToast />
    </View>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <LanguageProvider>
        <AppProvider>
          <ErrorBoundary>
            <Root />
          </ErrorBoundary>
        </AppProvider>
      </LanguageProvider>
    </SafeAreaProvider>
  );
}
