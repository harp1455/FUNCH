// The base character art the build carries: every .webp or .png in assets/characters/, imported
// through Vite (hashed in dist/, inlined in the single-file build) and keyed by file name
// (src/ui/art.ts artFileKeys). Only pictures with no adult content go there (guide 02 §6); a
// content pack brings the rest. An empty folder gives no pictures and every screen its placeholders.
import { artFileKeys } from './art';

const found = import.meta.glob('../../assets/characters/*.{webp,png}', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;

/** The bundled pictures by texture key, and any file left out for its name. */
export const BASE_ART = artFileKeys({ ...found, ...import.meta.glob('../../assets/ui/*.{webp,png}', { eager: true, query: '?url', import: 'default' }) as Record<string, string> });
