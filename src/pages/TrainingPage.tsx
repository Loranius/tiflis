import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronRight,
  Edit3,
  Lightbulb,
  MessageCircle,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { useSearchParams } from 'react-router';
import { Overlay } from '../components/Overlay';
import { say } from '../components/mascot/MascotLayer';
import {
  DishTeaching,
  LEARNABLE,
  Thumb,
  categoryLabel,
  useMenuData,
  type MenuItem,
  type Status,
} from '../components/menu/menuShared';
import { SegThumb, useDevelop } from '../lib/motion';
import { peekSecureApi, secureApi } from '../lib/secureApi';
import { plural } from '../lib/text';
import {
  COURSE,
  ruleBlocks,
  ruleLessonId,
  type CourseBlock,
  type CourseQuestion,
} from '../lib/trainingCourse';
import './menu-v3.css';
import './training.css';

/* ---------- data ---------- */

interface Rule {
  id: string;
  title: string;
  body: string;
  quiz: CourseQuestion[];
  sort_order: number;
  updated_at: string;
}

interface PassMark {
  lesson_id: string;
  score: number;
  total: number;
  passed_at: string;
}

interface TrainingBootstrap {
  ok: true;
  permissions: { canEditRules: boolean; canSeeTeam: boolean };
  rules: Rule[];
  progress: PassMark[];
}

interface TeamMember {
  id: string;
  name: string;
  roles: string[];
  lessons: Record<string, string>;
  menuKnown: number;
}

/** One lesson, whether it ships with the app or an admin wrote it. */
interface Lesson {
  id: string;
  module: string;
  title: string;
  minutes: number | null;
  blocks: CourseBlock[];
  quiz: CourseQuestion[];
}

type Tab = 'course' | 'menu' | 'team';

interface MenuTopic {
  key: string;
  title: string;
  items: MenuItem[];
}

interface Deck {
  title: string;
  items: MenuItem[];
  index: number;
  revealed: boolean;
}

const API = 'tiflis-training-api';
const BOOTSTRAP = { action: 'training_bootstrap' } as const;
const RULES_TITLE = 'Правила закладу';

const ROLE_NAMES: Record<string, string> = {
  sysadmin: 'Сисадмін', admin: 'Адміністратор', chef: 'Шеф', cook: 'Кухар', waiter: 'Офіціант',
  bar: 'Бар', hostess: 'Хостес', trainee: 'Стажер',
};

const lessonsWord = (count: number) => plural(count, 'урок', 'уроки', 'уроків');
/** After «з N»: genitive — «з 1 страви», «з 5 страв». */
const ofDishes = (count: number) => plural(count, 'страви', 'страв', 'страв');

function shuffled<T>(list: T[]): T[] {
  const copy = [...list];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(Math.random() * (index + 1));
    const held = copy[index] as T;
    copy[index] = copy[swap] as T;
    copy[swap] = held;
  }
  return copy;
}

function ruleLesson(rule: Rule): Lesson {
  return { id: ruleLessonId(rule.id), module: RULES_TITLE, title: rule.title, minutes: null, blocks: ruleBlocks(rule.body), quiz: rule.quiz };
}

function formatPassed(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : new Intl.DateTimeFormat('uk-UA', { day: 'numeric', month: 'long', timeZone: 'Europe/Kyiv' }).format(date);
}

/** Warm the training screen's first request. */
export function prefetch() {
  return secureApi(BOOTSTRAP, API);
}

/* ---------- page ---------- */

