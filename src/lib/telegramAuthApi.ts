import type { LegacyAuthResponse } from '../types';
import { edgeFunctionUrl, supabasePublishableKey } from './supabase';

/** Exchanges Telegram's signed launch data for a portal session. */
export async function telegramLogin(initData: string): Promise<LegacyAuthResponse> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 15_000);
  try {
    const response = await fetch(edgeFunctionUrl('tiflis-telegram-login'), {
      method: 'POST',
      headers: {
        apikey: supabasePublishableKey,
        Authorization: `Bearer ${supabasePublishableKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ init_data: initData }),
      signal: controller.signal,
    });
    return (await response.json()) as LegacyAuthResponse;
  } catch {
    return { ok: false, error: 'Немає зʼєднання із сервером. Спробуй ще раз.' };
  } finally {
    window.clearTimeout(timeout);
  }
}
