import config from '../../data/config.json';

/** Numeric/string knobs read from `data/config.json`. */
export type Tuning = {
  /** Chapter id a new game starts in. */
  startChapter: string;
  /** Extra damage multiplier on a crit: damage uses `1 + critMultiplier`. */
  critMultiplier: number;
  /** Fraction of taken damage reflected to the attacker. */
  reflectRatio: number;
  /** Battle is lost when the round counter would exceed this. */
  battleRoundLimit: number;
  /** Fraction of a run's exp reward granted on a lost run. */
  loseExpRatio: number;
  /** Maximum party/ally size. */
  partyMax: number;
};

type Entry = { value: number };
type ConfigLike = { meta: { startChapter: string }; critMultiplier?: Entry; reflectRatio?: Entry; battleRoundLimit?: Entry; loseExpRatio?: Entry; partyMax?: Entry };

/** Builds a `Tuning` from a config-shaped object (pure; omitted numeric entries fall back to the shipped config). */
export function tuningFrom(cfg: ConfigLike): Tuning {
  return {
    startChapter: cfg.meta.startChapter,
    critMultiplier: (cfg.critMultiplier ?? config.critMultiplier).value,
    reflectRatio: (cfg.reflectRatio ?? config.reflectRatio).value,
    battleRoundLimit: (cfg.battleRoundLimit ?? config.battleRoundLimit).value,
    loseExpRatio: (cfg.loseExpRatio ?? config.loseExpRatio).value,
    partyMax: (cfg.partyMax ?? config.partyMax).value,
  };
}

/** Tuning built from the shipped `data/config.json`. */
export const defaultTuning: Tuning = tuningFrom(config);
