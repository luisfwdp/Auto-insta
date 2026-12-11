export const MOBILE_CODE = /^[A-Za-z0-9_-]{43}$/;
export const MOBILE_TOKEN_PREFIX = "pingmobile.";
export type MobileCredentials = { token: string; expires: string };
export const MOBILE_LOGIN_VARIANTS = ["development", "preview", "production"] as const;
export type MobileLoginVariant = typeof MOBILE_LOGIN_VARIANTS[number];

export function isMobileLoginVariant(value: unknown): value is MobileLoginVariant {
  return MOBILE_LOGIN_VARIANTS.some(variant => variant === value);
}

export function mobileLoginScheme(variant: MobileLoginVariant) {
  const suffix = variant === "production" ? "" : variant === "preview" ? ".preview" : ".dev";
  return `pingchatmobile${suffix}`;
}
