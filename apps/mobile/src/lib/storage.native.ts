import Storage from 'expo-sqlite/kv-store';
import * as SecureStore from 'expo-secure-store';

/*
 * What survives the app being closed. Data goes in SQLite; the sign-in token
 * goes in the Android Keystore / iOS Keychain.
 */

const TOKEN_KEY = 'easydel.token';

// One write at a time, so an older value can never land on top of a newer one.
let queue: Promise<unknown> = Promise.resolve();
function enqueue(task: () => Promise<unknown>) {
  queue = queue.then(task).catch((err) => console.warn('Could not save to device:', err));
}

export async function loadJson<T>(key: string): Promise<T | null> {
  try {
    const raw = await Storage.getItemAsync(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch (err) {
    console.warn('Could not read from device:', err);
    return null;
  }
}

export function saveJson(key: string, value: unknown): void {
  const raw = JSON.stringify(value);
  enqueue(() => Storage.setItemAsync(key, raw));
}

export async function loadToken(): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(TOKEN_KEY);
  } catch {
    // Unreadable after a device restore: the rider signs in again.
    return null;
  }
}

export function saveToken(token: string | null): void {
  enqueue(() =>
    token ? SecureStore.setItemAsync(TOKEN_KEY, token) : SecureStore.deleteItemAsync(TOKEN_KEY),
  );
}
