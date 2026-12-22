/**
 * Typing into kosu's text boxes from the browser tests. Every Pixi text box
 * types through one hidden native input (`TextInputProxy`); a key press on a
 * screen with type-to-search focuses its search box, and from then on the
 * text can arrive through that input in one step, the way a paste or an IME
 * would (a key press costs seconds on the software renderer).
 */

/** The one hidden input every kosu text box types through. */
export const TEXT_INPUT = "input[aria-hidden=true]";
