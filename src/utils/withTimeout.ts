/**
 * Bounded waiting for Firestore requests.
 *
 * Firestore's offline mode keeps queries pending indefinitely instead of
 * rejecting, which would leave sections loading forever without connectivity.
 * A timeout turns that into a graceful error state (demo content or an error
 * banner) while the underlying request keeps running in the background.
 */
export function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  message = 'Firestore request timed out. Check your connection and retry.'
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      (value) => {
        window.clearTimeout(timer);
        resolve(value);
      },
      (err: unknown) => {
        window.clearTimeout(timer);
        reject(err);
      }
    );
  });
}
