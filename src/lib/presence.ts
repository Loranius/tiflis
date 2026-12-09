import { useEffect } from 'react';
import { supabase } from './supabase';

/* «Хто онлайн» for the sysadmin (Управління → Онлайн). While a portal tab is
   open and on screen it stamps the signed-in person's last_seen about once a
   minute; the database ignores stamps closer than 25 s apart, so several open
   tabs cost nothing extra. A hidden tab stays quiet. */

const PING_EVERY_MS = 60_000;

function ping() {
  void supabase.rpc('tiflis_presence_ping').then(() => undefined, () => undefined);
}

export function usePresencePing(userId: string) {
  useEffect(() => {
    if (!userId) return;
    let timer = 0;
    const start = () => {
      window.clearInterval(timer);
      if (document.visibilityState !== 'visible') return;
      ping();
      timer = window.setInterval(() => {
        if (document.visibilityState === 'visible') ping();
      }, PING_EVERY_MS);
    };
    start();
    document.addEventListener('visibilitychange', start);
    window.addEventListener('online', start);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', start);
      window.removeEventListener('online', start);
    };
  }, [userId]);
}
