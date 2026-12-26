// EEW・津波の新着通知を音で知らせる。バナー表示だけだとバックグラウンドタブで気付けないため。

type AudioContextCtor = typeof AudioContext;

let ctx: AudioContext | null = null;

/** 再生を待つ音の有効期限。これを過ぎてから音声が解禁されても、古い警報音は鳴らさない */
const PENDING_SOUND_MAX_AGE_MS = 5000;
let pending: { play: (audioCtx: AudioContext) => void; at: number } | null = null;

const getAudioContext = (): AudioContext | null => {
  if (typeof window === "undefined") return null;
  const Ctor: AudioContextCtor | undefined =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: AudioContextCtor }).webkitAudioContext;
  if (!Ctor) return null;
  if (!ctx) ctx = new Ctor();
  return ctx;
};

/** 停止中("suspended" と iOS の "interrupted")なら再開し、待っていた音があれば1回だけ鳴らす */
const resumeAudio = (audioCtx: AudioContext) => {
  if (audioCtx.state === "running" || audioCtx.state === "closed") return;
  audioCtx
    .resume()
    .then(() => {
      const sound = pending;
      pending = null;
      if (sound && Date.now() - sound.at <= PENDING_SOUND_MAX_AGE_MS) sound.play(audioCtx);
    })
    .catch(() => {});
};

// タッチ操作では pointerdown が「ユーザー操作」とみなされないため、離した時点のイベントも使う
const UNLOCK_EVENTS = ["pointerdown", "pointerup", "touchend", "click", "keydown"];

/**
 * ブラウザの自動再生制限を避けるため、ユーザー操作のたびに AudioContext を起こしておく。
 * iOS では背面に回ると再び止まるので、一度きりにはしない。
 */
export const initAlertSound = (): (() => void) => {
  if (typeof window === "undefined") return () => {};
  const unlock = () => {
    const audioCtx = getAudioContext();
    if (audioCtx) resumeAudio(audioCtx);
  };
  for (const type of UNLOCK_EVENTS) window.addEventListener(type, unlock, { passive: true });
  return () => {
    for (const type of UNLOCK_EVENTS) window.removeEventListener(type, unlock);
  };
};

const schedule = (
  audioCtx: AudioContext,
  frequencies: number[],
  durationMs: number,
  gapMs: number
) => {
  let time = audioCtx.currentTime;
  for (const freq of frequencies) {
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = "square";
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(0.3, time + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + durationMs / 1000);
    osc.connect(gain).connect(audioCtx.destination);
    osc.start(time);
    osc.stop(time + durationMs / 1000 + 0.02);
    time += (durationMs + gapMs) / 1000;
  }
};

const beep = (frequencies: number[], durationMs: number, gapMs: number) => {
  try {
    const audioCtx = getAudioContext();
    if (!audioCtx) return;
    const play = (target: AudioContext) => schedule(target, frequencies, durationMs, gapMs);
    if (audioCtx.state === "running") {
      play(audioCtx);
      return;
    }
    // 停止中に予約すると再開時に全部が同時に鳴るため、最後の1回だけを待たせる
    pending = { play, at: Date.now() };
    resumeAudio(audioCtx);
  } catch (error) {
    console.error("[alertSound] playback failed", error);
  }
};

export const playEewAlertSound = (): void => beep([880, 880, 880], 150, 90);

export const playTsunamiAlertSound = (): void => beep([660, 440], 220, 120);

const EEW_ALARM_REPEAT_MS = 4000;
export const EEW_ALARM_DURATION_MS = 10 * 60 * 1000;

/** 震度5弱以上のEEWを想定した連続アラーム。最長10分で自動停止する。呼び出し側は返り値で早期停止できる */
export const startEewAlarmLoop = (): (() => void) => {
  playEewAlertSound();
  const interval = setInterval(playEewAlertSound, EEW_ALARM_REPEAT_MS);
  const timeout = setTimeout(() => clearInterval(interval), EEW_ALARM_DURATION_MS);
  return () => {
    pending = null;
    clearInterval(interval);
    clearTimeout(timeout);
  };
};
