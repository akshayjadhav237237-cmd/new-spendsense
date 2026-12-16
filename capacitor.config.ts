import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.spendsense.app',
  appName: 'SpendSense',
  webDir: 'dist',
  server: {
    androidScheme: 'https'
  },
  android: {
    adjustMarginsForEdgeToEdge: 'disable'
  }
};

export default config;
