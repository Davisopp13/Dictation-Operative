import { env } from 'cloudflare:workers';
import { EntryPage } from '@/components/do/entry-page';
import { LoginForm } from '@/components/do/login-form';
import { WelcomeIntro } from '@/components/do/welcome-intro';
import { authReady, googleReady } from '@/lib/app-auth';

/// Shown in place of a page when nobody is signed in: the sign-in form itself,
/// so there is no extra step through a separate page. After signing in, the
/// visitor goes to `returnTo`, which must be a same-origin path.
export function SignedOut({ returnTo }: { returnTo: string }) {
  return (
    <EntryPage intro={<WelcomeIntro />}>
      <LoginForm ready={authReady(env)} google={googleReady(env)} returnTo={returnTo} oauthError={false} />
    </EntryPage>
  );
}
