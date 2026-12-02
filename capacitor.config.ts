import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.gitgud.app",
  appName: "GitGud",
  webDir: "mobile-dist",
  android: {
    allowMixedContent: false,
    backgroundColor: "#0a0a0f",
  },
  plugins: {
    GitGudApi: { origin: process.env.GITGUD_API_ORIGIN },
    SplashScreen: {
      launchAutoHide: true,
      backgroundColor: "#0a0a0f",
    },
  },
};

export default config;
