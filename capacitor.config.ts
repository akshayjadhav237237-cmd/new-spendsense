import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.sovane.app',
  appName: 'Sovane',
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
      iconColor: '#1C1C22'
    }
  }
};

export default config;
