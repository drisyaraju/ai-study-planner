import { apiDelete, apiGet, apiPost } from "./api";

export function pushSupported() {
  return (
    typeof window !== "undefined"
    && "serviceWorker" in navigator
    && "PushManager" in window
    && typeof Notification !== "undefined"
  );
}

export function urlBase64ToUint8Array(base64String) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = window.atob(base64);
  const output = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) output[i] = raw.charCodeAt(i);
  return output;
}

export async function getPushConfig() {
  const res = await apiGet("/push/public-key");
  return { configured: Boolean(res.configured), publicKey: res.public_key || "" };
}

export async function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) {
    throw new Error("This browser does not support service workers.");
  }
  const registration = await navigator.serviceWorker.register("/sw.js");
  await navigator.serviceWorker.ready;
  return registration;
}

export async function getExistingSubscription() {
  if (!pushSupported()) return null;
  const registration = await navigator.serviceWorker.getRegistration("/");
  if (!registration) return null;
  return registration.pushManager.getSubscription();
}

export async function subscribeToPush(publicKey) {
  const registration = await registerServiceWorker();
  const applicationServerKey = urlBase64ToUint8Array(publicKey);
  let subscription = await registration.pushManager.getSubscription();
  if (!subscription) {
    try {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey,
      });
    } catch (e) {
      // A stale subscription for an old VAPID key can block a new one.
      // Clear it and retry once.
      const stale = await registration.pushManager.getSubscription();
      if (stale) await stale.unsubscribe().catch(() => {});
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey,
      });
    }
  }
  const json = subscription.toJSON ? subscription.toJSON() : null;
  const endpoint = (json && json.endpoint) || subscription.endpoint;
  const keys = (json && json.keys) || {};
  await apiPost("/push/subscribe", { endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } });
  return subscription;
}

export async function unsubscribeFromPush() {
  if (!pushSupported()) return;
  const registration = await navigator.serviceWorker.getRegistration("/");
  if (!registration) return;
  const subscription = await registration.pushManager.getSubscription();
  if (!subscription) return;
  const endpoint = subscription.endpoint;
  try {
    await apiDelete("/push/subscribe", { endpoint });
  } catch (e) {
    // server row may already be gone; still remove the browser subscription
  }
  try {
    await subscription.unsubscribe();
  } catch (e) {
    // ignore
  }
}

// Runs after login when browser reminders are on: keeps this browser subscribed.
export async function syncPushSubscription() {
  if (!("serviceWorker" in navigator)) return false;
  if (!pushSupported() || Notification.permission !== "granted") {
    return false;
  }
  try {
    const config = await getPushConfig();
    if (!config.configured) return false;
    await subscribeToPush(config.publicKey);
    return true;
  } catch (e) {
    return false;
  }
}
