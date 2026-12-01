'use client';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type DragEvent,
  type MouseEvent,
  type RefObject,
  type TouchEvent as ReactTouchEvent,
} from 'react';
import Image from 'next/image';
import {
  ArrowLeft,
  ArrowUpToLine,
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Copy,
  Download,
  ExternalLink,
  File as FileIcon,
  FileText,
  Film,
  FolderPlus,
  Image as ImageIcon,
  Layers,
  Link2,
  ListChecks,
  MoreHorizontal,
  Music,
  Pencil,
  Pin,
  PinOff,
  Plus,
  RefreshCw,
  ScanLine,
  Search,
  SlidersHorizontal,
  StickyNote,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { toast } from '@/components/ui/toast';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import {
  Menu,
  MenuTrigger,
  MenuContent,
  MenuItem,
  MenuLinkItem,
  MenuSeparator,
  MenuGroup,
  MenuLabel,
  MenuRadioGroup,
  MenuRadioItem,
} from '@/components/ui/menu';
import {
  api,
  post,
  errorMessage,
  APIError,
  workspaceRevision,
} from '@/lib/client';
import { watchVisibleList } from '@/lib/live-list';
import {
  Intent,
  MembershipBatch,
  isConflict,
  itemPath,
  keyOf,
  sourcePath,
  selectionRange,
  type Pile,
  type PilePage,
  type ItemsPage,
  type PileItems,
  type MemberImpact,
  type MemberOutcome,
  type BackfillStatus,
} from '@/lib/desk-client';
import {
  planPileDrop,
  nextPileName,
  type PileDropChoice,
  type PileDropPlan,
  type PileDropTarget,
} from '@/lib/pile-gestures';
import type {
  SharedItem,
  ItemReference,
  CleanupStatus,
} from '@/lib/shared-items';
import type { Clip } from '@/lib/domain';
import type { DeskSource } from '@/lib/workspace-navigation';
import {
  contentLink,
  contentProvider,
  declaredContentType,
  CONTENT_FILE_LIMIT,
  type ContentItem,
} from '@/lib/content-model';
import { Select } from '@/components/ui/select';
import { imagePayload, writeClipboard } from '@/lib/sync/clipboard';
import { DocumentScanner } from './document-scanner';
import { PdfPreview } from './pdf-preview';
import { DocumentPrintButton } from './document-print';
import { ScreenTitle } from './screen-title';

const colors = ['blue', 'glow', 'sky', 'mint', 'sunny', 'paper'];
type DeskContext = {
  epoch: number;
  refresh: () => void;
  membership: (refs: ItemReference[]) => void;
  progress: () => void;
  catchInto: (pile?: Pile) => void;
  details: (item: SharedItem) => void;
  removed: (undo: RemovalUndo) => void;
  added: (undo: AdditionUndo) => void;
  /** Keys saved from this tab, highlighted briefly when they reach Desk. */
  justSaved: ReadonlySet<string>;
  saved: (ref: ItemReference) => void;
  /** Counts captures from this tab, so Desk can show what was just added. */
  captures: number;
  caught: () => void;
  copyText: (text: string) => Promise<void>;
  remove: (item: SharedItem) => void;
};
const Context = createContext<DeskContext | null>(null);
export const useDesk = () => useContext(Context)!;

/* ----- Plain-language retention ------------------------------------------ */

export function when(time: number) {
  return new Date(time).toLocaleString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}
export function keptBecause(reason: NonNullable<CleanupStatus['reason']>) {
  switch (reason) {
    case 'pinned':
      return 'Pinned, so it stays until you delete it.';
    case 'pile':
      return 'In a pile, so it stays until you delete it.';
    case 'document':
      return 'Files and links stay until you delete them.';
    case 'collection_pending':
      return 'Kept while its older collection moves into a pile.';
    case 'history':
    case 'legacy':
      return 'Saved before daily cleanup existed, so it stays.';
    default:
      return 'Kept until you delete it.';
  }
}
/** Saved or Temporary, exactly as the server reports cleanup. */
export function Retention({
  item,
  detailed = false,
}: {
  item: SharedItem;
  detailed?: boolean;
}) {
  const { eligible, clearsAt, reason } = item.cleanup;
  if (eligible && clearsAt)
    return detailed ? (
      <p className="dk-retention is-temporary">
        <strong>Temporary.</strong> Daily cleanup clears it {when(clearsAt)}.
        Pin it or add it to a pile to keep it.
      </p>
    ) : (
      <span
        className="dk-badge is-temporary"
        title={`Clears ${when(clearsAt)} unless pinned or added to a pile`}
      >
        Temporary
      </span>
    );
  if (!detailed) return null;
  return (
    <p className="dk-retention">
      <strong>Saved.</strong>{' '}
      {reason
        ? keptBecause(reason)
        : 'Daily cleanup is off, so it stays until you delete it.'}
    </p>
  );
}
export function PileChips({ item }: { item: SharedItem }) {
  if (!item.piles.length) return null;
  return (
    <ul className="dk-pile-chips" aria-label="Piles">
      {item.piles.map((p) => (
        <li className={`dk-pile-chip p3-${p.color}`} key={p.id}>
          {p.name}
        </li>
      ))}
    </ul>
  );
}
/** Piles and retention for a source opened outside Desk (the text editor). */
export function ItemOrganization({
  refValue,
  revision,
}: {
  refValue: ItemReference;
  revision?: number;
}) {
  const desk = useDesk(),
    [item, setItem] = useState<SharedItem | null>(null),
    [error, setError] = useState(false);
  const { kind, id } = refValue;
  useEffect(() => {
    const c = new AbortController();
    api<SharedItem>(itemPath({ kind, id }), { signal: c.signal })
      .then((value) => {
        setItem(value);
        setError(false);
      })
      .catch(() => {
        if (!c.signal.aborted) {
          setItem(null);
          setError(true);
        }
      });
    return () => c.abort();
  }, [kind, id, revision, desk.epoch]);
  return (
    <div className="p3-organization">
      {item && <PileChips item={item} />}
      {item && <Retention item={item} detailed />}
      {error && <small>Couldn’t check piles right now.</small>}
      {item?.contentKind === 'link' && (
        <Button variant="outline" onClick={() => desk.details(item)}>
          <Pencil aria-hidden="true" /> Edit link
        </Button>
      )}
      <Button variant="outline" onClick={() => desk.membership([{ kind, id }])}>
        <FolderPlus aria-hidden="true" /> Add to pile
      </Button>
    </div>
  );
}

export function DeskProvider({ children }: { children: ReactNode }) {
  const [epoch, setEpoch] = useState(0),
    [refs, setRefs] = useState<ItemReference[] | null>(null),
    [progress, setProgress] = useState(false);
  const [catchTarget, setCatchTarget] = useState<{
    pile?: Pile;
    initialText?: string;
    initialFiles?: File[];
  } | null>(null);
  const [undos, setUndos] = useState<Undo[]>([]);
  const [details, setDetails] = useState<SharedItem | null>(null);
  const [deleting, setDeleting] = useState<SharedItem | null>(null);
  const [copyFallback, setCopyFallback] = useState<string | null>(null);
  const [justSaved, setJustSaved] = useState<ReadonlySet<string>>(new Set());
  const [captures, setCaptures] = useState(0);
  const caught = useCallback(() => setCaptures((n) => n + 1), []);
  const blocking = !!(catchTarget || refs || details || deleting || progress);
  useEffect(() => {
    // Pasting anywhere outside a field starts a capture with that content.
    const paste = (event: ClipboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        blocking ||
        document.querySelector(
          '[data-slot=dialog-content],[data-slot=sheet-content]',
        ) ||
        target?.closest('input,textarea,[contenteditable="true"]')
      )
        return;
      const files = [...(event.clipboardData?.files ?? [])];
      if (files.length) {
        event.preventDefault();
        setCatchTarget({ initialFiles: files });
        return;
      }
      const text = event.clipboardData?.getData('text/plain');
      if (text && text.length <= 20000) {
        event.preventDefault();
        setCatchTarget({ initialText: text });
      }
    };
    document.addEventListener('paste', paste);
    return () => document.removeEventListener('paste', paste);
  }, [blocking]);
  const refresh = useCallback(() => setEpoch((n) => n + 1), []);
  const saved = useCallback((ref: ItemReference) => {
    const key = keyOf(ref);
    setJustSaved((old) => new Set([...old, key]));
    window.setTimeout(
      () =>
        setJustSaved((old) => {
          const next = new Set(old);
          next.delete(key);
          return next;
        }),
      4000,
    );
  }, []);
  const copyText = useCallback(async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.add({ title: 'Copied', type: 'success' });
    } catch {
      setCopyFallback(text);
    }
  }, []);
  const value = useMemo(
    () => ({
      epoch,
      refresh,
      membership: setRefs,
      progress: () => setProgress(true),
      catchInto: (pile?: Pile) => setCatchTarget({ pile }),
      details: setDetails,
      removed: (undo: RemovalUndo) => setUndos((current) => [...current, undo]),
      added: (undo: AdditionUndo) => setUndos((current) => [...current, undo]),
      justSaved,
      saved,
      captures,
      caught,
      copyText,
      remove: setDeleting,
    }),
    [epoch, refresh, justSaved, saved, captures, caught, copyText],
  );
  return (
    <Context.Provider value={value}>
      {children}
      <section className="p3-undo-stack" aria-label="Recent changes">
        {undos.map((undo) => (
          <UndoNotice
            key={
              undo.kind === 'remove'
                ? undo.operationId
                : `${undo.kind}:${undo.pile.id}`
            }
            undo={undo}
            onDone={() =>
              setUndos((current) =>
                current.filter((candidate) => candidate !== undo),
              )
            }
          />
        ))}
      </section>
      {refs && <MembershipDialog refs={refs} onClose={() => setRefs(null)} />}
      {details && (
        <ItemPreview item={details} onClose={() => setDetails(null)} />
      )}
      {deleting && (
        <DeleteItemDialog item={deleting} onClose={() => setDeleting(null)} />
      )}
      {progress && <BackfillDialog onClose={() => setProgress(false)} />}
      {catchTarget && (
        <CatchPanel
          pile={catchTarget.pile}
          initialText={catchTarget.initialText}
          initialFiles={catchTarget.initialFiles}
          onClose={() => setCatchTarget(null)}
        />
      )}
      <Dialog
        open={copyFallback !== null}
        onOpenChange={(open) => {
          if (!open) setCopyFallback(null);
        }}
      >
        <DialogContent>
          <DialogTitle>Copy your text</DialogTitle>
          <DialogDescription>
            This browser blocked copying. Select the text below and copy it.
          </DialogDescription>
          <Textarea
            aria-label="Text to copy"
            className="field"
            readOnly
            value={copyFallback ?? ''}
            onFocus={(e) => e.target.select()}
          />
        </DialogContent>
      </Dialog>
    </Context.Provider>
  );
}

function DeleteItemDialog({
  item,
  onClose,
}: {
  item: SharedItem;
  onClose: () => void;
}) {
  const desk = useDesk(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  async function remove() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await api(
        sourcePath(item.ref) +
          (item.ref.kind === 'text' ? `?revision=${item.revision}` : ''),
        { method: 'DELETE' },
      );
      toast.add({ title: 'Deleted', type: 'success' });
      desk.refresh();
      onClose();
    } catch (e) {
      setError(
        isConflict(e)
          ? 'It changed on another device. Close, check it, and try again.'
          : errorMessage(e),
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title={`Delete “${item.name || 'this item'}”?`}
      description={
        item.contentKind === 'link'
          ? 'Deletes this saved link, not the website. This can’t be undone.'
          : `Deletes it from Desk${item.piles.length ? ' and every pile' : ''}. This can’t be undone.`
      }
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <ErrorText error={error} />
      <div className="actions">
        <Button
          variant="destructive"
          disabled={busy}
          onClick={() => void remove()}
        >
          <Trash2 aria-hidden="true" /> {busy ? 'Deleting…' : 'Delete'}
        </Button>
        <Button variant="outline" disabled={busy} onClick={onClose}>
          Keep it
        </Button>
      </div>
    </Modal>
  );
}

function ErrorText({ error }: { error: string }) {
  return error ? (
    <p role="alert" className="text-destructive break-words">
      {error}
    </p>
  ) : null;
}
function Modal({
  title,
  description,
  children,
  onClose,
  returnFocus,
}: {
  title: string;
  description: string;
  returnFocus?: () => HTMLElement | null;
  children: ReactNode;
  onClose: () => void;
}) {
  const [invoker] = useState(() =>
    document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null,
  );
  const returnFocusRef = useRef(returnFocus);
  useEffect(() => {
    returnFocusRef.current = returnFocus;
  }, [returnFocus]);
  useEffect(
    () => () => {
      requestAnimationFrame(() => {
        const explicit = returnFocusRef.current?.();
        const target =
          explicit ??
          (invoker?.isConnected
            ? invoker
            : (document.querySelector<HTMLElement>(
                '[data-slot=dialog-content] button:not(:disabled)',
              ) ?? document.getElementById('desk-main')));
        target?.focus();
      });
    },
    [invoker],
  );
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        className="p3-modal sm:max-w-xl"
        finalFocus={() =>
          returnFocusRef.current?.() ??
          (invoker?.isConnected
            ? invoker
            : (document.querySelector<HTMLElement>(
                '[data-slot=dialog-content] button:not(:disabled)',
              ) ?? document.getElementById('desk-main')))
        }
      >
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
        {children}
      </DialogContent>
    </Dialog>
  );
}
function BackfillDialog({ onClose }: { onClose: () => void }) {
  const { refresh } = useDesk(),
    [status, setStatus] = useState<BackfillStatus | null>(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const lock = useRef(false),
    alive = useRef(true);
  const read = useCallback(async () => {
    const next = await api<BackfillStatus>('v1/collection-backfill');
    if (alive.current) setStatus(next);
  }, []);
  useEffect(() => {
    alive.current = true;
    void read().catch((e) => setError(errorMessage(e)));
    return () => {
      alive.current = false;
    };
  }, [read]);
  async function advance() {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      await post('v1/collection-backfill', { limit: 25 });
      await read();
      refresh();
    } catch (e) {
      if (alive.current) {
        setError(
          `Progress may have committed. Refresh status or Continue to process remaining work. ${errorMessage(e)}`,
        );
        await read().catch(() => {});
      }
    } finally {
      lock.current = false;
      if (alive.current) setBusy(false);
    }
  }
  return (
    <Modal
      title="Move collections into piles"
      description="Older collection labels on saved text become piles. Nothing is copied or deleted."
      onClose={onClose}
    >
      <p>
        Notes still waiting to move are kept safe from daily cleanup. Each
        Continue moves up to 25 of them into their pile.
      </p>
      {status && (
        <output>
          {status.complete
            ? 'Complete in this snapshot. Later changes can create pending work.'
            : status.ready
              ? 'Work is ready. Each Continue processes at most 25 sources.'
              : 'Blocked. Repeating Continue cannot resolve these limits.'}
        </output>
      )}
      <details className="dk-tech">
        <summary>Technical details</summary>
        {status ? (
          <dl className="p3-counts">
            <dt>Pending</dt>
            <dd>{status.pending}</dd>
            <dt>Ready to continue</dt>
            <dd>{status.ready}</dd>
            <dt>Pile limit</dt>
            <dd>{status.pileCapacity}</dd>
            <dt>Member-slot limit</dt>
            <dd>{status.memberCapacity}</dd>
            <dt>Suppressed pending</dt>
            <dd>{status.suppressedPending}</dd>
            <dt>Mapped collections</dt>
            <dd>{status.mappedKeys}</dd>
          </dl>
        ) : (
          <p>Loading status…</p>
        )}
        <p>
          The 100-pile limit includes empty mapped piles. The 500-slot limit
          includes retained inactive slots: fewer visible members does not
          guarantee room. Clearing or moving a collection does not release its
          old slots. Adding to another pile does not resolve pending collection
          mapping.
        </p>
        <p>
          Suppressed keys never recreate their deleted pile on retry. You can
          deliberately change an individual Collection or add a manual
          membership. No automatic data deletion or slot release is offered.
        </p>
      </details>
      <ErrorText error={error} />
      <div className="actions">
        <Button
          disabled={busy || !status?.ready}
          onClick={() => void advance()}
        >
          {busy ? 'Processing one batch…' : 'Continue (up to 25)'}
        </Button>
        <Button
          variant="outline"
          disabled={busy}
          onClick={() => void read().catch((e) => setError(errorMessage(e)))}
        >
          Refresh status
        </Button>
      </div>
      <small>
        Closing stops further work. A batch already sent may commit; closing
        does not undo it.
      </small>
    </Modal>
  );
}

