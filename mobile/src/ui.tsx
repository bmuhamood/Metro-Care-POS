import React from 'react';
import {
  View, Text, TextInput, TextInputProps, Pressable, ScrollView, Modal, ActivityIndicator,
  StyleSheet, RefreshControl, useWindowDimensions, KeyboardAvoidingView, Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { colors, usePalette } from './theme';
import FlashToast from './components/FlashToast';

export function useThemeStyles() {
  usePalette();
  return makeStyles();
}

export function Screen({ children, refresh, refreshing, onRefresh }: {
  children: React.ReactNode; refresh?: boolean; refreshing?: boolean; onRefresh?: () => void;
}) {
  const styles = useThemeStyles();
  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
        keyboardShouldPersistTaps="handled"
        refreshControl={refresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={colors.primary} /> : undefined}
      >
        {children}
      </ScrollView>
    </SafeAreaView>
  );
}

/** Consistent navy page header used across all screens. */
export function PageHeader({ title, subtitle, right }: { title: string; subtitle?: string; right?: React.ReactNode }) {
  return (
    <View style={{ marginBottom: 14 }}>
      <Row style={{ justifyContent: 'space-between' }}>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 22, fontWeight: '800', color: colors.primary, letterSpacing: -0.4 }}>{title}</Text>
          {subtitle ? <Text style={{ fontSize: 12, color: colors.sub, marginTop: 2 }}>{subtitle}</Text> : null}
        </View>
        {right}
      </Row>
      <View style={{ height: 3, width: 42, backgroundColor: colors.primary, borderRadius: 2, marginTop: 8 }} />
    </View>
  );
}

/** Search field for every list screen. */
export function SearchBar({ value, onChange, placeholder = 'Search...', onSubmit }: {
  value: string; onChange: (v: string) => void; placeholder?: string; onSubmit?: (v: string) => void;
}) {
  const styles = useThemeStyles();
  return (
    <View style={[styles.input, { flexDirection: 'row', alignItems: 'center', marginBottom: 10, paddingVertical: 8 }]}>
      <Ionicons name="search-outline" size={18} color={colors.sub} style={{ marginRight: 8 }} />
      <TextInput
        value={value}
        onChangeText={onChange}
        onSubmitEditing={onSubmit ? () => onSubmit(value) : undefined}
        placeholder={placeholder}
        placeholderTextColor={colors.muted}
        returnKeyType={onSubmit ? 'go' : 'search'}
        style={{ flex: 1, color: colors.text, fontSize: 14, padding: 0 }}
      />
      {value ? (
        <Pressable onPress={() => onChange('')} hitSlop={8}>
          <Ionicons name="close-circle" size={18} color={colors.sub} />
        </Pressable>
      ) : null}
    </View>
  );
}

/** Horizontal filter chips for list screens. */
export function FilterChips<T extends string>({ items, value, onChange }: {
  items: { id: T; label: string }[]; value: T; onChange: (v: T) => void;
}) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }} contentContainerStyle={{ paddingRight: 16 }}>
      {items.map((it) => (
        <Pressable
          key={it.id}
          onPress={() => onChange(it.id)}
          style={{
            paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20, marginRight: 8,
            backgroundColor: value === it.id ? colors.primary : colors.card,
            borderWidth: 1, borderColor: value === it.id ? colors.primary : colors.border,
          }}
        >
          <Text style={{ color: value === it.id ? '#fff' : colors.sub, fontWeight: '700', fontSize: 12 }}>{it.label}</Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

/** Contextual guidance banner to prevent cashier mistakes. */
export function InfoBanner({ text, tone = 'info', icon }: {
  text: string; tone?: 'info' | 'success' | 'warning' | 'danger'; icon?: keyof typeof Ionicons.glyphMap;
}) {
  const map = {
    info: { bg: colors.primarySoft, fg: colors.primaryDark, ic: 'information-circle-outline' as const },
    success: { bg: '#e6f6ee', fg: '#0f766e', ic: 'checkmark-circle-outline' as const },
    warning: { bg: colors.warningSoft, fg: colors.warning, ic: 'alert-circle-outline' as const },
    danger: { bg: colors.dangerSoft, fg: colors.danger, ic: 'warning-outline' as const },
  };
  const t = map[tone];
  return (
    <View style={{ backgroundColor: t.bg, borderRadius: 12, padding: 11, marginBottom: 12, flexDirection: 'row', alignItems: 'flex-start', borderWidth: 1, borderColor: t.fg + '33' }}>
      <Ionicons name={icon || t.ic} size={17} color={t.fg} style={{ marginRight: 8, marginTop: 1 }} />
      <Text style={{ flex: 1, color: t.fg, fontSize: 12, fontWeight: '600', lineHeight: 17 }}>{text}</Text>
    </View>
  );
}

/** Confirmation modal for destructive or important actions. */
export function ConfirmModal({ visible, title, message, confirmLabel = 'Confirm', tone = 'danger', onConfirm, onCancel, busy }: {
  visible: boolean; title: string; message: string; confirmLabel?: string; tone?: 'danger' | 'primary';
  onConfirm: () => void; onCancel: () => void; busy?: boolean;
}) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(11,21,36,0.6)', padding: 22 }}>
        <View style={{ backgroundColor: colors.card, borderRadius: 18, padding: 20, width: '100%' }}>
          <Row>
            <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: tone === 'danger' ? colors.dangerSoft : colors.primarySoft, alignItems: 'center', justifyContent: 'center', marginRight: 12 }}>
              <Ionicons name={tone === 'danger' ? 'warning-outline' : 'help-circle-outline'} size={22} color={tone === 'danger' ? colors.danger : colors.primary} />
            </View>
            <Text style={{ flex: 1, fontSize: 17, fontWeight: '800', color: colors.text }}>{title}</Text>
          </Row>
          <Text style={{ color: colors.sub, fontSize: 14, lineHeight: 20, marginTop: 12 }}>{message}</Text>
          <Row style={{ marginTop: 18 }}>
            <View style={{ flex: 1, marginRight: 6 }}>
              <Button label="Cancel" variant="outline" onPress={onCancel} />
            </View>
            <View style={{ flex: 1, marginLeft: 6 }}>
              <Button label={confirmLabel} variant={tone === 'danger' ? 'danger' : 'primary'} onPress={onConfirm} loading={busy} />
            </View>
          </Row>
        </View>
        <FlashToast topOffset={24} />
      </View>
    </Modal>
  );
}

