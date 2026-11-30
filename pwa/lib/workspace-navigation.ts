// `content` is the saved value for the Documents view. It predates the
// Documents name and is kept so stored start pages keep working. Clipboard and
// Documents are no longer destinations: they open Desk filtered to that source
// (see `deskEntry`), so every stored value still has a sensible meaning.
export const workspacePages = [
  { value: 'desk', label: 'Desk' },
  { value: 'piles', label: 'Piles' },
  { value: 'clipboard', label: 'Clipboard' },
  { value: 'content', label: 'Documents' },
] as const;

export type WorkspacePage = (typeof workspacePages)[number]['value'];
type Browser = Pick<Window, 'localStorage' | 'sessionStorage' | 'performance'>;

/** The choices Settings offers. Older stored values stay valid. */
export const startPages = workspacePages.slice(0, 2);
export type Destination = 'desk' | 'piles';
export type DeskSource = '' | 'clipboard' | 'documents';
/** Where a stored page opens now: Clipboard and Documents become Desk filters. */
export function deskEntry(page: WorkspacePage): {
  view: Destination;
  source: DeskSource;
} {
  if (page === 'piles') return { view: 'piles', source: '' };
  if (page === 'clipboard') return { view: 'desk', source: 'clipboard' };
  if (page === 'content') return { view: 'desk', source: 'documents' };
  return { view: 'desk', source: '' };
}

export function isWorkspacePage(value: unknown): value is WorkspacePage {
  return workspacePages.some((page) => page.value === value);
}

// Capture and Compose were retired with dictation. A device that saved either
// as its start or current page opens Clipboard instead.
const retiredPages = new Set(['capture', 'compose']);
function savedPage(value: unknown): WorkspacePage | null {
  if (isWorkspacePage(value)) return value;
  return typeof value === 'string' && retiredPages.has(value)
    ? 'clipboard'
    : null;
}

const startKey = (account: string) => `do-start-page:${account}`;
const currentKey = (account: string) => `do-current-page:${account}`;

export function readWorkspaceNavigation(
  account: string,
  browser: Browser = window,
) {
  let startPage: WorkspacePage = 'desk';
  try {
    startPage =
      savedPage(browser.localStorage.getItem(startKey(account))) ?? startPage;
  } catch {
    // Browsing still works when storage is unavailable.
  }
  let view = startPage;
  try {
    const navigation = browser.performance.getEntriesByType('navigation')[0] as
      | PerformanceNavigationTiming
      | undefined;
    // A new visit uses the start page, even if the browser copied another
    // tab's session storage. Reload and history restoration keep this tab.
    if (navigation?.type === 'reload' || navigation?.type === 'back_forward') {
      view =
        savedPage(browser.sessionStorage.getItem(currentKey(account))) ?? view;
    }
  } catch {
    // Fall back to the chosen start page if session storage is blocked.
  }
  return { startPage, view };
}

export function rememberWorkspacePage(
  account: string,
  page: WorkspacePage,
  browser: Browser = window,
) {
  try {
    browser.sessionStorage.setItem(currentKey(account), page);
  } catch {
    // A storage restriction must not prevent switching tabs.
  }
}

export function saveStartPage(
  account: string,
  page: WorkspacePage,
  browser: Browser = window,
) {
  try {
    browser.localStorage.setItem(startKey(account), page);
  } catch {
    throw new Error(
      'Could not save your start page. Allow site storage and try again.',
    );
  }
}

export function deskNotice(account: string, browser: Browser = window) {
  try {
    return (
      !browser.localStorage.getItem(`do-desk-notice:${account}`) &&
      !savedPage(browser.localStorage.getItem(startKey(account)))
    );
  } catch {
    return false;
  }
}
export function dismissDeskNotice(account: string, browser: Browser = window) {
  try {
    browser.localStorage.setItem(`do-desk-notice:${account}`, '1');
  } catch {
    /* Session dismissal still works. */
  }
}
