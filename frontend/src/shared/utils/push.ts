import apiClient from "../services/apiClient";

export type PushStatus = "unsupported" | "default" | "denied" | "subscribed" | "available";

function isPushSupported(): boolean {
    return "serviceWorker" in navigator && "PushManager" in window;
}

// The VAPID public key arrives as a URL-safe base64 string; PushManager.subscribe
// needs it as a raw Uint8Array.
function urlBase64ToUint8Array(base64String: string): Uint8Array {
    const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
    const rawData = window.atob(base64);
    const outputArray = new Uint8Array(rawData.length);
    for (let i = 0; i < rawData.length; i++) {
        outputArray[i] = rawData.charCodeAt(i);
    }
    return outputArray;
}

export async function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
    if (!isPushSupported()) return null;
    try {
        return await navigator.serviceWorker.register("/sw.js");
    } catch (error) {
        console.error("Service worker registration failed", error);
        return null;
    }
}

export async function getPushStatus(): Promise<PushStatus> {
    if (!isPushSupported()) return "unsupported";
    if (Notification.permission === "denied") return "denied";

    const registration = await navigator.serviceWorker.getRegistration();
    if (registration) {
        const subscription = await registration.pushManager.getSubscription();
        if (subscription) return "subscribed";
    }

    return Notification.permission === "granted" ? "available" : "default";
}

export async function subscribeToPush(): Promise<void> {
    if (!isPushSupported()) {
        throw new Error("Push notifications are not supported in this browser");
    }

    const permission = await Notification.requestPermission();
    if (permission !== "granted") {
        throw new Error("Notification permission was not granted");
    }

    const registration = (await navigator.serviceWorker.getRegistration()) ?? (await registerServiceWorker());
    if (!registration) {
        throw new Error("Could not register the service worker");
    }

    const { data } = await apiClient.get("/api/notifications/vapid-public-key");
    const applicationServerKey = urlBase64ToUint8Array(data.publicKey);

    const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: applicationServerKey as BufferSource,
    });

    const json = subscription.toJSON();
    await apiClient.post("/api/notifications/subscribe", {
        endpoint: json.endpoint,
        keys: json.keys,
        userAgent: navigator.userAgent,
    });
}

export async function unsubscribeFromPush(): Promise<void> {
    if (!isPushSupported()) return;

    const registration = await navigator.serviceWorker.getRegistration();
    const subscription = await registration?.pushManager.getSubscription();
    if (!subscription) return;

    await subscription.unsubscribe();
    await apiClient.post("/api/notifications/unsubscribe", { endpoint: subscription.endpoint });
}
