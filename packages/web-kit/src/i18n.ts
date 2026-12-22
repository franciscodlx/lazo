/**
 * Two languages, Spanish and English, with the words next to where they are used:
 * - in HTML, an element keeps its English text and carries the Spanish one in `data-es`
 *   (attributes: `data-es-placeholder`, `data-es-aria-label`, `data-es-title`, `data-es-content`);
 * - in code, `tr('English', 'Español')`.
 * The page's language comes from the visitor's choice, else the browser. Pages re-render dynamic
 * parts on the `lazo:lang` event.
 */
export type Lang = 'en' | 'es';

const KEY = 'lazo:lang';
const ATTRIBUTES = ['placeholder', 'aria-label', 'title', 'content', 'value'] as const;

export interface LangSource {
  readonly stored: string | null;
  readonly browser: readonly string[];
}

/** Pure, for tests: the visitor's choice wins, then the first browser language we speak. */
export function pickLang(source: LangSource): Lang {
  if (source.stored === 'es' || source.stored === 'en') return source.stored;
  for (const language of source.browser) {
    const base = language.toLowerCase().slice(0, 2);
    if (base === 'es' || base === 'en') return base;
  }
  return 'en';
}

let current: Lang | undefined;

export function lang(): Lang {
  if (current === undefined) {
    const stored = typeof localStorage === 'undefined' ? null : safeGet();
    const browser = typeof navigator === 'undefined' ? [] : navigator.languages;
    current = pickLang({ stored, browser });
  }
  return current;
}

function safeGet(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

/** Fixes the language without touching the page (tests, server-side rendering). */
export function useLang(next: Lang): void {
  current = next;
}

/** The text in the page's language. */
export function tr(en: string, es: string): string {
  return lang() === 'es' ? es : en;
}

export function setLang(next: Lang): void {
  current = next;
  try {
    localStorage.setItem(KEY, next);
  } catch {
    // private mode: the choice lasts for this page only
  }
  applyLang(document);
  document.dispatchEvent(new CustomEvent('lazo:lang', { detail: next }));
}

/** Swaps the static texts of a page (or a part of it) to the current language. */
export function applyLang(root: ParentNode & Node): void {
  const language = lang();
  if (root === document) document.documentElement.lang = language;
  for (const element of root.querySelectorAll<HTMLElement>('[data-es]')) {
    element.dataset['en'] ??= element.textContent;
    element.textContent = language === 'es' ? (element.dataset['es'] ?? '') : element.dataset['en'];
  }
  for (const name of ATTRIBUTES) {
    const key = `es-${name}`;
    for (const element of root.querySelectorAll<HTMLElement>(`[data-${key}]`)) {
      const englishKey = `en-${name}`;
      const camel = (k: string) => k.replace(/-([a-z])/g, (_m, c: string) => c.toUpperCase());
      element.dataset[camel(englishKey)] ??= element.getAttribute(name) ?? '';
      element.setAttribute(
        name,
        language === 'es' ? (element.dataset[camel(key)] ?? '') : (element.dataset[camel(englishKey)] ?? ''),
      );
    }
  }
}

/** A button that switches between the two languages, labelled in the other language. */
export function langToggle(): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'lang-toggle';
  const label = () => {
    button.textContent = lang() === 'es' ? 'English' : 'Español';
    button.lang = lang() === 'es' ? 'en' : 'es';
    button.setAttribute(
      'aria-label',
      lang() === 'es' ? 'Read this page in English' : 'Leer esta página en español',
    );
  };
  label();
  button.addEventListener('click', () => {
    setLang(lang() === 'es' ? 'en' : 'es');
    label();
  });
  return button;
}

/** Call once per page: applies the language and mounts the toggle where the page marks it. */
export function startLang(): void {
  applyLang(document);
  document.querySelector('[data-lang-toggle]')?.replaceChildren(langToggle());
}
