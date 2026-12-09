import { Clock3, RefreshCw, Search, Wifi } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { secureApi } from '../lib/secureApi';
import { presenceState, sortPresence, whenLabel, type PresencePerson, type PresenceState } from '../lib/presenceView';
import './chat-roles.css';
import './online-panel.css';

/* Управління → Онлайн (sysadmin only, owner December 2026): who is on the
   portal right now and when everyone else was last there. The portal stamps
   last_seen about once a minute while a tab is on screen (lib/presence.ts). */

interface PresenceResponse { ok: true; now: string; people: PresencePerson[] }

const REFRESH_MS = 30_000;

const ROLE_LABELS: Record<string, string> = {
  sysadmin: 'Сисадмін', admin: 'Адміністратор', chef: 'Шеф', cook: 'Кухня', waiter: 'Офіціант',
  bar: 'Бар', barman: 'Бар', bartender: 'Бар', hostess: 'Хостес', runner: 'Ранер', trainee: 'Стажер', sommelier: 'Сомельє',
};

type Filter = 'all' | 'online' | 'today';

function roleText(person: PresencePerson): string {
  if (person.job_title) return person.job_title;
  return [person.role, person.role2].filter(Boolean).map((role) => ROLE_LABELS[role as string] || role).join(' · ');
}

function initials(name: string): string {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase() || '').join('');
}

const STATE_TEXT: Record<PresenceState, string> = { online: 'Онлайн', today: 'Сьогодні', earlier: 'Раніше', never: 'Ще не заходив' };

export function OnlinePanel() {
  const [people, setPeople] = useState<PresencePerson[] | null>(null);
  const [serverNow, setServerNow] = useState<{ at: number; offset: number }>({ at: Date.now(), offset: 0 });
  const [tick, setTick] = useState(() => Date.now());
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await secureApi<PresenceResponse>({ action: 'admin_presence' }, 'tiflis-admin-api', { forceRefresh: true });
      setPeople(response.people);
      // Judge «online» by the server's clock, so a phone with a wrong clock still reads right.
      setServerNow({ at: Date.now(), offset: new Date(response.now).getTime() - Date.now() });
      setError(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Не вдалося завантажити.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const refresh = window.setInterval(() => { if (document.visibilityState === 'visible') void load(); }, REFRESH_MS);
    const clock = window.setInterval(() => setTick(Date.now()), 15_000);
    return () => { window.clearInterval(refresh); window.clearInterval(clock); };
  }, [load]);

  const now = useMemo(() => new Date(tick + serverNow.offset), [tick, serverNow]);
  const active = useMemo(() => (people || []).filter((person) => person.active !== false), [people]);
  const sorted = useMemo(() => sortPresence(active, now), [active, now]);
  const counts = useMemo(() => {
    let online = 0;
    let today = 0;
    for (const person of active) {
      const state = presenceState(person, now);
      if (state === 'online') online += 1;
      if (state === 'online' || state === 'today') today += 1;
    }
    return { all: active.length, online, today };
  }, [active, now]);

  const search = query.trim().toLocaleLowerCase('uk');
  const visible = sorted.filter((person) => {
    const state = presenceState(person, now);
    if (filter === 'online' && state !== 'online') return false;
    if (filter === 'today' && state !== 'online' && state !== 'today') return false;
    return !search || `${person.display_name || ''} ${roleText(person)}`.toLocaleLowerCase('uk').includes(search);
  });

  return (
    <section className="admin-panel-v2 online-panel">
      <div className="admin-panel-heading-v2">
        <div><h3>Хто на сайті</h3></div>
        <button type="button" className="admin-compact-action-v2" onClick={() => void load()} disabled={loading} aria-label="Оновити">
          <RefreshCw size={15} className={loading ? 'online-panel__spin' : ''} /> Оновити
        </button>
      </div>

      <div className="online-panel__summary">
        <div><b className="is-online">{counts.online}</b><span>зараз онлайн</span></div>
        <div><b>{counts.today}</b><span>заходили сьогодні</span></div>
        <div><b>{counts.all}</b><span>акаунтів у команді</span></div>
      </div>

      <div className="online-panel__tools">
        <div className="chat-roles__filters" role="group" aria-label="Фільтр">
          {([['all', 'Усі'], ['online', 'Онлайн'], ['today', 'Сьогодні']] as [Filter, string][]).map(([key, label]) => (
            <button type="button" key={key} className={filter === key ? 'is-active' : ''} aria-pressed={filter === key} onClick={() => setFilter(key)}>
              {label}<b>{counts[key]}</b>
            </button>
          ))}
        </div>
        <label className="online-panel__search">
          <Search size={15} aria-hidden="true" />
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Пошук" aria-label="Пошук працівника" />
        </label>
      </div>

      {error ? <div className="chat-roles__feedback is-error">{error}</div> : null}
      {!people && !error ? <div className="chat-roles__loading"><RefreshCw size={18} className="online-panel__spin" /> Завантажуємо…</div> : null}

      {people ? (
        <ul className="online-panel__list">
          {visible.map((person) => {
            const state = presenceState(person, now);
            const name = person.display_name || 'Без імені';
            return (
              <li key={person.user_id} className={`online-panel__row is-${state}`}>
                <span className="online-panel__avatar" aria-hidden="true">
                  {person.avatar ? <img src={person.avatar} alt="" loading="lazy" /> : initials(name)}
                  <i />
                </span>
                <span className="online-panel__who">
                  <strong>{name}</strong>
                  <small>{roleText(person)}</small>
                </span>
                <span className="online-panel__when">
                  {state === 'online' ? (
                    <b className="is-online"><Wifi size={14} aria-hidden="true" /> Онлайн</b>
                  ) : state === 'never' ? (
                    <b className="is-never">{STATE_TEXT.never}</b>
                  ) : (
                    <b><Clock3 size={14} aria-hidden="true" /> {whenLabel(person.last_seen, now)}</b>
                  )}
                  {person.last_sign_in ? <small>вхід: {whenLabel(person.last_sign_in, now)}</small> : null}
                </span>
              </li>
            );
          })}
          {!visible.length ? <li className="admin-muted-v2">{query || filter !== 'all' ? 'Нікого не знайдено.' : 'Акаунтів ще немає.'}</li> : null}
        </ul>
      ) : null}

      <p className="admin-footnote-v2">
        «Онлайн» — портал відкритий на екрані зараз (оновлюється раз на хвилину). Час «був» рахується з 9 грудня 2026, коли увімкнули облік;
        «вхід» — останній вхід за паролем, сесія потім може тривати тижнями.
      </p>
    </section>
  );
}
