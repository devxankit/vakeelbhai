import React from 'react';
import { StatusBar } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AppStoreProvider } from './src/store/AppStore';
import RootNavigator from './src/navigation/RootNavigator';
import { NoticeBanner } from './src/components/NoticeBanner';
import { FeedbackHost } from './src/components/feedback';

export default function App() {
  return (
    <SafeAreaProvider>
      <StatusBar barStyle="light-content" />
      <AppStoreProvider>
        <RootNavigator />
        <NoticeBanner />
        <FeedbackHost />
      </AppStoreProvider>
    </SafeAreaProvider>
  );
}