export function Row({ children, style }: { children: React.ReactNode; style?: any }) {
  return <View style={[{ flexDirection: 'row', alignItems: 'center' }, style]}>{children}</View>;
}

export function Card({ children, style }: { children: React.ReactNode; style?: any }) {
  const styles = useThemeStyles();
  return <View style={[styles.card, style]}>{children}</View>;
}

export function StatCard({ label, value, icon, color = colors.primary, onPress }: {
  label: string; value: string; icon: keyof typeof Ionicons.glyphMap; color?: string; onPress?: () => void;
}) {
  const styles = useThemeStyles();
  return (
    <Pressable onPress={onPress} style={[styles.stat, { borderLeftColor: color }]}>
      <Row>
        <Ionicons name={icon} size={18} color={color} />
        <Text style={[styles.statValue, { color }]} numberOfLines={1}>{value}</Text>
      </Row>
      <Text style={styles.statLabel}>{label}</Text>
    </Pressable>
  );
}

export function Button({ label, onPress, variant = 'primary', disabled, loading, icon, style }: {
  label: string; onPress?: () => void; variant?: 'primary' | 'outline' | 'danger' | 'subtle' | 'success';
  disabled?: boolean; loading?: boolean; icon?: keyof typeof Ionicons.glyphMap; style?: any;
}) {
  const styles = useThemeStyles();
  const solid = variant === 'primary' || variant === 'danger' || variant === 'success';
  const bg = variant === 'primary' ? colors.primary : variant === 'danger' ? colors.danger : variant === 'success' ? '#0f766e' : 'transparent';
  const bgDis = solid ? colors.primarySoft : colors.border;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      style={[styles.btn, { backgroundColor: disabled ? bgDis : bg, borderWidth: variant === 'outline' || variant === 'subtle' ? 1 : 0, borderColor: variant === 'outline' ? colors.primary : colors.border }, style]}
    >
      {loading ? <ActivityIndicator color={solid ? '#fff' : colors.primary} /> :
        <Row>
          {icon ? <Ionicons name={icon} size={18} color={solid ? '#fff' : colors.primary} style={{ marginRight: 8 }} /> : null}
          <Text style={{ color: solid ? '#fff' : variant === 'outline' ? colors.primary : colors.text, fontWeight: '700', fontSize: 14 }} numberOfLines={1}>{label}</Text>
        </Row>}
    </Pressable>
  );
}

export function Input(props: TextInputProps & { label?: string }) {
  const styles = useThemeStyles();
  const { label, ...rest } = props;
  return (
    <View style={{ marginBottom: 12 }}>
      {label ? <Text style={styles.label}>{label}</Text> : null}
      <TextInput
        placeholderTextColor={colors.muted}
        {...rest}
        style={[styles.input, props.style]}
      />
    </View>
  );
}

