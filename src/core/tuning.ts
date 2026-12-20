import config from '../../data/config.json';
import type { StatBlock } from './types';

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
  /**
   * Party screen: what one point of each stat adds to 전투력 (combat power, a display rating —
   * battles never read it). From config powerHp, powerAtk, powerDef, powerSpd, powerCrit, powerReflect.
   */
  powerWeights: StatBlock;
  /** Battle screen pacing and hit effects (docs/ui/ui-direction.md §3.8). */
  battle: BattleTuning;
};

/** The battle screen's pacing and hit-effect knobs, from config battle* and fx* (one entry each). */
export type BattleTuning = {
  /** The 2× speed: every battle effect's duration is divided by this (UI presses keep their pace). */
  fastScale: number;
  /** Pause in ms between one action's effects ending and the next actor moving. */
  turnGapMs: number;
  /** An ally HP bar turns `danger` below this fraction of max hp. */
  lowHpRatio: number;
  /** Camera shake on a hit: duration in ms and intensity (fraction of the view, Phaser's camera.shake). */
  shakeMs: number;
  shakeIntensity: number;
  /** Number popups: how far (world px) a popup rises over motion damagePop, and its tilt in degrees. */
  popupRise: number;
  popupTiltDeg: number;
  /** Hit sparks: particles per hit, their lifespan in ms and launch speed in px/s. */
  particleCount: number;
  particleLifeMs: number;
  particleSpeed: number;
  /** How far (world px) an actor lunges toward its target. */
  lungePx: number;
  /** Turn-order strip: the scale a chip that newly leads the strip grows from (motion chipLead). */
  chipLeadScale: number;
};

type Entry = { value: number };
type ConfigLike = {
  meta: { startChapter: string };
  critMultiplier?: Entry; reflectRatio?: Entry; battleRoundLimit?: Entry; loseExpRatio?: Entry; partyMax?: Entry;
  textSpeed?: Entry; autoWaitBaseMs?: Entry; autoWaitPerCharMs?: Entry; skipIntervalMs?: Entry;
  dangerHoldMs?: Entry; fontLoadTimeoutMs?: Entry; packLoadTimeoutMs?: Entry; talkAffection?: Entry; playerNameMax?: Entry;
  powerHp?: Entry; powerAtk?: Entry; powerDef?: Entry; powerSpd?: Entry; powerCrit?: Entry; powerReflect?: Entry;
  battleFastScale?: Entry; battleTurnGapMs?: Entry; battleLowHpRatio?: Entry; fxShakeMs?: Entry; fxShakeIntensity?: Entry;
  fxPopupRise?: Entry; fxPopupTiltDeg?: Entry; fxParticleCount?: Entry; fxParticleLifeMs?: Entry; fxParticleSpeed?: Entry;
  fxLungePx?: Entry; fxChipLeadScale?: Entry;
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
    powerWeights: {
      hp: (cfg.powerHp ?? config.powerHp).value,
      atk: (cfg.powerAtk ?? config.powerAtk).value,
      def: (cfg.powerDef ?? config.powerDef).value,
      spd: (cfg.powerSpd ?? config.powerSpd).value,
      crit: (cfg.powerCrit ?? config.powerCrit).value,
      reflect: (cfg.powerReflect ?? config.powerReflect).value,
    },
    battle: {
      fastScale: (cfg.battleFastScale ?? config.battleFastScale).value,
      turnGapMs: (cfg.battleTurnGapMs ?? config.battleTurnGapMs).value,
      lowHpRatio: (cfg.battleLowHpRatio ?? config.battleLowHpRatio).value,
      shakeMs: (cfg.fxShakeMs ?? config.fxShakeMs).value,
      shakeIntensity: (cfg.fxShakeIntensity ?? config.fxShakeIntensity).value,
      popupRise: (cfg.fxPopupRise ?? config.fxPopupRise).value,
      popupTiltDeg: (cfg.fxPopupTiltDeg ?? config.fxPopupTiltDeg).value,
      particleCount: (cfg.fxParticleCount ?? config.fxParticleCount).value,
      particleLifeMs: (cfg.fxParticleLifeMs ?? config.fxParticleLifeMs).value,
      particleSpeed: (cfg.fxParticleSpeed ?? config.fxParticleSpeed).value,
      lungePx: (cfg.fxLungePx ?? config.fxLungePx).value,
      chipLeadScale: (cfg.fxChipLeadScale ?? config.fxChipLeadScale).value,
    },
  };
}

/** Tuning built from the shipped `data/config.json`. */
export const defaultTuning: Tuning = tuningFrom(config);
