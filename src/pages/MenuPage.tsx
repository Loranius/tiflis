import {
  AlertTriangle,
  BookOpen,
  Check,
  ChevronRight,
  Clock3,
  Edit3,
  GraduationCap,
  Image as ImageIcon,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { Overlay } from '../components/Overlay';
import { useDevelop } from '../lib/motion';
import { photoFileProblem, resizePhotoFile } from '../lib/photo';
import { secureApi } from '../lib/secureApi';
import './menu-v3.css';
import {
  DishTeaching,
  LEARNABLE,
  SECTION_META,
  Thumb,
  categoryLabel,
  categoryOrder,
  byMenuOrder,
  hasTeaching,
  prefetchMenu,
  sectionLabel,
  sectionOrder,
  useMenuData,
  type MenuItem,
  type Status,
} from '../components/menu/menuShared';

/* ---------- data ---------- */

const ALLERGENS = [
  'Глютен', 'Молоко', 'Яйця', 'Горіхи', 'Риба', 'Морепродукти', 'Соя',
  'Селера', 'Гірчиця', 'Кунжут', 'Лупин', 'Молюски', 'Діоксид сірки',
];

function money(value: number | string | null): string | null {
  if (value === null || value === '') return null;
  const amount = Number(value);
  if (!Number.isFinite(amount)) return null;
  return `${new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 0 }).format(amount)} ₴`;
}

function weightLabel(weight: string | null, section: string): string | null {
  if (!weight) return null;
  if (!/^\d+(?:[.,]\d+)?$/.test(weight.trim())) return weight;
  return section === 'bar' || section === 'wine' ? `${weight.trim()} мл` : `${weight.trim()} г`;
}

const normalizeApostrophes = (value: string) => value.replace(/[’ʼ'`]/g, 'ʼ');

/* ---------- page ---------- */

/** Warm the menu screen's first request. */
export const prefetch = prefetchMenu;

/** The menu as a reference (and the kitchen's editor). Learning it lives in «Навчання». */
export function MenuPage() {
  const { data, items, setItems, progress, loading, error, setError, load, saveStatus } = useMenuData();
  const developing = useDevelop(!data && loading);
  const [selected, setSelected] = useState<MenuItem | null>(null);
  const [editor, setEditor] = useState<EditorState | null>(null);

  const canEdit = Boolean(data?.permissions.canEdit);

  function onSaved(saved: MenuItem | null, removedId?: number) {
    setEditor(null);
    setSelected(null);
    if (removedId) setItems((current) => current.filter((item) => item.id !== removedId));
    if (saved) {
      setItems((current) => {
        const exists = current.some((item) => item.id === saved.id);
        return (exists ? current.map((item) => (item.id === saved.id ? saved : item)) : [...current, saved]).sort(byMenuOrder);
      });
    }
  }

  return (
    <div className={`mv3${developing ? ' tm-develop' : ''}`}>
      <div className="mv3-top">
        {/* Everyone who opens the Menu also has «Навчання» (same roles in acl.ts). */}
        <Link to="/training?tab=menu" className="mv3-learn" data-tour="menu-learn">
          <GraduationCap size={17} aria-hidden="true" /> Вчити меню
        </Link>
        {canEdit ? <button type="button" className="mv3-add" onClick={() => setEditor(createEditor())}><Plus size={17} aria-hidden="true" /> Позиція</button> : null}
      </div>

      {error ? (
        <div className="mv3-alert" role="alert">
          <span>{error}</span>
          {!data ? <button type="button" onClick={() => void load()}>Спробувати ще раз</button> : <button type="button" aria-label="Закрити" onClick={() => setError(null)}><X size={16} /></button>}
        </div>
      ) : null}

      {loading && !data ? <div className="mv3-loading" role="status" aria-label="Завантажуємо меню"><span /><span /><span /></div> : null}

      {data ? <Guide items={items} progress={progress} canEdit={canEdit} onOpen={setSelected} /> : null}

      {selected ? (
        <Overlay><DishSheet
          item={selected}
          status={progress.get(selected.id) ?? null}
          canEdit={canEdit}
          onClose={() => setSelected(null)}
          onStatus={(status) => void saveStatus(selected, status)}
          onEdit={() => { setEditor(createEditor(selected)); setSelected(null); }}
        /></Overlay>
      ) : null}

      {editor ? <Overlay><Editor initial={editor} items={items} onClose={() => setEditor(null)} onSaved={onSaved} /></Overlay> : null}
    </div>
  );
}

/* ---------- Довідник ---------- */

function Guide({ items, progress, canEdit, onOpen }: { items: MenuItem[]; progress: Map<number, Status>; canEdit: boolean; onOpen: (item: MenuItem) => void }) {
  const [query, setQuery] = useState('');
  const [section, setSection] = useState('main');
  const [category, setCategory] = useState('all');
  const [draftsOnly, setDraftsOnly] = useState(false);

  const sections = useMemo(() => [...new Set(items.map((item) => item.section))].sort((a, b) => sectionOrder(a) - sectionOrder(b)), [items]);
  const categories = useMemo(() => [...new Set(items.filter((item) => item.section === section).map((item) => item.category))]
    .sort((a, b) => categoryOrder(section, a) - categoryOrder(section, b) || categoryLabel(a).localeCompare(categoryLabel(b), 'uk')), [items, section]);
  const draftCount = useMemo(() => items.filter((item) => !item.learning_reviewed && hasTeaching(item)).length, [items]);

  useEffect(() => { if (draftsOnly && draftCount === 0) setDraftsOnly(false); }, [draftCount, draftsOnly]);

  const needle = normalizeApostrophes(query.trim().toLocaleLowerCase('uk-UA'));
  const visible = items.filter((item) => {
    if (draftsOnly && (item.learning_reviewed || !hasTeaching(item))) return false;
    if (needle) {
      return normalizeApostrophes([item.name, item.description, item.explain, item.category, ...(item.allergens || [])]
        .join(' ').toLocaleLowerCase('uk-UA')).includes(needle);
    }
    return draftsOnly || (item.section === section && (category === 'all' || item.category === category));
  });

  const groups: { key: string; title: string; items: MenuItem[] }[] = [];
  visible.forEach((item) => {
    const key = `${item.section}:${item.category}`;
    const last = groups[groups.length - 1];
    if (last?.key === key) last.items.push(item);
    else groups.push({ key, title: needle || draftsOnly ? `${sectionLabel(item.section)} · ${categoryLabel(item.category)}` : categoryLabel(item.category), items: [item] });
  });

  return (
    <section className="mv3-guide" aria-label="Довідник меню">
      <label className="mv3-search">
        <Search size={18} aria-hidden="true" />
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Страва, складник або алерген" aria-label="Пошук по меню" />
        {query ? <button type="button" onClick={() => setQuery('')} aria-label="Очистити пошук"><X size={16} /></button> : null}
      </label>

      {!needle && !draftsOnly ? (
        <>
          <div className="mv3-chips" role="radiogroup" aria-label="Розділ">
            {sections.map((key) => (
              <button key={key} type="button" role="radio" aria-checked={section === key} className={section === key ? 'is-on' : ''} onClick={() => { setSection(key); setCategory('all'); }}>{sectionLabel(key)}</button>
            ))}
          </div>
          {categories.length > 1 ? (
            <div className="mv3-chips is-quiet" aria-label="Категорія">
              <button type="button" aria-pressed={category === 'all'} className={category === 'all' ? 'is-on' : ''} onClick={() => setCategory('all')}>Усі</button>
              {categories.map((key) => (
                <button key={key} type="button" aria-pressed={category === key} className={category === key ? 'is-on' : ''} onClick={() => setCategory(key)}>{categoryLabel(key)}</button>
              ))}
            </div>
          ) : null}
        </>
      ) : null}

      {canEdit && (draftCount || draftsOnly) ? (
        <button type="button" className={`mv3-drafts${draftsOnly ? ' is-on' : ''}`} onClick={() => setDraftsOnly((value) => !value)}>
          <AlertTriangle size={16} aria-hidden="true" />
          <span>{draftsOnly ? 'Показати все меню' : `Чернетки на перевірку: ${draftCount}`}</span>
          {draftsOnly ? <X size={16} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}
        </button>
      ) : null}

      {groups.length === 0 ? (
        <p className="mv3-empty">{needle ? `Нічого не знайдено за «${query.trim()}».` : 'У цьому розділі поки немає позицій.'}</p>
      ) : groups.map((group) => (
        <div key={group.key} className="mv3-group">
          <h2>{group.title}<span>{group.items.length}</span></h2>
          <ul>
            {group.items.map((item) => <li key={item.id}><DishRow item={item} status={progress.get(item.id) ?? null} onOpen={onOpen} /></li>)}
          </ul>
        </div>
      ))}
    </section>
  );
}

function DishRow({ item, status, onOpen }: { item: MenuItem; status: Status | null; onOpen: (item: MenuItem) => void }) {
  const price = money(item.price);
  const weight = weightLabel(item.weight, item.section);
  return (
    <button type="button" className="mv3-row" onClick={() => onOpen(item)}>
      <Thumb item={item} size="row" />
      <span className="mv3-row-copy">
        <strong>{item.name}{status === 'known' ? <Check size={14} className="mv3-known" role="img" aria-label="Знаю" /> : null}</strong>
        {item.description ? <small>{item.description}</small> : null}
      </span>
      {price || weight ? (
        <span className="mv3-row-meta">
          {price ? <b>{price}</b> : null}
          {weight ? <small>{weight}</small> : null}
        </span>
      ) : null}
    </button>
  );
}

/* ---------- Картка страви ---------- */

function DishSheet({ item, status, canEdit, onClose, onStatus, onEdit }: {
  item: MenuItem; status: Status | null; canEdit: boolean; onClose: () => void; onStatus: (status: Status | null) => void; onEdit: () => void;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => { closeRef.current?.setAttribute('autofocus', ''); }, []);
  const price = money(item.price);
  const weight = weightLabel(item.weight, item.section);

  return (
    <div className="mv3-backdrop" onMouseDown={onClose}>
      <section className="mv3-sheet" role="dialog" aria-modal="true" aria-labelledby={`mv3-dish-${item.id}`} onMouseDown={(event) => event.stopPropagation()}>
        <div className="mv3-sheet-media">
          <Thumb item={item} size="sheet" />
          <button ref={closeRef} type="button" className="mv3-close" onClick={onClose} aria-label="Закрити"><X size={20} /></button>
        </div>
        <div className="mv3-sheet-body">
          <h2 id={`mv3-dish-${item.id}`}>{item.name}</h2>
          <p className="mv3-facts">
            {price ? <b>{price}</b> : null}
            {weight ? <span>{weight}</span> : null}
            <span>{categoryLabel(item.category)}</span>
            {item.cook_time_normal !== null ? <span><Clock3 size={14} aria-hidden="true" /> {item.cook_time_normal} хв{item.cook_time_busy !== null ? ` · у завал ${item.cook_time_busy} хв` : ''}</span> : null}
          </p>

          <DishTeaching item={item} />

          <div className="mv3-sheet-actions">
            {LEARNABLE.has(item.section) ? <button type="button" className={status === 'known' ? 'is-known' : ''} aria-pressed={status === 'known'} onClick={() => onStatus(status === 'known' ? 'learning' : 'known')}>
              {status === 'known' ? <><Check size={17} aria-hidden="true" /> Знаю</> : <><BookOpen size={17} aria-hidden="true" /> Знаю цю страву</>}
            </button> : null}
            {canEdit ? <button type="button" className="is-quiet" onClick={onEdit}><Edit3 size={17} aria-hidden="true" /> Редагувати</button> : null}
          </div>
        </div>
      </section>
    </div>
  );
}

/* ---------- Редактор (кухня / адмін) ---------- */

interface EditorState {
  id: number | null;
  section: string;
  category: string;
  name: string;
  price: string;
  weight: string;
  description: string;
  photo: string;
  allergens: string[];
  cookTimeNormal: string;
  cookTimeBusy: string;
  emoji: string;
  stopped: boolean;
  sortOrder: number;
  explain: string;
  sellLine: string;
  pairing: string;
  reviewed: boolean;
}

function createEditor(item?: MenuItem): EditorState {
  const text = (value: string | number | null | undefined) => (value === null || value === undefined ? '' : String(value));
  return {
    id: item?.id ?? null,
    section: item?.section || 'main',
    category: item?.category || '',
    name: item?.name || '',
    price: text(item?.price),
    weight: item?.weight || '',
    description: item?.description || '',
    photo: item?.photo || '',
    allergens: item?.allergens || [],
    cookTimeNormal: text(item?.cook_time_normal),
    cookTimeBusy: text(item?.cook_time_busy),
    emoji: item?.emoji || '',
    stopped: item?.stopped || false,
    sortOrder: item?.sort_order || 0,
    explain: item?.explain || '',
    sellLine: item?.sell_line || '',
    pairing: item?.pairing || '',
    reviewed: item?.learning_reviewed || false,
  };
}

function Editor({ initial, items, onClose, onSaved }: { initial: EditorState; items: MenuItem[]; onClose: () => void; onSaved: (item: MenuItem | null, removedId?: number) => void }) {
  const [form, setForm] = useState(initial);
  const [busy, setBusy] = useState<'save' | 'delete' | 'photo' | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => { nameRef.current?.setAttribute('autofocus', ''); }, []);

  const fileRef = useRef<HTMLInputElement>(null);
  const TEACHING_KEYS: (keyof EditorState)[] = ['explain', 'sellLine', 'pairing', 'allergens'];
  // Changing a reviewed dish's teaching text or allergens sends it back to draft until the kitchen re-checks it.
  const set = <K extends keyof EditorState>(key: K, value: EditorState[K]) => setForm((current) => ({
    ...current,
    [key]: value,
    ...(TEACHING_KEYS.includes(key) && initial.reviewed ? { reviewed: false } : {}),
  }));
  const dirty = JSON.stringify(form) !== JSON.stringify(initial);
  const requestClose = () => {
    if (busy) return;
    if (dirty && !window.confirm('Закрити без збереження? Зміни пропадуть.')) return;
    onClose();
  };
  const categories = [...new Set(items.filter((item) => item.section === form.section).map((item) => item.category))];
  const sections = [...new Set([...Object.keys(SECTION_META), ...items.map((item) => item.section)])];

  async function uploadPhoto(file: File) {
    const fileProblem = photoFileProblem(file);
    if (fileProblem) { setProblem(fileProblem); return; }
    setBusy('photo');
    setProblem(null);
    try {
      const { dataUrl, contentType } = await resizePhotoFile(file);
      const response = await secureApi<{ ok: true; photo: string }>({ action: 'menu_upload_photo', data: dataUrl, content_type: contentType }, 'tiflis-menu-api');
      set('photo', response.photo);
    } catch (reason) {
      setProblem(reason instanceof Error ? reason.message : 'Не вдалося завантажити фото.');
    } finally {
      setBusy(null);
    }
  }

  async function save() {
    if (!form.name.trim() || !form.category.trim()) { setProblem('Вкажи назву й категорію.'); return; }
    setBusy('save');
    setProblem(null);
    try {
      const response = await secureApi<{ ok: true; item: MenuItem }>({
        action: 'menu_save_item',
        id: form.id,
        section: form.section,
        category: form.category,
        name: form.name,
        price: form.price.replace(/[\s₴]/g, '').replace(',', '.'),
        weight: form.weight,
        description: form.description,
        photo: form.photo,
        allergens: form.allergens,
        cook_time_normal: form.cookTimeNormal.trim().replace(',', '.'),
        cook_time_busy: form.cookTimeBusy.trim().replace(',', '.'),
        emoji: form.emoji,
        stopped: form.stopped,
        sort_order: form.sortOrder,
        explain: form.explain,
        sell_line: form.sellLine,
        pairing: form.pairing,
        learning_reviewed: form.reviewed,
      }, 'tiflis-menu-api');
      onSaved(response.item);
    } catch (reason) {
      setProblem(reason instanceof Error ? reason.message : 'Позицію не збережено.');
      setBusy(null);
    }
  }

  async function remove() {
    if (!form.id) return;
    setBusy('delete');
    setProblem(null);
    try {
      await secureApi({ action: 'menu_delete_item', id: form.id }, 'tiflis-menu-api');
      onSaved(null, form.id);
    } catch (reason) {
      setProblem(reason instanceof Error ? reason.message : 'Позицію не видалено.');
      setBusy(null);
    }
  }

  return (
    <div className="mv3-backdrop" onMouseDown={requestClose}>
      <section className="mv3-sheet mv3-editor" role="dialog" aria-modal="true" aria-labelledby="mv3-editor-title" onMouseDown={(event) => event.stopPropagation()}>
        <div className="mv3-editor-head">
          <h2 id="mv3-editor-title">{form.id ? 'Редагувати позицію' : 'Нова позиція'}</h2>
          <button type="button" className="mv3-close is-flat" onClick={requestClose} disabled={Boolean(busy)} aria-label="Закрити"><X size={20} /></button>
        </div>

        <div className="mv3-form">
          <label className="is-wide"><span>Назва</span><input ref={nameRef} value={form.name} onChange={(event) => set('name', event.target.value)} maxLength={180} /></label>
          <label><span>Розділ</span><select value={form.section} onChange={(event) => setForm((current) => ({ ...current, section: event.target.value, category: '' }))}>{sections.map((key) => <option key={key} value={key}>{sectionLabel(key)}</option>)}</select></label>
          <label><span>Категорія</span><input value={form.category} onChange={(event) => set('category', event.target.value)} list="mv3-categories" maxLength={120} /><datalist id="mv3-categories">{categories.map((key) => <option key={key} value={key} />)}</datalist></label>
          <label><span>Ціна, ₴</span><input inputMode="decimal" value={form.price} onChange={(event) => set('price', event.target.value)} /></label>
          <label><span>Вага / обʼєм</span><input value={form.weight} onChange={(event) => set('weight', event.target.value)} maxLength={100} placeholder="250 г" /></label>
          <label><span>Час кухні, хв</span><input inputMode="numeric" value={form.cookTimeNormal} onChange={(event) => set('cookTimeNormal', event.target.value)} /></label>
          <label><span>У завал, хв</span><input inputMode="numeric" value={form.cookTimeBusy} onChange={(event) => set('cookTimeBusy', event.target.value)} /></label>

          <div className="is-wide mv3-photo-field">
            <span>Фото</span>
            <div>
              {form.photo ? <img src={form.photo} alt="" /> : <span className="mv3-photo-empty"><ImageIcon size={20} aria-hidden="true" /></span>}
              <button type="button" className="mv3-secondary" onClick={() => fileRef.current?.click()} disabled={Boolean(busy)}>
                {busy === 'photo' ? <RefreshCw size={15} className="mv3-spin" aria-hidden="true" /> : null}
                {busy === 'photo' ? 'Завантаження…' : form.photo ? 'Змінити фото' : 'Завантажити фото'}
              </button>
              <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" hidden tabIndex={-1} onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void uploadPhoto(file); }} />
              {form.photo ? <button type="button" className="mv3-link" onClick={() => set('photo', '')} disabled={Boolean(busy)}>Прибрати</button> : null}
            </div>
          </div>

          <label className="is-wide"><span>Склад і подача</span><textarea value={form.description} onChange={(event) => set('description', event.target.value)} maxLength={3000} rows={3} /></label>
          <label className="is-wide"><span>Що це / як вимовляти</span><textarea value={form.explain} onChange={(event) => set('explain', event.target.value)} maxLength={600} rows={2} /></label>
          <label className="is-wide"><span>Як запропонувати гостю</span><textarea value={form.sellLine} onChange={(event) => set('sellLine', event.target.value)} maxLength={600} rows={2} /></label>
          <label className="is-wide"><span>До чого порадити</span><input value={form.pairing} onChange={(event) => set('pairing', event.target.value)} maxLength={600} /></label>

          <fieldset className="is-wide mv3-allergen-pick">
            <legend>Алергени</legend>
            <div>
              {ALLERGENS.map((allergen) => {
                const on = form.allergens.includes(allergen);
                return (
                  <button key={allergen} type="button" role="checkbox" aria-checked={on} className={on ? 'is-on' : ''} onClick={() => set('allergens', on ? form.allergens.filter((value) => value !== allergen) : [...form.allergens, allergen])}>
                    {on ? <Check size={13} aria-hidden="true" /> : null}{allergen}
                  </button>
                );
              })}
            </div>
          </fieldset>

          <label className="is-wide mv3-check">
            <input type="checkbox" checked={form.reviewed} onChange={(event) => set('reviewed', event.target.checked)} />
            <span><b>Перевірено кухнею</b><small>Поради й алергени правильні — прибрати позначку «чернетка».</small></span>
          </label>
        </div>

        {problem ? <p className="mv3-form-error" role="alert">{problem}</p> : null}

        <div className="mv3-editor-actions">
          {form.id ? (
            confirmDelete ? (
              <button type="button" className="mv3-danger" onClick={() => void remove()} disabled={Boolean(busy)}>{busy === 'delete' ? <RefreshCw size={16} className="mv3-spin" aria-hidden="true" /> : <Trash2 size={16} aria-hidden="true" />} Так, видалити</button>
            ) : (
              <button type="button" className="mv3-link is-danger" onClick={() => setConfirmDelete(true)} disabled={Boolean(busy)}>Видалити</button>
            )
          ) : <span />}
          <button type="button" className="mv3-primary" onClick={() => void save()} disabled={Boolean(busy)}>
            {busy === 'save' ? <RefreshCw size={16} className="mv3-spin" aria-hidden="true" /> : <Check size={16} aria-hidden="true" />} Зберегти
          </button>
        </div>
      </section>
    </div>
  );
}
