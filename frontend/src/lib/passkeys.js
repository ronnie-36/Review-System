// Passkeys in the browser (WebAuthn via @simplewebauthn/browser). Loaded only when used.
import { auth } from "./api.js";

const OFFER_KEY = "starstone:passkey-offer-dismissed";

/** Whether this browser can use passkeys. */
export const passkeysSupported = () => typeof window !== "undefined" && "PublicKeyCredential" in window;

/** The person closed the browser's passkey prompt (or it timed out): not an error to show. */
export const cancelled = (err) => err?.name === "NotAllowedError" || err?.name === "AbortError";

/** Creates a passkey for the signed-in account and saves it. Returns its list entry. */
export async function addPasskey() {
  const { startRegistration } = await import("@simplewebauthn/browser");
  const optionsJSON = await auth.passkeyRegisterOptions();
  const response = await startRegistration({ optionsJSON });
  return (await auth.passkeyRegister(response)).passkey;
}

/** Signs in with a passkey saved on this device or in the person's password manager. */
export async function signInWithPasskey(remember) {
  const { startAuthentication } = await import("@simplewebauthn/browser");
  const optionsJSON = await auth.passkeyLoginOptions();
  const response = await startAuthentication({ optionsJSON });
  await auth.passkeyLogin(response, remember || undefined);
}

/** "Sign in faster next time?" is offered once per device; "Not now" is remembered here. */
export const offerDismissed = () => localStorage.getItem(OFFER_KEY) === "1";
export const dismissOffer = () => localStorage.setItem(OFFER_KEY, "1");
