import { AlertTriangle } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { peekSecureApi, secureApi } from '../../lib/secureApi';

/* What the Menu (reference + editor) and Навчання (menu trainer) share:
   the menu data, each person's progress, and the dish teaching blocks. */

export interface MenuItem {
  id: number;
  section: string;
  category: string;
  name: string;
  price: number | string | null;
  weight: string | null;
  description: string | null;
  photo: string | null;
  allergens: string[] | null;
  cook_time_normal: number | null;
  cook_time_busy: number | null;
  emoji: string | null;
  stopped: boolean;
  sort_order: number;
  updated_at: string | null;
  explain: string | null;
  sell_line: string | null;
  pairing: string | null;
  learning_reviewed: boolean;
}

export type Status = 'learning' | 'known';

export interface MenuBootstrapResponse {
  ok: true;
  permissions: { canToggleStop: boolean; canEdit: boolean };
  items: MenuItem[];
  progress?: { item_id: number; status: Status }[];
}

export const SECTION_META: Record<string, { label: string; order: number }> = {
  main: { label: 'Кухня', order: 1 },
  season: { label: 'Сезонне', order: 2 },
  bar: { label: 'Бар', order: 3 },
  wine: { label: 'Вино', order: 4 },
  lunch: { label: 'Обіди', order: 5 },
  banquet: { label: 'Банкет', order: 6 },
  lean: { label: 'Пісне', order: 7 },
};

const MAIN_CATEGORY_ORDER = [
  'Холодні закуски', 'Салати', 'Перші страви', 'Мангал', 'Основні страви',
  'Хінкалі', 'Хлібобулочні', 'Гарніри', 'Десерти', 'До пива',
];
const LUNCH_CATEGORY_ORDER = ['Понеділок', 'Вівторок', 'Середа', 'Четвер', 'Пятниця'];

/** Sections with a teaching plan: dishes a waiter describes to a guest. Bar and wine stay a reference. */
export const LEARNABLE = new Set(['main', 'season']);

export const sectionLabel = (section: string) => SECTION_META[section]?.label || section;
export const sectionOrder = (section: string) => SECTION_META[section]?.order ?? 99;
export const categoryLabel = (category: string) => (category === 'Хлібобулочні' ? 'Хачапурі й випічка' : category === 'Пятниця' ? 'Пʼятниця' : category);

export function categoryOrder(section: string, category: string): number {
  const list = section === 'main' ? MAIN_CATEGORY_ORDER : section === 'lunch' ? LUNCH_CATEGORY_ORDER : [];
  const index = list.indexOf(category);
  return index >= 0 ? index : 99;
}

export function byMenuOrder(left: MenuItem, right: MenuItem): number {
  return sectionOrder(left.section) - sectionOrder(right.section)
    || categoryOrder(left.section, left.category) - categoryOrder(right.section, right.category)
    || categoryLabel(left.category).localeCompare(categoryLabel(right.category), 'uk')
    || left.sort_order - right.sort_order
    || left.name.localeCompare(right.name, 'uk');
}

function initials(name: string): string {
  return name.replace(/[«»"'’ʼ]/g, '').split(/\s+/).filter(Boolean).slice(0, 2).map((word) => word[0]?.toUpperCase()).join('');
}

export const hasTeaching = (item: MenuItem) => Boolean(item.explain || item.sell_line || item.pairing || (item.allergens || []).length);

export function Thumb({ item, size }: { item: MenuItem; size: 'row' | 'card' | 'sheet' }) {
  const [broken, setBroken] = useState(false);
  return (
    <span className={`mv3-thumb is-${size}${item.photo && !broken ? '' : ' is-empty'}`} aria-hidden="true">
      {item.photo && !broken ? <img src={item.photo} alt="" loading="lazy" onError={() => setBroken(true)} /> : <b>{initials(item.name)}</b>}
    </span>
  );
}

export function Block({ title, tone, children }: { title: string; tone?: 'say'; children: ReactNode }) {
  return (
    <div className={`mv3-block${tone ? ` is-${tone}` : ''}`}>
      <h3>{title}</h3>
      <div>{children}</div>
    </div>
  );
}

/** Everything a waiter needs to say about a dish: the dish card and the trainer's answer. */
export function DishTeaching({ item }: { item: MenuItem }) {
  return (
    <>
      {!item.learning_reviewed && hasTeaching(item) ? (
        <p className="mv3-draft-note"><AlertTriangle size={15} aria-hidden="true" /> Чернетка: кухня ще не перевірила поради й алергени.</p>
      ) : null}
      {item.explain ? <Block title="Що це">{item.explain}</Block> : null}
      {item.description ? <Block title="Склад і подача">{item.description}</Block> : null}
      {item.sell_line ? <Block title="Як запропонувати гостю" tone="say">«{item.sell_line}»</Block> : null}
      {item.pairing ? <Block title="До чого порадити">{item.pairing}</Block> : null}
      {(item.allergens || []).length ? (
        <Block title="Алергени">
          <span className="mv3-allergens">{(item.allergens || []).map((allergen) => <span key={allergen}>{allergen}</span>)}</span>
        </Block>
      ) : null}
    </>
  );
}

const BOOTSTRAP = { action: 'menu_bootstrap' } as const;
const MENU_API = 'tiflis-menu-api';

/** Warm the menu's first request. */
export function prefetchMenu() {
  return secureApi(BOOTSTRAP, MENU_API);
}

/** The menu and this person's progress, with saves that roll back on failure. */
export function useMenuData() {
  const [data, setData] = useState<MenuBootstrapResponse | null>(null);
  const [items, setItems] = useState<MenuItem[]>([]);
  const [progress, setProgress] = useState<Map<number, Status>>(new Map());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const requestTicket = useRef(new Map<number, number>());

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const apply = (response: MenuBootstrapResponse) => {
      setData(response);
      setItems([...response.items].sort(byMenuOrder));
      setProgress(new Map((response.progress || []).map((row) => [row.item_id, row.status])));
    };
    // Paint the last known menu at once; the request below refreshes it.
    const known = peekSecureApi<MenuBootstrapResponse>(BOOTSTRAP, MENU_API);
    if (known) apply(known);
    try {
      apply(await secureApi<MenuBootstrapResponse>(BOOTSTRAP, MENU_API));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Не вдалося завантажити меню.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const saveStatus = useCallback(async (item: MenuItem, status: Status | null) => {
    // Each item counts its own requests; only the latest one may roll back, so a slow failure never undoes a newer save.
    const ticket = (requestTicket.current.get(item.id) || 0) + 1;
    requestTicket.current.set(item.id, ticket);
    let previous: Status | null = null;
    setProgress((current) => {
      previous = current.get(item.id) ?? null;
      const next = new Map(current);
      if (status) next.set(item.id, status); else next.delete(item.id);
      return next;
    });
    try {
      await secureApi({ action: 'menu_progress_set', id: item.id, status }, MENU_API);
    } catch {
      if (requestTicket.current.get(item.id) !== ticket) return;
      setProgress((current) => {
        const next = new Map(current);
        if (previous) next.set(item.id, previous); else next.delete(item.id);
        return next;
      });
      setError('Прогрес не збережено. Перевір звʼязок і спробуй ще раз.');
    }
  }, []);

  return { data, items, setItems, progress, loading, error, setError, load, saveStatus };
}
