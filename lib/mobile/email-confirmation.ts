import { isMobileLoginVariant, MOBILE_CODE } from "./login-contract";

const AUTH_CALLBACK = "/api/auth/callback/resend";
const MOBILE_COMPLETE = "/api/mobile/auth/complete";
const EMAIL_CONFIRMATION = "/api/mobile/auth/confirm";

export function mobileEmailCallback(params: URLSearchParams, base: URL) {
  const destination = URL.parse(params.get("callbackUrl") ?? "");
  const email = params.get("email") ?? "";
  const token = params.get("token") ?? "";
  if (params.size !== 3 || !/^[a-f0-9]{64}$/i.test(token) || email.length > 254 || !email.includes("@") ||
      !destination || destination.origin !== base.origin || destination.pathname !== MOBILE_COMPLETE ||
      destination.username || destination.password || destination.hash || destination.searchParams.size !== 3 ||
      !MOBILE_CODE.test(destination.searchParams.get("challenge") ?? "") ||
      !MOBILE_CODE.test(destination.searchParams.get("attempt") ?? "") ||
      !isMobileLoginVariant(destination.searchParams.get("variant"))) return null;

  const callback = new URL(AUTH_CALLBACK, base);
  callback.search = new URLSearchParams({ callbackUrl: destination.href, email, token }).toString();
  return callback;
}

export function mobileEmailConfirmationUrl(url: string, baseUrl: string) {
  const link = new URL(url);
  const destination = URL.parse(link.searchParams.get("callbackUrl") ?? "");
  if (destination?.pathname !== MOBILE_COMPLETE) return url;

  const base = new URL(baseUrl);
  const callback = mobileEmailCallback(link.searchParams, base);
  if (link.origin !== base.origin || link.pathname !== AUTH_CALLBACK || !callback) {
    throw new Error("Invalid mobile email callback");
  }
  callback.pathname = EMAIL_CONFIRMATION;
  return callback.href;
}
