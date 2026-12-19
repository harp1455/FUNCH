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
  /** Dialogue typewriter speed in characters (UTF-16 code units) per second. */
  textSpeed: number;
  /** Auto mode: base wait in ms after a line finishes, before the next line. */
  autoWaitBaseMs: number;
  /** Auto mode: extra wait in ms per character of the finished line. */
  autoWaitPerCharMs: number;
  /** Skip mode: ms each line stays on screen while fast-forwarding. */
  skipIntervalMs: number;
  /** Danger buttons: how long in ms the press must be held to confirm (docs/ui/ui-direction.md §3.2). */
  dangerHoldMs: number;
  /** Boot: the longest wait in ms for the bundled fonts before drawing with the fallback stack. */
  fontLoadTimeoutMs: number;
  /** Boot: the longest wait in ms for the installed content pack before booting with the base pack. */
  packLoadTimeoutMs: number;
  /** Lobby: affection one tap of 케어 (care) adds to the featured character; no daily limit. */
  talkAffection: number;
  /** Name entry: the longest player name, in UTF-16 code units (`string.length`). */
  playerNameMax: number;
};

type Entry = { value: number };
type ConfigLike = {
  meta: { startChapter: string };
  critMultiplier?: Entry; reflectRatio?: Entry; battleRoundLimit?: Entry; loseExpRatio?: Entry; partyMax?: Entry;
  textSpeed?: Entry; autoWaitBaseMs?: Entry; autoWaitPerCharMs?: Entry; skipIntervalMs?: Entry;
  dangerHoldMs?: Entry; fontLoadTimeoutMs?: Entry; packLoadTimeoutMs?: Entry; talkAffection?: Entry; playerNameMax?: Entry;
};

/** Builds a `Tuning` from a config-shaped object (pure; omitted numeric entries fall back to the shipped config). */
export function tuningFrom(cfg: ConfigLike): Tuning {
  return {
    startChapter: cfg.meta.startChapter,
    critMultiplier: (cfg.critMultiplier ?? config.critMultiplier).value,
    reflectRatio: (cfg.reflectRatio ?? config.reflectRatio).value,
    battleRoundLimit: (cfg.battleRoundLimit ?? config.battleRoundLimit).value,
    loseExpRatio: (cfg.loseExpRatio ?? config.loseExpRatio).value,
    partyMax: (cfg.partyMax ?? config.partyMax).value,
    textSpeed: (cfg.textSpeed ?? config.textSpeed).value,
    autoWaitBaseMs: (cfg.autoWaitBaseMs ?? config.autoWaitBaseMs).value,
    autoWaitPerCharMs: (cfg.autoWaitPerCharMs ?? config.autoWaitPerCharMs).value,
    skipIntervalMs: (cfg.skipIntervalMs ?? config.skipIntervalMs).value,
    dangerHoldMs: (cfg.dangerHoldMs ?? config.dangerHoldMs).value,
    fontLoadTimeoutMs: (cfg.fontLoadTimeoutMs ?? config.fontLoadTimeoutMs).value,
    packLoadTimeoutMs: (cfg.packLoadTimeoutMs ?? config.packLoadTimeoutMs).value,
    talkAffection: (cfg.talkAffection ?? config.talkAffection).value,
    playerNameMax: (cfg.playerNameMax ?? config.playerNameMax).value,
  };
}

/** Tuning built from the shipped `data/config.json`. */
export const defaultTuning: Tuning = tuningFrom(config);
