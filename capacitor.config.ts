import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.linguafranca.reader',
  appName: 'lingua-franca',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
};

export default config;
