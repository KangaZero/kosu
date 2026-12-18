/**
 * Runs `run` on the first call only; every call returns that first result.
 * For async work the promise is shared, so a rejection is remembered too.
 */
export function once<Result>(run: () => Result): () => Result {
    let memo: { result: Result } | null = null;
    return () => {
        memo ??= { result: run() };
        return memo.result;
    };
}
