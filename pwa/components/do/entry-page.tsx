import type { ReactNode } from 'react';
import Link from 'next/link';
import { Lock } from 'lucide-react';
import { ThemeToggle } from './theme';
import { LogoOnBrand } from './wordmark';

/**
 * Shared frame for the small pages outside the signed-in workspace.
 *
 * With `intro`, it becomes the sign-in layout: the intro beside the card on a
 * wide screen, and the card between the intro's lead and its steps on a phone.
 * The intro then holds the page's h1, so the card's title is an h2. Without a
 * `title`, the children supply the element with id "entry-title" themselves.
 */
export function EntryPage({ title, description, icon, intro, children }: {
  title?: string;
  description?: string;
  icon?: ReactNode;
  intro?: ReactNode;
  children: ReactNode;
}) {
  const Heading = intro ? 'h2' : 'h1';
  const card = (
    <section className="entry-card" aria-labelledby="entry-title">
      {icon && <div className="entry-icon" aria-hidden="true">{icon}</div>}
      {title && <Heading id="entry-title">{title}</Heading>}
      {description && <p className="entry-description">{description}</p>}
      <div className="entry-content">{children}</div>
    </section>
  );
  return (
    <main className={intro ? 'entry-page entry-page-welcome' : 'entry-page'}>
      <div className="entry-shell">
        <header className="entry-header">
          <Link className="entry-logo" href="/" aria-label="Catch-all Desk home">
            <LogoOnBrand />
          </Link>
          <ThemeToggle />
        </header>
        {intro ? (
          <div className="entry-hero">
            {intro}
            {card}
          </div>
        ) : (
          <>
            <p className="entry-tagline">
              Paste, type or upload on one device. Copy, share or download on
              another.
            </p>
            {card}
          </>
        )}
        <footer className="entry-footer">
          {intro && (
            <span className="entry-private">
              <Lock size={16} aria-hidden="true" />
              Only you can see what’s on your desk.
            </span>
          )}
          <Link href="/privacy">Privacy</Link>
        </footer>
      </div>
    </main>
  );
}
