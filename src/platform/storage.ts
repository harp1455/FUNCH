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
    async remove(key) {
      localStorage.removeItem(key);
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
    async remove(key) {
      await Preferences.remove({ key });
    },
  };
}

/** Capacitor store on a native platform, `localStorage` otherwise. */
export function defaultStore(): KeyValueStore {
  return Capacitor.isNativePlatform() ? capacitorStore() : webStore();
}