function PileForm({
  pile,
  refs = [],
  onDone,
  onClose,
}: {
  pile?: Pile;
  refs?: ItemReference[];
  onDone: (created?: Pile) => void;
  onClose: () => void;
}) {
  const [sent, setSent] = useState(false);
  const [name, setName] = useState(pile?.name ?? 'Pile 1'),
    [color, setColor] = useState(pile?.color ?? 'blue'),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [duplicates, setDuplicates] = useState<string[]>([]);
  const intent = useRef<Intent | null>(null),
    lock = useRef(false);
  const pileId = pile?.id;
  useEffect(() => {
    const c = new AbortController();
    api<PilePage>('v1/piles?limit=100', { signal: c.signal })
      .then((p) => {
        setDuplicates(
          p.piles.filter((p) => p.id !== pileId).map((p) => p.name),
        );
        if (!pileId)
          setName((current) =>
            current === 'Pile 1'
              ? nextPileName(p.piles.map((row) => row.name))
              : current,
          );
      })
      .catch(() => {});
    return () => c.abort();
  }, [pileId]);
  async function save() {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      if (refs.length > 50)
        throw new Error(
          'Choose at most 50 items for an atomic new pile. Nothing has been created.',
        );
      const data = pile
        ? { revision: pile.revision, name, color }
        : { name, color, members: refs };
      if (new TextEncoder().encode(JSON.stringify(data)).length > 11500)
        throw new Error(
          'This selection is too large for one atomic request. Choose fewer items.',
        );
      intent.current ??= new Intent(
        pile ? `v1/piles/${pile.id}` : 'v1/piles',
        pile ? 'PATCH' : 'POST',
        data,
      );
      setSent(true);
      const result = await intent.current.send<{ pile?: Pile }>();
      onDone(pile ? undefined : result.pile);
      onClose();
    } catch (e) {
      if (isConflict(e)) {
        intent.current = null;
        setSent(false);
        setError(`${errorMessage(e)} Close, refresh and reopen to reconfirm.`);
      } else setError(errorMessage(e));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <Modal
      title={pile ? 'Edit pile' : 'New pile'}
      description={
        pile
          ? 'Rename or recolor this pile.'
          : 'Give your pile a name and a color.'
      }
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <label htmlFor="pile-name">
        Name
        <Input
          id="pile-name"
          value={name}
          maxLength={120}
          disabled={busy || sent}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      {duplicates.includes(name.trim()) && (
        <p>A pile already uses this name. Duplicate names are allowed.</p>
      )}
      <label htmlFor="pile-color">
        Color
        <Select
          id="pile-color"
          value={color}
          disabled={busy || sent}
          onValueChange={setColor}
          options={colors.map((c) => ({
            value: c,
            label: c[0].toUpperCase() + c.slice(1),
          }))}
        />
      </label>
      {refs.length > 0 && (
        <p>
          {refs.length} item{refs.length === 1 ? '' : 's'} will go in this pile.
        </p>
      )}
      <ErrorText error={error} />
      <Button disabled={busy || !name.trim()} onClick={() => void save()}>
        {busy
          ? 'Saving…'
          : sent
            ? 'Retry same save'
            : pile
              ? 'Save pile'
              : 'Create pile'}
      </Button>
    </Modal>
  );
}

type RemovalUndo = {
  kind: 'remove';
  itemName: string;
  pileName: string;
  pileId: string;
  ref: ItemReference;
  operationId: string;
  revision: number;
};
type AdditionUndo = {
  kind: 'add' | 'create';
  pile: Pile;
  refs: ItemReference[];
};
type Undo = RemovalUndo | AdditionUndo;
/** A short-lived snackbar. It waits while hovered or focused, and keeps
 * itself open after a failed Undo so the error can be read. */
