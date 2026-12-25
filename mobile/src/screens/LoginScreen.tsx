import React, { useState } from 'react';
import { View, Text, Image, Pressable, ScrollView, KeyboardAvoidingView, Platform, StyleSheet, TextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, usePalette } from '../theme';
import { Ionicons } from '@expo/vector-icons';
import { Input, Button, useThemeStyles, Row } from '../ui';
import { useApp } from '../context/AppContext';
import { useI18n } from '../lib/i18n';

export default function LoginScreen() {
  usePalette();
  const styles = makeStyles();
  const input = useThemeStyles();
  const { login, data } = useApp();
  const { lang, setLang, t } = useI18n();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async () => {
    if (!username.trim() || !password) { setError(t('enter_phone_password')); return; }
    setBusy(true);
    setError('');
    try {
      await login(username.trim(), password);
    } catch (e) {
      setError(e instanceof Error ? e.message : t('error'));
    } finally {
      setBusy(false);
    }
  };

  const s = data.settings;

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: 24 }} keyboardShouldPersistTaps="handled">
          <View style={{ alignItems: 'center', marginBottom: 32 }}>
            {s.logoUrl ? (
              <Image source={{ uri: s.logoUrl }} style={{ width: 96, height: 96, borderRadius: 24, marginBottom: 14 }} resizeMode="contain" />
            ) : (
              <View style={{ width: 96, height: 96, borderRadius: 24, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', marginBottom: 14 }}>
                <Text style={{ fontSize: 38, fontWeight: '900', color: '#fff', letterSpacing: 1 }}>MC</Text>
              </View>
            )}
            <Text style={{ fontSize: 24, fontWeight: '800', color: colors.text }}>{s.businessName || 'Metro Care POS'}</Text>
            <Text style={{ color: colors.sub, marginTop: 4 }}>{t('sign_in_account')}</Text>
          </View>

          <View style={{ marginBottom: 14 }}>
            <Text style={{ color: colors.sub, fontSize: 12, marginBottom: 8, fontWeight: '700' }}>{t('language')}</Text>
            <Row>
              <Pressable onPress={() => setLang('en')} style={{ flex: 1, marginRight: 6, paddingVertical: 10, borderRadius: 10, borderWidth: 1, borderColor: lang === 'en' ? colors.primary : colors.border, backgroundColor: lang === 'en' ? colors.primarySoft : colors.card, alignItems: 'center' }}>
                <Text style={{ color: lang === 'en' ? colors.primary : colors.text, fontWeight: '700' }}>English</Text>
              </Pressable>
              <Pressable onPress={() => setLang('lg')} style={{ flex: 1, marginLeft: 6, paddingVertical: 10, borderRadius: 10, borderWidth: 1, borderColor: lang === 'lg' ? colors.primary : colors.border, backgroundColor: lang === 'lg' ? colors.primarySoft : colors.card, alignItems: 'center' }}>
                <Text style={{ color: lang === 'lg' ? colors.primary : colors.text, fontWeight: '700' }}>Luganda</Text>
              </Pressable>
            </Row>
          </View>

          <Input label={t('mobile_number')} value={username} onChangeText={setUsername} autoCapitalize="none" placeholder="e.g. 0700000000" keyboardType="phone-pad" />
          <View style={{ marginBottom: 12 }}>
            <Text style={input.label}>{t('password')}</Text>
            <View style={[input.input, { flexDirection: 'row', alignItems: 'center' }]}>
              <TextInput
                placeholderTextColor={colors.muted}
                value={password}
                onChangeText={setPassword}
                secureTextEntry={!showPw}
                placeholder={t('enter_password')}
                autoCapitalize="none"
                style={{ flex: 1, padding: 0, color: colors.text, fontSize: 15 }}
              />
              <Pressable onPress={() => setShowPw((v) => !v)} hitSlop={8}>
                <Ionicons name={showPw ? 'eye-off-outline' : 'eye-outline'} size={20} color={colors.sub} />
              </Pressable>
            </View>
          </View>
          {error ? <Text style={{ color: colors.danger, marginBottom: 8 }}>{error}</Text> : null}
          <Button label={t('login')} onPress={submit} loading={busy} icon="log-in-outline" />
          <Text style={{ textAlign: 'center', color: colors.muted, marginTop: 24, fontSize: 12 }}>
            {t('data_safe_cloud')} {t('forgot_password_contact_admin')}
          </Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const makeStyles = () => StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
});
