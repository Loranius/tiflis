import { ArrowLeft, Check, Send, ShieldCheck } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Navigate } from 'react-router';
import { useAuth } from '../auth/AuthProvider';
import {
  confirmPasswordReset,
  registerPortalUser,
  requestPasswordReset,
} from '../lib/publicAuthApi';
import { SegThumb } from '../lib/motion';
import wordmark from '../assets/brand/tiflis-wordmark-gold.png';
import './auth-v3.css';

/** The bot's private chat: its «Портал» button opens the portal already signed in. */
const BOT_URL = 'https://t.me/tiflis_vinn_bot';

type AccessMode = 'login' | 'register' | 'forgot';
type ResetStep = 'request' | 'confirm';

export function LoginPage() {
  const { user, loading, login, loginWithTelegram, telegramError } = useAuth();
  const [mode, setMode] = useState<AccessMode>('login');
  const [resetStep, setResetStep] = useState<ResetStep>('request');
  const [loginValue, setLoginValue] = useState('');
  const [password, setPassword] = useState('');
  const [passwordConfirm, setPasswordConfirm] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const resetRedirectTimer = useRef<number | null>(null);

  useEffect(() => () => {
    if (resetRedirectTimer.current !== null) window.clearTimeout(resetRedirectTimer.current);
  }, []);

  // While Telegram signs the person in, the shell skeleton stands in for this form.
  if (user || (loading && loginWithTelegram)) return <Navigate to="/today" replace />;

  function switchMode(next: AccessMode) {
    if (resetRedirectTimer.current !== null) {
      window.clearTimeout(resetRedirectTimer.current);
      resetRedirectTimer.current = null;
    }
    setMode(next);
    setError('');
    setSuccess('');
    setPassword('');
    setPasswordConfirm('');
    if (next !== 'forgot') {
      setResetCode('');
      setResetStep('request');
    }
  }

  async function submitLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setSuccess('');
    setSubmitting(true);
    try {
      await login(loginValue.trim(), password);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Не вдалося увійти');
    } finally {
      setSubmitting(false);
    }
  }

  async function submitTelegram() {
    if (!loginWithTelegram) return;
    setError('');
    setSubmitting(true);
    try {
      await loginWithTelegram();
    } finally {
      setSubmitting(false);
    }
  }

  async function submitRegistration(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setSuccess('');
    if (password !== passwordConfirm) {
      setError('Паролі не збігаються.');
      return;
    }
    setSubmitting(true);
    try {
      const response = await registerPortalUser({
        login: loginValue.trim(),
        password,
        passwordConfirm,
      });
      setSuccess(response.message || 'Заявку на реєстрацію надіслано адміністратору.');
      setPassword('');
      setPasswordConfirm('');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Заявку не надіслано.');
    } finally {
      setSubmitting(false);
    }
  }

  async function submitResetRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setSuccess('');
    setSubmitting(true);
    try {
      const response = await requestPasswordReset(loginValue.trim());
      setSuccess(response.message || 'Код надіслано у Telegram.');
      setResetStep('confirm');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Код не надіслано.');
    } finally {
      setSubmitting(false);
    }
  }

  async function submitResetConfirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setSuccess('');
    if (password !== passwordConfirm) {
      setError('Нові паролі не збігаються.');
      return;
    }
    setSubmitting(true);
    try {
      const response = await confirmPasswordReset({
        login: loginValue.trim(),
        code: resetCode.trim(),
        password,
        passwordConfirm,
      });
      setSuccess(response.message || 'Пароль оновлено.');
      setPassword('');
      setPasswordConfirm('');
      resetRedirectTimer.current = window.setTimeout(() => switchMode('login'), 1600);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Пароль не оновлено.');
    } finally {
      setSubmitting(false);
    }
  }

  const title = mode === 'login'
    ? 'Почати зміну'
    : mode === 'register'
      ? 'Подати заявку'
      : resetStep === 'request' ? 'Забули пароль?' : 'Введи код';
  const lead = mode === 'login'
    ? 'Введи свій робочий логін і пароль.'
    : mode === 'register'
      ? 'Введи ім’я, яке одночасно буде твоїм логіном для входу. Доступ відкриється після підтвердження адміністратора.'
      : resetStep === 'request'
        ? 'Введи логін. Одноразовий код і нагадування логіна прийдуть у прив’язаний Telegram.'
        : 'Код діє 10 хвилин. Після перевірки задай новий пароль.';

  return (
    <main className="auth3">
      <div className="auth3-col">
        <img className="auth3-logo" src={wordmark} alt="Tiflis restaurant" width={150} height={96} />

        {mode !== 'forgot' ? (
          <div className="auth3-seg" role="radiogroup" aria-label="Доступ до порталу">
            {(['login', 'register'] as const).map((value) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={mode === value}
                disabled={submitting}
                className={`tm-seg${mode === value ? ' is-on' : ''}`}
                onClick={() => switchMode(value)}
              >
                {mode === value ? <SegThumb group="auth-mode" /> : null}
                <span>{value === 'login' ? 'Увійти' : 'Реєстрація'}</span>
              </button>
            ))}
          </div>
        ) : (
          <button className="auth3-link auth3-back" type="button" onClick={() => switchMode('login')}>
            <ArrowLeft size={16} /> Назад до входу
          </button>
        )}

        <header className="auth3-head">
          <h1>{title}</h1>
          <p>{lead}</p>
        </header>

        {mode === 'login' ? (
          <form className="auth3-form" onSubmit={submitLogin} aria-busy={submitting}>
            <AuthField label="Логін"><input autoComplete="username" value={loginValue} onChange={(event) => setLoginValue(event.target.value)} placeholder="Робочий логін" required /></AuthField>
            <AuthField label="Пароль"><input type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Твій пароль" required /></AuthField>
            <button className="auth3-link auth3-forgot" type="button" onClick={() => switchMode('forgot')}>Забули пароль?</button>
            <Feedback error={error || telegramError} success={success} />
            <SubmitButton busy={submitting} label="Увійти до порталу" busyLabel="Перевіряємо доступ…" />
            {loginWithTelegram ? (
              <button className="auth3-telegram" type="button" disabled={submitting} onClick={() => void submitTelegram()}>
                <Send size={18} aria-hidden="true" /> Увійти через Telegram
              </button>
            ) : (
              <a className="auth3-telegram" href={BOT_URL} target="_blank" rel="noreferrer">
                <Send size={18} aria-hidden="true" /> Відкрити в Telegram без пароля
              </a>
            )}
          </form>
        ) : null}

        {mode === 'register' ? (
          <form className="auth3-form" onSubmit={submitRegistration} aria-busy={submitting}>
            <AuthField label="Ім’я / логін" hint="Це ім’я відображатиметься в порталі й використовуватиметься для входу."><input autoComplete="username" value={loginValue} onChange={(event) => setLoginValue(event.target.value)} placeholder="Наприклад, Дмитро або Анна Марія" minLength={2} maxLength={40} required /></AuthField>
            <AuthField label="Пароль"><input type="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Мінімум 8 символів, літера і цифра" minLength={8} required /></AuthField>
            <AuthField label="Повтори пароль"><input type="password" autoComplete="new-password" value={passwordConfirm} onChange={(event) => setPasswordConfirm(event.target.value)} placeholder="Ще раз той самий пароль" minLength={8} required /></AuthField>
            <Feedback error={error} success={success} />
            <SubmitButton busy={submitting} label="Надіслати заявку" busyLabel="Створюємо заявку…" />
          </form>
        ) : null}

        {mode === 'forgot' ? (
          <form className="auth3-form" onSubmit={resetStep === 'request' ? submitResetRequest : submitResetConfirm} aria-busy={submitting}>
            <AuthField label="Логін"><input autoComplete="username" value={loginValue} onChange={(event) => setLoginValue(event.target.value)} placeholder="Робочий логін" required readOnly={resetStep === 'confirm'} /></AuthField>
            {resetStep === 'confirm' ? (
              <>
                <AuthField label="Код із Telegram"><input inputMode="numeric" autoComplete="one-time-code" value={resetCode} onChange={(event) => setResetCode(event.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="6 цифр" pattern="\d{6}" required /></AuthField>
                <AuthField label="Новий пароль"><input type="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Мінімум 8 символів" minLength={8} required /></AuthField>
                <AuthField label="Повтори пароль"><input type="password" autoComplete="new-password" value={passwordConfirm} onChange={(event) => setPasswordConfirm(event.target.value)} placeholder="Повтори новий пароль" minLength={8} required /></AuthField>
              </>
            ) : null}
            <Feedback error={error} success={success} />
            <SubmitButton busy={submitting} label={resetStep === 'request' ? 'Надіслати код у Telegram' : 'Зберегти новий пароль'} busyLabel="Перевіряємо…" />
            {resetStep === 'confirm' ? <button className="auth3-link auth3-resend" type="button" onClick={() => setResetStep('request')}>Надіслати новий код</button> : null}
          </form>
        ) : null}

        <p className="auth3-privacy">
          <ShieldCheck size={16} aria-hidden="true" />
          Паролі зберігаються тільки в Supabase Auth у захищеному вигляді. Адміністратор не бачить твій пароль.
        </p>
      </div>
    </main>
  );
}

function AuthField({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="auth3-field">
      <span>{label}</span>
      {children}
      {hint ? <small>{hint}</small> : null}
    </label>
  );
}

function Feedback({ error, success }: { error: string; success: string }) {
  return (
    <>
      {error ? <div className="auth3-error" role="alert">{error}</div> : null}
      {success ? <div className="auth3-note" role="status"><Check size={16} aria-hidden="true" />{success}</div> : null}
    </>
  );
}

function SubmitButton({ busy, label, busyLabel }: { busy: boolean; label: string; busyLabel: string }) {
  return <button className="auth3-submit" type="submit" disabled={busy}>{busy ? busyLabel : label}</button>;
}
