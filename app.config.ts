import type { ExpoConfig } from 'expo/config'

/**
 * LocalReel for Android.
 *
 * The app is a client for a LocalReel server on the same Wi-Fi. It keeps the
 * server URL and a device token in the platform keystore; media requests carry
 * the token as a bearer credential so ExoPlayer can authenticate its own Range
 * requests without a browser cookie jar.
 *
 * The look and the interaction model borrow heavily from TikLocal's LumaFold
 * (MIT): large serif titles, paper-like cards, a full-screen Flow and a
 * mobile-first settings list. The dark/tungsten palette, type and brand remain
 * LocalReel's.
 */
const config: ExpoConfig = {
  name: 'LocalReel',
  slug: 'localreel-android',
  version: '0.1.11',
  // Browsing stays upright (locked at runtime); the player unlocks landscape.
  orientation: 'default',
  scheme: 'localreel',
  userInterfaceStyle: 'dark',
  icon: './assets/icon.png',
  android: {
    package: 'com.localreel.android',
    versionCode: 12,
    predictiveBackGestureEnabled: false,
    adaptiveIcon: {
      foregroundImage: './assets/adaptive-icon.png',
      backgroundColor: '#0a0a0b',
    },
    blockedPermissions: [
      'android.permission.SYSTEM_ALERT_WINDOW',
      'android.permission.READ_EXTERNAL_STORAGE',
      'android.permission.WRITE_EXTERNAL_STORAGE',
      'android.permission.RECORD_AUDIO',
    ],
  },
  plugins: [
    [
      'expo-build-properties',
      {
        android: {
          // A LocalReel server on the LAN normally speaks plain HTTP.
          usesCleartextTraffic: true,
        },
      },
    ],
    'expo-secure-store',
    'expo-screen-orientation',
    'expo-video',
    [
      'expo-camera',
      {
        cameraPermission:
          'LocalReel uses the camera only to read the pairing QR code shown in the console.',
        recordAudioAndroid: false,
      },
    ],
    [
      'expo-splash-screen',
      {
        backgroundColor: '#0a0a0b',
        image: './assets/adaptive-icon.png',
        imageWidth: 180,
        resizeMode: 'contain',
      },
    ],
  ],
}

export default config
