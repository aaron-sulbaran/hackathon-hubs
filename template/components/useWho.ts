"use client";

import { useCallback, useSyncExternalStore } from "react";
import { APP_ROOT } from "@/lib/web/base-path";
import { WHO_COOKIE } from "@/lib/web/home";

// Which teammate is holding this device. Honor system: the board is already
// behind the unlock link, and this only decides whose name goes on web writes
// and what "needs you" shows. Kept in this browser's localStorage. The server
// snapshot is "not chosen yet", so the first paint matches the HTML.
// The same choice is also saved in a cookie, so the server can build the home
// page for that person. It is not a login: it holds a team id, nothing else.

const KEY = "hub-who";
const CHANGED = "hub-who-changed";
const COOKIE_SECONDS = 365 * 24 * 60 * 60;

/** The team id the cookie holds, or null. */
export function readWhoCookie(): string | null {
  const saved = document.cookie.split("; ").find((pair) => pair.startsWith(`${WHO_COOKIE}=`));
  if (!saved) return null;
  // The browser can hold anything here. A value that cannot be decoded is no choice; the next save replaces it.
  try {
    return decodeURIComponent(saved.slice(WHO_COOKIE.length + 1)) || null;
  } catch {
    return null;
  }
}

/** Save the choice for a year, or remove it when it is cleared. */
export function saveWhoCookie(id: string | null): void {
  // The hub's own path, like the unlock cookie: a board under a base path keeps it to itself.
  document.cookie = id ? `${WHO_COOKIE}=${encodeURIComponent(id)}; path=${APP_ROOT}; max-age=${COOKIE_SECONDS}; SameSite=Lax` : `${WHO_COOKIE}=; path=${APP_ROOT}; max-age=0; SameSite=Lax`;
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener("storage", onChange);
  window.addEventListener(CHANGED, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(CHANGED, onChange);
  };
}

function read(): string | null {
  try {
    return window.localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

const noopSubscribe = () => () => {};

export function useHydrated(): boolean {
  return useSyncExternalStore(noopSubscribe, () => true, () => false);
}

export function useWho(validIds: string[]): [string | null, (id: string | null) => void] {
  const stored = useSyncExternalStore(subscribe, read, () => null);
  // An empty team list means the hub could not be read just now, not that this
  // person left the team: keep their identity through the gap.
  const who = stored && (validIds.length === 0 || validIds.includes(stored)) ? stored : null;
  const choose = useCallback((id: string | null) => {
    try {
      if (id) window.localStorage.setItem(KEY, id);
      else window.localStorage.removeItem(KEY);
    } catch {
      // Private mode: the choice lasts until reload.
    }
    saveWhoCookie(id);
    window.dispatchEvent(new Event(CHANGED));
  }, []);
  return [who, choose];
}
