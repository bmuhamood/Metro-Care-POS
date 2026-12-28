import { createNavigationContainerRef } from '@react-navigation/native';

// Typed loosely to avoid circular imports with AppNavigator.
export const navigationRef = createNavigationContainerRef<any>();