export function TrainingPage() {
  const [params, setParams] = useSearchParams();
  const requested = params.get('tab');
  const [training, setTraining] = useState<TrainingBootstrap | null>(null);
  const [loading, setLoading] = useState(true);
  const developing = useDevelop(!training && loading);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<Lesson | null>(null);
  const [ruleEditor, setRuleEditor] = useState<Rule | 'new' | null>(null);
  const [deck, setDeck] = useState<Deck | null>(null);
  const menu = useMenuData();
  const canSeeTeam = Boolean(training?.permissions.canSeeTeam);
  const tab: Tab = requested === 'menu' || (requested === 'team' && canSeeTeam) ? requested : 'course';
  const topRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const known = peekSecureApi<TrainingBootstrap>(BOOTSTRAP, API);
    if (known) setTraining(known);
    try {
      setTraining(await secureApi<TrainingBootstrap>(BOOTSTRAP, API));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Не вдалося завантажити навчання.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  // A new screen inside the page starts from its top, like a new page would.
  useEffect(() => { topRef.current?.scrollIntoView({ block: 'nearest' }); }, [open, tab]);

  const passed = useMemo(() => new Map((training?.progress || []).map((mark) => [mark.lesson_id, mark])), [training]);
  const rules = training?.rules || [];

  /** The whole course in reading order: service, table setting, then our own rules. */
  const path = useMemo<Lesson[]>(() => [
    ...COURSE.flatMap((module) => module.lessons.map((lesson) => ({ ...lesson, module: module.title }))),
    ...rules.map(ruleLesson),
  ], [rules]);

  const topics = useMemo<MenuTopic[]>(() => {
    const groups = new Map<string, MenuTopic>();
    menu.items.filter((item) => LEARNABLE.has(item.section)).forEach((item) => {
      const key = item.section === 'season' ? 'season' : `main:${item.category}`;
      const title = item.section === 'season' ? 'Сезонне меню' : categoryLabel(item.category);
      const topic = groups.get(key) || { key, title, items: [] };
      topic.items.push(item);
      groups.set(key, topic);
    });
    return [...groups.values()];
  }, [menu.items]);

  function setTab(next: Tab) {
    setOpen(null);
    setParams(next === 'course' ? {} : { tab: next }, { replace: true });
  }

  async function markPassed(lesson: Lesson, score: number, total: number) {
    const response = await secureApi<{ ok: true; progress: PassMark }>(
      { action: 'training_pass', lesson_id: lesson.id, score, total }, API);
    setTraining((current) => current && {
      ...current,
      progress: [...current.progress.filter((mark) => mark.lesson_id !== lesson.id), response.progress],
    });
    say({ text: `«${lesson.title}» — пройдено! Так тримати.`, mood: 'happy' });
  }

  function startDeck(title: string, pool: MenuItem[]) {
    // Not-yet-known dishes first (still learning, then never seen), known ones at the end for revision.
    const rank = (item: MenuItem) => (menu.progress.get(item.id) === 'learning' ? 0 : menu.progress.get(item.id) === 'known' ? 2 : 1);
    const ordered = [0, 1, 2].flatMap((value) => shuffled(pool.filter((item) => rank(item) === value)));
    setDeck({ title, items: ordered, index: 0, revealed: false });
  }

  function answer(status: Status) {
    if (!deck) return;
    const item = deck.items[deck.index];
    if (item) void menu.saveStatus(item, status);
    setDeck({ ...deck, index: deck.index + 1, revealed: false });
  }

  function onRuleSaved(saved: Rule | null, removedId?: string) {
    setRuleEditor(null);
    setTraining((current) => {
      if (!current) return current;
      let next = current.rules.filter((rule) => rule.id !== removedId);
      if (saved) next = next.some((rule) => rule.id === saved.id) ? next.map((rule) => (rule.id === saved.id ? saved : rule)) : [...next, saved];
      return { ...current, rules: next };
    });
  }

  async function moveRule(index: number, step: -1 | 1) {
    const next = [...rules];
    const [moved] = next.splice(index, 1);
    if (!moved) return;
    next.splice(index + step, 0, moved);
    const previous = rules;
    setTraining((current) => current && { ...current, rules: next });
    try {
      await secureApi({ action: 'training_rules_reorder', ids: next.map((rule) => rule.id) }, API);
    } catch {
      setTraining((current) => current && { ...current, rules: previous });
      setError('Порядок не збережено. Спробуй ще раз.');
    }
  }

  const nextLesson = path.find((lesson) => !passed.has(lesson.id)) || null;
  const pageError = error || menu.error;

  return (
    <div className={`mv3 tr${developing ? ' tm-develop' : ''}`} ref={topRef}>
      {!open ? (
        <div className="mv3-top">
          <div className={`mv3-seg${canSeeTeam ? '' : ' is-two'}`} role="radiogroup" aria-label="Розділ навчання" data-tour="training-tabs">
            {([['course', 'Курс'], ['menu', 'Меню'], ...(canSeeTeam ? [['team', 'Команда']] : [])] as [Tab, string][]).map(([key, label]) => (
              <button key={key} type="button" role="radio" data-tour={`training-${key}`} aria-checked={tab === key} className={`tm-seg${tab === key ? ' is-on' : ''}`} onClick={() => setTab(key)}>
                {tab === key ? <SegThumb group="training" /> : null}<span>{label}</span>
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {pageError ? (
        <div className="mv3-alert" role="alert">
          <span>{pageError}</span>
          {!training && error ? <button type="button" onClick={() => void load()}>Спробувати ще раз</button> : (
            <button type="button" aria-label="Закрити" onClick={() => { setError(null); menu.setError(null); }}><X size={16} /></button>
          )}
        </div>
      ) : null}

      {loading && !training ? <div className="mv3-loading" role="status" aria-label="Завантажуємо навчання"><span /><span /><span /></div> : null}

      {open ? (
        <LessonView
          key={open.id}
          lesson={open}
          mark={passed.get(open.id) ?? null}
          next={path.find((lesson) => lesson.id !== open.id && !passed.has(lesson.id)) || null}
          onBack={() => setOpen(null)}
          onOpen={setOpen}
          onPass={markPassed}
          onMenu={() => setTab('menu')}
        />
      ) : training && tab === 'course' ? (
        <Course
          path={path}
          passed={passed}
          next={nextLesson}
          rules={rules}
          canEditRules={training.permissions.canEditRules}
          menuKnown={topics.reduce((sum, topic) => sum + topic.items.filter((item) => menu.progress.get(item.id) === 'known').length, 0)}
          menuTotal={topics.reduce((sum, topic) => sum + topic.items.length, 0)}
          onOpen={setOpen}
          onMenu={() => setTab('menu')}
          onAddRule={() => setRuleEditor('new')}
          onEditRule={setRuleEditor}
          onMoveRule={(index, step) => void moveRule(index, step)}
        />
      ) : tab === 'menu' && menu.data ? (
        deck ? (
          <Trainer deck={deck} progress={menu.progress} onStart={startDeck} onReveal={() => setDeck({ ...deck, revealed: true })} onAnswer={answer} onExit={() => setDeck(null)} />
        ) : (
          <MenuPlan topics={topics} progress={menu.progress} onStart={startDeck} />
        )
      ) : tab === 'menu' && menu.loading ? (
        <div className="mv3-loading" role="status" aria-label="Завантажуємо меню"><span /><span /><span /></div>
      ) : tab === 'team' && training ? (
        <Team path={path} />
      ) : null}

      {ruleEditor ? (
        <Overlay><RuleEditor initial={ruleEditor === 'new' ? null : ruleEditor} onClose={() => setRuleEditor(null)} onSaved={onRuleSaved} /></Overlay>
      ) : null}
    </div>
  );
}

/* ---------- Курс ---------- */

function Course({ path, passed, next, rules, canEditRules, menuKnown, menuTotal, onOpen, onMenu, onAddRule, onEditRule, onMoveRule }: {
  path: Lesson[]; passed: Map<string, PassMark>; next: Lesson | null; rules: Rule[]; canEditRules: boolean;
  menuKnown: number; menuTotal: number;
  onOpen: (lesson: Lesson) => void; onMenu: () => void; onAddRule: () => void; onEditRule: (rule: Rule) => void; onMoveRule: (index: number, step: -1 | 1) => void;
}) {
  const done = path.filter((lesson) => passed.has(lesson.id)).length;
  const sections = [
    ...COURSE.map((module) => ({ key: module.id, title: module.title, intro: module.intro, lessons: path.filter((lesson) => lesson.module === module.title) })),
    { key: 'rules', title: RULES_TITLE, intro: 'Як заведено саме в нас. Ці правила пише адміністратор — вони важливіші за загальні.', lessons: path.filter((lesson) => lesson.module === RULES_TITLE) },
  ];
  let number = 0;

  return (
    <section className="mv3-plan" aria-label="Курс офіціанта">
      <div className="mv3-plan-hero" data-tour="training-hero">
        <p className="mv3-plan-figure"><b>{done}</b> з {path.length} {plural(path.length, 'уроку', 'уроків', 'уроків')} пройдено</p>
        <div className="mv3-progress is-big" role="progressbar" aria-valuemin={0} aria-valuemax={path.length} aria-valuenow={done} aria-label="Пройдено уроків"><span style={{ transform: `scaleX(${path.length ? done / path.length : 0})` }} /></div>
        {next ? (
          <button type="button" className="mv3-primary" onClick={() => onOpen(next)}>{done ? 'Продовжити' : 'Почати'}: {next.title}</button>
        ) : <p className="mv3-lead">Усі уроки пройдено. Тепер головне — меню: {menuKnown} з {menuTotal} {ofDishes(menuTotal)}.</p>}
      </div>

      {sections.map((section) => {
        const sectionDone = section.lessons.filter((lesson) => passed.has(lesson.id)).length;
        return (
          <div key={section.key} className="tr-module">
            <div className="tr-module-head">
              <h2 className="mv3-subhead">{section.title}</h2>
              {section.lessons.length ? <span>{sectionDone} з {section.lessons.length}</span> : null}
              {section.key === 'rules' && canEditRules ? <button type="button" className="mv3-add" onClick={onAddRule}><Plus size={16} aria-hidden="true" /> Правило</button> : null}
            </div>
            <p className="tr-module-intro">{section.intro}</p>
            {section.lessons.length ? (
              <ol className="mv3-lessons">
                {section.lessons.map((lesson, index) => {
                  number += 1;
                  const mark = passed.get(lesson.id);
                  const rule = section.key === 'rules' ? rules[index] : undefined;
                  return (
                    <li key={lesson.id} className={`${mark ? 'is-complete' : ''}${rule && canEditRules ? ' tr-has-admin' : ''}`}>
                      <button type="button" onClick={() => onOpen(lesson)}>
                        <span className="mv3-lesson-no" aria-hidden="true">{mark ? <Check size={15} /> : number}</span>
                        <span className="mv3-lesson-copy">
                          <strong>{lesson.title}</strong>
                          <small>{[lesson.minutes ? `${lesson.minutes} хв` : null, lesson.quiz.length ? `${lesson.quiz.length} ${plural(lesson.quiz.length, 'питання', 'питання', 'питань')}` : null, mark ? 'пройдено' : null].filter(Boolean).join(' · ')}</small>
                        </span>
                        <ChevronRight size={16} aria-hidden="true" />
                      </button>
                      {rule && canEditRules ? (
                        <span className="tr-admin-row">
                          <button type="button" aria-label={`Вище: ${rule.title}`} disabled={index === 0} onClick={() => onMoveRule(index, -1)}><ArrowUp size={16} /></button>
                          <button type="button" aria-label={`Нижче: ${rule.title}`} disabled={index === rules.length - 1} onClick={() => onMoveRule(index, 1)}><ArrowDown size={16} /></button>
                          <button type="button" aria-label={`Редагувати: ${rule.title}`} onClick={() => onEditRule(rule)}><Edit3 size={16} /></button>
                        </span>
                      ) : null}
                    </li>
                  );
                })}
              </ol>
            ) : (
              <p className="mv3-empty">{canEditRules ? 'Додай перше правило: як приходити на зміну, форма, перерви, робота з касою — усе, що в нас по-своєму.' : 'Адміністратор ще не додав правила закладу.'}</p>
            )}
          </div>
        );
      })}

      <div className="tr-module">
        <div className="tr-module-head"><h2 className="mv3-subhead">Меню закладу</h2><span>{menuKnown} з {menuTotal}</span></div>
        <button type="button" className="tr-menu-card" onClick={onMenu}>
          <span>
            <strong>Вивчи всі страви кухні</strong>
            <small>Склад, як запропонувати гостю, алергени. Тренажер з картками і план по темах.</small>
          </span>
          <ChevronRight size={18} aria-hidden="true" />
        </button>
      </div>
    </section>
  );
}

/* ---------- Урок ---------- */

function Blocks({ blocks }: { blocks: CourseBlock[] }) {
  return (
    <div className="tr-blocks">
      {blocks.map((block, index) => {
        if (block.kind === 'text') return <p key={index} className="tr-text">{block.text}</p>;
        if (block.kind === 'tip') return <p key={index} className="tr-tip"><Lightbulb size={17} aria-hidden="true" /><span>{block.text}</span></p>;
        const List = block.kind === 'steps' ? 'ol' : 'ul';
        return (
          <div key={index} className={`tr-list is-${block.kind}`}>
            {block.title ? <h3>{block.title}</h3> : block.kind === 'say' ? <h3>Як сказати</h3> : block.kind === 'avoid' ? <h3>Так не робимо</h3> : null}
            <List>
              {block.items.map((item, itemIndex) => (
                <li key={itemIndex}>
                  {block.kind === 'steps' ? <span className="tr-step-no" aria-hidden="true">{itemIndex + 1}</span>
                    : block.kind === 'say' ? <MessageCircle size={16} aria-hidden="true" />
                      : block.kind === 'avoid' ? <X size={16} aria-hidden="true" /> : <span className="tr-dot" aria-hidden="true" />}
                  <span>{block.kind === 'say' ? `«${item}»` : item}</span>
                </li>
              ))}
            </List>
          </div>
        );
      })}
    </div>
  );
}

function LessonView({ lesson, mark, next, onBack, onOpen, onPass, onMenu }: {
  lesson: Lesson; mark: PassMark | null; next: Lesson | null;
  onBack: () => void; onOpen: (lesson: Lesson) => void; onPass: (lesson: Lesson, score: number, total: number) => Promise<void>; onMenu: () => void;
}) {
  const [stage, setStage] = useState<'read' | 'quiz' | 'done'>('read');
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => { headingRef.current?.focus({ preventScroll: true }); }, [stage]);

  async function pass(score: number, total: number) {
    setSaving(true);
    setProblem(null);
    try {
      await onPass(lesson, score, total);
      setStage('done');
    } catch (reason) {
      setProblem(reason instanceof Error ? reason.message : 'Не вдалося зберегти. Спробуй ще раз.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <article className="tr-lesson" aria-labelledby="tr-lesson-title">
      <div className="mv3-trainer-head">
        <button type="button" className="mv3-link" onClick={onBack}><ArrowLeft size={16} aria-hidden="true" /> До курсу</button>
        <span>{lesson.module}</span>
      </div>

      {stage === 'read' ? (
        <>
          <header className="tr-lesson-head">
            <h2 id="tr-lesson-title" ref={headingRef} tabIndex={-1}>{lesson.title}</h2>
            <small>{[lesson.minutes ? `${lesson.minutes} хв читання` : null, mark ? `пройдено ${formatPassed(mark.passed_at)}` : null].filter(Boolean).join(' · ')}</small>
          </header>
          {lesson.blocks.length ? <Blocks blocks={lesson.blocks} /> : <p className="mv3-empty">Текст правила ще не написали.</p>}
          {problem ? <p className="mv3-form-error" role="alert">{problem}</p> : null}
          <div className="tr-lesson-actions">
            {lesson.quiz.length ? (
              <button type="button" className="mv3-primary" onClick={() => setStage('quiz')}>
                {mark ? 'Пройти тест ще раз' : 'Перевірити себе'} · {lesson.quiz.length} {plural(lesson.quiz.length, 'питання', 'питання', 'питань')}
              </button>
            ) : (
              <button type="button" className="mv3-primary" disabled={saving || Boolean(mark)} onClick={() => void pass(0, 0)}>
                {saving ? <RefreshCw size={16} className="mv3-spin" aria-hidden="true" /> : <Check size={17} aria-hidden="true" />} {mark ? 'Прочитано' : 'Прочитав, зрозуміло'}
              </button>
            )}
          </div>
        </>
      ) : stage === 'quiz' ? (
        <Quiz title={lesson.title} questions={lesson.quiz} saving={saving} problem={problem} headingRef={headingRef} onReread={() => setStage('read')} onAllRight={(total) => void pass(total, total)} />
      ) : (
        <section className="mv3-done tr-done" aria-live="polite">
          <span className="tr-done-mark" aria-hidden="true"><Check size={26} /></span>
          <h2 ref={headingRef} tabIndex={-1}>Урок пройдено</h2>
          <p>{lesson.title}</p>
          <div className="mv3-done-actions">
            {next ? <button type="button" className="mv3-primary" onClick={() => onOpen(next)}>Далі: {next.title}</button>
              : <button type="button" className="mv3-primary" onClick={onMenu}>До меню закладу</button>}
            <button type="button" className="mv3-secondary" onClick={onBack}>До курсу</button>
          </div>
        </section>
      )}
    </article>
  );
}

/* ---------- Тест ---------- */

interface AskedQuestion extends CourseQuestion {
  /** Option indexes in the order shown this time. */
  order: number[];
}

function Quiz({ title, questions, saving, problem, headingRef, onReread, onAllRight }: {
  title: string; questions: CourseQuestion[]; saving: boolean; problem: string | null;
  headingRef: RefObject<HTMLHeadingElement | null>;
  onReread: () => void; onAllRight: (total: number) => void;
}) {
  // Options are shuffled each attempt, so the check is about the answer, not its position.
  const prepare = useCallback(() => questions.map((question) => ({ ...question, order: shuffled(question.options.map((_, index) => index)) })), [questions]);
  const [asked, setAsked] = useState<AskedQuestion[]>(prepare);
  const [index, setIndex] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const [wrong, setWrong] = useState(0);
  const [finished, setFinished] = useState(false);
  useEffect(() => { headingRef.current?.focus({ preventScroll: true }); }, [index, finished, headingRef]);

  const question = asked[index];

  function choose(option: number) {
    if (picked !== null || !question) return;
    setPicked(option);
    if (option !== question.answer) setWrong((count) => count + 1);
  }

  function nextQuestion() {
    if (index + 1 < asked.length) {
      setIndex(index + 1);
      setPicked(null);
      return;
    }
    setFinished(true);
    if (wrong === 0) onAllRight(questions.length);
  }

  function retry() {
    setAsked(prepare());
    setIndex(0);
    setPicked(null);
    setWrong(0);
    setFinished(false);
  }

  if (finished) {
    return wrong === 0 ? (
      <section className="mv3-done" aria-live="polite">
        <h2 ref={headingRef} tabIndex={-1}>Усі відповіді правильні</h2>
        {problem ? <p className="mv3-form-error" role="alert">{problem}</p> : <p>{saving ? 'Зберігаємо результат…' : 'Готово.'}</p>}
        {problem ? <div className="mv3-done-actions"><button type="button" className="mv3-primary" disabled={saving} onClick={() => onAllRight(questions.length)}>Зберегти ще раз</button></div> : null}
      </section>
    ) : (
      <section className="mv3-done" aria-live="polite">
        <h2 ref={headingRef} tabIndex={-1}>{questions.length - wrong} з {questions.length} правильно</h2>
        <p>Щоб пройти урок, потрібні всі правильні відповіді. Перечитай і спробуй ще раз — питання будуть ті самі.</p>
        <div className="mv3-done-actions">
          <button type="button" className="mv3-primary" onClick={retry}><RotateCcw size={16} aria-hidden="true" /> Ще раз</button>
          <button type="button" className="mv3-secondary" onClick={onReread}>Перечитати урок</button>
        </div>
      </section>
    );
  }

  if (!question) return null;
  const right = picked !== null && picked === question.answer;

  return (
    <section className="tr-quiz" aria-label={`Тест: ${title}`}>
      <div className="mv3-trainer-head"><span>Питання {index + 1} з {asked.length}</span></div>
      <div className="mv3-progress" aria-hidden="true"><span style={{ transform: `scaleX(${index / asked.length})` }} /></div>
      <h2 ref={headingRef} tabIndex={-1} className="tr-question">{question.q}</h2>
      <ul className="tr-options">
        {question.order.map((option) => {
          const state = picked === null ? '' : option === question.answer ? ' is-right' : option === picked ? ' is-wrong' : ' is-dim';
          return (
            <li key={option}>
              <button type="button" className={`tr-option${state}`} disabled={picked !== null} aria-pressed={picked === option} onClick={() => choose(option)}>
                <span>{question.options[option]}</span>
                {picked !== null && option === question.answer ? <Check size={18} aria-hidden="true" /> : null}
                {picked === option && option !== question.answer ? <X size={18} aria-hidden="true" /> : null}
              </button>
            </li>
          );
        })}
      </ul>
      {picked !== null ? (
        <div className="tr-feedback" aria-live="polite">
          <p className={right ? 'is-right' : 'is-wrong'}><b>{right ? 'Правильно.' : 'Не зовсім.'}</b>{question.why ? ` ${question.why}` : right ? '' : ` Правильна відповідь: «${question.options[question.answer]}».`}</p>
          <button type="button" className="mv3-primary" onClick={nextQuestion}>{index + 1 < asked.length ? 'Далі' : 'Результат'}</button>
        </div>
      ) : null}
    </section>
  );
}

/* ---------- Меню: план і тренажер ---------- */

function MenuPlan({ topics, progress, onStart }: { topics: MenuTopic[]; progress: Map<number, Status>; onStart: (title: string, pool: MenuItem[]) => void }) {
  const all = topics.flatMap((topic) => topic.items);
  const total = all.length;
  const unknown = all.filter((item) => progress.get(item.id) !== 'known');
  const known = total - unknown.length;
  const nextTopic = topics.find((topic) => topic.items.some((item) => progress.get(item.id) !== 'known'));

  return (
    <section className="mv3-plan" aria-label="План вивчення меню">
      <div className="mv3-plan-hero" data-tour="training-menu-plan">
        <p className="mv3-plan-figure"><b>{known}</b> з {total} {ofDishes(total)} кухні й сезонного меню</p>
        <div className="mv3-progress is-big" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={known} aria-label="Вивчено страв"><span style={{ transform: `scaleX(${total ? known / total : 0})` }} /></div>
        {nextTopic ? (
          <>
            <button type="button" className="mv3-primary" onClick={() => onStart(nextTopic.title, nextTopic.items.filter((item) => progress.get(item.id) !== 'known'))}>Продовжити: {nextTopic.title}</button>
            {unknown.length > 1 ? <button type="button" className="mv3-secondary" onClick={() => onStart('Усе, що ще не знаю', unknown)}>Тренувати все невивчене · {unknown.length}</button> : null}
          </>
        ) : <p className="mv3-lead">Усе меню кухні вивчено. Повторюй, коли зʼявляться нові страви.</p>}
      </div>

      <p className="mv3-lead tr-how">Картка показує страву. Спершу згадай сам: склад, як запропонуєш гостю, алергени. Потім відкрий відповідь і чесно відміть «Знаю» або «Ще вчу». Одна тема за раз, 10–15 хвилин щодня.</p>

      <ol className="mv3-lessons">
        {topics.map((topic, index) => {
          const done = topic.items.filter((item) => progress.get(item.id) === 'known').length;
          const complete = done === topic.items.length;
          return (
            <li key={topic.key} className={complete ? 'is-complete' : ''}>
              <button type="button" onClick={() => onStart(topic.title, topic.items)}>
                <span className="mv3-lesson-no" aria-hidden="true">{complete ? <Check size={15} /> : index + 1}</span>
                <span className="mv3-lesson-copy">
                  <strong>{topic.title}</strong>
                  <small>{done} з {topic.items.length} знаю</small>
                  <span className="mv3-progress" aria-hidden="true"><span style={{ transform: `scaleX(${done / topic.items.length})` }} /></span>
                </span>
                <ChevronRight size={16} aria-hidden="true" />
              </button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function Trainer({ deck, progress, onStart, onReveal, onAnswer, onExit }: {
  deck: Deck; progress: Map<number, Status>;
  onStart: (title: string, pool: MenuItem[]) => void; onReveal: () => void; onAnswer: (status: Status) => void; onExit: () => void;
}) {
  // Keep keyboard and screen-reader users on the card when it changes or the answer opens.
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const heading = headingRef.current;
    if (!heading) return;
    heading.focus({ preventScroll: true });
    heading.scrollIntoView({ block: 'nearest' });
  }, [deck.index, deck.revealed]);

  const item = deck.items[deck.index];
  if (!item) {
    const learning = deck.items.filter((entry) => progress.get(entry.id) === 'learning');
    return (
      <section className="mv3-done" aria-live="polite">
        <h2>{deck.title}: готово</h2>
        <p><b>{deck.items.filter((entry) => progress.get(entry.id) === 'known').length}</b> знаю · <b>{learning.length}</b> ще вчу</p>
        <div className="mv3-done-actions">
          {learning.length ? <button type="button" className="mv3-primary" onClick={() => onStart(`${deck.title}: повтор`, learning)}><RotateCcw size={16} aria-hidden="true" /> Повторити ті, що вчу</button> : null}
          <button type="button" className="mv3-secondary" onClick={onExit}>Інша тема</button>
        </div>
      </section>
    );
  }

  return (
    <section className="mv3-trainer" aria-label={`Тренажер: ${deck.title}`}>
      <div className="mv3-trainer-head">
        <button type="button" className="mv3-link" onClick={onExit}><X size={16} aria-hidden="true" /> {deck.title}</button>
        <span>{deck.index + 1} з {deck.items.length}</span>
      </div>
      <div className="mv3-progress" aria-hidden="true"><span style={{ transform: `scaleX(${deck.index / deck.items.length})` }} /></div>

      <article className="mv3-card">
        <Thumb item={item} size="card" />
        <div className="mv3-card-body">
          <h2 ref={headingRef} tabIndex={-1}>{item.name}</h2>
          {!deck.revealed ? (
            <>
              <p className="mv3-prompt">Що входить? Як запропонуєш гостю? Які алергени?</p>
              <button type="button" className="mv3-primary" onClick={onReveal}>Перевірити себе</button>
            </>
          ) : (
            <div className="mv3-answer" aria-live="polite">
              <DishTeaching item={item} />
              <div className="mv3-answer-actions">
                <button type="button" className="mv3-secondary" onClick={() => onAnswer('learning')}>Ще вчу</button>
                <button type="button" className="mv3-primary" onClick={() => onAnswer('known')}><Check size={17} aria-hidden="true" /> Знаю</button>
              </div>
            </div>
          )}
        </div>
      </article>
    </section>
  );
}

/* ---------- Команда (адмін) ---------- */

function Team({ path }: { path: Lesson[] }) {
  const [people, setPeople] = useState<TeamMember[] | null>(null);
  const [menuTotal, setMenuTotal] = useState(0);
  const [problem, setProblem] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);

  const load = useCallback(async () => {
    setProblem(null);
    try {
      const response = await secureApi<{ ok: true; people: TeamMember[]; menuTotal: number }>({ action: 'training_team' }, API);
      setPeople(response.people);
      setMenuTotal(response.menuTotal);
    } catch (reason) {
      setProblem(reason instanceof Error ? reason.message : 'Не вдалося завантажити прогрес команди.');
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const ids = useMemo(() => new Set(path.map((lesson) => lesson.id)), [path]);
  const sorted = useMemo(() => {
    const count = (member: TeamMember) => Object.keys(member.lessons).filter((id) => ids.has(id)).length;
    // Trainees first: they are the ones being taught. Then whoever is furthest behind.
    return [...(people || [])].sort((left, right) => Number(right.roles.includes('trainee')) - Number(left.roles.includes('trainee'))
      || count(left) - count(right) || left.name.localeCompare(right.name, 'uk'));
  }, [ids, people]);

  if (problem) return <div className="mv3-alert" role="alert"><span>{problem}</span><button type="button" onClick={() => void load()}>Спробувати ще раз</button></div>;
  if (!people) return <div className="mv3-loading" role="status" aria-label="Завантажуємо прогрес команди"><span /><span /><span /></div>;
  if (!people.length) return <p className="mv3-empty">Поки нікого немає.</p>;

  return (
    <section className="tr-team" aria-label="Прогрес команди">
      <p className="mv3-lead">Хто скільки пройшов курсу і скільки страв знає. Стажери — зверху.</p>
      <ul className="mv3-lessons">
        {sorted.map((member) => {
          const done = path.filter((lesson) => member.lessons[lesson.id]).length;
          const open = expanded === member.id;
          const missing = path.filter((lesson) => !member.lessons[lesson.id]);
          return (
            <li key={member.id}>
              <button type="button" aria-expanded={open} onClick={() => setExpanded(open ? null : member.id)}>
                <span className="mv3-lesson-copy">
                  <strong>{member.name}</strong>
                  <small>{member.roles.map((role) => ROLE_NAMES[role] || role).join(' · ')}</small>
                  <span className="tr-team-bars">
                    <span><small>Курс {done}/{path.length}</small><span className="mv3-progress" aria-hidden="true"><span style={{ transform: `scaleX(${path.length ? done / path.length : 0})` }} /></span></span>
                    <span><small>Меню {member.menuKnown}/{menuTotal}</small><span className="mv3-progress" aria-hidden="true"><span style={{ transform: `scaleX(${menuTotal ? member.menuKnown / menuTotal : 0})` }} /></span></span>
                  </span>
                </span>
                <ChevronDown size={16} aria-hidden="true" className={open ? 'tr-flip' : ''} />
              </button>
              {open ? (
                <div className="tr-team-detail">
                  {missing.length ? (
                    <>
                      <h3>Ще не пройдено · {missing.length} {lessonsWord(missing.length)}</h3>
                      <ul>{missing.map((lesson) => <li key={lesson.id}>{lesson.title}<small>{lesson.module}</small></li>)}</ul>
                    </>
                  ) : <h3>Увесь курс пройдено</h3>}
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/* ---------- Редактор правила (адмін) ---------- */

interface DraftQuestion { q: string; options: string[]; answer: number }

function RuleEditor({ initial, onClose, onSaved }: { initial: Rule | null; onClose: () => void; onSaved: (rule: Rule | null, removedId?: string) => void }) {
  const [title, setTitle] = useState(initial?.title || '');
  const [body, setBody] = useState(initial?.body || '');
  const [quiz, setQuiz] = useState<DraftQuestion[]>(initial?.quiz.map((question) => ({ ...question, options: [...question.options] })) || []);
  const [busy, setBusy] = useState<'save' | 'delete' | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const updateQuestion = (index: number, change: Partial<DraftQuestion>) => setQuiz((current) => current.map((question, at) => (at === index ? { ...question, ...change } : question)));

  function setOption(questionIndex: number, optionIndex: number, value: string) {
    const question = quiz[questionIndex];
    if (question) updateQuestion(questionIndex, { options: question.options.map((option, at) => (at === optionIndex ? value : option)) });
  }

  function removeOption(questionIndex: number, optionIndex: number) {
    const question = quiz[questionIndex];
    if (!question) return;
    const answer = question.answer === optionIndex ? 0 : question.answer > optionIndex ? question.answer - 1 : question.answer;
    updateQuestion(questionIndex, { options: question.options.filter((_, at) => at !== optionIndex), answer });
  }

  async function save() {
    const cleaned = quiz.map((question) => {
      const options = question.options.map((option) => option.trim());
      const answerText = options[question.answer];
      const kept = options.filter(Boolean);
      return { q: question.q.trim(), options: kept, answer: answerText ? kept.indexOf(answerText) : -1 };
    }).filter((question) => question.q || question.options.length);
    if (!title.trim()) { setProblem('Вкажи назву правила.'); return; }
    if (cleaned.some((question) => !question.q || question.options.length < 2 || question.answer < 0)) {
      setProblem('У кожному питанні — текст, щонайменше дві відповіді й позначена правильна.');
      return;
    }
    setBusy('save');
    setProblem(null);
    try {
      const response = await secureApi<{ ok: true; rule: Rule }>({ action: 'training_rule_save', id: initial?.id, title, body, quiz: cleaned }, API);
      onSaved(response.rule);
    } catch (reason) {
      setProblem(reason instanceof Error ? reason.message : 'Не вдалося зберегти.');
      setBusy(null);
    }
  }

  async function remove() {
    if (!initial) return;
    setBusy('delete');
    try {
      await secureApi({ action: 'training_rule_delete', id: initial.id }, API);
      onSaved(null, initial.id);
    } catch (reason) {
      setProblem(reason instanceof Error ? reason.message : 'Не вдалося видалити.');
      setBusy(null);
    }
  }

  return (
    <div className="mv3-backdrop" onMouseDown={onClose}>
      <section className="mv3-sheet mv3-editor" role="dialog" aria-modal="true" aria-labelledby="tr-rule-editor" onMouseDown={(event) => event.stopPropagation()}>
        <div className="mv3-editor-head">
          <h2 id="tr-rule-editor">{initial ? 'Правило закладу' : 'Нове правило'}</h2>
          <button type="button" className="mv3-close is-flat" onClick={onClose} aria-label="Закрити"><X size={20} /></button>
        </div>

        <div className="mv3-form">
          <label className="is-wide"><span>Назва</span><input value={title} maxLength={120} onChange={(event) => setTitle(event.target.value)} placeholder="Наприклад: Початок зміни" /></label>
          <label className="is-wide">
            <span>Текст</span>
            <textarea value={body} rows={9} maxLength={8000} onChange={(event) => setBody(event.target.value)} placeholder={'Абзаци — через порожній рядок.\n- рядок з дефісом стане пунктом списку\n1. рядок з номером — кроком\n! абзац зі знаком оклику — виділеною порадою'} />
          </label>

          <div className="is-wide tr-quiz-editor">
            <h3>Питання для перевірки <small>необовʼязково, до 10</small></h3>
            {quiz.map((question, questionIndex) => (
              <fieldset key={questionIndex} className="tr-q-edit">
                <legend>Питання {questionIndex + 1}</legend>
                <div className="tr-q-row">
                  <input value={question.q} maxLength={300} aria-label={`Текст питання ${questionIndex + 1}`} placeholder="Що робимо, якщо…" onChange={(event) => updateQuestion(questionIndex, { q: event.target.value })} />
                  <button type="button" className="tr-icon" aria-label={`Видалити питання ${questionIndex + 1}`} onClick={() => setQuiz((current) => current.filter((_, at) => at !== questionIndex))}><Trash2 size={16} /></button>
                </div>
                {question.options.map((option, optionIndex) => (
                  <div key={optionIndex} className="tr-q-row">
                    <input type="radio" name={`tr-answer-${questionIndex}`} checked={question.answer === optionIndex} aria-label={`Правильна відповідь ${optionIndex + 1}`} onChange={() => updateQuestion(questionIndex, { answer: optionIndex })} />
                    <input value={option} maxLength={200} aria-label={`Відповідь ${optionIndex + 1}`} placeholder={`Відповідь ${optionIndex + 1}`} onChange={(event) => setOption(questionIndex, optionIndex, event.target.value)} />
                    {question.options.length > 2 ? <button type="button" className="tr-icon" aria-label={`Прибрати відповідь ${optionIndex + 1}`} onClick={() => removeOption(questionIndex, optionIndex)}><X size={16} /></button> : null}
                  </div>
                ))}
                {question.options.length < 5 ? <button type="button" className="mv3-link" onClick={() => updateQuestion(questionIndex, { options: [...question.options, ''] })}><Plus size={15} aria-hidden="true" /> Відповідь</button> : null}
                <small className="tr-hint">Кружечком познач правильну.</small>
              </fieldset>
            ))}
            {quiz.length < 10 ? <button type="button" className="mv3-add" onClick={() => setQuiz((current) => [...current, { q: '', options: ['', ''], answer: 0 }])}><Plus size={16} aria-hidden="true" /> Питання</button> : null}
          </div>
        </div>

        {problem ? <p className="mv3-form-error" role="alert">{problem}</p> : null}

        <div className="mv3-editor-actions">
          {initial ? (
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
