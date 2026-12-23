// Public build-time configuration inlined by Expo (eas.json per profile, `.env` for `expo start`).
declare namespace NodeJS {
  interface ProcessEnv {
    EXPO_PUBLIC_API_BASE_URL?: string;
    /** Path of the FCM file during a build on EAS; read by app.config.ts, never part of the bundle. */
    GOOGLE_SERVICES_JSON?: string;
  }
}
