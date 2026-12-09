import { Check, Gift, RefreshCw, Sparkles, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useReducedMotion } from 'motion/react';
import { peekSecureApi, secureApi } from '../lib/secureApi';
import { initials, plural } from '../lib/text';
import './menu-v3.css';
import './fun.css';

/* «Розваги» → Таємний Санта (власник, грудень 2026).
   Набір → адмін завершує набір (пари фіксуються на сервері одним випадковим
   колом) → кожен учасник крутить колесо. На колесі ті, кого ще ніхто не витяг:
   хто випав одному, з колеса зникає для всіх. Колесо лише показує пару, яку
   сервер уже визначив, тож ніхто не лишиться без підопічного. */

const API = 'tiflis-fun-api';
const BOOTSTRAP = { action: 'fun_bootstrap' };

interface Person {
  id: string;
  name: string;
  position: string;
  avatar: string | null;
}

interface Round {
  id: string;
  title: string;
  note: string;
  status: 'open' | 'drawing' | 'finished';
  created_at: string;
}

interface SantaView {
  round: Round | null;
  me?: { joined: boolean; wish: string; spun: boolean } | null;
  players?: Array<Person & { spun: boolean }>;
  declined?: Person[];
  waiting?: Person[];
  wheel?: Person[];
  spunCount?: number;
  receiver?: (Person & { wish: string }) | null;
  canManage?: boolean;
}

interface FunResponse {
  ok: true;
  santa: SantaView;
}

export function prefetch() {
  return secureApi<FunResponse>(BOOTSTRAP, API);
}

/* ---------- small pieces ---------- */

function Avatar({ person, size = 'm' }: { person: Pick<Person, 'avatar' | 'name'>; size?: 's' | 'm' | 'l' }) {
  const [broken, setBroken] = useState(false);
  const photo = person.avatar && !broken;
  return (
    <span className={`fun-avatar is-${size}${photo ? '' : ' is-empty'}`} aria-hidden="true">
      {photo ? <img src={person.avatar as string} alt="" loading="lazy" onError={() => setBroken(true)} /> : <b>{initials(person.name) || '—'}</b>}
    </span>
  );
}

function PeopleRow({ title, people, empty }: { title: string; people: Person[]; empty?: string }) {
  if (!people.length && !empty) return null;
  return (
    <section className="fun-people" aria-label={title}>
      <h3>{title} <span>{people.length}</span></h3>
      {people.length ? (
        <ul>
          {people.map((person) => (
            <li key={person.id} title={`${person.name} · ${person.position}`}>
              <Avatar person={person} size="s" />
              <span>{person.name}</span>
            </li>
          ))}
        </ul>
      ) : <p className="fun-muted">{empty}</p>}
    </section>
  );
}

/* ---------- the wheel ---------- */

const SPIN_MS = 5200;
const TURNS = 6;
/** Two greys and a deep gold, so neighbours never share a colour. */
const SLICE_COLORS = ['#2B2A29', '#353432', '#3A3322'];

/** The last slice touches the first one: when both would be grey #1, it takes the middle colour. */
function sliceColor(index: number, count: number): string {
  const last = count > 1 && index === count - 1 && index % 3 === 0;
  return SLICE_COLORS[last ? 1 : index % 3] as string;
}

function firstName(name: string): string {
  const word = name.trim().split(/\s+/)[0] || name;
  return word.length > 11 ? `${word.slice(0, 10)}…` : word;
}

function slicePath(index: number, count: number, radius: number): string {
  if (count === 1) return `M ${radius} 0 A ${radius} ${radius} 0 1 1 ${radius - 0.01} 0 Z`;
  const step = (Math.PI * 2) / count;
  const start = index * step - Math.PI / 2;
  const end = start + step;
  const x1 = radius + radius * Math.cos(start);
  const y1 = radius + radius * Math.sin(start);
  const x2 = radius + radius * Math.cos(end);
  const y2 = radius + radius * Math.sin(end);
  return `M ${radius} ${radius} L ${x1} ${y1} A ${radius} ${radius} 0 ${step > Math.PI ? 1 : 0} 1 ${x2} ${y2} Z`;
}

