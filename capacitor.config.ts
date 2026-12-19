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
  },
  plugins: {
    LocalNotifications: {
      smallIcon: 'ic_stat_spendsense',
      iconColor: '#4F52A8'
    }
  }
};

export default config;
