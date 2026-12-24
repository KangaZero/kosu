/**
 * Hand the main thread back so the browser can take input and paint before
 * long work goes on. `scheduler.yield()` resumes ahead of other queued
 * tasks, but it is Baseline Limited availability (Chrome/Edge 129,
 * Firefox 142, no Safari), so a zero-delay `setTimeout` stands in where it
 * is missing (web.dev "Optimize long tasks").
 */
export function yieldToMain(): Promise<void> {
    if ("scheduler" in globalThis && "yield" in globalThis.scheduler) return globalThis.scheduler.yield();
    return new Promise((resolve) => setTimeout(resolve));
}
