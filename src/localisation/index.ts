import { isOneOf } from "@/core/typeHelpers";
import { english } from "@/localisation/en";
import { japanese } from "@/localisation/ja";

/**
 * kosu's UI languages, by ISO 639-1 code (what `navigator.language`,
 * `<html lang>` and `Intl` use). The `Locale` type comes from this list,
 * so a new language is one entry here plus its dictionary.
 */
export const LOCALES = ["en", "ja"] as const;
export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = "en";

/** Each language's name in itself (an endonym), the same in every UI language, as lazer's language dropdown shows them. */
export const LOCALE_NAMES = { en: "English", ja: "日本語" } as const satisfies Record<Locale, string>;

export function isLocale(value: unknown): value is Locale {
    return isOneOf(LOCALES, value);
}

/** The English dictionary's shape, with literals widened: what every locale's dictionary must be. */
type Widen<Value> = Value extends string
    ? string
    : Value extends (...args: infer Arguments) => string
      ? (...args: Arguments) => string
      : { readonly [Key in keyof Value]: Widen<Value[Key]> };

export type Strings = Widen<typeof english>;

const DICTIONARIES = { en: english, ja: japanese } as const satisfies Record<Locale, Strings>;

let active: Locale = DEFAULT_LOCALE;

/** The language this page runs in: picked once at boot (a change applies on reload). */
export function activeLocale(): Locale {
    return active;
}

/** Set at boot from {@link resolveLocale}, before any UI is built. */
export function setActiveLocale(locale: Locale): void {
    active = locale;
}

/** The active language's strings. Read them where a label is built: they don't change until a reload. */
export function strings(): Strings {
    return DICTIONARIES[active];
}

/** The query parameter a link names its language with: `?lang=ja`. */
export const LANGUAGE_PARAM = "lang";

/** `href` with its `?lang=` set to `locale`, every other parameter and the hash kept. */
export function languageUrl(href: string, locale: Locale): string {
    const url = new URL(href);
    url.searchParams.set(LANGUAGE_PARAM, locale);
    return url.href;
}

/** Where a page's language can come from, most deliberate first. */
export interface LocaleSources {
    /** The `?lang=` query parameter, as written (null when absent). */
    readonly param: string | null;
    /** The language picked in settings, or null when the player never picked one. */
    readonly saved: Locale | null;
    /** The browser's languages in preference order (`navigator.languages`), as BCP 47 tags. */
    readonly browser: readonly string[];
}

/**
 * The language to start in: a `?lang=` link first, then the player's own
 * pick, then the first browser language kosu has, else English. A saved
 * pick outranks the browser, so choosing English on a Japanese system sticks.
 */
export function resolveLocale(sources: LocaleSources): Locale {
    if (isLocale(sources.param)) return sources.param;
    if (sources.saved !== null) return sources.saved;
    for (const tag of sources.browser) {
        const language = primaryLanguage(tag);
        if (isLocale(language)) return language;
    }
    return DEFAULT_LOCALE;
}

/**
 * Tags to format dates and numbers with: the browser's own tags for the
 * page's language first (so a British player keeps day-first dates in
 * English), then the bare language. `Intl` takes the first it supports.
 */
export function formattingLocales(browser: readonly string[] = navigator.languages): string[] {
    return [...browser.filter((tag) => primaryLanguage(tag) === active), active];
}

/** "ja" for "ja-JP": a BCP 47 tag's language subtag, or null for a malformed tag (Intl.Locale throws). */
function primaryLanguage(tag: string): string | null {
    try {
        return new Intl.Locale(tag).language;
    } catch {
        return null;
    }
}
