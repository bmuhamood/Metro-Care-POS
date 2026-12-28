import React from 'react';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { navigationRef } from './navigationRef';
import { colors } from '../theme';
import { useApp } from '../context/AppContext';
import { Empty, Screen } from '../ui';
import { useT } from '../lib/i18n';

import LoginScreen from '../screens/LoginScreen';
import HomeScreen from '../screens/HomeScreen';
import PosScreen from '../screens/PosScreen';
import SalesScreen from '../screens/SalesScreen';
import MenuScreen from '../screens/MenuScreen';
import ProductsScreen from '../screens/ProductsScreen';
import CategoriesScreen from '../screens/CategoriesScreen';
import SuppliersScreen from '../screens/SuppliersScreen';
import CustomersScreen from '../screens/CustomersScreen';
import StockScreen from '../screens/StockScreen';
import StockRequestsScreen from '../screens/StockRequestsScreen';
import StockApprovalScreen from '../screens/StockApprovalScreen';
import TransfersScreen from '../screens/TransfersScreen';
import ExpensesScreen from '../screens/ExpensesScreen';
import CreditsScreen from '../screens/CreditsScreen';
import CapitalScreen from '../screens/CapitalScreen';
import NotificationsScreen from '../screens/NotificationsScreen';
import ReportsScreen from '../screens/ReportsScreen';
import UsersScreen from '../screens/UsersScreen';
import AuditScreen from '../screens/AuditScreen';
import SettingsScreen from '../screens/SettingsScreen';
import ReceiptScreen from '../screens/ReceiptScreen';
import QuickSalesScreen from '../screens/QuickSalesScreen';
import SubscriptionScreen from '../screens/SubscriptionScreen';

export type RootStackParamList = {
  Login: undefined;
  Tabs: undefined;
  Products: undefined;
  Categories: undefined;
  Suppliers: undefined;
  Customers: undefined;
  Stocks: undefined;
  StockRequests: undefined;
  StockApproval: undefined;
  Transfers: undefined;
  Expenses: undefined;
  Credits: undefined;
  Capital: undefined;
  Notifications: undefined;
  Reports: undefined;
  Users: undefined;
  Audit: undefined;
  Settings: undefined;
  QuickSales: undefined;
  Subscription: undefined;
  Receipt: { id: string };
};

export type TabsParamList = {
  Home: undefined;
  POS: undefined;
  Sales: undefined;
  Menu: undefined;
};

const Stack = createNativeStackNavigator<RootStackParamList>();
const Tab = createBottomTabNavigator<TabsParamList>();

function Guard({ module, children }: { module: string; children: React.ReactNode }) {
  const { hasPerm } = useApp();
  const t = useT();
  if (hasPerm(module)) return <>{children}</>;
  return (
    <Screen>
      <Empty text={t('admin_only')} icon="lock-closed-outline" />
    </Screen>
  );
}

function Tabs() {
  const insets = useSafeAreaInsets();
  const t = useT();
  const bottom = Math.max(insets.bottom, 8);
  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.sub,
        tabBarHideOnKeyboard: true,
        tabBarLabelStyle: { fontSize: 12, fontWeight: '700', marginBottom: 2 },
        tabBarIcon: ({ color, size }) => {
          const icons: Record<string, keyof typeof Ionicons.glyphMap> = {
            Home: 'home', POS: 'cart', Sales: 'receipt', Menu: 'grid',
          };
          return <Ionicons name={icons[route.name]} size={size + 2} color={color} />;
        },
        tabBarStyle: {
          backgroundColor: colors.card,
          borderTopColor: colors.border,
          height: 58 + bottom,
          paddingBottom: bottom,
          paddingTop: 8,
        },
      })}
    >
      <Tab.Screen name="Home" component={HomeScreen} options={{ tabBarLabel: t('home') }} />
      <Tab.Screen name="POS" component={PosScreen} options={{ tabBarLabel: t('sell') }} />
      <Tab.Screen name="Sales" component={SalesScreen} options={{ tabBarLabel: t('sales') }} />
      <Tab.Screen name="Menu" component={MenuScreen} options={{ tabBarLabel: t('more') }} />
    </Tab.Navigator>
  );
}

export default function AppNavigator() {
  const { user } = useApp();
  return (
    <NavigationContainer ref={navigationRef}>
      <Stack.Navigator
        screenOptions={{
          headerStyle: { backgroundColor: colors.primary },
          headerTintColor: '#fff',
          headerTitleStyle: { fontWeight: '700' as const },
        }}
      >
        {user ? (
          <>
            <Stack.Screen name="Tabs" component={Tabs} options={{ headerShown: false }} />
            <Stack.Screen name="Products" component={ProductsScreen} options={{ title: 'Products' }} />
            <Stack.Screen name="Categories" component={CategoriesScreen} options={{ title: 'Categories' }} />
            <Stack.Screen name="Suppliers" component={SuppliersScreen} options={{ title: 'Suppliers' }} />
            <Stack.Screen name="Customers" component={CustomersScreen} options={{ title: 'Customers' }} />
            <Stack.Screen name="Stocks" options={{ title: 'Stock' }}>{() => <Guard module="stock"><StockScreen /></Guard>}</Stack.Screen>
            <Stack.Screen name="StockRequests" options={{ title: 'Stock Requests' }}>{() => <Guard module="stock-requests"><StockRequestsScreen /></Guard>}</Stack.Screen>
            <Stack.Screen name="StockApproval" options={{ title: 'Request Approval' }}>{() => <Guard module="stock-approval"><StockApprovalScreen /></Guard>}</Stack.Screen>
            <Stack.Screen name="Transfers" options={{ title: 'Transfers' }}>{() => <Guard module="transfers"><TransfersScreen /></Guard>}</Stack.Screen>
            <Stack.Screen name="Expenses" component={ExpensesScreen} options={{ title: 'Expenses' }} />
            <Stack.Screen name="Credits" options={{ title: 'Credits' }}>{() => <Guard module="credits"><CreditsScreen /></Guard>}</Stack.Screen>
            <Stack.Screen name="Capital" options={{ title: 'Capital' }}>{() => <Guard module="capital"><CapitalScreen /></Guard>}</Stack.Screen>
            <Stack.Screen name="Notifications" component={NotificationsScreen} options={{ title: 'Notifications' }} />
            <Stack.Screen name="Reports" options={{ title: 'Reports' }}>{() => <Guard module="reports"><ReportsScreen /></Guard>}</Stack.Screen>
            <Stack.Screen name="Users" options={{ title: 'Users' }}>{() => <Guard module="users"><UsersScreen /></Guard>}</Stack.Screen>
            <Stack.Screen name="Audit" options={{ title: 'Audit Log' }}>{() => <Guard module="audit"><AuditScreen /></Guard>}</Stack.Screen>
            <Stack.Screen name="Settings" options={{ title: 'Settings' }}>{() => <Guard module="settings"><SettingsScreen /></Guard>}</Stack.Screen>
            <Stack.Screen name="QuickSales" options={{ title: 'Quick Sale Buttons' }}>{() => <Guard module="products"><QuickSalesScreen /></Guard>}</Stack.Screen>
            <Stack.Screen name="Subscription" component={SubscriptionScreen} options={{ title: 'Subscription' }} />
            <Stack.Screen name="Receipt" component={ReceiptScreen} options={{ title: 'Receipt' }} />
          </>
        ) : (
          <Stack.Screen name="Login" component={LoginScreen} options={{ headerShown: false }} />
        )}
      </Stack.Navigator>
    </NavigationContainer>
  );
}