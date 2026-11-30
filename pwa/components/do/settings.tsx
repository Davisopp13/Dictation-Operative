'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Switch } from '@/components/ui/switch';
import {
  deskEntry,
  startPages,
  type WorkspacePage,
} from '@/lib/workspace-navigation';
import { api, post, errorMessage } from '@/lib/client';
import type { BackfillStatus } from '@/lib/desk-client';
import { authClient } from '@/lib/auth-client';
import { ScreenTitle } from './screen-title';
import { useTheme, type Theme } from './theme';

type Storage = {
  usedBytes: number;
  pendingBytes: number;
  itemCount: number;
  itemLimit: number;
  accountLimit: number;
};
const size = (bytes: number) =>
  bytes >= 1e9
    ? `${(bytes / 1e9).toFixed(2)} GB`
    : `${(bytes / 1e6).toFixed(1)} MB`;

export type SettingsState = {
  clipboardDailyCleanup?: boolean;
  logoutPath?: string;
};

const themes: { value: Theme; label: string }[] = [
  { value: 'light', label: 'Daylight' },
  { value: 'dark', label: 'Midnight' },
  { value: 'system', label: 'Match device' },
];

/** How many devices this browser is paired with, read from its own storage. */
function usePairing(account: string) {
  const [pairing, setPairing] = useState<{
    name: string;
    paired: number;
  } | null>(null);
  useEffect(() => {
    const read = () => {
      try {
        const saved = JSON.parse(
          localStorage.getItem(`do-sync-v1:${account}`) ?? 'null',
        ) as { device?: { name?: string }; pairs?: unknown[] } | null;
        setPairing(
          saved
            ? {
                name: saved.device?.name ?? '',
                paired: Array.isArray(saved.pairs) ? saved.pairs.length : 0,
              }
            : null,
        );
      } catch {
        setPairing(null);
      }
    };
    read();
    window.addEventListener('focus', read);
    window.addEventListener('storage', read);
    return () => {
      window.removeEventListener('focus', read);
      window.removeEventListener('storage', read);
    };
  }, [account]);
  return pairing;
}

