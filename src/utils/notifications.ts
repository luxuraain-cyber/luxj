import type {JewelryPiece, ResellerAccount, ResellerNotification} from '../types';
import {BRAND_NAME} from '../data/catalog';
import {formatCurrency} from './finance';

export const RESELLER_ALERT_CHANNEL = 'luxuraa_reseller_alerts_v1';

export type BrowserNotificationPermission = NotificationPermission | 'unsupported';

export function getNotificationPermission(): BrowserNotificationPermission {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') {
    return 'unsupported';
  }
  return Notification.permission;
}

export async function requestNotificationPermission(): Promise<BrowserNotificationPermission> {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') {
    return 'unsupported';
  }
  try {
    const result = await Notification.requestPermission();
    return result;
  } catch {
    return Notification.permission;
  }
}

export function buildNewProductNotification(
  product: JewelryPiece,
  resellers: ResellerAccount[]
): ResellerNotification {
  const targetResellers = resellers.filter((r) => r.status !== 'rejected');
  return {
    id: `notif-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    type: 'new_product',
    productId: product.id,
    productName: product.name,
    sku: product.sku,
    category: product.category,
    resellerBasePrice: product.resellerBasePrice,
    suggestedRetail: product.price,
    image: product.image,
    createdAt: new Date().toLocaleString('en-US', {
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }),
    notifiedResellerCount: targetResellers.length,
    notifiedResellerIds: targetResellers.map((r) => r.id),
    readByResellerIds: [],
  };
}

export async function dispatchResellerProductNotification(
  notification: ResellerNotification
): Promise<void> {
  if (typeof window === 'undefined') return;

  // Broadcast across open browser tabs / PWA windows
  try {
    if ('BroadcastChannel' in window) {
      const channel = new BroadcastChannel(RESELLER_ALERT_CHANNEL);
      channel.postMessage({type: 'NEW_PRODUCT_ALERT', notification});
      channel.close();
    }
  } catch {
    // Ignore BroadcastChannel unavailability
  }

  // Trigger OS / PWA notification if permission is granted
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') {
    return;
  }

  const title = `New Jewellery on ${BRAND_NAME}: ${notification.productName}`;
  const body = `SKU ${notification.sku} · ${notification.category} · All-in Price ${formatCurrency(notification.resellerBasePrice)}. Add your margin & publish to your store.`;
  const options: NotificationOptions = {
    body,
    icon: '/pwa-192x192.png',
    badge: '/favicon-32x32.png',
    tag: `luxuraa-new-product-${notification.productId}`,
    data: {url: '/?portal=reseller', productId: notification.productId},
  };

  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.ready;
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(title, options);
        return;
      }
    }
  } catch {
    // Fall back to Window Notification API below
  }

  try {
    new Notification(title, options);
  } catch {
    // Ignore when browser blocks direct Notification constructor
  }
}
