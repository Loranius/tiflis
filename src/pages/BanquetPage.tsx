import { ArrowLeft, CalendarDays, Maximize2, Minimize2, Minus, Plus, Printer, Search, Trash2, Users, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { peekSecureApi, secureApi } from '../lib/secureApi';
import { plural } from '../lib/text';
import {
  Thumb,
  categoryLabel,
  sectionLabel,
  sectionOrder,
  useMenuData,
  type MenuItem,
} from '../components/menu/menuShared';
import './menu-v3.css';
import './banquet.css';

/* «Банкети»: the admin sits with the guests at a laptop, shows the dishes as
   big photo tiles and builds the banquet menu on the spot. The server copies
   names and prices into the order when it is saved (tiflis-banquet-api). */

const API = 'tiflis-banquet-api';
const LIST = { action: 'banquet_list' } as const;

interface BanquetLine {
  item_id: number;
  name: string;
  section: string;
  category: string;
  price: number;
  weight: string;
  qty: number;
}

interface Banquet {
  id: string;
  client_name: string;
  phone: string;
  event_name: string;
  event_date: string;
  event_time: string;
  guests: number | null;
  note: string;
  lines: BanquetLine[];
  total: number;
  created_by: string;
  updated_by: string;
  created_at: string;
  updated_at: string;
}

type ListResponse = { ok: true; banquets: Banquet[] };
type SaveResponse = { ok: true; banquet: Banquet; banquets: Banquet[] };

interface Draft {
  id: string | null;
  client_name: string;
  phone: string;
  event_name: string;
  event_date: string;
  event_time: string;
  guests: string;
  note: string;
  /** item_id → quantity, in the order dishes were added. */
  qty: Map<number, number>;
  /** What was saved on the order, for dishes no longer in the menu. */
  saved: Map<number, BanquetLine>;
}

const EMPTY_DRAFT: Draft = {
  id: null,
  client_name: '',
  phone: '',
  event_name: '',
  event_date: '',
  event_time: '',
  guests: '',
  note: '',
  qty: new Map(),
  saved: new Map(),
};

/** Sections a banquet is built from; lunches are a weekday offer, not a banquet dish. */
const BANQUET_SECTIONS = new Set(['main', 'season', 'banquet', 'lean', 'bar', 'wine']);

const money = (value: number) => `${new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 2 }).format(value)} ₴`;
const priceOf = (item: MenuItem) => Number(item.price ?? 0) || 0;

function kyivToday(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Kyiv' }).format(new Date());
}

function longDate(day: string): string {
  if (!day) return '';
  const date = new Date(`${day}T12:00:00Z`);
  return new Intl.DateTimeFormat('uk-UA', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(date);
}

function shortDate(day: string): { day: string; month: string; weekday: string } {
  const date = new Date(`${day}T12:00:00Z`);
  return {
    day: String(date.getUTCDate()),
    month: new Intl.DateTimeFormat('uk-UA', { month: 'short', timeZone: 'UTC' }).format(date).replace('.', ''),
    weekday: new Intl.DateTimeFormat('uk-UA', { weekday: 'short', timeZone: 'UTC' }).format(date),
  };
}

function draftFrom(banquet: Banquet): Draft {
  return {
    id: banquet.id,
    client_name: banquet.client_name,
    phone: banquet.phone,
    event_name: banquet.event_name,
    event_date: banquet.event_date,
    event_time: banquet.event_time,
    guests: banquet.guests ? String(banquet.guests) : '',
    note: banquet.note,
    qty: new Map(banquet.lines.map((line) => [line.item_id, line.qty])),
    saved: new Map(banquet.lines.map((line) => [line.item_id, line])),
  };
}

function sameDraft(left: Draft, right: Draft): boolean {
  const fields: (keyof Draft)[] = ['client_name', 'phone', 'event_name', 'event_date', 'event_time', 'guests', 'note'];
  if (fields.some((field) => left[field] !== right[field])) return false;
  if (left.qty.size !== right.qty.size) return false;
  for (const [id, qty] of left.qty) if (right.qty.get(id) !== qty) return false;
  return true;
}

export function BanquetPage() {
  const [banquets, setBanquets] = useState<Banquet[] | null>(() => peekSecureApi<ListResponse>(LIST, API)?.banquets ?? null);
  const [listError, setListError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [baseline, setBaseline] = useState<Draft | null>(null);

  const loadList = useCallback(async () => {
    setListError(null);
    try {
      const response = await secureApi<ListResponse>(LIST, API, { forceRefresh: true });
      setBanquets(response.banquets);
    } catch (reason) {
      setListError(reason instanceof Error ? reason.message : 'Не вдалося завантажити банкети.');
    }
  }, []);

  useEffect(() => { void loadList(); }, [loadList]);

  const open = (next: Draft) => {
    setDraft(next);
    setBaseline(next);
    window.scrollTo({ top: 0 });
  };

  if (draft && baseline) {
    return (
      <Composer
        draft={draft}
        setDraft={setDraft}
        dirty={!sameDraft(draft, baseline)}
        onSaved={(saved, list) => {
          setBanquets(list);
          const next = draftFrom(saved);
          setDraft(next);
          setBaseline(next);
        }}
        onDeleted={(list) => {
          setBanquets(list);
          setDraft(null);
          setBaseline(null);
        }}
        onClose={() => {
          setDraft(null);
          setBaseline(null);
        }}
      />
    );
  }

  return <BanquetList banquets={banquets} error={listError} retry={loadList} onNew={() => open({ ...EMPTY_DRAFT, qty: new Map(), saved: new Map() })} onOpen={(banquet) => open(draftFrom(banquet))} />;
}

/* ---------------- List ---------------- */

function BanquetList({
  banquets,
  error,
  retry,
  onNew,
  onOpen,
}: {
  banquets: Banquet[] | null;
  error: string | null;
  retry: () => void;
  onNew: () => void;
  onOpen: (banquet: Banquet) => void;
}) {
  const today = kyivToday();
  const upcoming = (banquets || []).filter((banquet) => banquet.event_date >= today);
  const past = (banquets || []).filter((banquet) => banquet.event_date < today).reverse();

  return (
    <div className="mv3 bq-list-page">
      <div className="bq-list-head">
        <div>
          <p>Складайте меню разом із гостями: страви з фото, кількість і сума одразу.</p>
        </div>
        <button type="button" className="mv3-primary" onClick={onNew}><Plus size={18} aria-hidden="true" /> Нове меню</button>
      </div>

      {error ? (
        <div className="mv3-alert" role="alert">
          <span>{error}</span>
          <button type="button" onClick={retry}>Ще раз</button>
        </div>
      ) : null}

      {!banquets && !error ? <div className="mv3-loading" role="status" aria-label="Завантажуємо банкети"><span /><span /><span /></div> : null}

      {banquets && !banquets.length ? (
        <div className="bq-empty">
          <CalendarDays size={28} aria-hidden="true" />
          <p>Банкетів ще немає. Натисніть «Нове меню», коли гості сядуть складати замовлення.</p>
        </div>
      ) : null}

      {upcoming.length ? <BanquetGroup title="Найближчі" banquets={upcoming} onOpen={onOpen} /> : null}
      {past.length ? <BanquetGroup title="Минулі" banquets={past} onOpen={onOpen} muted /> : null}
    </div>
  );
}

function BanquetGroup({ title, banquets, onOpen, muted }: { title: string; banquets: Banquet[]; onOpen: (banquet: Banquet) => void; muted?: boolean }) {
  return (
    <section className={`bq-group${muted ? ' is-muted' : ''}`}>
      <h3>{title}</h3>
      <div className="bq-cards">
        {banquets.map((banquet) => {
          const date = shortDate(banquet.event_date);
          const dishes = banquet.lines.reduce((sum, line) => sum + line.qty, 0);
          return (
            <button key={banquet.id} type="button" className="bq-card" onClick={() => onOpen(banquet)}>
              <span className="bq-card-date">
                <b>{date.day}</b>
                <span>{date.month}</span>
                <small>{date.weekday}</small>
              </span>
              <span className="bq-card-body">
                <strong>{banquet.client_name}</strong>
                <span>{[banquet.event_time, banquet.event_name].filter(Boolean).join(' · ')}</span>
                <small>
                  {banquet.guests ? `${banquet.guests} ${plural(banquet.guests, 'гість', 'гості', 'гостей')} · ` : ''}
                  {dishes} {plural(dishes, 'порція', 'порції', 'порцій')}
                </small>
              </span>
              <span className="bq-card-total">{money(banquet.total)}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

/* ---------------- Composer ---------------- */

interface Line {
  id: number;
  name: string;
  category: string;
  section: string;
  weight: string;
  price: number;
  qty: number;
  gone: boolean;
}

function Composer({
  draft,
  setDraft,
  dirty,
  onSaved,
  onDeleted,
  onClose,
}: {
  draft: Draft;
  setDraft: (update: (current: Draft | null) => Draft | null) => void;
  dirty: boolean;
  onSaved: (saved: Banquet, list: Banquet[]) => void;
  onDeleted: (list: Banquet[]) => void;
  onClose: () => void;
}) {
  const { items, loading: menuLoading, error: menuError, load: reloadMenu } = useMenuData();
  const rootRef = useRef<HTMLDivElement>(null);
  const orderRef = useRef<HTMLFormElement>(null);
  const [orderVisible, setOrderVisible] = useState(false);
  const [section, setSection] = useState('main');
  const [query, setQuery] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const banquetItems = useMemo(() => items.filter((item) => BANQUET_SECTIONS.has(item.section)), [items]);
  const byId = useMemo(() => new Map(items.map((item) => [item.id, item])), [items]);

  const sections = useMemo(() => {
    const present = [...new Set(banquetItems.map((item) => item.section))];
    return present.sort((left, right) => sectionOrder(left) - sectionOrder(right));
  }, [banquetItems]);

  useEffect(() => {
    if (sections.length && !sections.includes(section)) setSection(sections[0] ?? 'main');
  }, [sections, section]);

  const search = query.trim().toLocaleLowerCase('uk');
  const visible = useMemo(() => {
    const list = search
      ? banquetItems.filter((item) => `${item.name} ${item.category} ${item.description || ''}`.toLocaleLowerCase('uk').includes(search))
      : banquetItems.filter((item) => item.section === section);
    const groups: { key: string; title: string; items: MenuItem[] }[] = [];
    for (const item of list) {
      const key = `${item.section}/${item.category}`;
      let group = groups[groups.length - 1];
      if (!group || group.key !== key) {
        group = { key, title: search ? `${categoryLabel(item.category)} · ${sectionLabel(item.section)}` : categoryLabel(item.category), items: [] };
        groups.push(group);
      }
      group.items.push(item);
    }
    return groups;
  }, [banquetItems, section, search]);

  const lines: Line[] = useMemo(() => {
    const result: Line[] = [];
    for (const [id, qty] of draft.qty) {
      const item = byId.get(id);
      const saved = draft.saved.get(id);
      if (item) {
        result.push({ id, name: item.name, category: item.category, section: item.section, weight: item.weight || '', price: priceOf(item), qty, gone: false });
      } else if (saved) {
        result.push({ id, name: saved.name, category: saved.category, section: saved.section, weight: saved.weight, price: saved.price, qty, gone: true });
      } else if (!items.length) {
        result.push({ id, name: '…', category: '', section: '', weight: '', price: 0, qty, gone: false });
      }
    }
    return result;
  }, [draft.qty, draft.saved, byId, items.length]);

  const lineGroups = useMemo(() => {
    const sorted = [...lines].sort((left, right) => {
      const leftItem = byId.get(left.id);
      const rightItem = byId.get(right.id);
      return sectionOrder(left.section) - sectionOrder(right.section)
        || (leftItem && rightItem ? items.indexOf(leftItem) - items.indexOf(rightItem) : 0);
    });
    const groups: { title: string; lines: Line[] }[] = [];
    for (const line of sorted) {
      const title = categoryLabel(line.category) || 'Інше';
      const last = groups[groups.length - 1];
      if (last && last.title === title) last.lines.push(line); else groups.push({ title, lines: [line] });
    }
    return groups;
  }, [lines, byId, items]);

  const portions = lines.reduce((sum, line) => sum + line.qty, 0);
  const total = lines.reduce((sum, line) => sum + line.price * line.qty, 0);
  const guests = Number(draft.guests) || 0;

  const patch = (fields: Partial<Draft>) => setDraft((current) => (current ? { ...current, ...fields } : current));

  const setQty = (id: number, qty: number) => setDraft((current) => {
    if (!current) return current;
    const next = new Map(current.qty);
    if (qty <= 0) next.delete(id); else next.set(id, Math.min(999, qty));
    return { ...current, qty: next };
  });

  const step = (id: number, delta: number) => setQty(id, (draft.qty.get(id) || 0) + delta);

  // Leaving with unsaved changes asks first: a menu agreed with guests is easy to lose.
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const close = () => {
    if (dirty && !window.confirm('Зміни в меню не збережено. Вийти без збереження?')) return;
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    onClose();
  };

  useEffect(() => {
    const sync = () => setFullscreen(document.fullscreenElement === rootRef.current);
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);

  // The order panel fills the screen from wherever it starts, so the total and
  // Save stay in view before the page is scrolled as well as after.
  useEffect(() => {
    const panel = orderRef.current;
    if (!panel) return;
    let frame = 0;
    const fit = () => {
      frame = 0;
      if (!window.matchMedia('(min-width: 1024px)').matches) { panel.style.maxHeight = ''; return; }
      const top = Math.max(panel.getBoundingClientRect().top, 72);
      panel.style.maxHeight = `${Math.max(360, window.innerHeight - top - 16)}px`;
    };
    const schedule = () => { if (!frame) frame = window.requestAnimationFrame(fit); };
    fit();
    const scroller = rootRef.current;
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    scroller?.addEventListener('scroll', schedule, { passive: true });
    document.addEventListener('fullscreenchange', schedule);
    // On a phone the summary bar hides while the order itself is on screen.
    const observer = new IntersectionObserver(([entry]) => setOrderVisible(Boolean(entry?.isIntersecting)));
    observer.observe(panel);
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      scroller?.removeEventListener('scroll', schedule);
      document.removeEventListener('fullscreenchange', schedule);
      observer.disconnect();
    };
  }, []);

  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    else void rootRef.current?.requestFullscreen?.().catch(() => undefined);
  };

  const save = async (event?: FormEvent) => {
    event?.preventDefault();
    setError(null);
    setNotice(null);
    if (!draft.client_name.trim()) return setError('Вкажіть імʼя замовника.');
    if (!draft.event_date) return setError('Вкажіть дату банкету.');
    if (!draft.event_time) return setError('Вкажіть час банкету.');
    if (!draft.qty.size) return setError('Додайте хоча б одну страву.');
    setSaving(true);
    try {
      const response = await secureApi<SaveResponse>({
        action: 'banquet_save',
        id: draft.id || undefined,
        client_name: draft.client_name,
        phone: draft.phone,
        event_name: draft.event_name,
        event_date: draft.event_date,
        event_time: draft.event_time,
        guests: draft.guests ? Number(draft.guests) : null,
        note: draft.note,
        lines: [...draft.qty].map(([item_id, qty]) => ({ item_id, qty })),
      }, API);
      onSaved(response.banquet, response.banquets);
      setNotice('Меню збережено');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Не вдалося зберегти меню.');
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!draft.id) return;
    setSaving(true);
    setError(null);
    try {
      const response = await secureApi<ListResponse>({ action: 'banquet_delete', id: draft.id }, API);
      onDeleted(response.banquets);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Не вдалося видалити меню.');
      setSaving(false);
    }
  };

  // A hint like «Вкажіть дату» goes away as soon as the admin edits the order.
  useEffect(() => { setError(null); }, [draft.client_name, draft.event_date, draft.event_time, draft.qty]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 2600);
    return () => window.clearTimeout(timer);
  }, [notice]);

  return (
    <div ref={rootRef} className={`mv3 bq${fullscreen ? ' is-fullscreen' : ''}`}>
      <div className="bq-toolbar">
        <button type="button" className="bq-icon-button" onClick={close} aria-label="До списку банкетів"><ArrowLeft size={20} aria-hidden="true" /></button>
        <label className="bq-search">
          <Search size={18} aria-hidden="true" />
          <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Пошук страви" aria-label="Пошук страви" />
          {query ? <button type="button" onClick={() => setQuery('')} aria-label="Очистити пошук"><X size={16} aria-hidden="true" /></button> : null}
        </label>
        <div className="bq-sections" role="tablist" aria-label="Розділи меню">
          {sections.map((key) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={!search && section === key}
              className={!search && section === key ? 'is-active' : ''}
              onClick={() => { setSection(key); setQuery(''); }}
            >
              {sectionLabel(key)}
            </button>
          ))}
        </div>
        <div className="bq-toolbar-actions">
          <button type="button" className="bq-icon-button" onClick={() => window.print()} disabled={!lines.length} aria-label="Друк меню для гостей" title="Друк меню"><Printer size={19} aria-hidden="true" /></button>
          <button type="button" className="bq-icon-button" onClick={toggleFullscreen} aria-label={fullscreen ? 'Вийти з повного екрана' : 'На весь екран'} title={fullscreen ? 'Вийти з повного екрана' : 'На весь екран'}>
            {fullscreen ? <Minimize2 size={19} aria-hidden="true" /> : <Maximize2 size={19} aria-hidden="true" />}
          </button>
        </div>
      </div>

      <div className="bq-layout">
        <div className="bq-catalog">
          {menuError && !items.length ? (
            <div className="mv3-alert" role="alert"><span>{menuError}</span><button type="button" onClick={() => void reloadMenu()}>Ще раз</button></div>
          ) : null}
          {menuLoading && !items.length ? <div className="bq-tiles bq-tiles-loading" role="status" aria-label="Завантажуємо меню">{Array.from({ length: 8 }, (_, index) => <span key={index} />)}</div> : null}
          {items.length && !visible.length ? <p className="bq-nothing">Нічого не знайдено за запитом «{query.trim()}».</p> : null}
          {visible.map((group) => (
            <section key={group.key} className="bq-category">
              <h3>{group.title}</h3>
              <div className="bq-tiles">
                {group.items.map((item) => (
                  <DishTile key={item.id} item={item} qty={draft.qty.get(item.id) || 0} onAdd={() => step(item.id, 1)} onStep={(delta) => step(item.id, delta)} />
                ))}
              </div>
            </section>
          ))}
        </div>

        <form ref={orderRef} className="bq-order" onSubmit={(event) => void save(event)} noValidate>
          <div className="bq-order-scroll">
            <h2>{draft.id ? 'Замовлення' : 'Нове замовлення'}</h2>
            <div className="bq-fields">
              <label className="bq-field is-wide">
                <span>Замовник *</span>
                <input value={draft.client_name} onChange={(event) => patch({ client_name: event.target.value })} maxLength={120} autoComplete="off" placeholder="Імʼя та прізвище" />
              </label>
              <label className="bq-field">
                <span>Дата *</span>
                <input type="date" value={draft.event_date} onChange={(event) => patch({ event_date: event.target.value })} />
              </label>
              <label className="bq-field">
                <span>Час *</span>
                <input type="time" value={draft.event_time} onChange={(event) => patch({ event_time: event.target.value })} step={300} />
              </label>
              <label className="bq-field">
                <span>Телефон</span>
                <input type="tel" inputMode="tel" value={draft.phone} onChange={(event) => patch({ phone: event.target.value })} maxLength={40} autoComplete="off" placeholder="+380" />
              </label>
              <label className="bq-field">
                <span>Гостей</span>
                <input type="number" inputMode="numeric" min={1} max={1000} value={draft.guests} onChange={(event) => patch({ guests: event.target.value.replace(/\D/g, '').slice(0, 4) })} />
              </label>
              <label className="bq-field is-wide">
                <span>Подія</span>
                <input value={draft.event_name} onChange={(event) => patch({ event_name: event.target.value })} maxLength={120} placeholder="Ювілей, весілля, корпоратив…" />
              </label>
            </div>

            <div className="bq-lines">
              {!lines.length ? <p className="bq-lines-empty">Торкніться страви ліворуч, щоб додати її в меню.</p> : null}
              {lineGroups.map((group) => (
                <div key={group.title} className="bq-line-group">
                  <h3>{group.title}</h3>
                  {group.lines.map((line) => (
                    <div key={line.id} className="bq-line">
                      <div className="bq-line-name">
                        <strong>{line.name}</strong>
                        <small>
                          {[line.weight, money(line.price)].filter(Boolean).join(' · ')}
                          {line.gone ? ' · вже немає в меню' : ''}
                        </small>
                        {guests > 1 && line.qty !== guests ? (
                          <button type="button" className="bq-per-guest" onClick={() => setQty(line.id, guests)}>
                            <Users size={13} aria-hidden="true" /> на кожного гостя ({guests})
                          </button>
                        ) : null}
                      </div>
                      <Stepper value={line.qty} name={line.name} onStep={(delta) => step(line.id, delta)} onSet={(value) => setQty(line.id, value)} />
                      <b className="bq-line-sum">{money(line.price * line.qty)}</b>
                    </div>
                  ))}
                </div>
              ))}
            </div>

            <label className="bq-field is-wide bq-note">
              <span>Примітка</span>
              <textarea value={draft.note} onChange={(event) => patch({ note: event.target.value })} maxLength={2000} rows={3} placeholder="Подача, алергії, торт, декор…" />
            </label>
          </div>

          <div className="bq-order-foot">
            <div className="bq-total">
              <span>{portions} {plural(portions, 'порція', 'порції', 'порцій')}{guests ? ` · ${money(Math.round((total / guests) * 100) / 100)} на гостя` : ''}</span>
              <b>{money(total)}</b>
            </div>
            {error ? <p className="bq-error" role="alert">{error}</p> : null}
            {notice ? <p className="bq-notice" role="status">{notice}</p> : null}
            <div className="bq-foot-actions">
              {draft.id ? (
                confirmDelete ? (
                  <>
                    <button type="button" className="mv3-danger" disabled={saving} onClick={() => void remove()}>Видалити</button>
                    <button type="button" className="mv3-secondary" onClick={() => setConfirmDelete(false)}>Ні</button>
                  </>
                ) : (
                  <button type="button" className="bq-icon-button is-danger" onClick={() => setConfirmDelete(true)} aria-label="Видалити меню"><Trash2 size={18} aria-hidden="true" /></button>
                )
              ) : null}
              {!confirmDelete ? (
                <button type="submit" className="mv3-primary bq-save" disabled={saving || (!dirty && Boolean(draft.id))}>
                  {saving ? 'Зберігаємо…' : draft.id && !dirty ? 'Збережено' : 'Зберегти меню'}
                </button>
              ) : null}
            </div>
          </div>
        </form>
      </div>

      {lines.length && !orderVisible ? (
        <a className="bq-mobile-bar" href="#bq-order-anchor" onClick={(event) => { event.preventDefault(); orderRef.current?.scrollIntoView({ behavior: 'smooth' }); }}>
          <span>{portions} {plural(portions, 'порція', 'порції', 'порцій')}</span>
          <b>{money(total)}</b>
        </a>
      ) : null}

      {createPortal(<PrintSheet draft={draft} groups={lineGroups} total={total} guests={guests} />, document.body)}
    </div>
  );
}

function DishTile({ item, qty, onAdd, onStep }: { item: MenuItem; qty: number; onAdd: () => void; onStep: (delta: number) => void }) {
  return (
    <div className={`bq-tile${qty ? ' is-picked' : ''}${item.stopped ? ' is-stopped' : ''}`}>
      <button type="button" className="bq-tile-main" onClick={onAdd} aria-label={`Додати: ${item.name}${qty ? `, уже ${qty}` : ''}`}>
        <Thumb item={item} size="card" />
        {qty ? <span className="bq-tile-qty" aria-hidden="true">{qty}</span> : null}
        {item.stopped ? <span className="bq-tile-stop">Стоп</span> : null}
        <span className="bq-tile-text">
          <strong>{item.name}</strong>
          {item.description ? <span className="bq-tile-desc">{item.description}</span> : null}
          <span className="bq-tile-meta">
            <span>{item.weight || ''}</span>
            <b>{money(priceOf(item))}</b>
          </span>
        </span>
      </button>
      {qty ? (
        <div className="bq-tile-step">
          <button type="button" onClick={() => onStep(-1)} aria-label={`Менше: ${item.name}`}><Minus size={18} aria-hidden="true" /></button>
          <span aria-live="polite">{qty}</span>
          <button type="button" onClick={() => onStep(1)} aria-label={`Більше: ${item.name}`}><Plus size={18} aria-hidden="true" /></button>
        </div>
      ) : null}
    </div>
  );
}

function Stepper({ value, name, onStep, onSet }: { value: number; name: string; onStep: (delta: number) => void; onSet: (value: number) => void }) {
  const [text, setText] = useState(String(value));
  useEffect(() => { setText(String(value)); }, [value]);
  return (
    <div className="bq-stepper">
      <button type="button" onClick={() => onStep(-1)} aria-label={value === 1 ? `Прибрати: ${name}` : `Менше: ${name}`}>
        {value === 1 ? <X size={15} aria-hidden="true" /> : <Minus size={15} aria-hidden="true" />}
      </button>
      <input
        value={text}
        inputMode="numeric"
        aria-label={`Кількість: ${name}`}
        onChange={(event) => setText(event.target.value.replace(/\D/g, '').slice(0, 3))}
        onBlur={() => { const next = Number(text); if (next > 0) onSet(next); else setText(String(value)); }}
        onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); (event.target as HTMLInputElement).blur(); } }}
      />
      <button type="button" onClick={() => onStep(1)} aria-label={`Більше: ${name}`}><Plus size={15} aria-hidden="true" /></button>
    </div>
  );
}

/** The menu as the guests take it home: light paper, dishes by course, the total at the end. */
function PrintSheet({ draft, groups, total, guests }: { draft: Draft; groups: { title: string; lines: Line[] }[]; total: number; guests: number }) {
  return (
    <div className="bq-print" aria-hidden="true">
      <header>
        <p className="bq-print-brand">Тифліс</p>
        <h1>{draft.event_name || 'Банкетне меню'}</h1>
        <p>
          {[draft.client_name, longDate(draft.event_date), draft.event_time, guests ? `${guests} ${plural(guests, 'гість', 'гості', 'гостей')}` : '']
            .filter(Boolean)
            .join(' · ')}
        </p>
        {draft.phone ? <p>{draft.phone}</p> : null}
      </header>
      {groups.map((group) => (
        <section key={group.title}>
          <h2>{group.title}</h2>
          <table>
            <tbody>
              {group.lines.map((line) => (
                <tr key={line.id}>
                  <td>{line.name}{line.weight ? <small> · {line.weight}</small> : null}</td>
                  <td>{line.qty} × {money(line.price)}</td>
                  <td>{money(line.qty * line.price)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
      <footer>
        <span>Разом{guests ? ` · ${money(Math.round((total / guests) * 100) / 100)} на гостя` : ''}</span>
        <b>{money(total)}</b>
      </footer>
      {draft.note ? <p className="bq-print-note">{draft.note}</p> : null}
    </div>
  );
}
