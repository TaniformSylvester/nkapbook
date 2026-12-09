/** The public address. Used for share previews, the sitemap and canonical links. */
export const SITE = "https://nkapbook.com";
/** Public contact details. Safe to show anywhere. */
export const SUPPORT_EMAIL = "support@nkapbook.com";
/** WhatsApp number for support (digits with country code), from the environment. */
export const supportWhatsapp = () =>
  (process.env.SUBSCRIPTION_WHATSAPP_NUMBER ?? process.env.SUBSCRIPTION_MTN_NUMBER)?.replace(/\D/g, "") || null;
/** The registered business that runs NkapBook. Shown in the footer, privacy and contact pages, and the Play Store. */
export const OPERATOR = "WazaBolt Enterprise";
export const OPERATOR_PLACE = "Bamenda, Cameroon";
/** Trade register (RCCM) number of the operator. */
export const OPERATOR_RCCM = "RC/BDA/2026/A/000590";
/** Android package name of the Play Store app (a Trusted Web Activity around this site). */
export const ANDROID_PACKAGE = "com.nkapbook.app";
