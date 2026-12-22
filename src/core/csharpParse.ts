/**
 * The .NET number parsers lazer's legacy decoders call, written out for
 * JavaScript. `Number()` is far looser than any of them ("" is 0, "0x10"
 * is 16, "1e2" is 100, "12.0" is an integer), so text from osu! files goes
 * through these instead to accept exactly what lazer accepts. Each returns
 * null where the .NET call would fail.
 *
 * Whitespace: .NET's NumberStyles.AllowLeading/TrailingWhite allow only
 * U+0009–U+000D and U+0020, narrower than JavaScript's `\s`.
 */

/** The whitespace .NET's number styles allow around a number. */
const DOTNET_SPACE = "[\\t\\n\\v\\f\\r ]*";

/** System.Int32's range. */
const INT32_MIN = -2_147_483_648;
const INT32_MAX = 2_147_483_647;
/** System.Byte's largest value. */
const BYTE_MAX = 255;

/** NumberStyles.Integer: surrounding whitespace, a sign, then digits. */
const INTEGER_PATTERN = new RegExp(`^${DOTNET_SPACE}[+-]?\\d+${DOTNET_SPACE}$`);
/**
 * NumberStyles.Float | AllowThousands (what float.Parse uses): whitespace,
 * a sign, digits with "," group separators, a decimal point, an exponent.
 */
const FLOAT_PATTERN = new RegExp(
    `^${DOTNET_SPACE}[+-]?(?:\\d[\\d,]*(?:\\.\\d*)?|\\.\\d+)(?:[eE][+-]?\\d+)?${DOTNET_SPACE}$`
);
/** NumberStyles.AllowDecimalPoint alone: digits and one decimal point, nothing else. */
const DECIMAL_POINT_PATTERN = /^(?:\d+(?:\.\d*)?|\.\d+)$/;
/**
 * System.Decimal's largest value is 2⁹⁶ − 1; TryParse fails above it.
 * A double can't hold that exactly (it rounds to 2⁹⁶), so 2⁹⁶ is the
 * bound, written as its shortest exact double.
 */
const DECIMAL_MAX = 7.922_816_251_426_434e28;

/** int.Parse / Convert.ToInt32(string) under the invariant culture. */
export function parseInt32(text: string): number | null {
    if (!INTEGER_PATTERN.test(text)) return null;
    const value = Number(text.trim());
    return value >= INT32_MIN && value <= INT32_MAX ? value : null;
}

/** byte.Parse under the invariant culture (0–255; "-0" is 0). */
export function parseByte(text: string): number | null {
    const value = parseInt32(text);
    return value !== null && value >= 0 && value <= BYTE_MAX ? Math.abs(value) : null;
}

/**
 * float.Parse under the invariant culture (group separators dropped).
 * Deliberately stricter on overflow: .NET Core returns ±∞ for "1e39",
 * which no osu! setting can use, so it fails here and the default applies.
 */
export function parseFloat32(text: string): number | null {
    if (!FLOAT_PATTERN.test(text)) return null;
    const value = Number(text.trim().replaceAll(",", ""));
    return Number.isFinite(value) ? Math.fround(value) : null;
}

/**
 * decimal.TryParse(text, NumberStyles.AllowDecimalPoint, InvariantCulture),
 * read into a double: values past Decimal's range fail as they do in .NET.
 * Decimal is exact where a double rounds (1.0000000000000001 is above 1
 * in lazer, 1 here); no osu! file needs that precision.
 */
export function parseDecimalPoint(text: string): number | null {
    if (!DECIMAL_POINT_PATTERN.test(text)) return null;
    const value = Number(text);
    return value <= DECIMAL_MAX ? value : null;
}

/** bool.TryParse: "true" or "false" in any case, with surrounding whitespace. */
export function parseBooleanWord(text: string): boolean | null {
    const word = text.trim().toLowerCase();
    return word === "true" ? true : word === "false" ? false : null;
}
