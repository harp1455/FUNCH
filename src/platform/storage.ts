import { Capacitor } from '@capacitor/core';
import { Preferences } from '@capacitor/preferences';
import type { KeyValueStore } from '../core/save';

/** Browser store backed by `localStorage`. */
export function webStore(): KeyValueStore {
  return {
    async get(key) {
      return localStorage.getItem(key);
    },
    async set(key, v) {
      localStorage.setItem(key, v);
    },
  };
}

/** Native store backed by `@capacitor/preferences`. */
export function capacitorStore(): KeyValueStore {
  return {
    async get(key) {
      return (await Preferences.get({ key })).value;
    },
    async set(key, value) {
      await Preferences.set({ key, value });
    },
  };
}

/** Capacitor store on a native platform, `localStorage` otherwise. */
export function defaultStore(): KeyValueStore {
  return Capacitor.isNativePlatform() ? capacitorStore() : webStore();
}
