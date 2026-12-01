import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.gitgud.app",
  appName: "GitGud",
  webDir: "android-web",
  android: {
    allowMixedContent: false,
    backgroundColor: "#0a0a0f",
  },
  plugins: {
    SplashScreen: {
      launchAutoHide: true,
      backgroundColor: "#0a0a0f",
    },
  },
};

export default config;
