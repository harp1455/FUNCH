// Vitest: the Android file store (src/platform/fileStore.ts capacitorFileStore) answers `size`
// from the file system's own record (Filesystem.stat), so the content store can look at a file
// it already has without bringing its bytes over the bridge (spec 2026-12-26-first-run-and-content-download §3.4).
// Capacitor is replaced by a stand-in file system that counts what is asked of it.
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Entry = { type: 'file' | 'directory'; size: number };

/** The stand-in device: what lies at each path, and every plugin call made. */
const device = { entries: new Map<string, Entry>(), calls: [] as string[] };

vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => true } }));
vi.mock('@capacitor/filesystem', () => ({
  Directory: { Data: 'DATA' },
  Filesystem: {
    stat: async ({ path, directory }: { path: string; directory: string }) => {
      device.calls.push(`stat ${directory} ${path}`);
      const entry = device.entries.get(path);
      if (!entry) throw new Error('File does not exist');
      return { name: path.split('/').at(-1), uri: `file:///data/${path}`, mtime: 0, ...entry };
    },
    readFile: async ({ path }: { path: string }) => {
      device.calls.push(`readFile ${path}`);
      throw new Error('not read in this test');
    },
  },
}));

const { capacitorFileStore, defaultFileStore } = await import('../../../src/platform/fileStore');

const FILE = 'packs/adult/files/abc';

beforeEach(() => {
  device.entries.clear();
  device.calls.length = 0;
});

describe('capacitorFileStore size', () => {
  it('is the file\'s size in the app\'s data folder, asked with stat and without reading the file', async () => {
    // Arrange
    device.entries.set(FILE, { type: 'file', size: 345_678 });

    // Act
    const size = await capacitorFileStore().size(FILE);

    // Assert
    expect(size).toBe(345_678);
    expect(device.calls).toEqual([`stat DATA ${FILE}`]);
  });

  it('is null for a file that is not there', async () => {
    expect(await capacitorFileStore().size(FILE)).toBeNull();
  });

  it('is null for a folder', async () => {
    device.entries.set('packs/adult/files', { type: 'directory', size: 4096 });

    expect(await capacitorFileStore().size('packs/adult/files')).toBeNull();
  });

  it('is what the game uses on a phone', async () => {
    device.entries.set(FILE, { type: 'file', size: 12 });

    expect(await defaultFileStore().size(FILE)).toBe(12);
  });
});
