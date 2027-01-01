import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.mixlingual.reader',
  appName: 'Mixlingual',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
};

export default config;
