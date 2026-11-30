import type { ConfigContext, ExpoConfig } from "expo/config";

export default ({ config }: ConfigContext): ExpoConfig => {
  const variant = process.env.APP_VARIANT ?? "development";
  if (!["development", "preview", "production"].includes(variant)) throw new Error("Invalid APP_VARIANT");
  const productionOrigin = "https://www.pingchatbr.app";
  const configuredOrigin = process.env.EXPO_PUBLIC_PING_CHAT_URL?.trim();
  if (variant === "preview" && !configuredOrigin) throw new Error("Set PING CHAT staging origin for preview builds");
  const apiOrigin = new URL(configuredOrigin ||
    (variant === "production" ? productionOrigin : "https://pingchat-mobile-staging.invalid"));
  if (apiOrigin.protocol !== "https:" || apiOrigin.username || apiOrigin.password ||
    apiOrigin.pathname !== "/" || apiOrigin.search || apiOrigin.hash) throw new Error("Set a valid HTTPS origin for Ping Chat");
  const productionHosts = ["pingchatbr.app", "www.pingchatbr.app", "auto-insta-pi.vercel.app"];
  if (variant !== "production" && productionHosts.includes(apiOrigin.hostname))
    throw new Error("Use an isolated staging backend with development or preview");
  const suffix = variant === "production" ? "" : variant === "preview" ? ".preview" : ".dev";
  const bundleId = `app.pingchatbr.mobile${suffix}`;
  const scheme = `pingchatmobile${suffix}`;
  const projectId = process.env.EAS_PROJECT_ID;
  return {
    ...config,
    name: suffix ? `Ping Chat ${variant === "preview" ? "Preview" : "Dev"}` : "Ping Chat",
    slug: "ping-chat-mobile",
    owner: process.env.EAS_PROJECT_OWNER,
    version: "0.1.0",
    scheme,
    orientation: "default",
    userInterfaceStyle: "dark",
    icon: "./assets/icon.png",
    ios: {
      bundleIdentifier: bundleId,
      supportsTablet: true,
      infoPlist: { ITSAppUsesNonExemptEncryption: false },
    },
    android: {
      package: bundleId,
      adaptiveIcon: { foregroundImage: "./assets/brand.png", backgroundColor: "#0B0B0B" },
      blockedPermissions: [
        "android.permission.CAMERA",
        "android.permission.RECORD_AUDIO",
        "android.permission.READ_EXTERNAL_STORAGE",
        "android.permission.WRITE_EXTERNAL_STORAGE",
        "android.permission.SYSTEM_ALERT_WINDOW",
        "android.permission.VIBRATE",
      ],
    },
    plugins: [
      ["expo-secure-store", { faceIDPermission: false }],
      "expo-sharing",
      "@react-native-community/datetimepicker",
      ["expo-image-picker", { photosPermission: false, cameraPermission: false, microphonePermission: false }],
      ["expo-splash-screen", { backgroundColor: "#0B0B0B", image: "./assets/brand.png", imageWidth: 140 }],
    ],
    extra: { variant, apiOrigin: apiOrigin.origin, ...(projectId ? { eas: { projectId } } : {}) },
  };
};
