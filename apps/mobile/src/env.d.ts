// Public build-time configuration inlined by Expo (eas.json per profile, `.env` for `expo start`).
declare namespace NodeJS {
  interface ProcessEnv {
    EXPO_PUBLIC_API_BASE_URL?: string;
    /** `pk_test_…` of Stripe. */
    EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY?: string;
    /** Key of the Zásilkovna widget; public, like the widget itself. */
    EXPO_PUBLIC_PACKETA_API_KEY?: string;
    /** Path of the FCM file during a build on EAS; read by app.config.ts, never part of the bundle. */
    GOOGLE_SERVICES_JSON?: string;
  }
}
