import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useState } from 'react';
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppProvider, useApp } from './src/context/AppContext';
import ErrorBoundary from './src/components/ErrorBoundary';
import AppNavigator from './src/navigation/AppNavigator';
import SubscriptionPaymentForm from './src/components/SubscriptionPaymentForm';
import CameraScannerModal from './src/components/CameraScannerModal';
import { registerBatchScanner, registerScannerFallback } from './src/lib/barcodeScanner';
import { View, Text, ActivityIndicator, Pressable, ScrollView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors } from './src/theme';
import { LanguageProvider, useT } from './src/lib/i18n';

const FLASH_STYLE = {
  success: { bg: '#0f766e', icon: 'checkmark-circle' as const },
  warning: { bg: colors.warning, icon: 'alert-circle' as const },
  error: { bg: colors.danger, icon: 'alert-circle' as const },
};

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
  const { loading, flash, clearFlash, offline, subscriptionWarning, subscriptionBlocked, catchErr } = useApp();
  const insets = useSafeAreaInsets();
  const [scannerResolve, setScannerResolve] = useState<((code: string | null) => void) | null>(null);
  const [batchScan, setBatchScan] = useState<{ onCode: (code: string) => void; onClose: () => void } | null>(null);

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
    if (!flash) return;
    const t = setTimeout(clearFlash, flash.type === 'error' ? 6000 : 3500);
    return () => clearTimeout(t);
  }, [flash, clearFlash]);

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
    <View style={{ flex: 1 }}>
      <StatusBar style="light" />
      <AppNavigator />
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
      {subscriptionWarning ? (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute', bottom: (insets.bottom || 10) + 8, left: 14, right: 14, zIndex: 290,
            backgroundColor: colors.warningSoft, borderColor: colors.warning, borderWidth: 1,
            borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, flexDirection: 'row', alignItems: 'center',
            elevation: 6,
          }}
        >
          <Ionicons name="alert-circle" size={18} color={colors.warning} style={{ marginRight: 8 }} />
          <Text style={{ flex: 1, color: colors.warning, fontWeight: '700', fontSize: 12 }}>
            {subscriptionWarning} Open Menu → Subscription to pay.
          </Text>
        </View>
      ) : null}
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
          <Text style={{ color: colors.warning, fontWeight: '700', fontSize: 12 }}>{t('offline_reconnecting')}</Text>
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
