import type { StoreActor } from '../types/store';

const TOKEN_STORAGE_KEY = 'pg_auth_token';
const ACTOR_STORAGE_KEY = 'pg_active_actor';
const PIN_LOCK_STORAGE_KEY = 'pg_pin_lock_config';

export const STORE_ACTORS: readonly StoreActor[] = [
  'Aman Sai',
  'Bicky',
  'Dharmendra',
  'Abhinash',
] as const;

export interface PinLockConfig {
  enabled: boolean;
  pin: string;
}

function loadStoredToken(): string | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage.getItem(TOKEN_STORAGE_KEY) : null;
  } catch {
    return null;
  }
}

function loadStoredActor(): StoreActor {
  try {
    if (typeof window !== 'undefined') {
      const saved = window.localStorage.getItem(ACTOR_STORAGE_KEY) as StoreActor | null;
      if (saved && (STORE_ACTORS as readonly string[]).includes(saved)) {
        return saved;
      }
    }
  } catch {
    // ignore storage errors
  }
  return 'Aman Sai';
}

let inMemoryToken: string | null = loadStoredToken();
let inMemoryActor: StoreActor = loadStoredActor();

export function setAuthToken(token: string | null) {
  inMemoryToken = token;
  try {
    if (typeof window !== 'undefined') {
      if (token) {
        window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
      } else {
        window.localStorage.removeItem(TOKEN_STORAGE_KEY);
      }
    }
  } catch {
    // ignore storage restriction in private iframes
  }
}

export function getAuthToken(): string | null {
  return inMemoryToken;
}

export function getActiveActor(): StoreActor {
  return inMemoryActor;
}

export function setActiveActor(actor: StoreActor) {
  inMemoryActor = actor;
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(ACTOR_STORAGE_KEY, actor);
    }
  } catch {
    // ignore storage restriction
  }
}

export function getPinLockConfig(): PinLockConfig {
  try {
    if (typeof window !== 'undefined') {
      const raw = window.localStorage.getItem(PIN_LOCK_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<PinLockConfig>;
        return {
          enabled: Boolean(parsed.enabled && parsed.pin && parsed.pin.length >= 4),
          pin: typeof parsed.pin === 'string' ? parsed.pin : '1111',
        };
      }
    }
  } catch {
    // ignore
  }
  return { enabled: false, pin: '1111' };
}

export function setPinLockConfig(config: PinLockConfig) {
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(PIN_LOCK_STORAGE_KEY, JSON.stringify(config));
    }
  } catch {
    // ignore
  }
}

export async function apiFetch<T>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (
    options.body &&
    typeof options.body === 'string' &&
    !headers.has('Content-Type')
  ) {
    headers.set('Content-Type', 'application/json');
  }
  if (inMemoryToken) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }
  if (inMemoryActor) {
    headers.set('X-Store-Actor', inMemoryActor);
  }

  const res = await fetch(url, {
    ...options,
    headers,
  });

  if (!res.ok) {
    let errorMessage = `Request failed (${res.status})`;
    try {
      const data = (await res.json()) as { error?: string };
      if (data?.error) errorMessage = data.error;
    } catch {
      // ignore non-json error response
    }
    throw new Error(errorMessage);
  }

  return (await res.json()) as T;
}

export async function downloadAuthorizedFile(url: string, filename: string) {
  const headers = new Headers();
  if (inMemoryToken) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }
  const res = await fetch(url, { headers });
  if (!res.ok) {
    throw new Error('Failed to download backup file.');
  }
  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objectUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(objectUrl);
}
