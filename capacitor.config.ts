const config = {
  appId: "com.gitgud.app",
  appName: "GitGud",
  webDir: "out",
  server: {
    // In production, point to your deployed GitGud origin or bundle static shell + API base URL
    url: process.env.CAPACITOR_SERVER_URL || undefined,
    cleartext: process.env.NODE_ENV !== "production",
    androidScheme: "https",
  },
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
