import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { useAuth } from '../auth/AuthProvider';
import { peekSecureApi, secureApi } from '../lib/secureApi';
import {
  dayOffKind,
  grantDayOffPass,
  hasDayOffPass,
  isClosedOnDayOff,
  myCodeOn,
  type ClosedPage,
  type DayOffKind,
  type PassStorage,
} from '../lib/dayOff';
import { getKyivDateKey } from '../lib/time';
import { useKyivDay } from './useKyivDay';

/*
 * Is today the viewer's day off (Х) or leave (О)? One small store for the whole
 * app (shell, day-off gate, Home), fed by this month's schedule — the same
 * request Home and the schedule make, so it usually comes from secureApi's
 * memory. Until the schedule answers, `ready` is false: closed tabs wait
 * instead of loading their data. If the schedule fails, or has not answered in
 * WAIT_MS, the day counts as a working one (the portal must not lock anyone out
 * of work, nor keep a skeleton up forever).
 */

interface ScheduleReply {
  ok: true;
  me: { legacyUserId: string };
  entries: { user_id: string; date: string; shift: string | null }[];
}

interface Snapshot {
  key: string;
  user: string;
  day: string;
  ready: boolean;
  kind: DayOffKind | null;
  /** Bumped when a pass is granted, so locks re-render. */
  version: number;
}

const REFRESH_MS = 60_000;
/** How long a closed tab waits for the schedule before the day counts as a working one. */
export const DAY_OFF_WAIT_MS = 8_000;
let snapshot: Snapshot = { key: '', user: '', day: '', ready: false, kind: null, version: 0 };
let loadedAt = 0;
let inFlight = '';
const subscribers = new Set<() => void>();

function publish(patch: Partial<Snapshot>) {
  snapshot = { ...snapshot, ...patch };
  subscribers.forEach((notify) => notify());
}

function subscribe(notify: () => void) {
  subscribers.add(notify);
  return () => { subscribers.delete(notify); };
}

const getSnapshot = () => snapshot;

function storage(): PassStorage {
  try {
    return window.localStorage;
  } catch {
    return { getItem: () => null, setItem: () => undefined };
  }
}

function ensure(user: string, day: string) {
  if (!user) return;
  const key = `${user}:${day}`;
  if (snapshot.key !== key) {
    const known = peekSecureApi<ScheduleReply>({ action: 'schedule_bootstrap', month: day.slice(0, 7) });
    loadedAt = 0;
    publish({ key, user, day, ready: Boolean(known), kind: known ? dayOffKind(myCodeOn(known, day)) : null });
  }
  if (inFlight === key || Date.now() - loadedAt < REFRESH_MS) return;
  inFlight = key;
  if (!snapshot.ready) {
    // A hung request must not keep closed tabs on a skeleton for good.
    window.setTimeout(() => {
      if (snapshot.key === key && !snapshot.ready) publish({ ready: true, kind: null });
    }, DAY_OFF_WAIT_MS);
  }
  secureApi<ScheduleReply>({ action: 'schedule_bootstrap', month: day.slice(0, 7) })
    .then((reply) => {
      if (snapshot.key === key) publish({ ready: true, kind: dayOffKind(myCodeOn(reply, day)) });
    })
    .catch(() => {
      if (snapshot.key === key && !snapshot.ready) publish({ ready: true, kind: null });
    })
    .finally(() => {
      if (inFlight === key) inFlight = '';
      loadedAt = Date.now();
    });
}

function lockedIn(state: Snapshot, page: string): boolean {
  return state.ready && state.kind !== null && isClosedOnDayOff(page) && !hasDayOffPass(storage(), state.user, page, state.day);
}

/**
 * For code outside React (warming data in the shell): may this tab's data be
 * fetched now for this person today? False for a closed tab on a day off
 * without a pass, and also while their day is not known yet (no answer, or the
 * store still holds another person's or another day's answer). The shell warms
 * again once the day is known (`ready` in its effect), so a working day is
 * never skipped for good.
 */
export function isDayOffLocked(page: string, user: string, day: string = getKyivDateKey()): boolean {
  if (!isClosedOnDayOff(page)) return false;
  if (!user || snapshot.key !== `${user}:${day}` || !snapshot.ready) return true;
  return lockedIn(snapshot, page);
}

export interface DayOffState {
  /** The schedule has answered (or failed): `kind` can be trusted. */
  ready: boolean;
  kind: DayOffKind | null;
  day: string;
  /** A closed tab on a day off that was not confirmed today. */
  locked: (page: string) => boolean;
  /** «Так, покажи»: open this tab until the end of the day. */
  grant: (page: ClosedPage) => void;
}

export function useDayOff(): DayOffState {
  const { user } = useAuth();
  const day = useKyivDay();
  const userId = user?.id || '';
  const state = useSyncExternalStore(subscribe, getSnapshot);

  useEffect(() => { ensure(userId, day); }, [userId, day]);

  const current = state.key === `${userId}:${day}` ? state : null;
  // `state.version` is read so a new pass re-creates `locked` for memoised children.
  const version = state.version;
  const locked = useCallback((page: string) => (current ? lockedIn(current, page) : false), [current, version]); // eslint-disable-line react-hooks/exhaustive-deps
  const grant = useCallback((page: ClosedPage) => {
    grantDayOffPass(storage(), userId, page, day);
    publish({ version: snapshot.version + 1 });
  }, [day, userId]);

  return { ready: Boolean(current?.ready), kind: current?.kind ?? null, day, locked, grant };
}
