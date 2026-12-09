import { useState } from 'react';
import type { FormEvent } from 'react';
import { AlertCircle, ArrowRight, Eye, EyeOff, KeyRound, Loader2, Lock, User } from 'lucide-react';
import { api } from '../lib/api';
import type { AuthSession, SystemStatusResponse } from '../types/attendance';

interface LoginViewProps {
  status: SystemStatusResponse | null;
  onAuthenticated: (session: AuthSession) => void;
  onRefreshStatus: () => Promise<void>;
}

const fieldClass =
  'h-12 w-full rounded-xl border border-[#c5d2c9] bg-white pl-10 text-base text-[#142d2a] ' +
  'placeholder:text-[#6b7f94] transition-colors focus:border-[#396b55] focus:outline-none ' +
  'focus-visible:ring-2 focus-visible:ring-[#396b55]/30';

const labelClass = 'mb-1.5 block text-sm font-semibold text-[#142d2a]';
const fieldIconClass = 'pointer-events-none absolute left-3.5 top-1/2 size-[18px] -translate-y-1/2 text-[#507465]';

export function LoginView({ status, onAuthenticated, onRefreshStatus }: LoginViewProps) {
  const [identifier, setIdentifier] = useState('');
  const [secret, setSecret] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const [adminUsername, setAdminUsername] = useState('admin');
  const [adminPassword, setAdminPassword] = useState('');
  const [initialStaffPin, setInitialStaffPin] = useState('');

  const [showPassword, setShowPassword] = useState(false);
  const needsBootstrap = Boolean(status?.needsAdminBootstrap);
  const isPreview = status?.backendMode === 'local_preview';
  const companyName = status?.companyName || 'JIGYASHA';
  const idField = needsBootstrap ? 'setup-user' : 'login-id';
  const passwordField = needsBootstrap ? 'setup-pass' : 'login-pass';

  async function handleLoginSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const session = await api.login(identifier.trim(), secret);
      onAuthenticated(session);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid user ID or PIN/password.');
    } finally {
      setLoading(false);
    }
  }

  async function handleBootstrapSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (adminPassword.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    if (initialStaffPin && initialStaffPin.length < 4) {
      setError('Staff PIN must be at least 4 digits.');
      return;
    }
    setLoading(true);
    try {
      const session = await api.bootstrapAdmin({
        adminName: 'JIGYASHA Admin',
        username: adminUsername.trim() || 'admin',
        password: adminPassword,
        initialStaffPin: initialStaffPin || undefined,
      });
      await onRefreshStatus();
      onAuthenticated(session);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Setup failed.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="grid min-h-dvh place-items-center bg-[#edf1ec] px-4 py-6">
      <section
        aria-labelledby="login-title"
        className="w-full max-w-[400px] rounded-3xl border border-[#d8e2d9] bg-[#f7f6f2] p-6 shadow-[0_16px_48px_#142d2a14] sm:p-8"
      >
        <div className="mb-5 flex items-center gap-3">
          <img src="/favicon.svg" alt="" width={40} height={40} className="shrink-0" />
          <div className="min-w-0">
            <p className="break-words text-base font-bold leading-5 text-[#142d2a]">{companyName}</p>
            <p className="text-sm leading-5 text-[#425a73]"></p>
          </div>
        </div>

        <div className="mb-5">
          <h1 id="login-title" className="text-[28px] font-bold leading-9 tracking-tight text-[#142d2a]">
            {needsBootstrap ? 'Set up admin access' : 'Welcome back!'}
          </h1>
          <p className="mt-1 text-sm leading-5 text-[#425a73]">
            {needsBootstrap
              ? isPreview
                ? 'Create a temporary admin account to try the sample attendance data.'
                : 'Create the first admin account for field attendance.'
              : 'Sign in to manage your daily attendance.'}
          </p>
        </div>

        <form onSubmit={needsBootstrap ? handleBootstrapSubmit : handleLoginSubmit} aria-busy={loading} className="space-y-4">
          <div>
            <label htmlFor={idField} className={labelClass}>
              Username
            </label>
            <div className="relative">
              <User aria-hidden="true" className={fieldIconClass} />
              <input
                id={idField}
                name="username"
                required
                autoComplete="username"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                value={needsBootstrap ? adminUsername : identifier}
                onChange={(e) => (needsBootstrap ? setAdminUsername : setIdentifier)(e.target.value)}
                placeholder="Enter username"
                className={fieldClass + ' pr-3'}
              />
            </div>
          </div>

          <div>
            <label htmlFor={passwordField} className={labelClass}>
              Password
            </label>
            <div className="relative">
              <Lock aria-hidden="true" className={fieldIconClass} />
              <input
                id={passwordField}
                name="password"
                type={showPassword ? 'text' : 'password'}
                required
                minLength={needsBootstrap ? 6 : undefined}
                autoComplete={needsBootstrap ? 'new-password' : 'current-password'}
                autoCapitalize="off"
                spellCheck={false}
                aria-describedby={needsBootstrap ? 'setup-password-hint' : undefined}
                value={needsBootstrap ? adminPassword : secret}
                onChange={(e) => (needsBootstrap ? setAdminPassword : setSecret)(e.target.value)}
                placeholder={needsBootstrap ? 'Create a password' : 'Enter password'}
                className={fieldClass + ' pr-11'}
              />
              <button
                type="button"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                aria-controls={passwordField}
                onClick={() => setShowPassword((visible) => !visible)}
                className="absolute inset-y-1.5 right-1.5 grid w-9 place-items-center rounded-lg text-slate-600 transition-colors hover:bg-[#e8efea] hover:text-[#142d2a] focus-visible:outline-2 focus-visible:outline-[#396b55]"
              >
                {showPassword ? <EyeOff aria-hidden="true" className="size-[18px]" /> : <Eye aria-hidden="true" className="size-[18px]" />}
              </button>
            </div>
            {needsBootstrap && (
              <p id="setup-password-hint" className="mt-1.5 text-xs text-slate-600">
                At least 6 characters.
              </p>
            )}
          </div>

          {needsBootstrap && isPreview && (
            <div>
              <label htmlFor="setup-pin" className={labelClass}>
                Staff test PIN <span className="font-normal text-slate-600">(optional)</span>
              </label>
              <div className="relative">
                <KeyRound aria-hidden="true" className={fieldIconClass} />
                <input
                  id="setup-pin"
                  name="staff-test-pin"
                  type="password"
                  autoComplete="new-password"
                  inputMode="numeric"
                  minLength={4}
                  value={initialStaffPin}
                  onChange={(e) => setInitialStaffPin(e.target.value)}
                  placeholder="4 or more digits"
                  className={fieldClass + ' pr-3'}
                />
              </div>
            </div>
          )}

          {error && (
            <p
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-[13px] text-red-800"
            >
              <AlertCircle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={loading}
            className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#1b3f35] px-4 text-base font-semibold text-white shadow-sm transition-colors hover:bg-[#285747] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#396b55] disabled:cursor-wait disabled:opacity-70"
          >
            {loading
              ? needsBootstrap ? 'Creating account…' : 'Signing in…'
              : needsBootstrap ? 'Create account and sign in' : 'Login'}
            {loading ? (
              <Loader2 aria-hidden="true" className="size-4 motion-safe:animate-spin" />
            ) : (
              <ArrowRight aria-hidden="true" className="size-4" />
            )}
          </button>
        </form>

        {!needsBootstrap && (
          <p className="mt-5 text-center text-[13px] leading-5 text-[#425a73]">
            
          </p>
        )}
      </section>
    </main>
  );
}