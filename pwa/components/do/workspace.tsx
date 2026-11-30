'use client';
import { useState, useEffect, useCallback, useSyncExternalStore } from 'react';
import {
  CircleHelp,
  LayoutGrid,
  Layers,
  Download,
  LoaderCircle,
  Plus,
  SlidersHorizontal,
  WifiOff,
} from 'lucide-react';
import Image from 'next/image';
import { LogoOnBrand, LogoOnLight } from './wordmark';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Input } from '@/components/ui/input';
import { Toaster, toast } from '@/components/ui/toast';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import {
  WorkspaceToolsProvider,
  WorkspaceToolsDialog,
} from './workspace-tools';
import { Recovery } from './recovery';
import { DeskProvider, DeskSurface, useDesk } from './desk';
import { QuickStartDialog } from './quick-start';
import { SettingsPage, type SettingsState } from '@/components/do/settings';
import { SyncDialog } from '@/components/do/sync';
import { ClipEditor } from '@/components/do/editor';
import { api, post, errorMessage, download } from '@/lib/client';
import { ClipboardSyncProvider } from './clipboard-sync';
import { type Clip, type ClipSummary } from '@/lib/domain';
import { parseBackup } from '@/lib/backup';
import {
  readWorkspaceNavigation,
  deskEntry,
  isWorkspacePage,
  rememberWorkspacePage,
  saveStartPage,
  type Destination,
  type DeskSource,
  type WorkspacePage as View,
} from '@/lib/workspace-navigation';
type InstallPrompt = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: string }>;
};
function subscribeOnline(callback: () => void) {
  window.addEventListener('online', callback);
  window.addEventListener('offline', callback);
  return () => {
    window.removeEventListener('online', callback);
    window.removeEventListener('offline', callback);
  };
}
function subscribeInstalled(callback: () => void) {
  const query = window.matchMedia('(display-mode: standalone)');
  query.addEventListener('change', callback);
  window.addEventListener('appinstalled', callback);
  return () => {
    query.removeEventListener('change', callback);
    window.removeEventListener('appinstalled', callback);
  };
}
const nav = [
  ['desk', 'Desk', LayoutGrid],
  ['piles', 'Piles', Layers],
] as const;
const subscribeHydration = () => () => {};
export default function Home({
  account,
  email,
}: {
  account: string;
  email: string;
}) {
  // Read browser navigation before mounting the workspace so a saved start
  // page never briefly shows the other page.
  const hydrated = useSyncExternalStore(
    subscribeHydration,
    () => true,
    () => false,
  );
  return (
    <WorkspaceToolsProvider account={account}>
      <ClipboardSyncProvider>
        {hydrated ? (
          <DeskProvider key={account}>
            <HomeContent account={account} email={email} />
          </DeskProvider>
        ) : (
          <output className="subtle block p-6">Opening workspace…</output>
        )}
      </ClipboardSyncProvider>
    </WorkspaceToolsProvider>
  );
}
function HomeContent({ account, email }: { account: string; email: string }) {
  const desk = useDesk();
  // Clipboard and Documents were destinations; stored choices and history
  // entries for them now open Desk filtered to that source.
  const [entry] = useState(() => {
    const navigation = readWorkspaceNavigation(account);
    return { startPage: navigation.startPage, ...deskEntry(navigation.view) };
  });
  const [toolsOpen, setToolsOpen] = useState(false);
  const [syncOpen, setSyncOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [startPage, setStartPage] = useState<View>(entry.startPage);
  // Settings is a screen, but not one a visit can start on.
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [view, setActiveView] = useState<Destination>(entry.view),
    [source, setSource] = useState<DeskSource>(entry.source),
    [busy, setBusy] = useState(false);
  const [settings, setSettings] = useState<SettingsState>({}),
    [editor, setEditor] = useState<Clip | null>(null),
    [importOpen, setImportOpen] = useState(false),
    [backup, setBackup] = useState<Clip[]>([]),
    [importError, setImportError] = useState(''),
    [importProgress, setImportProgress] = useState(''),
    [installOpen, setInstallOpen] = useState(false),
    [installPrompt, setInstallPrompt] = useState<InstallPrompt | null>(null),
    [updateReady, setUpdateReady] = useState(false);
  const setMessage = useCallback((text: string) => {
    if (text) toast.add({ title: text, type: 'success' });
  }, []);
  const setError = useCallback((text: string) => {
    if (text) toast.add({ title: text, type: 'error' });
  }, []);
  // Navigation never locks: a slow export or save must not freeze the workspace.
  const locked = busy;
  useEffect(() => {
    rememberWorkspacePage(account, entry.view);
  }, [account, entry.view]);
  const setView = useCallback(
    (
      next: Destination,
      options: { history?: boolean; pileId?: string; source?: DeskSource } = {},
    ) => {
      const { history = true, pileId } = options;
      setSettingsOpen(false);
      if (next === view && !pileId && options.source === undefined) return;
      if (history)
        window.history.pushState(
          { account, page: next, ...(pileId ? { pileId } : {}) },
          '',
        );
      setSource(options.source ?? '');
      setActiveView(next);
      rememberWorkspacePage(account, next);
      requestAnimationFrame(() =>
        document.getElementById('desk-main')?.focus(),
      );
      window.scrollTo({ top: 0, behavior: 'instant' });
    },
    [account, view],
  );

  useEffect(() => {
    window.history.replaceState(
      {
        ...(window.history.state?.account === account
          ? window.history.state
          : {}),
        account,
        page: view,
      },
      '',
    );
    const restore = (event: PopStateEvent) => {
      if (
        event.state?.account === account &&
        isWorkspacePage(event.state.page)
      ) {
        const next = deskEntry(event.state.page);
        // Piles handles moving between its list and a pile itself.
        if (next.view === view && next.view === 'piles') return;
        setView(next.view, { history: false, source: next.source });
      }
    };
    window.addEventListener('popstate', restore);
    return () => window.removeEventListener('popstate', restore);
  }, [account, view, setView]);
  const online = useSyncExternalStore(
    subscribeOnline,
    () => navigator.onLine,
    () => true,
  );
  const installed = useSyncExternalStore(
    subscribeInstalled,
    () => window.matchMedia('(display-mode: standalone)').matches,
    () => false,
  );
  useEffect(() => {
    void api<SettingsState>('settings')
      .then(setSettings)
      .catch((e) => setError(errorMessage(e)));
    const install = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as InstallPrompt);
    };
    window.addEventListener('beforeinstallprompt', install);
    const installedEvent = () => {
      setInstallPrompt(null);
    };
    window.addEventListener('appinstalled', installedEvent);
    if ('serviceWorker' in navigator && process.env.NODE_ENV === 'production') {
      void navigator.serviceWorker
        .register('/sw.js', { scope: '/', updateViaCache: 'none' })
        .then((registration) => {
          if (registration.waiting) setUpdateReady(true);
          registration.addEventListener('updatefound', () => {
            const worker = registration.installing;
            worker?.addEventListener('statechange', () => {
              if (
                worker.state === 'installed' &&
                navigator.serviceWorker.controller
              )
                setUpdateReady(true);
            });
          });
        })
        .catch(() => {});
    }
    return () => {
      window.removeEventListener('beforeinstallprompt', install);
      window.removeEventListener('appinstalled', installedEvent);
    };
  }, [setError]);
  async function run(task: () => Promise<void>) {
    setBusy(true);
    try {
      await task();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  function onClipDeleted() {
    setEditor(null);
    desk.refresh();
    setMessage('Deleted');
  }
  async function readBackup(file: File | undefined) {
    setImportError('');
    setBackup([]);
    if (!file) return;
    try {
      if (file.size > 20000000)
        throw new Error('Choose a backup smaller than 20 MB.');
      setBackup(parseBackup(JSON.parse(await file.text())));
    } catch (e) {
      setImportError(errorMessage(e));
    }
  }
  async function restoreBackup() {
    setBusy(true);
    setImportError('');
    let imported = 0;
    try {
      for (let i = 0; i < backup.length; i++) {
        setImportProgress(`Restoring ${i + 1} of ${backup.length}…`);
        const result = await post<{ imported: boolean }>('import', {
          clip: backup[i],
        });
        if (result.imported) imported++;
      }
      setMessage(
        `Imported ${imported} items. Existing items were kept unchanged.`,
      );
      setBackup([]);
      desk.refresh();
      try {
        const status = await api<{ pending: number }>('v1/collection-backfill');
        if (status.pending)
          setMessage(
            `Imported ${imported} items. ${status.pending} have older collection labels to move into piles: Settings → Advanced.`,
          );
      } catch {
        /* The import itself succeeded. */
      }
      setImportOpen(false);
    } catch (e) {
      setImportError(
        `${imported} items restored so far. ${errorMessage(e)} You can retry this backup safely.`,
      );
      desk.refresh();
    } finally {
      setBusy(false);
      setImportProgress('');
    }
  }
  async function exportLibrary() {
    await run(async () => {
      const all: Clip[] = [];
      let offset = 0,
        more = true;
      while (more) {
        const page = await api<{ items: ClipSummary[]; hasMore: boolean }>(
          'library?offset=' + offset,
        );
        for (const item of page.items)
          all.push(await api<Clip>('clips/' + item.id));
        offset += page.items.length;
        more = page.hasMore;
      }
      download(
        'do-library-' + new Date().toISOString().slice(0, 10) + '.json',
        JSON.stringify(
          {
            app: 'DO',
            version: 1,
            exportedAt: new Date().toISOString(),
            clips: all,
          },
          null,
          2,
        ),
        'application/json',
      );
      setMessage(`Exported ${all.length} items with originals and versions.`);
    });
  }
  const openSettings = () => {
    setSettingsOpen(true);
    window.scrollTo({ top: 0, behavior: 'instant' });
    requestAnimationFrame(() => document.getElementById('desk-main')?.focus());
  };
  const current = settingsOpen ? 'settings' : view;
  return (
    <div className="desk">
      <Toaster />
      <aside className="desk-sidebar">
        <div className="desk-sidebar-brand">
          <LogoOnBrand />
          <span>Catch it now, find it later</span>
        </div>
        <nav className="desk-nav" aria-label="Main navigation">
          {nav.map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              className="desk-nav-item"
              aria-current={current === id ? 'page' : undefined}
              onClick={() => setView(id)}
            >
              <Icon aria-hidden="true" />
              <span>{label}</span>
            </button>
          ))}
        </nav>
        <button
          type="button"
          className="desk-sidebar-add"
          onClick={() => desk.catchInto()}
        >
          <Plus aria-hidden="true" />
          <span>Add something</span>
          <kbd aria-hidden="true">or paste anywhere</kbd>
        </button>
        <div className="desk-sidebar-spacer" />
        <div className="desk-nav desk-nav-secondary">
          <button
            type="button"
            className="desk-nav-item"
            aria-current={current === 'settings' ? 'page' : undefined}
            onClick={openSettings}
          >
            <SlidersHorizontal aria-hidden="true" />
            <span>Settings</span>
          </button>
          <button
            type="button"
            className="desk-nav-item"
            onClick={() => setHelpOpen(true)}
          >
            <CircleHelp aria-hidden="true" />
            <span>Quick start</span>
          </button>
        </div>
        {!installed && (
          <div className="desk-install">
            <strong>Keep your desk one tap away</strong>
            <button type="button" onClick={() => setInstallOpen(true)}>
              Install
            </button>
          </div>
        )}
      </aside>
      <main id="desk-main" tabIndex={-1} className="desk-main">
        <div className="desk-mobile-top">
          <LogoOnLight />
          <div>
            <button
              type="button"
              className="icon-button"
              aria-label="Quick start"
              onClick={() => setHelpOpen(true)}
            >
              <CircleHelp aria-hidden="true" />
            </button>
            <button
              type="button"
              className="icon-button"
              aria-label="Settings"
              aria-pressed={settingsOpen}
              onClick={openSettings}
            >
              <SlidersHorizontal aria-hidden="true" />
            </button>
          </div>
        </div>
        <Recovery
          disabled={locked}
          onSaved={(clip) => {
            setEditor(clip);
            desk.refresh();
          }}
        />
        {!online && (
          <output className="desk-banner">
            <WifiOff size={18} aria-hidden="true" /> You’re offline. Reconnect
            to load, save, or sync your items.
          </output>
        )}
        {updateReady && (
          <div className="desk-banner">
            A new version of Catch-all Desk is ready.
            <Button
              variant="outline"
              className="control"
              disabled={locked || !!editor}
              onClick={() => window.location.reload()}
            >
              Reload
            </Button>
          </div>
        )}
        {settingsOpen && (
          <SettingsPage
            account={account}
            email={email}
            settings={settings}
            onSettings={setSettings}
            startPage={startPage}
            onStartPageChange={(next) => {
              saveStartPage(account, next);
              setStartPage(next);
            }}
            locked={locked}
            onSync={() => setSyncOpen(true)}
            onCollections={() => setToolsOpen(true)}
            onCollectionProgress={desk.progress}
            onExport={() => void exportLibrary()}
            onImport={() => setImportOpen(true)}
          />
        )}
        {!settingsOpen && (
          <DeskSurface
            key={`${view}:${source}`}
            view={view}
            account={account}
            initialSource={source}
            onOpenText={setEditor}
            onOpenPile={(pile) => setView('piles', { pileId: pile.id })}
          />
        )}
      </main>
      <nav className="desk-tabbar" aria-label="Main navigation">
        <button
          type="button"
          className="desk-tab"
          aria-current={current === 'desk' ? 'page' : undefined}
          onClick={() => setView('desk')}
        >
          <LayoutGrid aria-hidden="true" />
          <span>Desk</span>
        </button>
        <button
          type="button"
          className="desk-tab-add"
          aria-label="Add something"
          onClick={() => desk.catchInto()}
        >
          <Plus aria-hidden="true" />
        </button>
        <button
          type="button"
          className="desk-tab"
          aria-current={current === 'piles' ? 'page' : undefined}
          onClick={() => setView('piles')}
        >
          <Layers aria-hidden="true" />
          <span>Piles</span>
        </button>
      </nav>
      <QuickStartDialog open={helpOpen} onOpenChange={setHelpOpen} />
      <SyncDialog
        open={syncOpen}
        onOpenChange={setSyncOpen}
        account={account}
        draft={editor?.content ?? ''}
      />
      <WorkspaceToolsDialog
        key={String(toolsOpen)}
        open={toolsOpen}
        onOpenChange={setToolsOpen}
      />
      <ClipEditor
        key={editor?.id ?? 'closed'}
        clip={editor}
        onSync={() => setSyncOpen(true)}
        onClose={() => setEditor(null)}
        onUpdate={(updated) => {
          setEditor(updated);
          desk.refresh();
        }}
        onDelete={onClipDeleted}
      />
      <Dialog
        open={importOpen}
        onOpenChange={(value) => {
          if (!busy) {
            setImportOpen(value);
            setImportError('');
            setBackup([]);
          }
        }}
      >
        <DialogContent className="settings-dialog">
          <DialogTitle>Bring your text back</DialogTitle>
          <DialogDescription>
            Choose a text backup exported from this workspace. Originals,
            versions and pins will be preserved. Existing items are never
            overwritten.
          </DialogDescription>
          <label htmlFor="backup-file" className="field-label">
            Text backup (.json)
          </label>
          <Input
            id="backup-file"
            className="field"
            type="file"
            accept="application/json,.json"
            disabled={busy}
            onChange={(event) => void readBackup(event.target.files?.[0])}
          />
          {backup.length > 0 && <p>{backup.length} items ready to import.</p>}
          {importError && (
            <Alert variant="destructive" className="error-message" role="alert">
              <AlertDescription>{importError}</AlertDescription>
            </Alert>
          )}
          {importProgress && (
            <output className="subtle">{importProgress}</output>
          )}
          <Button
            className="control"
            disabled={busy || !backup.length}
            onClick={() => void restoreBackup()}
          >
            {busy ? <LoaderCircle className="animate-spin" /> : <Download />}{' '}
            Import backup
          </Button>
        </DialogContent>
      </Dialog>
      <Dialog open={installOpen} onOpenChange={setInstallOpen}>
        <DialogContent className="settings-dialog">
          <DialogTitle>Keep Catch-all Desk one tap away</DialogTitle>
          <DialogDescription>
            Add it to your home screen for an app-like workspace.
          </DialogDescription>
          <div className="install-brand">
            <Image
              src="/icons/icon-192.png"
              alt="Catch-all Desk app icon"
              width={70}
              height={70}
              unoptimized
            />
            <strong>Catch-all Desk</strong>
          </div>
          {installPrompt ? (
            <Button
              className="control"
              onClick={() =>
                void run(async () => {
                  await installPrompt.prompt();
                  await installPrompt.userChoice;
                  setInstallPrompt(null);
                  setInstallOpen(false);
                })
              }
            >
              Install Catch-all Desk
            </Button>
          ) : (
            <>
              <p>
                <strong>On iPhone or iPad</strong>
                <br />
                <span className="subtle">
                  Open this site in Safari, tap Share, then choose Add to Home
                  Screen.
                </span>
              </p>
              <p>
                <strong>On desktop or Android</strong>
                <br />
                <span className="subtle">
                  Open the browser menu and choose Install app or Add to Home
                  Screen when available.
                </span>
              </p>
            </>
          )}
          <p className="subtle text-sm">
            Your saved Clipboard and Documents need a connection. The installed
            app opens the same private workspace as this site.
          </p>
        </DialogContent>
      </Dialog>
    </div>
  );
}
