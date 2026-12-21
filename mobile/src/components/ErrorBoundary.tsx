import React from 'react';
import { View, Text, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../theme';

interface State {
  error: Error | null;
}

export default class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(_error: Error, _info: React.ErrorInfo) {
    // Friendly fallback is rendered below; nothing is shown in the console.
  }

  reset = () => this.setState({ error: null });

  render() {
    if (this.state.error) {
      return (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28, backgroundColor: colors.card }}>
          <Ionicons name="cloud-offline-outline" size={48} color={colors.warning} />
          <Text style={{ fontSize: 18, fontWeight: '800', color: colors.text, marginTop: 14 }}>Something went wrong</Text>
          <Text style={{ color: colors.sub, textAlign: 'center', marginTop: 8 }}>
            This screen hit an unexpected error. Your data is safe in the cloud — tap below to try again.
          </Text>
          <Pressable onPress={this.reset} style={{ backgroundColor: colors.primary, paddingHorizontal: 26, paddingVertical: 12, borderRadius: 10, marginTop: 18, flexDirection: 'row', alignItems: 'center' }}>
            <Ionicons name="refresh" size={18} color="#fff" style={{ marginRight: 8 }} />
            <Text style={{ color: '#fff', fontWeight: '700' }}>Try again</Text>
          </Pressable>
        </View>
      );
    }
    return this.props.children;
  }
}