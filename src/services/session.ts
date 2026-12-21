import type { User } from '../types';

// In-memory session — no localStorage. All auth comes from Supabase.

interface Session {
  currentUser: User | null;
  isAuthenticated: boolean;
}

export const loadSession = (): Session => ({
  currentUser: null,
  isAuthenticated: false,
});

export const saveSession = () => {
  // Supabase session is managed by the client library.
};

export const clearSession = () => {
  // No-op; Supabase manages session.
};
