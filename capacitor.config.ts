import type { CapacitorConfig } from "@capacitor/cli";

// Match the dark Juniper canvas and Android's native window colour.
const launchBackground = "#16201d";

const config: CapacitorConfig = {
  appId: "com.gitgud.app",
  appName: "GitGud",
  webDir: "mobile-dist",
  android: {
    allowMixedContent: false,
    backgroundColor: launchBackground,
  },
  plugins: {
    GitGudApi: { origin: process.env.GITGUD_API_ORIGIN },
    SplashScreen: {
      launchAutoHide: true,
      backgroundColor: launchBackground,
    },
  },
};

export default config;
