import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.hamzahxvi.fgoreader',
  appName: 'FGO Reader',
  webDir: 'dist',
  android: {
    allowMixedContent: true,
    backgroundColor: '#14110f',
  },
  server: {
    androidScheme: 'https',
  },
};

export default config;
