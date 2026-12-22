/*
 * The portal opened from the Telegram bot (as a Mini App). Telegram puts signed
 * launch data into the address; `captureTelegramLaunch` takes it out before the
 * hash router reads the address as a page. The server checks the signature
 * (tiflis-telegram-login); nothing here is trusted for access.
 *
 * Telegram's own telegram-web-app.js is not loaded: a third-party script on the
 * login screen would be one more thing to trust and to wait for, and the portal
 * needs only the few window events below
 * (https://core.telegram.org/api/web-events).
 */

export interface TelegramLaunch {
  initData: string;
  /** Unverified: used only to notice that another Telegram account opened the portal. */
  userId: string;
  /** The portal page the address also carried ('#/schedule'), or ''. */
  route: string;
}

const STORAGE_KEY = 'tiflis-v2.telegram-launch';
const PORTAL_GROUND = '#161514';
const TELEGRAM_WEB = 'https://web.telegram.org';

let current: TelegramLaunch | null = null;

function launchUserId(initData: string): string {
  try {
    const user = JSON.parse(new URLSearchParams(initData).get('user') || '') as { id?: number } | null;
    return user?.id ? String(user.id) : '';
  } catch {
    return '';
  }
}

export function parseTelegramLaunch(hash: string): TelegramLaunch | null {
  const value = hash.replace(/^#/, '');
  const query = value.indexOf('?');
  const route = query >= 0 && value.startsWith('/') ? `#${value.slice(0, query)}` : '';
  const initData = new URLSearchParams(route ? value.slice(query + 1) : value).get('tgWebAppData');
  return initData ? { initData, userId: launchUserId(initData), route } : null;
}

type TelegramWindow = Window & {
  TelegramWebviewProxy?: { postEvent: (type: string, data: string) => void };
};

/**
 * True inside a Telegram app or Telegram Web. In a plain browser launch data in
 * the address can only come from a link someone made with their own Telegram:
 * following it must not swap the person's account for the sender's.
 */
function insideTelegram(): boolean {
  if ((window as TelegramWindow).TelegramWebviewProxy) return true;
  if (window.parent === window) return false;
  // Not every browser has ancestorOrigins; an unknown parent counts as not Telegram.
  const parentOrigin = window.location.ancestorOrigins?.[0];
  return parentOrigin === undefined
    ? document.referrer.startsWith(`${TELEGRAM_WEB}/`)
    : parentOrigin === TELEGRAM_WEB;
}

function postEvent(eventType: string, eventData: Record<string, unknown> = {}) {
  try {
    const proxy = (window as TelegramWindow).TelegramWebviewProxy;
    if (proxy) proxy.postEvent(eventType, JSON.stringify(eventData));
    else window.parent.postMessage(JSON.stringify({ eventType, eventData }), TELEGRAM_WEB);
  } catch {
    // The window look is a nicety; the portal works without it.
  }
}

/** Call once, before the router starts. */
export function captureTelegramLaunch(): void {
  const launch = parseTelegramLaunch(window.location.hash);
  if (launch) {
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}${launch.route}`);
    if (!insideTelegram()) return;
    current = launch;
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(launch));
    } catch {
      // Without storage only a reload inside Telegram loses the launch data.
    }
  } else {
    try {
      current = JSON.parse(sessionStorage.getItem(STORAGE_KEY) || 'null') as TelegramLaunch | null;
    } catch {
      current = null;
    }
  }
  if (!current) return;

  postEvent('web_app_ready');
  postEvent('web_app_expand');
  postEvent('web_app_set_header_color', { color: PORTAL_GROUND });
  postEvent('web_app_set_background_color', { color: PORTAL_GROUND });
  // Scrolling a list down must not close the portal.
  postEvent('web_app_setup_swipe_behavior', { allow_vertical_swipe: false });
}

export function telegramLaunch(): TelegramLaunch | null {
  return current;
}
