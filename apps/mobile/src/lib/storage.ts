/**
 * Browser version of `storage.native.ts`, used by `expo start --web` previews
 * and for type-checking. Metro picks the native file for Android and iOS.
 */

const TOKEN_KEY = 'easydel.token';

export async function loadJson<T>(key: string): Promise<T | null> {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export function saveJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (err) {
    console.warn('Could not save to device:', err);
  }
}

export async function loadToken(): Promise<string | null> {
  return loadJson<string>(TOKEN_KEY);
}

export function saveToken(token: string | null): void {
  saveJson(TOKEN_KEY, token);
}