function UndoNotice({ undo, onDone }: { undo: Undo; onDone: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  }, [onDone]);
  useEffect(() => {
    let left = undo.kind === 'remove' ? 12000 : 8000;
    const tick = window.setInterval(() => {
      const node = box.current;
      if (
        !node ||
        node.matches(':hover') ||
        node.contains(document.activeElement) ||
        node.querySelector('[role=alert]')
      )
        return;
      left -= 500;
      if (left <= 0) done.current();
    }, 500);
    return () => window.clearInterval(tick);
  }, [undo.kind]);
  return (
    <div ref={box}>
      {undo.kind !== 'remove' ? (
        <AdditionUndoNotice undo={undo} onDone={onDone} />
      ) : (
        <RemovalUndoNotice undo={undo} onDone={onDone} />
      )}
    </div>
  );
}
function RemovalUndoNotice({
  undo,
  onDone,
}: {
  undo: RemovalUndo;
  onDone: () => void;
}) {
  const { refresh } = useDesk(),
    [error, setError] = useState(''),
    [stale, setStale] = useState(false),
    [busy, setBusy] = useState(false),
    intent = useRef<Intent | null>(null);
  const finish = () => {
    onDone();
    requestAnimationFrame(() => document.getElementById('desk-main')?.focus());
  };
  return (
    <div className="p3-undo" aria-label="Removal result">
      <output>
        Removed {undo.itemName || 'the item'} from {undo.pileName}. It is still
        on Desk.
      </output>
      <Button
        disabled={busy || stale}
        onClick={() => {
          setBusy(true);
          intent.current ??= new Intent(
            `v1/piles/${undo.pileId}/members`,
            'POST',
            {
              ref: undo.ref,
              action: 'restore',
              revision: undo.revision,
              undoOperationId: undo.operationId,
            },
          );
          void intent.current
            .send()
            .then(() => {
              refresh();
              finish();
            })
            .catch((e) => {
              if (isConflict(e)) {
                setStale(true);
                refresh();
              }
              setError(
                `${errorMessage(e)} ${isConflict(e) ? 'Undo cannot overwrite newer changes. Refresh and review the item.' : ''}`,
              );
            })
            .finally(() => setBusy(false));
        }}
      >
        Undo
      </Button>
      <Button variant="ghost" onClick={finish}>
        <X aria-hidden="true" />
        <span className="sr-only">Dismiss</span>
      </Button>
      <ErrorText error={error} />
    </div>
  );
}
function AdditionUndoNotice({
  undo,
  onDone,
}: {
  undo: AdditionUndo;
  onDone: () => void;
}) {
  const { refresh } = useDesk(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  async function revert() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      if (undo.kind === 'create') {
        const impact = await api<{
          pile: Pile;
          impactToken: string;
        }>(`v1/piles/${undo.pile.id}/deletion-impact`);
        if ((impact.pile.memberCount ?? 0) !== undo.refs.length)
          throw new Error(
            'This pile changed after it was created, so Undo will not remove anyone else’s additions.',
          );
        await new Intent(`v1/piles/${undo.pile.id}`, 'DELETE', {
          revision: impact.pile.revision,
          impactToken: impact.impactToken,
          mode: 'expose',
          acknowledgeExposure: true,
        }).send();
      } else {
        for (const ref of undo.refs) {
          const impact = await api<MemberImpact>(
            `v1/piles/${undo.pile.id}/members/${ref.kind}/${ref.id}/impact`,
          );
          await new Intent(`v1/piles/${undo.pile.id}/members`, 'POST', {
            ref,
            revision: impact.revision,
            workspaceRevision: impact.workspaceRevision,
            action: 'remove',
          }).send();
        }
      }
      refresh();
      onDone();
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="p3-undo" aria-label="Pile addition result">
      <output>
        {undo.kind === 'create'
          ? `Started ${undo.pile.name}`
          : `Added ${undo.refs.length === 1 ? '' : `${undo.refs.length} items `}to ${undo.pile.name}`}
      </output>
      <Button disabled={busy} onClick={() => void revert()}>
        {busy ? 'Undoing…' : 'Undo'}
      </Button>
      <Button variant="ghost" disabled={busy} onClick={onDone}>
        <X aria-hidden="true" />
        <span className="sr-only">Dismiss</span>
      </Button>
      <ErrorText error={error} />
    </div>
  );
}
function MembershipDialog({
  refs,
  onClose,
}: {
  refs: ItemReference[];
  onClose: () => void;
}) {
  const alive = useRef(true),
    cancel = useRef(false),
    didRemove = useRef(false);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      cancel.current = true;
    };
  }, []);
  const [batchPile, setBatchPile] = useState<Pile | null>(null);
  const [reconfirm, setReconfirm] = useState(false);
  const { refresh, removed, added } = useDesk(),
    [piles, setPiles] = useState<Pile[]>([]),
    [items, setItems] = useState<SharedItem[]>([]),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [newPile, setNewPile] = useState(false),
    [result, setResult] = useState('');
  const [removal, setRemoval] = useState<{
    pile: Pile;
    item: SharedItem;
    impact: MemberImpact;
  } | null>(null);
  const pending = useRef<MembershipBatch | null>(null),
    lock = useRef(false);
  const read = useCallback(async () => {
    const list = await api<PilePage>('v1/piles?limit=100');
    const rows: SharedItem[] = [];
    for (let start = 0; start < refs.length; start += 8)
      rows.push(
        ...(await Promise.all(
          refs
            .slice(start, start + 8)
            .map((ref) => api<SharedItem>(itemPath(ref))),
        )),
      );
    const latest = await api<{ revision: number }>('v1/revision');
    if (
      latest.revision !== list.revision ||
      rows.some((row) => row.workspaceRevision !== list.revision)
    )
      throw new Error(
        'Something changed while loading your piles. Close and reopen to refresh.',
      );
    setPiles(list.piles);
    setItems(rows);
  }, [refs]);
  useEffect(() => {
    let alive = true;
    void Promise.resolve()
      .then(read)
      .catch((e) => {
        if (alive) setError(errorMessage(e));
      });
    return () => {
      alive = false;
    };
  }, [read]);
  async function add(pile: Pile) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    pending.current ??= new MembershipBatch(pile, refs);
    const batch = pending.current;
    batch.confirm();
    setBatchPile(batch.pile);
    setReconfirm(false);
    cancel.current = false;
    try {
      const addedRefs: ItemReference[] = [];
      while (batch.remaining.length) {
        const outcome = await batch.step(
          () => !alive.current || cancel.current,
        );
        if (outcome?.changed) addedRefs.push(outcome.item.ref);
        setResult(
          refs.length === 1
            ? `Added to ${batch.pile.name}.`
            : `Added ${batch.done} of ${refs.length} to ${batch.pile.name}.`,
        );
      }
      pending.current = null;
      setBatchPile(null);
      if (addedRefs.length)
        added({ kind: 'add', pile: batch.pile, refs: addedRefs });
      refresh();
      await read();
    } catch (e) {
      setResult(
        `${batch.done} added; ${batch.remaining.length} not added yet.`,
      );
      setError(errorMessage(e));
      if (isConflict(e)) {
        setReconfirm(true);
        await read().catch(() => {});
        setError(
          `${errorMessage(e)} Piles were refreshed. Choose the pile again to add the rest.`,
        );
      }
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  async function previewRemove(pile: Pile, item: SharedItem) {
    setBusy(true);
    setError('');
    try {
      const impact = await api<MemberImpact>(
        `v1/piles/${pile.id}/members/${item.ref.kind}/${item.ref.id}/impact`,
      );
      setRemoval({ pile, item, impact });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      returnFocus={() =>
        didRemove.current
          ? document.querySelector<HTMLElement>(
              '.p3-undo button:not(:disabled)',
            )
          : null
      }
      title="Add to pile"
      description={
        refs.length === 1
          ? 'Choose a pile for this item. Removing asks first, so nothing is lost by accident.'
          : `Choose a pile for these ${refs.length} items.`
      }
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <ErrorText error={error} />
      {busy && (
        <Button
          variant="outline"
          onClick={() => {
            cancel.current = true;
          }}
        >
          Stop after this request
        </Button>
      )}
      <output>{result}</output>
      {batchPile && (
        <Button disabled={busy} onClick={() => void add(batchPile!)}>
          {reconfirm
            ? 'Reconfirm remaining additions'
            : 'Retry remaining additions'}
        </Button>
      )}
      {!piles.length && !error && <p>No piles yet. Start one below.</p>}
      {piles.map((p) => {
        const count = items.filter((i) =>
          i.piles.some((x) => x.id === p.id),
        ).length;
        return (
          <div
            className={`p3-membership-row dk-member p3-${p.color}`}
            key={p.id}
          >
            <label>
              <input
                type="checkbox"
                aria-label={`${p.name}: ${count} of ${refs.length}`}
                aria-checked={
                  count === refs.length ? true : count ? 'mixed' : false
                }
                checked={count === refs.length}
                disabled={busy || !!batchPile}
                onChange={() => {
                  if (count !== refs.length) void add(p);
                  else if (refs.length === 1) void previewRemove(p, items[0]);
                  else
                    setResult(
                      'Use Remove next to an item to review what changes before removing it.',
                    );
                }}
                ref={(node) => {
                  if (node)
                    node.indeterminate = count > 0 && count < refs.length;
                }}
              />
              {p.name}
              {refs.length > 1 && (
                <span className="subtle">
                  {' '}
                  ({count} of {refs.length})
                </span>
              )}
            </label>

            {refs.length > 1 && count < refs.length && (
              <Button
                variant="outline"
                disabled={busy || !!batchPile}
                onClick={() => void add(p)}
              >
                {count ? 'Add the rest' : 'Add all'}
              </Button>
            )}
            {refs.length > 1 &&
              items
                .filter((i) => i.piles.some((x) => x.id === p.id))
                .map((i) => (
                  <Button
                    key={keyOf(i.ref)}
                    variant="ghost"
                    disabled={busy || !!batchPile}
                    onClick={() => void previewRemove(p, i)}
                  >
                    Remove {i.name || 'item'}…
                  </Button>
                ))}
          </div>
        );
      })}
      <Button
        variant="outline"
        disabled={busy || !!batchPile}
        onClick={() => setNewPile(true)}
      >
        <Plus aria-hidden="true" /> New pile with{' '}
        {refs.length === 1 ? 'this item' : 'these items'}
      </Button>
      {newPile && (
        <PileForm
          refs={refs}
          onClose={() => setNewPile(false)}
          onDone={(created) => {
            if (created) added({ kind: 'create', pile: created, refs });
            refresh();
            onClose();
          }}
        />
      )}
      {removal && (
        <RemoveDialog
          {...removal}
          onClose={() => setRemoval(null)}
          onDone={(out) => {
            didRemove.current = true;
            removed({
              kind: 'remove',
              itemName: removal.item.name,
              pileName: removal.pile.name,
              pileId: removal.pile.id,
              ref: removal.item.ref,
              operationId: out.operationId,
              revision: out.pileRevision,
            });
            refresh();
            onClose();
          }}
        />
      )}
    </Modal>
  );
}
function RemoveDialog({
  pile,
  item,
  impact,
  onClose,
  onDone,
}: {
  pile: Pile;
  item: SharedItem;
  impact: MemberImpact;
  onClose: () => void;
  onDone: (out: MemberOutcome) => void;
}) {
  const didRemove = useRef(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [stale, setStale] = useState(false),
    intent = useRef<Intent | null>(null),
    safe = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    safe.current?.focus();
  }, []);
  async function remove(pin: boolean) {
    if (busy) return;
    setBusy(true);
    try {
      intent.current ??= new Intent(`v1/piles/${pile.id}/members`, 'POST', {
        ref: item.ref,
        revision: impact.revision,
        workspaceRevision: impact.workspaceRevision,
        action: pin ? 'removeAndPin' : 'remove',
      });
      setSent(true);
      const out = await intent.current.send<MemberOutcome>();
      didRemove.current = true;
      onDone(out);
      onClose();
    } catch (e) {
      setError(errorMessage(e));
      if (isConflict(e)) setStale(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      returnFocus={() =>
        didRemove.current
          ? document.querySelector<HTMLElement>(
              '.p3-undo button:not(:disabled)',
            )
          : null
      }
      title={`Remove from ${pile.name}?`}
      description="The item stays on Desk and in any other piles."
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      {impact.clearsCollection && (
        <p>This also clears its older collection label.</p>
      )}
      {impact.after.cleanup.eligible ? (
        <p>
          Nothing else keeps it, so daily cleanup would clear it{' '}
          {when(impact.after.cleanup.clearsAt!)}. Remove and pin keeps it.
        </p>
      ) : (
        <p>
          {impact.after.cleanup.reason
            ? keptBecause(impact.after.cleanup.reason)
            : 'Daily cleanup is off, so it stays until you delete it.'}
        </p>
      )}
      <ErrorText error={error} />
      {stale ? (
        <p>Close and select Remove again to read fresh impact and reconfirm.</p>
      ) : (
        <div className="actions">
          <Button
            ref={safe}
            disabled={busy}
            onClick={() => void remove(impact.after.cleanup.eligible)}
          >
            {sent
              ? 'Retry same removal'
              : impact.after.cleanup.eligible
                ? 'Remove and pin'
                : 'Remove from pile'}
          </Button>
          {impact.after.cleanup.eligible && !sent && (
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => void remove(false)}
            >
              Remove; let cleanup clear it
            </Button>
          )}
        </div>
      )}
    </Modal>
  );
}

function DeletePileDialog({
  pile,
  onClose,
  onDone,
}: {
  pile: Pile;
  onClose: () => void;
  onDone: () => void;
}) {
  const [sent, setSent] = useState(false);
  type Impact = {
    pile: Pile;
    impactToken: string;
    exposed: { name: string; clearsAt: number }[];
    mappedCollection: boolean;
  };
  const [impact, setImpact] = useState<Impact | null>(null),
    [expose, setExpose] = useState(false),
    [ack, setAck] = useState(false),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [stale, setStale] = useState(false),
    intent = useRef<Intent | null>(null);
  useEffect(() => {
    const c = new AbortController();
    api<Impact>(`v1/piles/${pile.id}/deletion-impact`, { signal: c.signal })
      .then(setImpact)
      .catch((e) => {
        if (!c.signal.aborted) setError(errorMessage(e));
      });
    return () => c.abort();
  }, [pile.id]);
  async function remove() {
    if (busy || !impact) return;
    setBusy(true);
    try {
      intent.current ??= new Intent(`v1/piles/${pile.id}`, 'DELETE', {
        revision: impact.pile.revision,
        impactToken: impact.impactToken,
        mode: expose ? 'expose' : 'pin',
        acknowledgeExposure: expose && ack,
      });
      setSent(true);
      await intent.current.send();
      onDone();
      onClose();
    } catch (e) {
      setError(errorMessage(e));
      if (isConflict(e)) setStale(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title={`Delete pile “${pile.name}”?`}
      description="Items stay on Desk. Deleting a pile can’t be undone."
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      {impact ? (
        <>
          <p>
            {impact.exposed.length
              ? `${impact.exposed.length} item${impact.exposed.length === 1 ? ' is' : 's are'} only kept by this pile. They will be pinned so daily cleanup leaves them alone.`
              : 'Every item stays on Desk.'}
          </p>
          {impact.mappedCollection && (
            <p>
              This pile came from an older collection. Deleting it stops that
              collection from being linked again, even to a new pile with the
              same name.
            </p>
          )}
          <label>
            <input
              type="checkbox"
              disabled={busy || sent}
              checked={expose}
              onChange={(e) => {
                setExpose(e.target.checked);
                setAck(false);
              }}
            />{' '}
            Don’t pin them; let daily cleanup clear them
          </label>
          {expose && (
            <label>
              <input
                type="checkbox"
                disabled={busy || sent}
                checked={ack}
                onChange={(e) => setAck(e.target.checked)}
              />{' '}
              I understand these items can be cleared by daily cleanup.
            </label>
          )}
        </>
      ) : (
        <p>Reading current impact…</p>
      )}
      <ErrorText error={error} />
      {stale ? (
        <p>Close and choose Delete pile again to review fresh impact.</p>
      ) : (
        <Button
          disabled={busy || !impact || (expose && !ack)}
          onClick={() => void remove()}
        >
          {sent
            ? 'Retry same deletion'
            : expose
              ? 'Delete pile'
              : impact?.exposed.length
                ? 'Delete pile and pin items'
                : 'Delete pile'}
        </Button>
      )}
    </Modal>
  );
}

function InlinePileRename({
  pile,
  onDone,
  onCancel,
}: {
  pile: Pile;
  onDone: (pile: Pile) => void;
  onCancel: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(pile.name),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);
  async function save() {
    if (!name.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await new Intent(`v1/piles/${pile.id}`, 'PATCH', {
        revision: pile.revision,
        name,
      }).send<{ pile: Pile }>();
      onDone(result.pile);
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form
      className="p3-inline-rename"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <label htmlFor="new-pile-name">
        New pile created — name it
        <Input
          ref={input}
          id="new-pile-name"
          value={name}
          maxLength={120}
          disabled={busy}
          onChange={(event) => setName(event.target.value)}
        />
      </label>
      <Button type="submit" disabled={busy || !name.trim()}>
        {busy ? 'Saving…' : 'Save name'}
      </Button>
      <Button
        type="button"
        variant="outline"
        disabled={busy}
        onClick={onCancel}
      >
        Keep {pile.name}
      </Button>
      <ErrorText error={error} />
    </form>
  );
}

/* ----- Cards ------------------------------------------------------------- */

type Filter =
  | 'all'
  | 'pinned'
  | 'clipboard'
  | 'text'
  | 'image'
  | 'file'
  | 'link'
  | 'documents';
const moreFilters: { value: Filter; label: string }[] = [
  { value: 'text', label: 'Notes' },
  { value: 'image', label: 'Images' },
  { value: 'file', label: 'Files' },
  { value: 'link', label: 'Links' },
  { value: 'documents', label: 'Files & links' },
];
const filterLabel = (filter: Filter) =>
  filter === 'pinned'
    ? 'Pinned'
    : filter === 'clipboard'
      ? 'Clipboard'
      : (moreFilters.find((f) => f.value === filter)?.label ?? 'All');
function itemQuery(filter: Filter, q: string) {
  const params = new URLSearchParams();
  if (q.trim()) params.set('q', q.trim().slice(0, 200));
  if (filter === 'pinned') params.set('pinned', 'true');
  else if (filter === 'clipboard' || filter === 'documents')
    params.set('source', filter);
  else if (filter !== 'all') params.set('type', filter);
  return params.toString();
}
/** Load whole pages until at least `count` items, restarting on a stale cursor. */
async function loadItems(params: string, count: number, signal: AbortSignal) {
  for (let attempt = 0; ; attempt++) {
    try {
      const items: SharedItem[] = [];
      const seen = new Set<string>();
      let cursor: string | null = null;
      do {
        const data: ItemsPage = await api<ItemsPage>(
          `v1/items?limit=40${params ? '&' + params : ''}${cursor ? '&cursor=' + encodeURIComponent(cursor) : ''}`,
          { signal },
        );
        for (const item of data.items)
          if (!seen.has(keyOf(item.ref))) {
            seen.add(keyOf(item.ref));
            items.push(item);
          }
        cursor = data.nextCursor;
      } while (cursor && items.length < count);
      return { items, cursor };
    } catch (e) {
      if (attempt < 2 && e instanceof APIError && e.code === 'cursor_stale')
        continue;
      throw e;
    }
  }
}
function ago(time: number) {
  const minutes = Math.round((Date.now() - time) / 60000);
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 24 * 60) return `${Math.round(minutes / 60)} hr ago`;
  return new Date(time).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  });
}
function kindOf(item: SharedItem) {
  if (item.ref.kind === 'text') return { label: 'Note', Icon: StickyNote };
  if (item.ref.kind === 'image') return { label: 'Image', Icon: ImageIcon };
  if (item.contentKind === 'link') {
    const provider = contentProvider(item.preview.url);
    return { label: provider === 'Link' ? 'Link' : provider, Icon: Link2 };
  }
  switch (item.capabilities.preview) {
    case 'pdf':
      return { label: 'PDF', Icon: FileText };
    case 'image':
      return { label: 'Image file', Icon: ImageIcon };
    case 'audio':
      return { label: 'Audio', Icon: Music };
    case 'video':
      return { label: 'Video', Icon: Film };
    default:
      return { label: 'File', Icon: FileIcon };
  }
}
const fileURL = (item: SharedItem) => '/api/' + sourcePath(item.ref) + '/file';
const normal = (value: string) =>
  value.replace(/\s+/g, ' ').trim().replace(/…$/, '').toLocaleLowerCase();
/** A note's title is usually its first words; don't print them twice. */
function noteTitle(item: SharedItem) {
  const title = normal(item.name),
    body = normal(item.preview.excerpt);
  return !title || body.startsWith(title) ? '' : item.name;
}
function linkTail(url: string) {
  try {
    const parsed = new URL(url);
    const rest = parsed.pathname + parsed.search;
    return rest === '/' ? '' : decodeURI(rest);
  } catch {
    return '';
  }
}
function Thumb({ item }: { item: SharedItem }) {
  const { Icon } = kindOf(item);
  const picture =
    item.ref.kind === 'image' ||
    (item.ref.kind === 'document' && item.capabilities.preview === 'image');
  if (picture)
    return (
      <span className="dk-thumb is-picture">
        <Image
          unoptimized
          width={240}
          height={180}
          loading="lazy"
          draggable={false}
          src={fileURL(item)}
          alt=""
        />
      </span>
    );
  if (item.ref.kind === 'text') return null;
  return (
    <span className="dk-thumb" aria-hidden="true">
      <Icon />
    </span>
  );
}
async function copyItem(item: SharedItem, desk: DeskContext) {
  if (item.ref.kind === 'image') {
    try {
      await writeClipboard(
        'image/png',
        fetch(fileURL(item)).then(async (r) => {
          if (!r.ok) throw new Error('Image unavailable');
          return {
            mime: 'image/png' as const,
            bytes: new Uint8Array(await r.arrayBuffer()),
          };
        }),
      );
      toast.add({ title: 'Image copied', type: 'success' });
    } catch (e) {
      toast.add({ title: errorMessage(e), type: 'error' });
    }
    return;
  }
  if (item.contentKind === 'link') return desk.copyText(item.preview.url);
  // Short text is already here; copying it now keeps the click's permission.
  if (item.preview.contentLength <= item.preview.excerpt.length)
    return desk.copyText(item.preview.excerpt);
  try {
    const full = await api<Clip>(sourcePath(item.ref));
    await desk.copyText(full.content);
  } catch (e) {
    toast.add({ title: errorMessage(e), type: 'error' });
  }
}
async function togglePin(item: SharedItem, desk: DeskContext) {
  try {
    await api(sourcePath(item.ref), {
      method: 'PATCH',
      body: JSON.stringify({
        action: 'pin',
        pinned: !item.pinned,
        revision: item.revision,
      }),
    });
    toast.add({
      title: item.pinned ? 'Unpinned' : 'Pinned',
      description:
        !item.pinned && item.cleanup.eligible
          ? 'Daily cleanup will leave it alone.'
          : undefined,
      type: 'success',
    });
    desk.refresh();
  } catch (e) {
    toast.add({
      title: isConflict(e)
        ? 'It changed on another device. Try again.'
        : errorMessage(e),
      type: 'error',
    });
    desk.refresh();
  }
}
type PileTools = {
  pile: Pile;
  index: number;
  count: number;
  busy: boolean;
  move: (before: ItemReference | null) => void;
  up: ItemReference | null;
  down: ItemReference | null;
  top: ItemReference | null;
  remove: () => void;
};
function ItemMenu({
  item,
  tools,
  onOpen,
}: {
  item: SharedItem;
  tools?: PileTools;
  onOpen: () => void;
}) {
  const desk = useDesk();
  const name = item.name || kindOf(item).label;
  return (
    <Menu>
      <MenuTrigger
        className="dk-icon-button"
        aria-label={`More options for ${name}`}
      >
        <MoreHorizontal aria-hidden="true" />
      </MenuTrigger>
      <MenuContent>
        <MenuItem onClick={onOpen}>
          {item.contentKind === 'link' ? (
            <ExternalLink aria-hidden="true" />
          ) : (
            <FileText aria-hidden="true" />
          )}
          {item.contentKind === 'link'
            ? 'Open link'
            : item.ref.kind === 'text'
              ? 'Open'
              : 'Preview'}
        </MenuItem>
        <MenuItem onClick={() => void togglePin(item, desk)}>
          {item.pinned ? (
            <PinOff aria-hidden="true" />
          ) : (
            <Pin aria-hidden="true" />
          )}
          {item.pinned ? 'Unpin' : 'Pin'}
        </MenuItem>
        <MenuItem onClick={() => desk.membership([item.ref])}>
          <FolderPlus aria-hidden="true" /> Add to pile…
        </MenuItem>
        {item.capabilities.download && item.ref.kind !== 'text' && (
          <MenuLinkItem
            href={fileURL(item) + '?download'}
            download={item.preview.filename || item.name}
          >
            <Download aria-hidden="true" /> Download
          </MenuLinkItem>
        )}
        {item.contentKind === 'link' && (
          <MenuItem onClick={() => desk.details(item)}>
            <Pencil aria-hidden="true" /> Edit link
          </MenuItem>
        )}
        {tools && (
          <>
            <MenuSeparator />
            <MenuGroup>
              <MenuLabel>In {tools.pile.name}</MenuLabel>
              <MenuItem
                disabled={tools.busy || tools.index === 0}
                onClick={() => tools.move(tools.up)}
              >
                <ChevronUp aria-hidden="true" /> Move up
              </MenuItem>
              <MenuItem
                disabled={tools.busy || tools.index === tools.count - 1}
                onClick={() => tools.move(tools.down)}
              >
                <ChevronDown aria-hidden="true" /> Move down
              </MenuItem>
              <MenuItem
                disabled={tools.busy || tools.index === 0}
                onClick={() => tools.move(tools.top)}
              >
                <ArrowUpToLine aria-hidden="true" /> Move to top
              </MenuItem>
              <MenuItem disabled={tools.busy} onClick={tools.remove}>
                <X aria-hidden="true" /> Remove from pile…
              </MenuItem>
            </MenuGroup>
          </>
        )}
        <MenuSeparator />
        <MenuItem destructive onClick={() => desk.remove(item)}>
          <Trash2 aria-hidden="true" /> Delete…
        </MenuItem>
      </MenuContent>
    </Menu>
  );
}
type CardGesture = {
  draggable: boolean;
  dragging: boolean;
  dropping: boolean;
  onDragStart: (event: DragEvent<HTMLElement>) => void;
  onDragEnter: (event: DragEvent<HTMLElement>) => void;
  onDragOver: (event: DragEvent<HTMLElement>) => void;
  onDragLeave: () => void;
  onDrop: (event: DragEvent<HTMLElement>) => void;
  onDragEnd: () => void;
  onTouchStart: (event: ReactTouchEvent<HTMLElement>) => void;
  onTouchEnd: (event: ReactTouchEvent<HTMLElement>) => void;
  onTouchCancel: () => void;
  onContextMenu: (event: MouseEvent<HTMLElement>) => void;
};
function ItemCard({
  item,
  onOpen,
  selecting,
  selected,
  onToggle,
  tools,
  gesture,
}: {
  item: SharedItem;
  onOpen: () => void;
  selecting: boolean;
  selected: boolean;
  onToggle: (range: boolean) => void;
  tools?: PileTools;
  gesture: CardGesture;
}) {
  const desk = useDesk();
  const kind = kindOf(item);
  const fresh = desk.justSaved.has(keyOf(item.ref));
  const link = item.contentKind === 'link';
  const title = item.ref.kind === 'text' ? noteTitle(item) : item.name;
  const label = item.name || kind.label;
  // Inside a pile, its own name on every card is noise.
  const otherPiles = item.piles.filter((p) => p.id !== tools?.pile.id);
  const body = (
    <>
      <Thumb item={item} />
      <span className="dk-card-text">
        <span className="dk-card-meta">
          <kind.Icon aria-hidden="true" />
          <span>{kind.label}</span>
          {item.pinned && (
            <Pin className="dk-pin" aria-label="Pinned" fill="currentColor" />
          )}
          <span aria-hidden="true">·</span>
          <time dateTime={new Date(item.sortTime).toISOString()}>
            {ago(item.sortTime)}
          </time>
        </span>
        {title && <span className="dk-card-title">{title}</span>}
        {item.ref.kind === 'text' && (
          <span className="dk-card-excerpt">
            {item.preview.excerpt || 'Empty note'}
          </span>
        )}
        {link && (
          <span className="dk-card-url">
            <span>{item.preview.host}</span>
            {linkTail(item.preview.url)}
          </span>
        )}
      </span>
    </>
  );
  return (
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- Pointer and drag handlers add optional gestures; every action has a button.
    <article
      data-pile-dragging={gesture.dragging || undefined}
      data-pile-drop-item={keyOf(item.ref)}
      className={`dk-card dk-kind-${item.ref.kind === 'document' ? (link ? 'link' : 'file') : item.ref.kind}${item.pinned ? ' is-pinned' : ''}${fresh ? ' is-fresh' : ''}${selected ? ' is-selected' : ''}${gesture.dropping ? ' is-drop-target' : ''}`}
      draggable={gesture.draggable}
      onDragStart={gesture.onDragStart}
      onDragEnter={gesture.onDragEnter}
      onDragOver={gesture.onDragOver}
      onDragLeave={gesture.onDragLeave}
      onDrop={gesture.onDrop}
      onDragEnd={gesture.onDragEnd}
      onTouchStart={gesture.onTouchStart}
      onTouchEnd={gesture.onTouchEnd}
      onTouchCancel={gesture.onTouchCancel}
      onContextMenu={gesture.onContextMenu}
    >
      {selecting ? (
        <button
          type="button"
          className="dk-card-open"
          aria-pressed={selected}
          aria-label={`Select ${label}`}
          onClick={(e) => onToggle(e.shiftKey)}
        >
          <span className="dk-select-mark" aria-hidden="true">
            {selected && <Check />}
          </span>
          {body}
        </button>
      ) : link ? (
        <a
          className="dk-card-open"
          href={item.preview.url}
          draggable={false}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`${label}, opens ${item.preview.host} in a new tab`}
        >
          {body}
        </a>
      ) : (
        <button
          type="button"
          className="dk-card-open"
          aria-label={`Open ${label}`}
          onClick={onOpen}
        >
          {body}
        </button>
      )}
      <div className="dk-card-foot">
        <span className="dk-card-status">
          <Retention item={item} />
          {otherPiles.slice(0, 2).map((p) => (
            <span key={p.id} className={`dk-pile-chip p3-${p.color}`}>
              {p.name}
            </span>
          ))}
          {otherPiles.length > 2 && (
            <span className="dk-pile-chip p3-paper">
              +{otherPiles.length - 2}
            </span>
          )}
        </span>
        {!selecting && (
          <span className="dk-card-actions">
            {item.capabilities.copy || link ? (
              <button
                type="button"
                className="dk-quick"
                aria-label={`Copy ${link ? 'link' : item.ref.kind === 'image' ? 'image' : 'text'}: ${label}`}
                onClick={() => void copyItem(item, desk)}
              >
                <Copy aria-hidden="true" /> Copy
              </button>
            ) : item.capabilities.download ? (
              <a
                className="dk-quick"
                href={fileURL(item) + '?download'}
                draggable={false}
                download={item.preview.filename || item.name}
                aria-label={`Download ${label}`}
              >
                <Download aria-hidden="true" /> Download
              </a>
            ) : null}
            <ItemMenu
              item={item}
              tools={tools}
              onOpen={() =>
                link
                  ? window.open(
                      item.preview.url,
                      '_blank',
                      'noopener,noreferrer',
                    )
                  : onOpen()
              }
            />
          </span>
        )}
      </div>
    </article>
  );
}
function SkeletonCards() {
  return (
    <div className="dk-grid" aria-hidden="true">
      {[0, 1, 2, 3].map((n) => (
        <div className="dk-card dk-skeleton" key={n}>
          <span />
          <span />
          <span />
        </div>
      ))}
    </div>
  );
}
function Empty({
  title,
  children,
  action,
}: {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="dk-empty">
      <span className="dk-empty-art" aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
      <h2>{title}</h2>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}

/* ----- Gestures: drag onto a pile or another card ------------------------- */

const pileHoldTime = 500;
const pileDragDistance = 12;

type PileTouch = {
  item: SharedItem;
  id: number;
  x: number;
  y: number;
  timer: ReturnType<typeof setTimeout> | null;
  phase: 'waiting' | 'held' | 'dragging';
};

function pileDropElementAt(x: number, y: number) {
  return document.elementFromPoint(x, y)?.closest<HTMLElement>(
    '[data-pile-drop-item],[data-pile-drop-pile]',
  );
}

function usePileGestures({
  surface,
  items,
  piles,
  setPiles,
  selecting,
  startSelecting,
}: {
  surface: RefObject<HTMLElement | null>;
  items: SharedItem[];
  piles: Pile[];
  setPiles: (update: (old: Pile[]) => Pile[]) => void;
  selecting: boolean;
  startSelecting: (item: SharedItem) => void;
}) {
  const desk = useDesk();
  const [dragged, setDragged] = useState<SharedItem | null>(null),
    [dropTarget, setDropTarget] = useState<string | null>(null),
    [dropChoice, setDropChoice] = useState<PileDropChoice | null>(null),
    [renamePile, setRenamePile] = useState<Pile | null>(null),
    [busy, setBusy] = useState(false);
  const touch = useRef<PileTouch | null>(null);
  const clear = useCallback(() => {
    if (touch.current?.timer) clearTimeout(touch.current.timer);
    touch.current = null;
    setDragged(null);
    setDropTarget(null);
  }, []);
  useEffect(() => {
    const element = surface.current;
    if (!element) return;
    function move(event: TouchEvent) {
      const state = touch.current;
      if (!state) return;
      const finger = event.touches[0];
      if (
        event.touches.length !== 1 ||
        finger.identifier !== state.id ||
        !event.cancelable
      ) {
        clear();
        return;
      }
      const moved = Math.hypot(
        finger.clientX - state.x,
        finger.clientY - state.y,
      );
      if (state.phase === 'waiting') {
        if (moved > pileDragDistance) clear();
        return;
      }
      // Keep the browser from starting a scroll once a card has been held.
      event.preventDefault();
      if (moved > pileDragDistance) state.phase = 'dragging';
      if (state.phase !== 'dragging') return;
      const target = pileDropElementAt(finger.clientX, finger.clientY);
      const pileId = target?.dataset.pileDropPile;
      const targetKey = pileId ? `pile:${pileId}` : target?.dataset.pileDropItem;
      setDropTarget(
        targetKey && targetKey !== keyOf(state.item.ref) ? targetKey : null,
      );
    }
    // React delegates touchmove passively, so register on this surface.
    element.addEventListener('touchmove', move, { passive: false });
    return () => {
      element.removeEventListener('touchmove', move);
      if (touch.current?.timer) clearTimeout(touch.current.timer);
      touch.current = null;
    };
  }, [clear, surface]);
  function targetAt(x: number, y: number): PileDropTarget | null {
    const target = pileDropElementAt(x, y);
    if (!target) return null;
    const pileId = target.dataset.pileDropPile;
    if (pileId) return { type: 'pile', pileId };
    const key = target.dataset.pileDropItem;
    const item = items.find((candidate) => keyOf(candidate.ref) === key);
    return item ? { type: 'item', item } : null;
  }
  async function commit(plan: PileDropPlan) {
    setBusy(true);
    try {
      if (plan.action === 'create') {
        const created = await new Intent('v1/piles', 'POST', {
          name: plan.name,
          members: plan.members,
        }).send<{ pile: Pile }>();
        setPiles((old) => [created.pile, ...old]);
        desk.added({ kind: 'create', pile: created.pile, refs: plan.members });
        setRenamePile(created.pile);
        desk.refresh();
      } else {
        const target =
          piles.find((candidate) => candidate.id === plan.pileId) ??
          (await api<{ pile: Pile }>(`v1/piles/${plan.pileId}`)).pile;
        const batch = new MembershipBatch(target, plan.members);
        batch.confirm();
        const addedRefs: ItemReference[] = [];
        while (batch.remaining.length) {
          const outcome = await batch.step();
          if (outcome?.changed) addedRefs.push(outcome.item.ref);
        }
        if (addedRefs.length)
          desk.added({ kind: 'add', pile: target, refs: addedRefs });
        else toast.add({ title: `Already in ${target.name}`, type: 'success' });
        desk.refresh();
      }
    } catch (e) {
      toast.add({ title: errorMessage(e), type: 'error' });
    } finally {
      setBusy(false);
    }
  }
  function drop(item: SharedItem, target: PileDropTarget | null) {
    if (!target || busy || dropChoice) return;
    const key = keyOf(item.ref);
    const source = items.find((candidate) => keyOf(candidate.ref) === key);
    if (!source) return;
    const plan = planPileDrop(
      source,
      target,
      piles.map((candidate) => candidate.name),
    );
    if (plan?.action === 'choose') setDropChoice(plan);
    else if (plan) void commit(plan);
  }
  function choose(plan: PileDropPlan) {
    setDropChoice(null);
    void commit(plan);
  }
  function card(item: SharedItem): CardGesture {
    const key = keyOf(item.ref);
    return {
      draggable: !selecting && !busy,
      dragging: dragged !== null && keyOf(dragged.ref) === key,
      dropping: dropTarget === key,
      onDragStart: (event) => {
        if (selecting || busy || touch.current) return event.preventDefault();
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', key);
        setDragged(item);
      },
      onDragEnter: (event) => {
        if (dragged && keyOf(dragged.ref) !== key) event.preventDefault();
      },
      onDragOver: (event) => {
        if (!dragged || keyOf(dragged.ref) === key) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        setDropTarget(key);
      },
      onDragLeave: () =>
        setDropTarget((current) => (current === key ? null : current)),
      onDrop: (event) => {
        event.preventDefault();
        if (dragged) drop(dragged, { type: 'item', item });
        clear();
      },
      onDragEnd: clear,
      onTouchStart: (event) => {
        if (event.touches.length !== 1) {
          if (touch.current) clear();
          return;
        }
        if (
          selecting ||
          busy ||
          touch.current ||
          (event.target instanceof Element &&
            event.target.closest('.dk-card-foot,input,textarea,select'))
        )
          return;
        const finger = event.touches[0];
        const state: PileTouch = {
          item,
          id: finger.identifier,
          x: finger.clientX,
          y: finger.clientY,
          timer: null,
          phase: 'waiting',
        };
        touch.current = state;
        state.timer = setTimeout(() => {
          state.phase = 'held';
          setDragged(item);
        }, pileHoldTime);
      },
      onTouchEnd: (event) => {
        const state = touch.current;
        if (!state) return;
        const finger = Array.from(event.changedTouches).find(
          (candidate) => candidate.identifier === state.id,
        );
        if (!finger) return;
        if (state.phase !== 'waiting') {
          event.preventDefault();
          if (state.phase === 'dragging')
            drop(state.item, targetAt(finger.clientX, finger.clientY));
          else startSelecting(state.item);
        }
        clear();
      },
      onTouchCancel: () => {
        if (touch.current) clear();
      },
      onContextMenu: (event) => {
        if (touch.current) event.preventDefault();
      },
    };
  }
  const shelf =
    dragged && piles.length > 0 ? (
      <aside className="p3-drop-shelf" aria-label="Drop into a pile">
        <strong>Drop into a pile</strong>
        <div>
          {piles.map((candidate) => (
            <button
              key={candidate.id}
              type="button"
              data-pile-drop-pile={candidate.id}
              className={
                dropTarget === `pile:${candidate.id}` ? 'is-drop-target' : ''
              }
              onDragEnter={(event) => event.preventDefault()}
              onDragOver={(event) => {
                event.preventDefault();
                event.dataTransfer.dropEffect = 'move';
                setDropTarget(`pile:${candidate.id}`);
              }}
              onDrop={(event) => {
                event.preventDefault();
                drop(dragged, { type: 'pile', pileId: candidate.id });
                clear();
              }}
            >
              {candidate.name}
            </button>
          ))}
        </div>
      </aside>
    ) : null;
  const rename = renamePile ? (
    <InlinePileRename
      pile={renamePile}
      onDone={(updated) => {
        setPiles((current) =>
          current.map((row) => (row.id === updated.id ? updated : row)),
        );
        setRenamePile(null);
        desk.refresh();
      }}
      onCancel={() => setRenamePile(null)}
    />
  ) : null;
  const chooser = dropChoice && (
    <Modal
      title="Choose a pile"
      description="Put both cards in an existing pile or create a new pile with them."
      onClose={() => setDropChoice(null)}
    >
      {dropChoice.options.map(({ pile, add }) => (
        <div
          key={pile.id}
          className={`p3-membership-row dk-member p3-${pile.color}`}
        >
          <span className="min-w-0 flex-1 break-words font-semibold">
            {pile.name}
          </span>
          {add ? (
            <Button
              variant="outline"
              aria-label={`Add to ${pile.name}`}
              onClick={() => choose(add)}
            >
              Add
            </Button>
          ) : (
            <span>Both cards are already here</span>
          )}
        </div>
      ))}
      <Button onClick={() => choose(dropChoice.create)}>
        <Plus aria-hidden="true" /> Create new pile
      </Button>
    </Modal>
  );
  return { card, shelf, rename, chooser };
}

/* ----- Selection --------------------------------------------------------- */

function useSelection(visible: SharedItem[]) {
  const [selecting, setSelecting] = useState(false),
    [selected, setSelected] = useState<string[]>([]);
  const anchor = useRef<string | null>(null);
  const toggle = useCallback(
    (item: SharedItem, range = false) => {
      const k = keyOf(item.ref);
      setSelected((old) =>
        selectionRange(
          visible.map((i) => keyOf(i.ref)),
          old,
          anchor.current,
          k,
          range,
        ),
      );
      anchor.current = k;
    },
    [visible],
  );
  const stop = useCallback(() => {
    setSelecting(false);
    setSelected([]);
  }, []);
  useEffect(() => {
    if (!selecting) return;
    const escape = (e: KeyboardEvent) => {
      if (
        e.key === 'Escape' &&
        !(e.target instanceof HTMLInputElement) &&
        !(e.target instanceof HTMLTextAreaElement) &&
        !document.querySelector('[data-slot=dialog-content]')
      )
        stop();
    };
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [selecting, stop]);
  return {
    selecting,
    selected,
    setSelected,
    toggle,
    stop,
    start: (item?: SharedItem) => {
      setSelecting(true);
      if (item) toggle(item);
    },
  };
}
function SelectionBar({
  chosen,
  onDone,
  onSelectAll,
}: {
  chosen: SharedItem[];
  onDone: () => void;
  onSelectAll: () => void;
}) {
  const desk = useDesk();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const remaining = useRef<SharedItem[] | null>(null),
    [partial, setPartial] = useState(false);
  async function pinAll() {
    if (busy) return;
    setBusy(true);
    setError('');
    remaining.current ??= chosen.filter((i) => !i.pinned);
    try {
      while (remaining.current.length) {
        const item = remaining.current[0];
        const current = await api<SharedItem>(itemPath(item.ref));
        if (!current.pinned)
          await api(sourcePath(item.ref), {
            method: 'PATCH',
            body: JSON.stringify({
              action: 'pin',
              pinned: true,
              revision: current.revision,
            }),
          });
        remaining.current.shift();
      }
      remaining.current = null;
      setPartial(false);
      toast.add({ title: 'Pinned', type: 'success' });
      desk.refresh();
      onDone();
    } catch (e) {
      setPartial(true);
      setError(`${errorMessage(e)} Try again to pin the rest.`);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="dk-selection" aria-label="Selection">
      <output aria-live="polite">
        {chosen.length ? `${chosen.length} selected` : 'Tap items to select'}
      </output>
      <div>
        <Button
          disabled={busy || !chosen.length}
          onClick={() => desk.membership(chosen.map((i) => i.ref))}
        >
          <FolderPlus aria-hidden="true" /> Add to pile
        </Button>
        <Button
          variant="outline"
          disabled={busy || !chosen.length}
          onClick={() => void pinAll()}
        >
          <Pin aria-hidden="true" /> {partial ? 'Pin the rest' : 'Pin'}
        </Button>
        <Button variant="ghost" disabled={busy} onClick={onSelectAll}>
          Select all
        </Button>
        <Button variant="ghost" disabled={busy} onClick={onDone}>
          Done
        </Button>
      </div>
      <ErrorText error={error} />
    </section>
  );
}

/* ----- Desk -------------------------------------------------------------- */

export function DeskSurface({
  view,
  account,
  initialSource = '',
  onOpenText,
  onOpenPile,
}: {
  view: 'desk' | 'piles';
  account: string;
  initialSource?: DeskSource;
  onOpenText: (clip: Clip) => void;
  onOpenPile: (pile: Pile) => void;
}) {
  return view === 'desk' ? (
    <DeskView
      initialSource={initialSource}
      onOpenText={onOpenText}
      onOpenPile={onOpenPile}
    />
  ) : (
    <PilesView account={account} onOpenText={onOpenText} />
  );
}

function useOpen(onOpenText: (clip: Clip) => void) {
  const desk = useDesk();
  return useCallback(
    async (item: SharedItem) => {
      try {
        if (item.ref.kind === 'text')
          onOpenText(await api<Clip>(sourcePath(item.ref)));
        else desk.details(item);
      } catch (e) {
        toast.add({ title: errorMessage(e), type: 'error' });
      }
    },
    [desk, onOpenText],
  );
}

function DeskView({
  initialSource,
  onOpenText,
  onOpenPile,
}: {
  initialSource: DeskSource;
  onOpenText: (clip: Clip) => void;
  onOpenPile: (pile: Pile) => void;
}) {
  const desk = useDesk();
  const open = useOpen(onOpenText);
  const [query, setQuery] = useState(''),
    [filter, setFilter] = useState<Filter>(
      initialSource === 'clipboard'
        ? 'clipboard'
        : initialSource === 'documents'
          ? 'documents'
          : 'all',
    ),
    [items, setItems] = useState<SharedItem[]>([]),
    [cursor, setCursor] = useState<string | null>(null),
    [piles, setPiles] = useState<Pile[]>([]),
    [loading, setLoading] = useState(true),
    [more, setMore] = useState(false),
    [error, setError] = useState(''),
    [storage, setStorage] = useState<{ used: number; limit: number } | null>(
      null,
    );
  const params = itemQuery(filter, query);
  // Something new was caught: show everything so it is in view.
  const [seenCaptures, setSeenCaptures] = useState(desk.captures);
  if (seenCaptures !== desk.captures) {
    setSeenCaptures(desk.captures);
    setQuery('');
    setFilter('all');
  }
  useEffect(() => {
    // Keep the active filter visible when the chip row scrolls sideways.
    document
      .querySelector('.dk-chips [aria-pressed="true"]')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [filter]);
  const shown = useRef(0),
    known = useRef<Set<string> | null>(null),
    generation = useRef(0),
    lastParams = useRef('');
  const selection = useSelection(items);
  const pileGestureSurface = useRef<HTMLElement>(null);
  const gestures = usePileGestures({
    surface: pileGestureSurface,
    items,
    piles,
    setPiles,
    selecting: selection.selecting,
    startSelecting: selection.start,
  });
  const apply = useCallback(
    (
      result: { items: SharedItem[]; cursor: string | null },
      background: boolean,
    ) => {
      const seen = known.current;
      if (background && seen)
        for (const item of result.items)
          if (!seen.has(keyOf(item.ref))) desk.saved(item.ref);
      known.current = new Set([
        ...(background ? (seen ?? []) : []),
        ...result.items.map((i) => keyOf(i.ref)),
      ]);
      shown.current = result.items.length;
      setItems(result.items);
      setCursor(result.cursor);
    },
    [desk],
  );
  useEffect(() => {
    const c = new AbortController(),
      g = ++generation.current;
    const changed = lastParams.current !== params;
    lastParams.current = params;
    const timer = setTimeout(
      () => {
        setLoading(true);
        setError('');
        void loadItems(
          params,
          changed ? 40 : Math.max(40, shown.current),
          c.signal,
        )
          .then((result) => {
            if (g === generation.current) apply(result, false);
          })
          .catch((e) => {
            if (!c.signal.aborted && g === generation.current)
              setError(errorMessage(e));
          })
          .finally(() => {
            if (!c.signal.aborted && g === generation.current)
              setLoading(false);
          });
      },
      changed && query ? 250 : 0,
    );
    return () => {
      clearTimeout(timer);
      c.abort();
    };
  }, [params, query, desk.epoch, apply]);
  useEffect(() => {
    const c = new AbortController();
    api<PilePage>('v1/piles?limit=100', { signal: c.signal })
      .then((p) => setPiles(p.piles))
      .catch(() => {});
    return () => c.abort();
  }, [desk.epoch]);
  useEffect(() => {
    const c = new AbortController();
    api<{ usedBytes: number; accountLimit: number }>('v1/documents?limit=1', {
      signal: c.signal,
    })
      .then((d) => setStorage({ used: d.usedBytes, limit: d.accountLimit }))
      .catch(() => {});
    return () => c.abort();
  }, []);
  // Changes from other devices appear without a manual refresh.
  useEffect(() => {
    if (selection.selecting || loading) return;
    const stop = watchVisibleList(
      async (signal) => {
        const result = await loadItems(
          params,
          Math.max(40, shown.current),
          signal,
        );
        if (!signal.aborted) apply(result, true);
      },
      {},
      workspaceRevision,
    );
    return stop;
  }, [params, selection.selecting, loading, apply]);
  async function loadMore() {
    if (more || !cursor) return;
    const g = generation.current;
    setMore(true);
    try {
      const data = await api<ItemsPage>(
        `v1/items?limit=40${params ? '&' + params : ''}&cursor=${encodeURIComponent(cursor)}`,
      );
      if (g !== generation.current) return;
      setItems((old) => {
        const next = [
          ...old,
          ...data.items.filter(
            (i) => !old.some((o) => keyOf(o.ref) === keyOf(i.ref)),
          ),
        ];
        shown.current = next.length;
        known.current = new Set(next.map((i) => keyOf(i.ref)));
        return next;
      });
      setCursor(data.nextCursor);
    } catch (e) {
      if (e instanceof APIError && e.code === 'cursor_stale') {
        selection.stop();
        desk.refresh();
      } else toast.add({ title: errorMessage(e), type: 'error' });
    } finally {
      setMore(false);
    }
  }
  const q = query.trim().toLocaleLowerCase();
  const matchingPiles = q
    ? piles.filter((p) => p.name.toLocaleLowerCase().includes(q))
    : [];
  const chosen = selection.selected.flatMap((k) => {
    const i = items.find((i) => keyOf(i.ref) === k);
    return i ? [i] : [];
  });
  const inMore = moreFilters.some((f) => f.value === filter);
  const nearlyFull = storage && storage.used >= storage.limit * 0.9;
  return (
    <section
      ref={pileGestureSurface}
      className="dk-surface"
      aria-labelledby="desk-title"
    >
      <ScreenTitle
        id="desk-title"
        title="Desk"
        subtitle="Everything you’ve caught, newest first."
        accent="page"
      />
      <div className="dk-find">
        <label className="dk-search" htmlFor="desk-search">
          <Search aria-hidden="true" />
          <span className="sr-only">Search Desk and piles</span>
          <input
            id="desk-search"
            type="search"
            enterKeyHint="search"
            autoComplete="off"
            placeholder="Search notes, files, links and piles"
            maxLength={200}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {query && (
            <button
              type="button"
              className="dk-search-clear"
              aria-label="Clear search"
              onClick={() => {
                setQuery('');
                document.getElementById('desk-search')?.focus();
              }}
            >
              <X aria-hidden="true" />
            </button>
          )}
        </label>
        <div className="dk-filters">
          <fieldset className="dk-chips">
            <legend className="sr-only">Show</legend>
            {(['all', 'pinned', 'clipboard'] as Filter[]).map((value) => (
              <button
                key={value}
                type="button"
                className="dk-chip"
                aria-pressed={filter === value}
                onClick={() => setFilter(value)}
              >
                {value === 'pinned' && <Pin aria-hidden="true" />}
                {value === 'clipboard' && <ClipboardPaste aria-hidden="true" />}
                {filterLabel(value)}
              </button>
            ))}
            <Menu>
              <MenuTrigger
                className="dk-chip"
                aria-pressed={inMore}
                aria-label={
                  inMore ? `Type: ${filterLabel(filter)}` : 'More filters'
                }
              >
                <SlidersHorizontal aria-hidden="true" />
                {inMore ? filterLabel(filter) : 'Type'}
                <ChevronDown aria-hidden="true" />
              </MenuTrigger>
              <MenuContent align="start">
                <MenuRadioGroup
                  value={filter}
                  onValueChange={(value) => setFilter(value as Filter)}
                >
                  <MenuRadioItem value="all">Everything</MenuRadioItem>
                  {moreFilters.map((f) => (
                    <MenuRadioItem key={f.value} value={f.value}>
                      {f.label}
                    </MenuRadioItem>
                  ))}
                </MenuRadioGroup>
              </MenuContent>
            </Menu>
          </fieldset>
          <Menu>
            <MenuTrigger className="dk-icon-button" aria-label="Desk options">
              <MoreHorizontal aria-hidden="true" />
            </MenuTrigger>
            <MenuContent>
              <MenuItem onClick={() => selection.start()}>
                <ListChecks aria-hidden="true" /> Select items
              </MenuItem>
              <MenuItem onClick={desk.refresh}>
                <RefreshCw aria-hidden="true" /> Refresh
              </MenuItem>
            </MenuContent>
          </Menu>
        </div>
      </div>
      {nearlyFull && (
        <output className="dk-notice">
          File storage is nearly full ({(storage.used / 1e9).toFixed(1)} of{' '}
          {(storage.limit / 1e9).toFixed(0)} GB). Delete files you no longer
          need to make room. Details are in Settings.
        </output>
      )}
      {matchingPiles.length > 0 && (
        <div className="dk-pile-results">
          <h2>Piles</h2>
          <ul>
            {matchingPiles.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  className={`dk-pile-result p3-${p.color}`}
                  onClick={() => onOpenPile(p)}
                >
                  <Layers aria-hidden="true" />
                  <span>{p.name}</span>
                  <small>
                    {p.memberCount ?? 0} item{p.memberCount === 1 ? '' : 's'}
                  </small>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {selection.selecting && (
        <SelectionBar
          chosen={chosen}
          onDone={selection.stop}
          onSelectAll={() =>
            selection.setSelected(items.map((i) => keyOf(i.ref)))
          }
        />
      )}
      {gestures.rename}
      {q && !loading && items.length > 0 && (
        <output className="dk-count">
          {items.length}
          {cursor ? '+' : ''} result{items.length === 1 ? '' : 's'} for “
          {query.trim()}”
        </output>
      )}
      {error ? (
        <Empty
          title="Desk didn’t load"
          action={<Button onClick={desk.refresh}>Try again</Button>}
        >
          {error}
        </Empty>
      ) : loading && !items.length ? (
        <SkeletonCards />
      ) : !items.length ? (
        q ? (
          <Empty
            title={`Nothing matches “${query.trim()}”`}
            action={
              <Button variant="outline" onClick={() => setQuery('')}>
                Clear search
              </Button>
            }
          >
            {filter !== 'all'
              ? `Only ${filterLabel(filter)} is showing. Try Everything.`
              : 'Search looks through notes, file names, links and pile names.'}
          </Empty>
        ) : filter !== 'all' ? (
          <Empty
            title={`No ${filterLabel(filter).toLocaleLowerCase()} items yet`}
            action={
              <Button variant="outline" onClick={() => setFilter('all')}>
                Show everything
              </Button>
            }
          />
        ) : (
          <Empty
            title="Your desk is clear"
            action={
              <Button onClick={() => desk.catchInto()}>
                <Plus aria-hidden="true" /> Add something
              </Button>
            }
          >
            Paste, write, add a file or scan paper. You can also paste anywhere
            on this page.
          </Empty>
        )
      ) : (
        <ul className="dk-grid" aria-busy={loading}>
          {items.map((item) => (
            <li key={keyOf(item.ref)}>
              <ItemCard
                item={item}
                onOpen={() => void open(item)}
                selecting={selection.selecting}
                selected={selection.selected.includes(keyOf(item.ref))}
                onToggle={(range) => selection.toggle(item, range)}
                gesture={gestures.card(item)}
              />
            </li>
          ))}
        </ul>
      )}
      {cursor && !error && (
        <Button
          variant="outline"
          className="dk-more"
          disabled={more}
          onClick={() => void loadMore()}
        >
          {more ? 'Loading…' : 'Show more'}
        </Button>
      )}
      {gestures.shelf}
      {gestures.chooser}
    </section>
  );
}

/* ----- Piles ------------------------------------------------------------- */

function PileCover({ pile, onOpen }: { pile: Pile; onOpen: () => void }) {
  const element = useRef<HTMLElement>(null),
    [previews, setPreviews] = useState<SharedItem[]>([]);
  useEffect(() => {
    const c = new AbortController();
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      observer.disconnect();
      void api<PileItems>(`v1/piles/${pile.id}/items?limit=3`, {
        signal: c.signal,
      })
        .then((data) => {
          if (data.pile.revision === pile.revision) setPreviews(data.items);
        })
        .catch(() => {});
    });
    if (element.current) observer.observe(element.current);
    return () => {
      observer.disconnect();
      c.abort();
    };
  }, [pile.id, pile.revision]);
  const count = pile.memberCount ?? 0;
  return (
    <article
      ref={element}
      className={`dk-pile p3-${pile.color}${count ? '' : ' is-empty'}`}
    >
      <button
        type="button"
        className="dk-pile-open"
        onClick={onOpen}
        aria-label={`${pile.name}, ${count} item${count === 1 ? '' : 's'}`}
      >
        <span className="dk-pile-name">{pile.name}</span>
        <span className="dk-pile-count">
          {count ? `${count} item${count === 1 ? '' : 's'}` : 'Empty'}
        </span>
        <span className="dk-pile-previews" aria-hidden="true">
          {previews.map((i) => {
            const { Icon } = kindOf(i);
            return (
              <span key={keyOf(i.ref)}>
                <Icon />
                {i.name || i.preview.host || kindOf(i).label}
              </span>
            );
          })}
        </span>
      </button>
    </article>
  );
}

function PilesView({
  account,
  onOpenText,
}: {
  account: string;
  onOpenText: (clip: Clip) => void;
}) {
  const desk = useDesk();
  const stub = (id: string): Pile => ({
    id,
    name: 'Opening pile…',
    color: 'paper',
    revision: 0,
    updatedAt: 0,
  });
  const [pile, setPile] = useState<Pile | null>(() =>
    window.history.state?.account === account &&
    typeof window.history.state?.pileId === 'string'
      ? stub(window.history.state.pileId)
      : null,
  );
  const [piles, setPiles] = useState<Pile[]>([]),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(''),
    [query, setQuery] = useState(''),
    [creating, setCreating] = useState(false);
  const navigatePile = useCallback(
    (next: Pile | null, history = true) => {
      setPile(next);
      setQuery('');
      if (history)
        window.history.pushState(
          { account, page: 'piles', pileId: next?.id ?? null },
          '',
        );
      requestAnimationFrame(() =>
        document.getElementById('desk-main')?.focus(),
      );
      window.scrollTo({ top: 0, behavior: 'instant' });
    },
    [account],
  );
  const back = useCallback(() => navigatePile(null), [navigatePile]);
  useEffect(() => {
    const restore = (e: PopStateEvent) => {
      if (e.state?.account === account && e.state.page === 'piles')
        navigatePile(
          typeof e.state.pileId === 'string' ? stub(e.state.pileId) : null,
          false,
        );
    };
    window.addEventListener('popstate', restore);
    return () => window.removeEventListener('popstate', restore);
  }, [account, navigatePile]);
  useEffect(() => {
    const c = new AbortController();
    api<PilePage>('v1/piles?limit=100', { signal: c.signal })
      .then((data) => {
        setPiles(data.piles);
        setError('');
      })
      .catch((e) => {
        if (!c.signal.aborted) setError(errorMessage(e));
      })
      .finally(() => {
        if (!c.signal.aborted) setLoading(false);
      });
    return () => c.abort();
  }, [desk.epoch]);
  if (pile)
    return (
      <PileDetail
        key={pile.id}
        pile={pile}
        piles={piles}
        setPiles={setPiles}
        onPile={setPile}
        onBack={back}
        onOpenText={onOpenText}
      />
    );
  const q = query.trim().toLocaleLowerCase();
  const visible = q
    ? piles.filter((p) => p.name.toLocaleLowerCase().includes(q))
    : piles;
  return (
    <section className="dk-surface" aria-labelledby="piles-title">
      <ScreenTitle
        id="piles-title"
        title="Piles"
        subtitle="Group related things. One item can sit in several piles."
        accent="page"
        aside={
          <Button onClick={() => setCreating(true)}>
            <Plus aria-hidden="true" /> New pile
          </Button>
        }
      />
      {piles.length > 6 && (
        <label className="dk-search" htmlFor="pile-search">
          <Search aria-hidden="true" />
          <span className="sr-only">Find a pile</span>
          <input
            id="pile-search"
            type="search"
            placeholder="Find a pile"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
      )}
      {error ? (
        <Empty
          title="Piles didn’t load"
          action={<Button onClick={desk.refresh}>Try again</Button>}
        >
          {error}
        </Empty>
      ) : loading ? (
        <SkeletonCards />
      ) : !piles.length ? (
        <Empty
          title="No piles yet"
          action={
            <Button onClick={() => setCreating(true)}>
              <Plus aria-hidden="true" /> Start a pile
            </Button>
          }
        >
          Piles keep related things together, like receipts for a trip. On Desk
          you can also drag one item onto another.
        </Empty>
      ) : !visible.length ? (
        <Empty
          title={`No pile called “${query.trim()}”`}
          action={
            <Button variant="outline" onClick={() => setQuery('')}>
              Clear
            </Button>
          }
        />
      ) : (
        <ul className="dk-piles">
          {visible.map((p) => (
            <li key={p.id}>
              <PileCover pile={p} onOpen={() => navigatePile(p)} />
            </li>
          ))}
        </ul>
      )}
      {creating && (
        <PileForm
          onClose={() => setCreating(false)}
          onDone={(created) => {
            desk.refresh();
            if (created) {
              toast.add({ title: `${created.name} is ready`, type: 'success' });
              navigatePile(created);
            }
          }}
        />
      )}
    </section>
  );
}

function PileDetail({
  pile,
  piles,
  setPiles,
  onPile,
  onBack,
  onOpenText,
}: {
  pile: Pile;
  piles: Pile[];
  setPiles: (update: (old: Pile[]) => Pile[]) => void;
  onPile: (pile: Pile | null) => void;
  onBack: () => void;
  onOpenText: (clip: Clip) => void;
}) {
  const desk = useDesk();
  const open = useOpen(onOpenText);
  const [items, setItems] = useState<SharedItem[]>([]),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(''),
    [query, setQuery] = useState(''),
    [busy, setBusy] = useState(false),
    [form, setForm] = useState(false),
    [deleting, setDeleting] = useState(false),
    [adding, setAdding] = useState(false),
    [removal, setRemoval] = useState<{
      item: SharedItem;
      impact: MemberImpact;
    } | null>(null);
  const movement = useRef<Intent | null>(null);
  useEffect(() => {
    const c = new AbortController();
    api<PileItems>(`v1/piles/${pile.id}/items`, { signal: c.signal })
      .then((data) => {
        setError('');
        setItems(data.items);
        onPile(data.pile);
      })
      .catch((e) => {
        if (c.signal.aborted) return;
        if (e instanceof APIError && e.status === 404) {
          toast.add({ title: 'That pile no longer exists.', type: 'error' });
          onBack();
        } else setError(errorMessage(e));
      })
      .finally(() => {
        if (!c.signal.aborted) setLoading(false);
      });
    return () => c.abort();
  }, [pile.id, desk.epoch, onPile, onBack]);
  const q = query.trim().toLocaleLowerCase();
  const visible = q
    ? items.filter((i) =>
        `${i.name} ${i.preview.excerpt} ${i.preview.filename} ${i.preview.host ?? ''}`
          .toLocaleLowerCase()
          .includes(q),
      )
    : items;
  const selection = useSelection(visible);
  const pileGestureSurface = useRef<HTMLElement>(null);
  const gestures = usePileGestures({
    surface: pileGestureSurface,
    items,
    piles,
    setPiles,
    selecting: selection.selecting,
    startSelecting: selection.start,
  });
  async function move(item: SharedItem, before: ItemReference | null) {
    if (busy) return;
    setBusy(true);
    try {
      movement.current = new Intent(`v1/piles/${pile.id}/members`, 'POST', {
        ref: item.ref,
        action: 'move',
        revision: pile.revision,
        before,
      });
      await movement.current.send();
      movement.current = null;
      desk.refresh();
    } catch (e) {
      toast.add({
        title: isConflict(e)
          ? 'This pile changed. The order has been refreshed; try again.'
          : errorMessage(e),
        type: 'error',
      });
      desk.refresh();
    } finally {
      setBusy(false);
    }
  }
  async function previewRemove(item: SharedItem) {
    setBusy(true);
    try {
      const impact = await api<MemberImpact>(
        `v1/piles/${pile.id}/members/${item.ref.kind}/${item.ref.id}/impact`,
      );
      setRemoval({ item, impact });
    } catch (e) {
      toast.add({ title: errorMessage(e), type: 'error' });
    } finally {
      setBusy(false);
    }
  }
  const chosen = selection.selected.flatMap((k) => {
    const i = items.find((i) => keyOf(i.ref) === k);
    return i ? [i] : [];
  });
  const count = pile.memberCount ?? items.length;
  return (
    <section
      ref={pileGestureSurface}
      className="dk-surface"
      aria-labelledby="pile-title"
    >
      <header className={`dk-pile-head`}>
        <button type="button" className="dk-back" onClick={onBack}>
          <ArrowLeft aria-hidden="true" /> Piles
        </button>
        <div className="dk-pile-heading">
          <span
            className={`dk-pile-swatch p3-${pile.color}`}
            aria-hidden="true"
          />
          <div>
            <h1 id="pile-title">{pile.name}</h1>
            <p>
              {loading && !pile.revision
                ? 'Opening…'
                : `${count} item${count === 1 ? '' : 's'}`}
            </p>
          </div>
        </div>
        <div className="dk-pile-actions">
          <Button disabled={!pile.revision} onClick={() => setAdding(true)}>
            <Plus aria-hidden="true" /> Add items
          </Button>
          <Menu>
            <MenuTrigger
              className="dk-icon-button"
              aria-label={`Options for ${pile.name}`}
              disabled={!pile.revision}
            >
              <MoreHorizontal aria-hidden="true" />
            </MenuTrigger>
            <MenuContent>
              <MenuItem onClick={() => setForm(true)}>
                <Pencil aria-hidden="true" /> Rename or recolor
              </MenuItem>
              <MenuItem
                disabled={!items.length}
                onClick={() => selection.start()}
              >
                <ListChecks aria-hidden="true" /> Select items
              </MenuItem>
              <MenuItem onClick={desk.refresh}>
                <RefreshCw aria-hidden="true" /> Refresh
              </MenuItem>
              <MenuSeparator />
              <MenuItem destructive onClick={() => setDeleting(true)}>
                <Trash2 aria-hidden="true" /> Delete pile…
              </MenuItem>
            </MenuContent>
          </Menu>
        </div>
      </header>
      {items.length > 6 && (
        <label className="dk-search" htmlFor="pile-item-search">
          <Search aria-hidden="true" />
          <span className="sr-only">Search this pile</span>
          <input
            id="pile-item-search"
            type="search"
            placeholder={`Search ${pile.name}`}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
      )}
      {selection.selecting && (
        <SelectionBar
          chosen={chosen}
          onDone={selection.stop}
          onSelectAll={() =>
            selection.setSelected(visible.map((i) => keyOf(i.ref)))
          }
        />
      )}
      {gestures.rename}
      {error ? (
        <Empty
          title="This pile didn’t load"
          action={<Button onClick={desk.refresh}>Try again</Button>}
        >
          {error}
        </Empty>
      ) : loading && !items.length ? (
        <SkeletonCards />
      ) : !items.length ? (
        <Empty
          title="This pile is empty"
          action={
            <Button onClick={() => setAdding(true)}>
              <Plus aria-hidden="true" /> Add items
            </Button>
          }
        >
          Add things already on Desk, or something new.
        </Empty>
      ) : !visible.length ? (
        <Empty
          title={`Nothing in ${pile.name} matches “${query.trim()}”`}
          action={
            <Button variant="outline" onClick={() => setQuery('')}>
              Clear search
            </Button>
          }
        />
      ) : (
        <ul className="dk-grid">
          {visible.map((item) => {
            const index = items.indexOf(item);
            return (
              <li key={keyOf(item.ref)}>
                <ItemCard
                  item={item}
                  onOpen={() => void open(item)}
                  selecting={selection.selecting}
                  selected={selection.selected.includes(keyOf(item.ref))}
                  onToggle={(range) => selection.toggle(item, range)}
                  gesture={gestures.card(item)}
                  tools={{
                    pile,
                    index,
                    count: items.length,
                    busy,
                    move: (before) => void move(item, before),
                    up: items[index - 1]?.ref ?? null,
                    down: items[index + 2]?.ref ?? null,
                    top: items[0]?.ref ?? null,
                    remove: () => void previewRemove(item),
                  }}
                />
              </li>
            );
          })}
        </ul>
      )}
      {gestures.shelf}
      {gestures.chooser}
      {adding && (
        <AddItemsDialog pile={pile} onClose={() => setAdding(false)} />
      )}
      {form && (
        <PileForm
          pile={pile}
          onClose={() => setForm(false)}
          onDone={desk.refresh}
        />
      )}
      {deleting && (
        <DeletePileDialog
          pile={pile}
          onClose={() => setDeleting(false)}
          onDone={() => {
            toast.add({ title: `Deleted ${pile.name}`, type: 'success' });
            desk.refresh();
            onBack();
          }}
        />
      )}
      {removal && (
        <RemoveDialog
          pile={pile}
          item={removal.item}
          impact={removal.impact}
          onClose={() => setRemoval(null)}
          onDone={(out) => {
            desk.removed({
              kind: 'remove',
              itemName: removal.item.name,
              pileName: pile.name,
              pileId: pile.id,
              ref: removal.item.ref,
              operationId: out.operationId,
              revision: out.pileRevision,
            });
            desk.refresh();
          }}
        />
      )}
    </section>
  );
}

/** Add things already on Desk to a pile, or start a new capture into it. */
function AddItemsDialog({
  pile,
  onClose,
}: {
  pile: Pile;
  onClose: () => void;
}) {
  const desk = useDesk();
  const [query, setQuery] = useState(''),
    [items, setItems] = useState<SharedItem[]>([]),
    [cursor, setCursor] = useState<string | null>(null),
    [loading, setLoading] = useState(true),
    [chosen, setChosen] = useState<ItemReference[]>([]),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [progress, setProgress] = useState(''),
    [started, setStarted] = useState(false);
  const batch = useRef<MembershipBatch | null>(null);
  const params = itemQuery('all', query);
  useEffect(() => {
    const c = new AbortController();
    const timer = setTimeout(
      () => {
        setLoading(true);
        void loadItems(params, 40, c.signal)
          .then((r) => {
            setItems(r.items);
            setCursor(r.cursor);
            setError('');
          })
          .catch((e) => {
            if (!c.signal.aborted) setError(errorMessage(e));
          })
          .finally(() => {
            if (!c.signal.aborted) setLoading(false);
          });
      },
      query ? 250 : 0,
    );
    return () => {
      clearTimeout(timer);
      c.abort();
    };
  }, [params, query]);
  async function more() {
    if (!cursor || loading) return;
    setLoading(true);
    try {
      const data = await api<ItemsPage>(
        `v1/items?limit=40${params ? '&' + params : ''}&cursor=${encodeURIComponent(cursor)}`,
      );
      setItems((old) => [
        ...old,
        ...data.items.filter(
          (i) => !old.some((o) => keyOf(o.ref) === keyOf(i.ref)),
        ),
      ]);
      setCursor(data.nextCursor);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }
  async function add() {
    if (busy || !chosen.length) return;
    setBusy(true);
    setError('');
    batch.current ??= new MembershipBatch(pile, chosen);
    setStarted(true);
    const current = batch.current;
    current.confirm();
    const addedRefs: ItemReference[] = [];
    try {
      while (current.remaining.length) {
        const outcome = await current.step();
        if (outcome?.changed) addedRefs.push(outcome.item.ref);
        setProgress(`Added ${current.done} of ${chosen.length}…`);
      }
      batch.current = null;
      if (addedRefs.length) desk.added({ kind: 'add', pile, refs: addedRefs });
      desk.refresh();
      onClose();
    } catch (e) {
      setError(
        `${current.done} of ${chosen.length} added. ${errorMessage(e)}${isConflict(e) ? ' Choose Add again to continue.' : ''}`,
      );
    } finally {
      setBusy(false);
      setProgress('');
    }
  }
  return (
    <Modal
      title={`Add to ${pile.name}`}
      description="Pick things already on Desk, or add something new."
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <Button
        variant="outline"
        className="dk-add-new"
        disabled={busy}
        onClick={() => {
          onClose();
          desk.catchInto(pile);
        }}
      >
        <Plus aria-hidden="true" /> Something new: paste, file or scan
      </Button>
      <label className="dk-search" htmlFor="add-items-search">
        <Search aria-hidden="true" />
        <span className="sr-only">Search Desk</span>
        <input
          id="add-items-search"
          type="search"
          placeholder="Search Desk"
          value={query}
          disabled={busy}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
      <ul className="dk-pick" aria-busy={loading}>
        {items.map((item) => {
          const here = item.piles.some((p) => p.id === pile.id);
          const key = keyOf(item.ref);
          const picked = chosen.some((r) => keyOf(r) === key);
          const { label, Icon } = kindOf(item);
          return (
            <li key={key}>
              <label className={here ? 'is-here' : ''}>
                <input
                  type="checkbox"
                  checked={here || picked}
                  disabled={here || busy || started}
                  onChange={() =>
                    setChosen((old) =>
                      picked
                        ? old.filter((r) => keyOf(r) !== key)
                        : [...old, item.ref],
                    )
                  }
                />
                <Icon aria-hidden="true" />
                <span>
                  <strong>{item.name || item.preview.excerpt || label}</strong>
                  <small>{here ? 'Already in this pile' : label}</small>
                </span>
              </label>
            </li>
          );
        })}
      </ul>
      {!loading && !items.length && !error && (
        <p className="subtle">
          {query ? 'Nothing matches.' : 'Desk is empty. Add something new.'}
        </p>
      )}
      {loading && <p className="subtle">Loading…</p>}
      {cursor && !loading && (
        <Button variant="ghost" onClick={() => void more()}>
          Show more
        </Button>
      )}
      <ErrorText error={error} />
      {progress && <output>{progress}</output>}
      <div className="dk-modal-foot">
        <Button disabled={busy || !chosen.length} onClick={() => void add()}>
          {busy
            ? 'Adding…'
            : chosen.length
              ? `Add ${chosen.length} item${chosen.length === 1 ? '' : 's'}`
              : 'Add items'}
        </Button>
      </div>
    </Modal>
  );
}

function ItemPreview({
  item,
  onClose,
}: {
  item: SharedItem;
  onClose: () => void;
}) {
  const desk = useDesk(),
    [name, setName] = useState(item.name),
    [url, setURL] = useState(item.preview.url),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [confirm, setConfirm] = useState(false);
  const file = '/api/' + sourcePath(item.ref) + '/file';
  async function edit() {
    setBusy(true);
    try {
      const normalized = contentLink(url);
      await api(sourcePath(item.ref), {
        method: 'PATCH',
        body: JSON.stringify({
          name,
          url: normalized,
          revision: item.revision,
        }),
      });
      desk.refresh();
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title={item.name}
      description={`${kindOf(item).label}${item.preview.host ? ` · ${item.preview.host}` : ''} · saved ${new Date(item.createdAt).toLocaleDateString()}`}
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      {item.contentKind === 'link' ? (
        <>
          <label htmlFor="bookmark-title">
            Title
            <Input
              id="bookmark-title"
              value={name}
              maxLength={120}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label htmlFor="bookmark-url">
            Link
            <Input
              id="bookmark-url"
              value={url}
              maxLength={2048}
              onChange={(e) => setURL(e.target.value)}
            />
          </label>
          <Button disabled={busy || !name.trim()} onClick={() => void edit()}>
            Save link changes
          </Button>
          <a
            className="button-secondary"
            href={item.preview.url}
            target="_blank"
            rel="noopener noreferrer"
          >
            <ExternalLink aria-hidden="true" /> Open {item.preview.host}
          </a>
          <p>
            {contentProvider(item.preview.url)}. The site isn’t visited until
            you open it.
          </p>
        </>
      ) : (
        <>
          {item.capabilities.preview === 'pdf' && (
            <PdfPreview url={file} name={item.name} />
          )}
          {item.capabilities.preview === 'image' && (
            <>
              <Image
                unoptimized
                width={600}
                height={400}
                src={file}
                alt={item.name}
                className="max-h-96 object-contain"
              />
              <DocumentPrintButton
                source={{ kind: 'image', url: file }}
                name={item.name}
              />
            </>
          )}
          {item.capabilities.preview === 'audio' && (
            // oxlint-disable-next-line jsx-a11y/media-has-caption -- Uploaded media has no supplied caption track.
            <audio controls src={file} />
          )}
          {item.capabilities.preview === 'video' && (
            // oxlint-disable-next-line jsx-a11y/media-has-caption -- Uploaded media has no supplied caption track.
            <video controls src={file} />
          )}
          {item.capabilities.download && (
            <a
              className="button-secondary"
              href={file + '?download'}
              download={item.preview.filename || item.name}
            >
              <Download aria-hidden="true" /> Download
            </a>
          )}
          {item.ref.kind === 'image' && (
            <Button
              onClick={() =>
                void writeClipboard(
                  'image/png',
                  fetch(file).then(async (r) => {
                    if (!r.ok) throw new Error('Image unavailable');
                    return {
                      mime: 'image/png',
                      bytes: new Uint8Array(await r.arrayBuffer()),
                    };
                  }),
                ).catch((e) => setError(errorMessage(e)))
              }
            >
              Copy image
            </Button>
          )}
        </>
      )}
      <Retention item={item} detailed />
      <PileChips item={item} />
      <hr />
      <Button variant="outline" onClick={() => setConfirm(true)}>
        Delete…
      </Button>
      {confirm && (
        <>
          <p>
            {item.contentKind === 'link'
              ? 'Deletes this saved link, not the website.'
              : 'Deletes it from Desk and every pile.'}{' '}
            This cannot be undone.
          </p>
          <Button
            disabled={busy}
            onClick={() => {
              setBusy(true);
              void api(sourcePath(item.ref), { method: 'DELETE' })
                .then(() => {
                  desk.refresh();
                  onClose();
                })
                .catch((e) => setError(errorMessage(e)))
                .finally(() => setBusy(false));
            }}
          >
            Delete permanently
          </Button>
        </>
      )}
      <ErrorText error={error} />
    </Modal>
  );
}

/* ----- Capture ----------------------------------------------------------- */

/** A single HTTPS address, validated exactly as the server validates links. */
export function detectLink(value: string): {
  url: string | null;
  problem: string;
} {
  const text = value.trim();
  if (!text || /\s/.test(text) || !/^[a-z][a-z\d+.-]*:\/\/\S/i.test(text))
    return { url: null, problem: '' };
  try {
    return { url: contentLink(text), problem: '' };
  } catch (e) {
    return { url: null, problem: errorMessage(e) };
  }
}

function CatchPanel({
  pile,
  initialText = '',
  initialFiles,
  onClose,
}: {
  pile?: Pile;
  initialText?: string;
  initialFiles?: File[];
  onClose: () => void;
}) {
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const desk = useDesk(),
    [piles, setPiles] = useState<Pile[]>(pile ? [pile] : []),
    [destination, setDestination] = useState(pile?.id ?? ''),
    [text, setText] = useState(initialText),
    [title, setTitle] = useState(''),
    [asText, setAsText] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [status, setStatus] = useState(''),
    [scan, setScan] = useState(false),
    [dragging, setDragging] = useState(false),
    [large, setLarge] = useState<File | null>(null);
  const [failed, setFailed] = useState<ItemReference[]>([]),
    memberIntent = useRef<Intent | null>(null),
    savedDestination = useRef<Pile | undefined>(undefined),
    [failedPile, setFailedPile] = useState(''),
    working = useRef(false),
    field = useRef<HTMLTextAreaElement>(null);
  const textAttempt = useRef({ id: '', content: '' }),
    linkAttempt = useRef<{ id: string; url: string; name: string } | null>(
      null,
    ),
    fileAttempt = useRef<{
      file: File;
      id: string;
      kind: 'image' | 'document';
    } | null>(null),
    [retryFile, setRetryFile] = useState<File | null>(null);
  const target = piles.find((p) => p.id === destination);
  const link = asText ? { url: null, problem: '' } : detectLink(text);
  useEffect(() => {
    const c = new AbortController();
    api<PilePage>('v1/piles?limit=100', { signal: c.signal })
      .then((p) => setPiles(p.piles))
      .catch(() => {});
    return () => c.abort();
  }, []);
  const host = link.url ? new URL(link.url).hostname.replace(/^www\./, '') : '';
  /** After a source is saved, optionally add it to the chosen pile. */
  async function placed(ref: ItemReference) {
    desk.saved(ref);
    desk.caught();
    desk.refresh();
    if (!alive.current) return false;
    if (!target) {
      toast.add({ title: 'Saved to Desk', type: 'success' });
      return true;
    }
    savedDestination.current = target;
    setFailedPile(target.name);
    try {
      const current = await api<{ pile: Pile }>(`v1/piles/${target.id}`);
      if (!alive.current) return false;
      memberIntent.current = new Intent(
        `v1/piles/${target.id}/members`,
        'POST',
        {
          ref,
          action: 'add',
          revision: current.pile.revision,
        },
      );
      await memberIntent.current.send();
      memberIntent.current = null;
      toast.add({ title: `Saved to ${target.name}`, type: 'success' });
      desk.refresh();
      return true;
    } catch (e) {
      setFailed((old) => [...old, ref]);
      setError(
        `Saved to Desk, but not added to ${target.name}. ${errorMessage(e)}`,
      );
      if (isConflict(e)) memberIntent.current = null;
      return false;
    }
  }
  async function again() {
    if (working.current || !failed.length || !savedDestination.current) return;
    working.current = true;
    setBusy(true);
    try {
      const into = savedDestination.current,
        ref = failed[0];
      if (!memberIntent.current) {
        const fresh = await api<{ pile: Pile }>(`v1/piles/${into.id}`);
        memberIntent.current = new Intent(
          `v1/piles/${into.id}/members`,
          'POST',
          { ref, action: 'add', revision: fresh.pile.revision },
        );
      }
      await memberIntent.current.send();
      memberIntent.current = null;
      setFailed((old) => old.slice(1));
      setError('');
      toast.add({ title: `Added to ${into.name}`, type: 'success' });
      desk.refresh();
      if (failed.length <= 1) onClose();
    } catch (e) {
      setError(errorMessage(e));
      if (isConflict(e)) memberIntent.current = null;
    } finally {
      working.current = false;
      setBusy(false);
    }
  }
  async function saveText() {
    if (working.current || failed.length || !text.trim()) return;
    working.current = true;
    setBusy(true);
    setError('');
    try {
      if (link.url) {
        const name = (title.trim() || host).slice(0, 120);
        if (
          linkAttempt.current?.url !== link.url ||
          linkAttempt.current.name !== name
        )
          linkAttempt.current = {
            id: crypto.randomUUID(),
            url: link.url,
            name,
          };
        const saved = await post<ContentItem>('v1/documents', {
          ...linkAttempt.current,
          kind: 'link',
        });
        linkAttempt.current = null;
        setText('');
        setTitle('');
        if (await placed({ kind: 'document', id: saved.id })) onClose();
      } else {
        if (textAttempt.current.content !== text || !textAttempt.current.id)
          textAttempt.current = { id: crypto.randomUUID(), content: text };
        const saved = await post<Clip>('clips', {
          id: textAttempt.current.id,
          content: text,
          kind: 'note',
          pinned: false,
          clipboardItem: true,
        });
        textAttempt.current = { id: '', content: '' };
        setText('');
        if (await placed({ kind: 'text', id: saved.id })) onClose();
      }
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      working.current = false;
      setBusy(false);
    }
  }
  async function paste() {
    setError('');
    try {
      // Prefer the rich clipboard so copied images work; fall back to text.
      if (typeof navigator.clipboard?.read === 'function') {
        let items: ClipboardItem[] = [];
        try {
          items = await navigator.clipboard.read();
        } catch {
          items = [];
        }
        const files: File[] = [];
        for (const item of items) {
          const type = item.types.find((t) => t.startsWith('image/'));
          if (!type) continue;
          const blob = await item.getType(type);
          const ext = type.split('/')[1]?.split('+')[0] || 'png';
          files.push(
            new File([blob], `Pasted image ${files.length + 1}.${ext}`, {
              type,
            }),
          );
        }
        if (files.length) {
          await uploadAll(files);
          return;
        }
        for (const item of items) {
          if (!item.types.includes('text/plain')) continue;
          const value = await (await item.getType('text/plain')).text();
          if (value) {
            setPastedText(value);
            return;
          }
        }
      }
      setPastedText(await navigator.clipboard.readText());
    } catch (e) {
      setError(
        e instanceof RangeError
          ? e.message
          : e instanceof DOMException && e.name === 'NotAllowedError'
            ? 'Clipboard access is blocked. Allow it from the lock icon in the address bar, or press Cmd+V (Ctrl+V) in the box.'
            : 'Paste straight into the box with your keyboard or touch menu.',
      );
    }
  }
  function setPastedText(value: string) {
    if (!value) throw new RangeError('Your clipboard has nothing to paste.');
    if (value.length > 20000)
      throw new RangeError(
        'That’s too long to paste here. Keep it under 20,000 characters.',
      );
    setText(value);
    field.current?.focus();
  }
  async function upload(file: File, asDocument = false): Promise<boolean> {
    if (working.current || failed.length) return false;
    working.current = true;
    setBusy(true);
    setError('');
    try {
      let blob: Blob | undefined;
      const image =
        !asDocument &&
        ['image/png', 'image/jpeg', 'image/webp'].includes(file.type);
      if (image) {
        try {
          const payload = await imagePayload(file);
          blob = new Blob([payload.bytes], { type: 'image/png' });
        } catch (e) {
          if (/8 MiB/.test(errorMessage(e))) {
            setLarge(file);
            return false;
          }
          throw e;
        }
      }
      if (!image && (file.size < 1 || file.size > CONTENT_FILE_LIMIT))
        throw new Error('Files must be between 1 byte and 50 MB.');
      if (
        fileAttempt.current?.file !== file ||
        fileAttempt.current.kind !== (image ? 'image' : 'document')
      )
        fileAttempt.current = {
          file,
          id: crypto.randomUUID(),
          kind: image ? 'image' : 'document',
        };
      const attempt = fileAttempt.current;
      if (image) {
        await api(
          `v1/images/${attempt.id}?name=${encodeURIComponent(file.name.slice(0, 120))}`,
          {
            method: 'PUT',
            headers: { 'Content-Type': 'image/png' },
            body: blob,
          },
        );
      } else {
        const reserved = await post<ContentItem & { state: string }>(
          'v1/documents',
          {
            id: attempt.id,
            kind: 'file',
            name: file.name.slice(0, 120),
            filename: file.name.slice(0, 180),
            mime: declaredContentType(file),
            size: file.size,
          },
        );
        if (reserved.state !== 'ready')
          await api(`v1/documents/${attempt.id}/file`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/octet-stream' },
            body: file,
          });
      }
      fileAttempt.current = null;
      setRetryFile(null);
      setLarge(null);
      return await placed({
        kind: image ? 'image' : 'document',
        id: attempt.id,
      });
    } catch (e) {
      setError(`${errorMessage(e)} Try again; it won’t save twice.`);
      setRetryFile(file);
      return false;
    } finally {
      working.current = false;
      setBusy(false);
    }
  }
  async function uploadAll(files: File[]) {
    for (let i = 0; i < files.length; i++) {
      if (files.length > 1)
        setStatus(`Saving ${i + 1} of ${files.length}: ${files[i].name}`);
      if (!(await upload(files[i]))) {
        setStatus('');
        return;
      }
    }
    setStatus('');
    if (alive.current) onClose();
  }
  const started = useRef(false);
  useEffect(() => {
    if (started.current || !initialFiles?.length) return;
    started.current = true;
    void uploadAll(initialFiles);
    // Runs once for files pasted onto the page.
  });
  useEffect(() => {
    if (!busy && !text) return;
    const protect = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', protect);
    return () => window.removeEventListener('beforeunload', protect);
  }, [busy, text]);
  const locked = busy || !!failed.length;
  return (
    <Modal
      title={pile ? `Add to ${pile.name}` : 'Add to Desk'}
      description="Paste or write, add files, or scan paper."
      onClose={() => {
        if (
          !busy &&
          !scan &&
          (!text.trim() || window.confirm('Discard what you’ve written?'))
        )
          onClose();
      }}
    >
      <form
        className="dk-capture"
        onSubmit={(e) => {
          e.preventDefault();
          void saveText();
        }}
      >
        <div className="dk-capture-head">
          <label htmlFor="capture-text">Paste or write</label>
          <button
            type="button"
            className="dk-text-button"
            disabled={locked}
            onClick={() => void paste()}
          >
            <ClipboardPaste aria-hidden="true" /> Paste
          </button>
        </div>
        <Textarea
          ref={field}
          id="capture-text"
          className="dk-capture-text"
          placeholder="A note, a phone number, a link…"
          value={text}
          maxLength={20000}
          rows={4}
          disabled={locked}
          // oxlint-disable-next-line jsx-a11y/no-autofocus -- The sheet exists to type into.
          autoFocus={!initialFiles?.length}
          onChange={(e) => {
            setText(e.target.value);
            setAsText(false);
          }}
          onPaste={(e) => {
            const files = [...e.clipboardData.files];
            if (!files.length) return;
            e.preventDefault();
            void uploadAll(files);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              void saveText();
            }
          }}
        />
        {link.url && (
          <div className="dk-link-found">
            <Link2 aria-hidden="true" />
            <div>
              <strong>Link found</strong>
              <label htmlFor="capture-title">
                Title
                <Input
                  id="capture-title"
                  value={title}
                  placeholder={host}
                  maxLength={120}
                  disabled={locked}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </label>
              <button
                type="button"
                className="dk-text-button"
                onClick={() => setAsText(true)}
              >
                Save as a note instead
              </button>
            </div>
          </div>
        )}
        {link.problem && (
          <output className="dk-hint">
            This will be saved as a note. Only HTTPS links without a password in
            them can be saved as links.
          </output>
        )}
        <div className="dk-capture-row">
          <label htmlFor="capture-pile" className="dk-destination">
            <span>Pile</span>
            <Select
              id="capture-pile"
              value={destination}
              disabled={locked}
              onValueChange={setDestination}
              options={[
                { value: '', label: 'None, just Desk' },
                ...piles.map((p) => ({ value: p.id, label: p.name })),
              ]}
            />
          </label>
          <Button type="submit" disabled={locked || !text.trim()}>
            {busy && !status ? 'Saving…' : link.url ? 'Save link' : 'Save'}
          </Button>
        </div>
      </form>
      <div className="dk-capture-or" aria-hidden="true">
        <span>or</span>
      </div>
      {/* oxlint-disable-next-line jsx-a11y/no-static-element-interactions -- Dropping is a shortcut for the file buttons inside. */}
      <div
        className={`dk-capture-files${dragging ? ' is-dragging' : ''}`}
        onDragOver={(e) => {
          if (![...e.dataTransfer.types].includes('Files')) return;
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          setDragging(false);
          const files = [...e.dataTransfer.files];
          if (!files.length || locked) return;
          e.preventDefault();
          void uploadAll(files);
        }}
      >
        <label className={`dk-capture-choice${locked ? ' is-disabled' : ''}`}>
          <Upload aria-hidden="true" />
          <span>
            <strong>Add files</strong>
            <small>Photos, PDFs, anything up to 50 MB</small>
          </span>
          <input
            type="file"
            multiple
            disabled={locked}
            onChange={(e) => {
              const files = [...(e.target.files ?? [])];
              e.target.value = '';
              if (files.length) void uploadAll(files);
            }}
          />
        </label>
        <button
          type="button"
          className="dk-capture-choice"
          disabled={locked}
          onClick={() => setScan(true)}
        >
          <ScanLine aria-hidden="true" />
          <span>
            <strong>Scan</strong>
            <small>Photograph paper into a PDF</small>
          </span>
        </button>
      </div>
      {(status || (busy && !text)) && (
        <output className="dk-hint" aria-live="polite">
          {status || 'Saving…'}
        </output>
      )}
      {target && !failed.length && (
        <p className="dk-hint">Everything you add here also goes on Desk.</p>
      )}
      {large && (
        <div className="dk-hint">
          <p>
            This image is too large to save as a picture. Save the original file
            instead (up to 50 MB)?
          </p>
          <div className="actions">
            <Button disabled={busy} onClick={() => void upload(large, true)}>
              Save original file
            </Button>
            <Button variant="outline" onClick={() => setLarge(null)}>
              Cancel
            </Button>
          </div>
        </div>
      )}
      <ErrorText error={error} />
      {retryFile && !large && (
        <Button
          disabled={busy}
          onClick={() =>
            void upload(retryFile, fileAttempt.current?.kind === 'document')
          }
        >
          Try again
        </Button>
      )}
      {failed.length > 0 && (
        <Button disabled={busy} onClick={() => void again()}>
          Add to {failedPile || 'pile'} again
        </Button>
      )}
      {scan && (
        <DocumentScanner
          open
          onClose={() => setScan(false)}
          onSave={async (file) => {
            const ok = await upload(file, true);
            if (ok) window.setTimeout(onClose, 0);
            return ok;
          }}
        />
      )}
    </Modal>
  );
}
