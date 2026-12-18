/**
 * Saving a file through the browser's download flow, and the file names
 * that are safe to offer for it.
 */

/** The browser reads the blob after the click returns: keep its URL alive this long. */
const REVOKE_DELAY_MS = 10_000;

/** Characters Windows, macOS or Linux reject in a file name, and C0 control characters. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are exactly what file systems reject
const UNSAFE_FILENAME_CHARACTERS = /[\\/:*?"<>|\u0000-\u001f]/g;

/**
 * `stem` with whitespace runs (tabs and newlines too) collapsed to one space,
 * then unsafe characters replaced; `fallback` when nothing is left.
 */
export function safeFilename(stem: string, fallback: string): string {
    return stem.replace(/\s+/g, " ").replace(UNSAFE_FILENAME_CHARACTERS, "_").trim() || fallback;
}

/** Offer `blob` as a download named `filename`. */
export function downloadBlob(blob: Blob, filename: string): void {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), REVOKE_DELAY_MS);
}
