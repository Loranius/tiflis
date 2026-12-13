import type { StaffRole, StaffUser } from '../types';

export type PageKey = 'today' | 'schedule' | 'cash' | 'records' | 'menu' | 'training' | 'fun' | 'reserve' | 'banquets' | 'staff' | 'duties' | 'handover' | 'admin';
export type ActionKey =
  | 'editSchedule'
  | 'editOwnShift'
  | 'toggleStop'
  | 'editMenu'
  | 'manageReserve'
  | 'manageUsers'
  | 'seeAllCash';

export interface PageAccess {
  path: string;
  title: string;
  shortTitle: string;
  roles: '*' | StaffRole[];
}

export const pages: Record<PageKey, PageAccess> = {
  today: { path: '/today', title: 'Сьогодні', shortTitle: 'Головна', roles: '*' },
  schedule: {
    path: '/schedule',
    title: 'Графік',
    shortTitle: 'Графік',
    roles: ['sysadmin', 'admin', 'chef', 'cook', 'waiter', 'bar', 'hostess'],
  },
  cash: {
    path: '/cash',
    title: 'Каса',
    shortTitle: 'Каса',
    roles: ['sysadmin', 'admin', 'waiter', 'bar'],
  },
  records: {
    path: '/records',
    title: 'Рекорди',
    shortTitle: 'Рекорди',
    roles: ['sysadmin', 'admin', 'waiter'],
  },
  menu: {
    path: '/menu',
    title: 'Меню ресторану',
    shortTitle: 'Меню',
    // Стажер вчить меню з першого дня (власник, грудень 2026).
    roles: ['sysadmin', 'admin', 'chef', 'cook', 'waiter', 'bar', 'hostess', 'trainee'],
  },
  training: {
    path: '/training',
    title: 'Навчання',
    shortTitle: 'Навчання',
    // Курс офіціанта, правила закладу й тренажер меню — для всіх, хто бачить Меню
    // (власник, грудень 2026). Мають збігатися з LEARNER_ROLES у tiflis-training-api.
    roles: ['sysadmin', 'admin', 'chef', 'cook', 'waiter', 'bar', 'hostess', 'trainee'],
  },
  fun: {
    path: '/fun',
    title: 'Розваги',
    shortTitle: 'Розваги',
    // Ігри для всієї команди, перша — Таємний Санта (власник, грудень 2026).
    roles: '*',
  },
  reserve: {
    path: '/reserve',
    title: 'Резерви',
    shortTitle: 'Резерви',
    roles: ['sysadmin', 'admin', 'waiter', 'hostess'],
  },
  banquets: {
    path: '/banquets',
    title: 'Банкети',
    shortTitle: 'Банкети',
    // Адмін складає банкетне меню разом із гостями (власник, грудень 2026).
    // Має збігатися з ADMIN_ROLES у tiflis-banquet-api.
    roles: ['sysadmin', 'admin'],
  },
  staff: {
    path: '/staff',
    title: 'Персонал',
    shortTitle: 'Команда',
    // Стажер: дивиться всіх, редагує лише свій профіль (власник, грудень 2026).
    roles: ['sysadmin', 'admin', 'chef', 'cook', 'waiter', 'bar', 'hostess', 'trainee'],
  },
  duties: {
    path: '/duties',
    title: 'Обов’язки',
    shortTitle: 'Обов’язки',
    // Стажер: лише перегляд; керує розподілом тільки адмін (сервер).
    roles: ['sysadmin', 'admin', 'chef', 'cook', 'waiter', 'bar', 'hostess', 'runner', 'trainee'],
  },
  handover: {
    path: '/handover',
    title: 'Здача зміни',
    shortTitle: 'Здача зміни',
    roles: ['sysadmin', 'admin', 'chef', 'cook', 'waiter', 'bar', 'hostess', 'runner'],
  },
  admin: {
    path: '/admin',
    title: 'Управління',
    shortTitle: 'Ще',
    roles: ['sysadmin', 'admin'],
  },
};

const actions: Record<ActionKey, StaffRole[]> = {
  editSchedule: ['sysadmin', 'admin'],
  editOwnShift: ['waiter', 'bar', 'cook', 'chef', 'hostess'],
  toggleStop: ['sysadmin', 'admin', 'chef', 'cook'],
  editMenu: ['sysadmin', 'admin', 'chef'],
  // Same roles as MANAGE_ROLES in tiflis-reserve-api, which also gates reading.
  manageReserve: ['sysadmin', 'admin', 'hostess', 'waiter'],
  manageUsers: ['sysadmin', 'admin'],
  seeAllCash: ['sysadmin', 'admin'],
};

export function userRoles(user: StaffUser): StaffRole[] {
  return [user.role, user.role2].filter((role): role is StaffRole => Boolean(role));
}

export function canAccessPage(user: StaffUser, key: PageKey): boolean {
  if (user.role === 'sysadmin') return true;
  const allowed = pages[key].roles;
  return allowed === '*' || userRoles(user).some((role) => allowed.includes(role));
}

export function canPerform(user: StaffUser, action: ActionKey): boolean {
  if (user.role === 'sysadmin') return true;
  return userRoles(user).some((role) => actions[action].includes(role));
}

/** A trainee (main or second role): gets the guided tour on first visit. */
export function isTrainee(user: StaffUser): boolean {
  return userRoles(user).includes('trainee');
}

/**
 * The order of the tabs in the navigation (from the previous portal): Home
 * first, then the schedule, the cash desk, staff, menu, reserves, management.
 * Everything that lists tabs (sidebar, Home's day-off card) follows it.
 */
export const NAV_ORDER: readonly PageKey[] = [
  'today',
  'schedule',
  'cash',
  'records',
  'staff',
  'menu',
  'training',
  'reserve',
  'banquets',
  'duties',
  'fun',
  'handover',
  'admin',
];

export function accessiblePages(user: StaffUser): PageKey[] {
  return (Object.keys(pages) as PageKey[])
    .filter((key) => key !== 'handover' && canAccessPage(user, key));
}