/** The Settings screen. It opens from the sidebar; a visit never starts here. */
export function SettingsPage({
  account,
  email,
  settings,
  onSettings,
  startPage,
  onStartPageChange,
  locked,
  onSync,
  onCollections,
  onCollectionProgress,
  onExport,
  onImport,
}: {
  account: string;
  email: string;
  settings: SettingsState;
  onSettings: (s: SettingsState) => void;
  startPage: WorkspacePage;
  onStartPageChange: (page: WorkspacePage) => void;
  locked: boolean;
  onSync: () => void;
  onCollections: () => void;
  onCollectionProgress: () => void;
  onExport: () => void;
  onImport: () => void;
}) {
  const { theme, setTheme } = useTheme();
  const pairing = usePairing(account);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [success, setSuccess] = useState('');
  const [storage, setStorage] = useState<Storage | null>(null),
    [storageError, setStorageError] = useState(false),
    [backfill, setBackfill] = useState<BackfillStatus | null>(null);
  useEffect(() => {
    const c = new AbortController();
    api<Storage>('v1/documents?limit=1', { signal: c.signal })
      .then(setStorage)
      .catch(() => {
        if (!c.signal.aborted) setStorageError(true);
      });
    api<BackfillStatus>('v1/collection-backfill', { signal: c.signal })
      .then(setBackfill)
      .catch(() => {});
    return () => c.abort();
  }, []);
  const opensOn = deskEntry(startPage);
  async function change(data: unknown) {
    setBusy(true);
    setError('');
    setSuccess('');
    try {
      onSettings(await post<SettingsState>('settings', data));
      setSuccess('Settings saved.');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <ScreenTitle
        title="Settings"
        subtitle="Start page, cleanup, storage and your devices."
        accent="sticky"
      />
      {error && (
        <p className="settings-message is-error" role="alert">
          {error}
        </p>
      )}
      {success && (
        <output className="settings-message" aria-live="polite">
          {success}
        </output>
      )}
      <div className="settings-grid">
        <section className="settings-card" aria-labelledby="set-start">
          <h2 id="set-start">Start page</h2>
          <p>
            Where a fresh visit lands. Refreshing keeps the tab you were on.
          </p>
          <fieldset
            className="segmented segmented-fill"
            aria-label="Start page"
          >
            {startPages.map((page) => (
              <button
                key={page.value}
                type="button"
                aria-pressed={opensOn.view === page.value}
                onClick={() => {
                  setError('');
                  setSuccess('');
                  try {
                    onStartPageChange(page.value);
                    setSuccess('Start page saved.');
                  } catch (e) {
                    setError(errorMessage(e));
                  }
                }}
              >
                {page.label}
              </button>
            ))}
          </fieldset>
          {opensOn.source && (
            <p className="subtle text-sm">
              Opens Desk showing{' '}
              {opensOn.source === 'clipboard' ? 'Clipboard' : 'files and links'}
              , as you chose before. Pick Desk to show everything.
            </p>
          )}
        </section>

        <section className="settings-card" aria-labelledby="set-sync">
          <div className="settings-card-head">
            <h2 id="set-sync">Device Sync</h2>
            {pairing && pairing.paired > 0 && (
              <span className="badge-mint">{pairing.paired} paired</span>
            )}
          </div>
          <p>
            Hand text and images straight to a paired device. Encrypted end to
            end and gone from the relay in two minutes.
          </p>
          {pairing?.name && (
            <ul className="settings-list">
              <li>
                {pairing.name} <span>This device</span>
              </li>
            </ul>
          )}
          <button type="button" className="button-secondary" onClick={onSync}>
            {pairing && pairing.paired > 0 ? 'Open Sync' : 'Pair a device'}
          </button>
        </section>

        <section className="settings-card" aria-labelledby="set-clean">
          <h2 id="set-clean">Daily cleanup</h2>
          <p id="clipboard-cleanup-description">
            Once a day, clears notes and images older than 24 hours, even when
            the app is closed. Anything pinned or in a pile stays, and so do
            files, links, text still moving from an older collection, earlier
            dictation history and text saved before this setting existed. Items
            that will be cleared show <strong>Temporary</strong>.
          </p>
          <label className="settings-switch" htmlFor="clipboard-daily-cleanup">
            Clear temporary items daily
            <Switch
              id="clipboard-daily-cleanup"
              checked={!!settings.clipboardDailyCleanup}
              disabled={busy}
              aria-describedby="clipboard-cleanup-description"
              onCheckedChange={(enabled) =>
                void change({ action: 'clipboard-cleanup', enabled })
              }
            />
          </label>
        </section>

        <section className="settings-card" aria-labelledby="set-theme">
          <h2 id="set-theme">Appearance</h2>
          <fieldset className="segmented segmented-fill" aria-label="Theme">
            {themes.map((option) => (
              <button
                key={option.value}
                type="button"
                aria-pressed={theme === option.value}
                onClick={() => setTheme(option.value)}
              >
                {option.label}
              </button>
            ))}
          </fieldset>
        </section>

        <section className="settings-card" aria-labelledby="set-storage">
          <h2 id="set-storage">Storage</h2>
          {storage ? (
            <>
              <label className="settings-meter" htmlFor="settings-storage">
                <span>
                  Files: {size(storage.usedBytes)} of{' '}
                  {size(storage.accountLimit)}
                </span>
                <span>
                  {storage.itemCount} of {storage.itemLimit} files and links
                </span>
              </label>
              <progress
                id="settings-storage"
                className="settings-progress"
                max={storage.accountLimit}
                value={storage.usedBytes}
              />
              {storage.usedBytes >= storage.accountLimit * 0.9 && (
                <output className="settings-warning">
                  Almost full. Delete files you no longer need to make room.
                </output>
              )}
              {!!storage.pendingBytes && (
                <p className="subtle text-sm">
                  {size(storage.pendingBytes)} is held for unfinished uploads or
                  files being deleted. It frees up within a day.
                </p>
              )}
              <p className="subtle text-sm">
                Up to 50 MB per file. Notes and images are counted separately.
              </p>
            </>
          ) : (
            <p className="subtle">
              {storageError
                ? 'Storage use is unavailable right now.'
                : 'Checking…'}
            </p>
          )}
        </section>

        <section className="settings-card" aria-labelledby="set-account">
          <h2 id="set-account">Account sign-in</h2>
          <p>
            Signed in as <strong className="break-all">{email}</strong>. Use the
            same account on another device to see the same Desk.
          </p>
          <div className="settings-actions">
            <Link href="/account/sign-in" className="button-secondary">
              Sign-in methods
            </Link>
            <button
              type="button"
              className="button-secondary"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setError('');
                try {
                  const result = await authClient.signOut();
                  if (result.error)
                    throw new Error(
                      result.error.message || 'Could not sign out.',
                    );
                  window.location.assign(settings.logoutPath ?? '/login');
                } catch (e) {
                  setError(errorMessage(e));
                  setBusy(false);
                }
              }}
            >
              Sign out
            </button>
          </div>
        </section>

        <section className="settings-card" aria-labelledby="set-backup">
          <h2 id="set-backup">Backup</h2>
          <p>
            A complete copy of your notes, versions included. Images, files and
            links are not part of it.
          </p>
          <div className="settings-actions">
            <button
              type="button"
              className="button-secondary"
              disabled={locked}
              onClick={onExport}
            >
              Export
            </button>
            <button
              type="button"
              className="button-secondary"
              disabled={locked}
              onClick={onImport}
            >
              Import
            </button>
          </div>
        </section>
      </div>
      <details
        className="settings-advanced"
        open={!!backfill?.pending || undefined}
      >
        <summary>Advanced</summary>
        <section className="settings-card" aria-labelledby="set-collections">
          <h2 id="set-collections">Older collections</h2>
          <p>
            Collections were the old way to group notes. Piles replace them:
            each collection label becomes a pile with the same notes. Nothing is
            copied or deleted.
          </p>
          {backfill?.pending ? (
            <output className="settings-warning">
              {backfill.pending} note{backfill.pending === 1 ? '' : 's'} still
              {backfill.pending === 1 ? ' has' : ' have'} a collection label
              waiting to become a pile. They’re kept safe from daily cleanup
              until then.
            </output>
          ) : backfill ? (
            <p className="subtle text-sm">All collections are in piles.</p>
          ) : null}
          <div className="settings-actions">
            <button
              type="button"
              className="button-secondary"
              onClick={onCollectionProgress}
            >
              {backfill?.pending ? 'Move them into piles' : 'Collection status'}
            </button>
            <button
              type="button"
              className="button-secondary"
              disabled={locked}
              onClick={onCollections}
            >
              Name suggestions
            </button>
          </div>
        </section>
      </details>
      <p className="settings-foot">
        Your Desk needs a connection.{' '}
        <Link href="/privacy" className="text-link">
          Privacy & storage
        </Link>
      </p>
    </>
  );
}