export function Picker({ label, value, options, onChange }: {
  label: string; value: string; options: { label: string; value: string }[]; onChange: (v: string) => void;
}) {
  const styles = useThemeStyles();
  const [open, setOpen] = React.useState(false);
  const current = options.find((o) => o.value === value);
  return (
    <View style={{ marginBottom: 12 }}>
      <Text style={styles.label}>{label}</Text>
      <Pressable
        onPress={() => setOpen((o) => !o)}
        style={[styles.input, { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }]}
      >
        <Text style={{ fontSize: 15, color: current ? colors.text : colors.muted, flex: 1 }}>
          {current ? current.label : 'Select...'}
        </Text>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={colors.sub} />
      </Pressable>
      {open ? (
        <View style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 10, marginTop: 4, overflow: 'hidden' }}>
          {options.map((o) => (
            <Pressable
              key={o.value}
              onPress={() => { onChange(o.value); setOpen(false); }}
              style={{ paddingVertical: 12, paddingHorizontal: 14, backgroundColor: o.value === value ? colors.primarySoft : colors.card, borderBottomWidth: 1, borderBottomColor: colors.border }}
            >
              <Text style={{ fontSize: 15, color: o.value === value ? colors.primary : colors.text, fontWeight: o.value === value ? '700' : '400' }}>{o.label}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}

export function ListItem({ title, subtitle, right, onPress, icon }: {
  title: string; subtitle?: string; right?: React.ReactNode; onPress?: () => void; icon?: keyof typeof Ionicons.glyphMap;
}) {
  const styles = useThemeStyles();
  return (
    <Pressable onPress={onPress} style={styles.item}>
      <View style={{ flex: 1 }}>
        <Row>
          {icon ? <Ionicons name={icon} size={16} color={colors.primary} style={{ marginRight: 8 }} /> : null}
          <Text style={{ fontWeight: '700', color: colors.text, fontSize: 15, flex: 1 }} numberOfLines={1}>{title}</Text>
        </Row>
        {subtitle ? <Text style={{ color: colors.sub, fontSize: 13, marginTop: 2 }} numberOfLines={2}>{subtitle}</Text> : null}
      </View>
      {right}
    </Pressable>
  );
}

export function Badge({ label, color = colors.primary, soft }: { label: string; color?: string; soft?: boolean }) {
  return (
    <View style={{ backgroundColor: soft ? color + '22' : color, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 20, alignSelf: 'flex-start' }}>
      <Text style={{ color: soft ? color : '#fff', fontSize: 11, fontWeight: '700' }}>{label}</Text>
    </View>
  );
}

export function SectionTitle({ title, action }: { title: string; action?: React.ReactNode }) {
  return (
    <Row style={{ justifyContent: 'space-between', marginBottom: 10, marginTop: 6 }}>
      <Text style={{ fontSize: 15, fontWeight: '800', color: colors.primary }}>{title.toUpperCase()}</Text>
      {action}
    </Row>
  );
}

export function Empty({ text = 'Nothing here yet', icon = 'file-tray-outline' }: { text?: string; icon?: keyof typeof Ionicons.glyphMap }) {
  return (
    <View style={{ alignItems: 'center', paddingVertical: 36 }}>
      <Ionicons name={icon} size={44} color={colors.muted} />
      <Text style={{ color: colors.sub, marginTop: 10 }}>{text}</Text>
    </View>
  );
}

export function Sheet({ visible, title, children, onClose }: {
  visible: boolean; title: string; children: React.ReactNode; onClose: () => void;
}) {
  const styles = useThemeStyles();
  const { height } = useWindowDimensions();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <Pressable style={{ flex: 1, backgroundColor: 'rgba(11,21,36,0.55)' }} onPress={onClose} />
        <View style={[styles.sheet, { maxHeight: height * 0.85 }]}>
          <View style={styles.sheetHeader}>
            <Text style={{ fontSize: 17, fontWeight: '800', color: colors.primary }}>{title}</Text>
            <Pressable onPress={onClose} hitSlop={10}><Ionicons name="close" size={22} color={colors.sub} /></Pressable>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, paddingBottom: 32 }}>
            {children}
          </ScrollView>
        </View>
        <FlashToast topOffset={12} />
      </KeyboardAvoidingView>
    </Modal>
  );
}

export function Divider() {
  return <View style={{ height: 1, backgroundColor: colors.border, marginVertical: 12 }} />;
}

const makeStyles = () => StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  card: { backgroundColor: colors.card, borderRadius: 14, padding: 14, marginBottom: 12, borderWidth: 1, borderColor: colors.border, shadowColor: '#0f1f33', shadowOpacity: 0.04, shadowRadius: 6, elevation: 1 },
  stat: { flex: 1, backgroundColor: colors.card, borderRadius: 12, padding: 12, borderWidth: 1, borderColor: colors.border, borderLeftWidth: 4, marginBottom: 10, marginRight: 8 },
  statValue: { fontSize: 16, fontWeight: '800', marginLeft: 6 },
  statLabel: { color: colors.sub, fontSize: 12, marginTop: 4 },
  label: { color: colors.sub, fontSize: 13, marginBottom: 6, fontWeight: '700' },
  input: {
    backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, borderRadius: 10,
    paddingHorizontal: 12, paddingVertical: 10, fontSize: 15, color: colors.text,
  },
  btn: { borderRadius: 10, paddingVertical: 12, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center', marginVertical: 6 },
  item: { backgroundColor: colors.card, borderRadius: 10, padding: 12, marginBottom: 8, borderWidth: 1, borderColor: colors.border },
  sheet: { backgroundColor: colors.card, borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingBottom: 20 },
  sheetHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16, borderBottomWidth: 1, borderBottomColor: colors.border },
});