function Wheel({ people, rotation, spinning, onDone }: { people: Person[]; rotation: number; spinning: boolean; onDone: () => void }) {
  const radius = 160;
  const count = Math.max(people.length, 1);
  const step = 360 / count;
  const fontSize = count > 24 ? 9 : count > 16 ? 11 : count > 10 ? 12.5 : 14;
  return (
    <div className="fun-wheel">
      <span className="fun-wheel-pointer" aria-hidden="true" />
      <svg
        viewBox={`0 0 ${radius * 2} ${radius * 2}`}
        style={{ transform: `rotate(${rotation}deg)`, transitionDuration: spinning ? `${SPIN_MS}ms` : '0ms' }}
        onTransitionEnd={(event) => { if (event.propertyName === 'transform' && spinning) onDone(); }}
        role="img"
        aria-label={`Колесо: ${people.map((person) => person.name).join(', ')}`}
      >
        {people.map((person, index) => {
          const middle = index * step + step / 2;
          // Names on the left half are turned over, so none reads upside down at rest.
          const flip = middle > 180;
          return (
            <g key={person.id}>
              <path d={slicePath(index, count, radius)} fill={sliceColor(index, count)} stroke="#161514" strokeWidth="1.5" />
              <text
                x={radius}
                y={radius}
                transform={flip
                  ? `rotate(${middle + 90} ${radius} ${radius}) translate(${-radius * 0.9} 0)`
                  : `rotate(${middle - 90} ${radius} ${radius}) translate(${radius * 0.9} 0)`}
                textAnchor={flip ? 'start' : 'end'}
                dominantBaseline="central"
                fontSize={fontSize}
                fontWeight={600}
                fill="#F4F0E8"
              >
                {firstName(person.name)}
              </text>
            </g>
          );
        })}
        <circle cx={radius} cy={radius} r={radius * 0.16} fill="#161514" stroke="#D1B46B" strokeWidth="2" />
      </svg>
      <span className="fun-wheel-hub" aria-hidden="true"><Gift size={22} /></span>
    </div>
  );
}

/* ---------- the page ---------- */

