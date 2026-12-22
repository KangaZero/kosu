/** Unit conversions shared across the game, so each factor is named once. */

/** Song positions, offsets and durations are milliseconds; divide by this for seconds. */
export const MILLISECONDS_PER_SECOND = 1000;

/** Spinner speeds (RPM) and BPM count per minute; gameplay time is milliseconds. */
export const MILLISECONDS_PER_MINUTE = 60 * MILLISECONDS_PER_SECOND;

/** Milliseconds in an hour and in a day. */
export const MILLISECONDS_PER_HOUR = 60 * MILLISECONDS_PER_MINUTE;
export const MILLISECONDS_PER_DAY = 24 * MILLISECONDS_PER_HOUR;

/** Multiply a 0–1 fraction by this for a percentage. */
export const PERCENT_PER_UNIT = 100;
