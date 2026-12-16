import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.frentedecaixa.pdv',
  appName: 'Frente de Caixa',
  webDir: 'dist',
  android: {
    allowMixedContent: false,
  },
};

export default config;
