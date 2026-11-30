'use client';
import { useState } from 'react';
import { ArrowRight, Eye, EyeOff } from 'lucide-react';
import { authClient } from '@/lib/auth-client';
import { errorMessage } from '@/lib/client';

/**
 * The sign-in card's contents, including its heading (id "entry-title"),
 * which changes with the Sign in / Create account choice.
 */
export function LoginForm({ ready, google, returnTo, oauthError }: { ready: boolean; google: boolean; returnTo: string; oauthError: boolean }) {
  const [signup, setSignup] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(oauthError ? 'Google sign-in was not completed. Please try again.' : '');
  function choose(next: boolean) { setSignup(next); setError(''); }
  async function submit(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const value = (name: string) => { const input = values.get(name); return typeof input === 'string' ? input : ''; };
    const username = value('username').trim();
    const password = value('password');
    setBusy(true); setError('');
    try {
      const result = signup
        ? await authClient.signUp.email({ email: value('email').trim(), name: username, username, password })
        : username.includes('@')
          ? await authClient.signIn.email({ email: username, password })
          : await authClient.signIn.username({ username, password });
      if (result.error) throw new Error(result.error.message || 'Check your details and try again.');
      // When this sign-in continues a native app's request, the server has
      // already answered with where to go next and the client is navigating
      // there. Going to returnTo would abandon that request.
      if ((result.data as { redirect?: boolean } | null)?.redirect) return;
      window.location.assign(returnTo);
    } catch (e) { setError(errorMessage(e)); setBusy(false); }
  }
  async function signInGoogle() {
    setBusy(true); setError('');
    try {
      const result = await authClient.signIn.social({ provider: 'google', callbackURL: returnTo, errorCallbackURL: '/login?error=google' });
      if (result.error) throw new Error(result.error.message || 'Google sign-in could not be started.');
    } catch (e) { setError(errorMessage(e)); setBusy(false); }
  }
  const heading = <div className="login-head">
    <h2 id="entry-title">{signup ? 'Set up your desk' : 'Welcome back'}</h2>
    <p className="entry-description">{signup
      ? 'Takes under a minute. Then sign in on your other devices with the same account.'
      : 'Sign in to open your desk and pick up where you left off.'}</p>
  </div>;
  if (!ready) return <div className="login-content">{heading}<output>Account signup is being prepared. Please check back soon.</output></div>;
  return <div className="login-content">
    {heading}
    <fieldset className="login-tabs">
      <legend className="sr-only">Sign in or create an account</legend>
      <button type="button" aria-pressed={!signup} disabled={busy} onClick={() => choose(false)}>Sign in</button>
      <button type="button" aria-pressed={signup} disabled={busy} onClick={() => choose(true)}>Create account</button>
    </fieldset>
    {google && <>
      <button className="login-provider" type="button" disabled={busy} onClick={() => void signInGoogle()}><GoogleMark />Continue with Google</button>
      <p className="login-divider">{signup ? 'or make a password account' : 'or use your email or username'}</p>
    </>}
    <form className="login-form" onSubmit={(e) => void submit(e)}>
      <label htmlFor="login-username">{signup ? 'Pick a username' : 'Email or username'}</label>
      <input id="login-username" name="username" required minLength={signup ? 3 : 1} maxLength={signup ? 30 : 254} autoComplete="username" autoCapitalize="none" spellCheck={false} disabled={busy} placeholder={signup ? '3 to 30 characters' : 'you@example.com or yourname'} />
      {signup && <><label htmlFor="login-email">Email</label><input id="login-email" name="email" type="email" required maxLength={254} autoComplete="email" disabled={busy} placeholder="you@example.com" /></>}
      <label htmlFor="login-password">Password</label>
      <div className="login-password">
        <input id="login-password" name="password" type={showPassword ? 'text' : 'password'} required minLength={signup ? 12 : 1} maxLength={128} autoComplete={signup ? 'new-password' : 'current-password'} autoCapitalize="none" spellCheck={false} disabled={busy} placeholder={signup ? 'At least 12 characters' : 'Your password'} />
        <button type="button" className="login-reveal" aria-label="Show password" aria-pressed={showPassword} aria-controls="login-password" onClick={() => setShowPassword(!showPassword)}>
          {showPassword ? <EyeOff size={20} aria-hidden="true" /> : <Eye size={20} aria-hidden="true" />}
        </button>
      </div>
      {signup && <p className="login-hint">At least 12 characters. Keep it in a password manager: email recovery isn’t available yet.</p>}
      {error && <p className="login-error" role="alert">{error}</p>}
      <button className="entry-primary login-submit" type="submit" disabled={busy}>
        {busy ? 'Please wait…' : <>{signup ? 'Create my desk' : 'Sign in'}<ArrowRight size={20} aria-hidden="true" /></>}
      </button>
    </form>
    {!signup && <p className="login-hint">Usually use Google? You can add a password later in Settings → Account sign-in.</p>}
  </div>;
}

/** Google's "G", in its own colours, for the Continue with Google button. */
function GoogleMark() {
  return <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true">
    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
    <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
  </svg>;
}
