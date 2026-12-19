import config from '../../data/config.json';

/** Numeric/string knobs read from `data/config.json`. Later tasks add numeric fields. */
export type Tuning = {
  /** Chapter id a new game starts in. */
  startChapter: string;
};

/** Builds a `Tuning` from a config-shaped object (pure; used by tests to inject values). */
export function tuningFrom(cfg: { meta: { startChapter: string } }): Tuning {
  return { startChapter: cfg.meta.startChapter };
}

/** Tuning built from the shipped `data/config.json`. */
export const defaultTuning: Tuning = tuningFrom(config);