export function FunPage() {
  const cached = peekSecureApi<FunResponse>(BOOTSTRAP, API);
  const [santa, setSanta] = useState<SantaView | null>(cached?.santa ?? null);
  const [loading, setLoading] = useState(!cached);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await secureApi<FunResponse>(BOOTSTRAP, API, { forceRefresh: true });
      setSanta(response.santa);
      setError(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Не вдалося завантажити гру.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function act(action: string, extra: Record<string, unknown> = {}): Promise<SantaView | null> {
    setBusy(action);
    setError(null);
    try {
      const response = await secureApi<FunResponse>({ action, ...(santa?.round ? { round_id: santa.round.id } : {}), ...extra }, API);
      return response.santa;
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Не вдалося виконати дію.');
      void load();
      return null;
    } finally {
      setBusy(null);
    }
  }

  async function run(action: string, extra: Record<string, unknown> = {}) {
    const next = await act(action, extra);
    if (next) setSanta(next);
  }

  return (
    <div className="mv3 fun">
      <header className="fun-head">
        <span className="fun-head-icon" aria-hidden="true"><Gift size={24} /></span>
        <div>
          <h2>{santa?.round?.title || 'Таємний Санта'}</h2>
          <p>Кожен дарує подарунок одному колезі, і ніхто не знає, хто його Санта.</p>
        </div>
      </header>

      {error ? (
        <div className="mv3-alert" role="alert">
          <span>{error}</span>
          <button type="button" aria-label="Закрити" onClick={() => setError(null)}><X size={16} /></button>
        </div>
      ) : null}

      {loading && !santa ? <div className="mv3-loading" role="status" aria-label="Завантажуємо гру"><span /><span /><span /></div> : null}

      {santa && !santa.round ? <NoRound canManage={Boolean(santa.canManage)} busy={busy} onStart={(title, note) => run('fun_santa_start', { title, note })} /> : null}
      {santa?.round?.status === 'open' ? <Enrolment santa={santa} busy={busy} onRun={run} /> : null}
      {santa?.round && santa.round.status !== 'open' ? <Draw santa={santa} busy={busy} onSpin={() => act('fun_santa_spin')} onApply={setSanta} onRun={run} /> : null}
    </div>
  );
}

/* ---------- no game yet ---------- */

function StartForm({ busy, onStart, label }: { busy: string | null; onStart: (title: string, note: string) => void; label: string }) {
  const [title, setTitle] = useState('Таємний Санта');
  const [note, setNote] = useState('');
  return (
    <form className="fun-card fun-form" onSubmit={(event) => { event.preventDefault(); onStart(title, note); }}>
      <label>
        <span>Назва гри</span>
        <input value={title} maxLength={80} onChange={(event) => setTitle(event.target.value)} />
      </label>
      <label>
        <span>Умови для всіх <small>(необовʼязково)</small></span>
        <textarea value={note} maxLength={500} rows={3} placeholder="Наприклад: подарунок до 500 грн, обмін 27 грудня після зміни" onChange={(event) => setNote(event.target.value)} />
      </label>
      <button type="submit" className="mv3-primary" disabled={Boolean(busy)}>
        {busy === 'fun_santa_start' ? <RefreshCw size={16} className="fun-spin-icon" aria-hidden="true" /> : <Sparkles size={16} aria-hidden="true" />}
        {label}
      </button>
    </form>
  );
}

function NoRound({ canManage, busy, onStart }: { canManage: boolean; busy: string | null; onStart: (title: string, note: string) => void }) {
  return (
    <>
      <section className="fun-card fun-steps" aria-label="Як це працює">
        <ol>
          <li><b>Набір.</b> Кожен вирішує, чи грає, і може написати побажання до подарунка.</li>
          <li><b>Жеребкування.</b> Адміністратор завершує набір, і пари фіксуються. Нікому не випаде він сам.</li>
          <li><b>Колесо.</b> Кожен крутить колесо й дізнається, кому дарує. Хто випав, зникає з колеса.</li>
        </ol>
      </section>
      {canManage ? <StartForm busy={busy} onStart={onStart} label="Почати набір учасників" /> : (
        <p className="fun-card fun-muted">Гра ще не почалась. Щойно адміністратор відкриє набір, тут можна буде записатися.</p>
      )}
    </>
  );
}

/* ---------- sign-up ---------- */

function Enrolment({ santa, busy, onRun }: { santa: SantaView; busy: string | null; onRun: (action: string, extra?: Record<string, unknown>) => void }) {
  const me = santa.me ?? null;
  const [wish, setWish] = useState(me?.wish ?? '');
  useEffect(() => { setWish(me?.wish ?? ''); }, [me?.wish]);
  const players = santa.players ?? [];
  const wishChanged = Boolean(me?.joined) && wish.trim() !== (me?.wish ?? '');

  return (
    <>
      {santa.round?.note ? <p className="fun-card fun-note">{santa.round.note}</p> : null}

      <section className="fun-card fun-answer" aria-label="Твоя участь">
        <h3>{me ? (me.joined ? 'Ти граєш' : 'Ти не граєш') : 'Береш участь?'}</h3>
        <div className="fun-choice" role="radiogroup" aria-label="Участь у грі">
          <button type="button" role="radio" aria-checked={me?.joined === true} className={me?.joined === true ? 'is-on' : ''} disabled={Boolean(busy)} onClick={() => onRun('fun_santa_answer', { joined: true, wish })}>
            <Check size={16} aria-hidden="true" /> Беру участь
          </button>
          <button type="button" role="radio" aria-checked={me?.joined === false} className={me?.joined === false ? 'is-on is-no' : ''} disabled={Boolean(busy)} onClick={() => onRun('fun_santa_answer', { joined: false })}>
            <X size={16} aria-hidden="true" /> Не беру
          </button>
        </div>
        {me?.joined ? (
          <form className="fun-wish" onSubmit={(event) => { event.preventDefault(); onRun('fun_santa_answer', { joined: true, wish }); }}>
            <label htmlFor="fun-wish">Побажання для свого Санти <small>(побачить лише він)</small></label>
            <textarea id="fun-wish" value={wish} maxLength={300} rows={2} placeholder="Люблю чай, настолки, не люблю солодке…" onChange={(event) => setWish(event.target.value)} />
            {wishChanged ? <button type="submit" className="mv3-secondary" disabled={Boolean(busy)}>Зберегти побажання</button> : null}
          </form>
        ) : null}
      </section>

      <PeopleRow title="Грають" people={players} empty="Поки ніхто не записався. Будь першим!" />
      <PeopleRow title="Не грають" people={santa.declined ?? []} />
      {santa.canManage ? <PeopleRow title="Ще не відповіли" people={santa.waiting ?? []} /> : null}

      {santa.canManage ? (
        <section className="fun-card fun-admin" aria-label="Керування грою">
          <h3>Керування</h3>
          <p className="fun-muted">
            {players.length < 3
              ? `Щоб роздати пари, потрібно щонайменше троє учасників. Зараз ${players.length}.`
              : `Після завершення набору записатися вже не можна, а кожен із ${players.length} учасників зможе крутити колесо.`}
          </p>
          <div className="fun-admin-actions">
            <button
              type="button"
              className="mv3-primary"
              disabled={Boolean(busy) || players.length < 3}
              onClick={() => { if (window.confirm(`Завершити набір? Пари для ${players.length} учасників буде зафіксовано, змінити їх уже не вийде.`)) onRun('fun_santa_close'); }}
            >
              {busy === 'fun_santa_close' ? <RefreshCw size={16} className="fun-spin-icon" aria-hidden="true" /> : <Sparkles size={16} aria-hidden="true" />}
              Завершити набір і роздати пари
            </button>
            <CancelButton busy={busy} onRun={onRun} />
          </div>
        </section>
      ) : null}
    </>
  );
}

function CancelButton({ busy, onRun }: { busy: string | null; onRun: (action: string) => void }) {
  return (
    <button
      type="button"
      className="fun-danger-link"
      disabled={Boolean(busy)}
      onClick={() => { if (window.confirm('Скасувати гру? Усі записи й пари буде видалено.')) onRun('fun_santa_cancel'); }}
    >
      Скасувати гру
    </button>
  );
}

/* ---------- the draw ---------- */

type Phase = 'idle' | 'asking' | 'spinning' | 'revealed';

function Draw({ santa, busy, onSpin, onApply, onRun }: {
  santa: SantaView;
  busy: string | null;
  onSpin: () => Promise<SantaView | null>;
  onApply: (view: SantaView) => void;
  onRun: (action: string, extra?: Record<string, unknown>) => void;
}) {
  const reduceMotion = useReducedMotion();
  const me = santa.me ?? null;
  const players = santa.players ?? [];
  const total = players.length;
  const spunCount = santa.spunCount ?? 0;
  const finished = santa.round?.status === 'finished';

  // While the wheel turns it keeps the names it had before the spin: the
  // person it lands on leaves the wheel only once the result is shown.
  const [frozen, setFrozen] = useState<Person[] | null>(null);
  const [rotation, setRotation] = useState(0);
  const [phase, setPhase] = useState<Phase>('idle');
  const pending = useRef<SantaView | null>(null);
  const wheel = useMemo(() => frozen ?? santa.wheel ?? [], [frozen, santa.wheel]);

  async function spin() {
    const before = santa.wheel ?? [];
    setFrozen(before);
    setPhase('asking');
    const next = await onSpin();
    if (!next?.receiver) {
      setFrozen(null);
      setPhase('idle');
      return;
    }
    pending.current = next;
    const index = before.findIndex((person) => person.id === next.receiver?.id);
    if (reduceMotion || index < 0) {
      finish();
      return;
    }
    const step = 360 / before.length;
    // A small random offset inside the slice, so the pointer never sits on the exact middle.
    const jitter = (Math.random() - 0.5) * step * 0.6;
    const target = 360 - (index * step + step / 2) + jitter;
    setRotation((current) => current - (current % 360) + TURNS * 360 + target);
    setPhase('spinning');
  }

  function finish() {
    if (pending.current) onApply(pending.current);
    pending.current = null;
    setFrozen(null);
    setPhase('revealed');
  }

  const receiver = santa.receiver ?? null;
  const showResult = receiver && phase !== 'spinning' && phase !== 'asking';

  return (
    <>
      {santa.round?.note ? <p className="fun-card fun-note">{santa.round.note}</p> : null}

      <section className="fun-card fun-progress" aria-label="Хід гри">
        <div>
          <strong>{finished ? 'Усі дізналися своїх підопічних' : `Крутнули ${spunCount} з ${total}`}</strong>
          <span>{finished ? 'Таємні Санти, до справи!' : `Ще не крутили ${total - spunCount} ${plural(total - spunCount, 'людина', 'людини', 'людей')}. Хто випав, зникає з колеса.`}</span>
        </div>
        <div className="mv3-progress" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={spunCount} aria-label="Скільки учасників уже крутнули колесо">
          <span style={{ transform: `scaleX(${total ? spunCount / total : 0})` }} />
        </div>
      </section>

      {me?.joined && !me.spun && phase !== 'revealed' ? (
        <section className="fun-card fun-draw" aria-label="Колесо">
          <Wheel people={wheel} rotation={rotation} spinning={phase === 'spinning'} onDone={finish} />
          <button type="button" className="mv3-primary fun-spin-button" disabled={phase !== 'idle' || Boolean(busy) || !wheel.length} onClick={() => void spin()}>
            {phase === 'idle' ? <><Sparkles size={18} aria-hidden="true" /> Крутити колесо</> : phase === 'asking' ? <><RefreshCw size={16} className="fun-spin-icon" aria-hidden="true" /> Готуємо колесо…</> : 'Крутиться…'}
          </button>
          <p className="fun-muted">Крутити можна один раз. Результат побачиш лише ти.</p>
        </section>
      ) : null}

      {showResult ? (
        <section className={`fun-card fun-result${phase === 'revealed' ? ' is-fresh' : ''}`} aria-live="polite" aria-label="Твій підопічний">
          <p className="fun-result-lead">Ти — Таємний Санта для</p>
          <Avatar person={receiver} size="l" />
          <h3>{receiver.name}</h3>
          <p className="fun-result-role">{receiver.position}</p>
          {receiver.wish ? (
            <blockquote>
              <span>Побажання</span>
              {receiver.wish}
            </blockquote>
          ) : <p className="fun-muted">Побажань не залишив, тож дивуй на свій смак.</p>}
          <p className="fun-muted">Нікому не кажи, кого тобі випало.</p>
        </section>
      ) : null}

      {me && !me.joined ? <p className="fun-card fun-muted">Ти не береш участі в цій грі. Можна просто стежити, як інші крутять колесо.</p> : null}
      {!me ? <p className="fun-card fun-muted">Набір завершено без тебе. Наступного разу запишись, поки набір відкритий.</p> : null}

      {/* Who is still on the wheel; a player about to spin sees them on the wheel itself. */}
      {!finished && !(me?.joined && !me.spun) ? <PeopleRow title="Ще на колесі" people={santa.wheel ?? []} /> : null}
      <section className="fun-people" aria-label="Учасники">
        <h3>Учасники <span>{total}</span></h3>
        <ul>
          {players.map((person) => (
            <li key={person.id} className={person.spun ? 'is-done' : ''} title={person.spun ? 'Уже крутнув колесо' : 'Ще не крутив'}>
              <Avatar person={person} size="s" />
              <span>{person.name}</span>
              {person.spun ? <Check size={14} aria-label="крутнув" /> : null}
            </li>
          ))}
        </ul>
      </section>

      {santa.canManage ? (
        <section className="fun-card fun-admin" aria-label="Керування грою">
          <h3>Керування</h3>
          {finished ? (
            <StartForm busy={busy} onStart={(title, note) => onRun('fun_santa_start', { title, note })} label="Почати нову гру" />
          ) : (
            <>
              <p className="fun-muted">Пари бачить лише той, хто крутить. Навіть адміністратор їх не знає.</p>
              <div className="fun-admin-actions"><CancelButton busy={busy} onRun={onRun} /></div>
            </>
          )}
        </section>
      ) : null}
    </>
  );
}
