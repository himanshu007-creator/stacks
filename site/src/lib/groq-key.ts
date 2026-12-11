// The user's own Groq key, stored in their browser only (localStorage), used to call
// Groq directly (CORS is open). Never sent anywhere else, never committed, never baked
// into the build. A Forget button clears it.
const K = "stacks-groq-key";

export function getKey(): string | null {
  try { return localStorage.getItem(K); } catch { return null; }
}
export function setKey(v: string): void {
  try { localStorage.setItem(K, v.trim()); } catch { /* private mode */ }
}
export function forgetKey(): void {
  try { localStorage.removeItem(K); } catch { /* noop */ }
}
export function looksValid(v: string): boolean {
  return /^gsk_[A-Za-z0-9]{20,}$/.test(v.trim());
}
