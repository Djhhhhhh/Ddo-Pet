'use strict';

const VALID_MODES = new Set(['standby', 'focus', 'audio', 'away', 'sleep']);
const VALID_ACCENTS = new Set(['cyan', 'amber', 'emerald', 'coral', 'mono']);
const VALID_SHAPES = new Set(['auto', 'geodesic', 'gyro', 'lattice', 'tree']);
const VALID_PALETTES = new Set(['cyanAmber', 'iceViolet', 'tactical', 'frostPine']);
const VALID_THEMES = new Set(['default', 'christmas']);
const VALID_CUES = new Set([
  'glassKnock', 'tiltDigit', 'orbitDrift', 'orbClaim', 'strumTalk',
  'quietCare', 'orbWalk', 'orbNap', 'leftClimb', 'wallKick',
  'trampoline', 'floorNap', 'headpat', 'stretch', 'knead', 'groomYawn',
  'xmasSnow'
]);

const MODE_DEFAULTS = {
  standby: { label: 'LINK // STANDBY', text: 'SYSTEM: NOMINAL', accent: 'cyan', intensity: 0.25 },
  focus:   { label: 'LINK // ACTIVE',  text: 'STATUS: DEEP WORK', accent: 'amber', intensity: 0.45 },
  audio:   { label: 'AUDIO // STREAM', text: 'NOW: PLAYING', accent: 'cyan', intensity: 0.72 },
  away:    { label: 'HOST // AWAY',    text: 'STANDBY FOR RETURN', accent: 'amber', intensity: 0.20 },
  sleep:   { label: 'OLED // LOW POWER', text: 'STATUS: SLEEP', accent: 'mono', intensity: 0.10 }
};

class PetStateStore {
  constructor() {
    this.base = {
      mode: 'focus',
      label: MODE_DEFAULTS.focus.label,
      text: MODE_DEFAULTS.focus.text,
      accent: MODE_DEFAULTS.focus.accent,
      palette: 'cyanAmber',
      theme: 'default',
      intensity: MODE_DEFAULTS.focus.intensity,
      coreShape: 'auto',
      dwellSeconds: 9,
      updatedAt: Date.now()
    };
    this.overlay = null;
    this.overlayTimer = null;
    this.seq = 1;
    this.listeners = new Set();
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  clearOverlayTimer() {
    if (this.overlayTimer) {
      clearTimeout(this.overlayTimer);
      this.overlayTimer = null;
    }
  }

  scheduleOverlayExpiry(ms) {
    this.clearOverlayTimer();
    this.overlayTimer = setTimeout(() => {
      this.overlayTimer = null;
      if (this.overlay && Date.now() >= this.overlay.expiresAt - 50) {
        this.overlay = null;
        this.emit('state', { pulse: false });
      }
    }, Math.max(200, ms));
    if (this.overlayTimer.unref) this.overlayTimer.unref();
  }

  getSnapshot() {
    const now = Date.now();
    // Expire overlay if ttl passed
    if (this.overlay && this.overlay.expiresAt && now >= this.overlay.expiresAt) {
      this.overlay = null;
      this.clearOverlayTimer();
    }
    return {
      seq: this.seq,
      serverTime: now,
      base: { ...this.base },
      overlay: this.overlay ? {
        ...this.overlay,
        remainingMs: Math.max(0, this.overlay.expiresAt - now),
        totalMs: this.overlay.ttl * 1000
      } : null
    };
  }

  emit(eventType, extra = {}) {
    this.seq += 1;
    const payload = {
      type: eventType,
      snapshot: this.getSnapshot(),
      ...extra
    };
    for (const fn of this.listeners) {
      try { fn(payload); } catch (_) {}
    }
    return payload;
  }

  applyPatch(patch = {}) {
    if (!patch || typeof patch !== 'object') return this.getSnapshot();

    const ttl = Number(patch.ttl || 0);
    const pulse = Boolean(patch.pulse);
    const cue = VALID_CUES.has(patch.cue) ? patch.cue : null;

    // Optional overlay dispatch (ttl > 0 with text/label) -> never overwrites base state!
    if (ttl > 0 && (patch.text || patch.label)) {
      const now = Date.now();
      this.overlay = {
        label: String(patch.label || 'MAC // DISPATCH').slice(0, 40),
        text: String(patch.text || '').slice(0, 64),
        accent: VALID_ACCENTS.has(patch.accent) ? patch.accent : 'cyan',
        ttl,
        createdAt: now,
        expiresAt: now + ttl * 1000
      };
      this.scheduleOverlayExpiry(ttl * 1000);
      return this.emit('state', { pulse: true, cue });
    }

    // Restore current mode's clean default label/text
    if (patch.restoreModeDefault === true) {
      const d = MODE_DEFAULTS[this.base.mode] || MODE_DEFAULTS.focus;
      this.base.label = d.label;
      this.base.text = d.text;
      this.base.accent = d.accent;
      this.overlay = null;
      this.clearOverlayTimer();
      this.base.updatedAt = Date.now();
      return this.emit('state', { pulse, cue });
    }

    // Mode change applies clean defaults unless explicitly overridden
    if (VALID_MODES.has(patch.mode)) {
      const d = MODE_DEFAULTS[patch.mode];
      this.base.mode = patch.mode;
      this.base.label = patch.label !== undefined ? String(patch.label).slice(0, 40) : d.label;
      this.base.text = patch.text !== undefined ? String(patch.text).slice(0, 64) : d.text;
      this.base.accent = VALID_ACCENTS.has(patch.accent) ? patch.accent : d.accent;
      this.base.intensity = patch.intensity !== undefined ? clamp(Number(patch.intensity), 0.05, 1) : d.intensity;
      if (patch.clearOverlay !== false) {
        this.overlay = null;
        this.clearOverlayTimer();
      }
    } else {
      if (patch.label !== undefined) this.base.label = String(patch.label).slice(0, 40);
      if (patch.text !== undefined) {
        this.base.text = String(patch.text).slice(0, 64);
        this.overlay = null;
        this.clearOverlayTimer();
      }
      if (VALID_ACCENTS.has(patch.accent)) this.base.accent = patch.accent;
      if (patch.intensity !== undefined && Number.isFinite(Number(patch.intensity))) {
        this.base.intensity = clamp(Number(patch.intensity), 0.05, 1);
      }
    }

    if (VALID_THEMES.has(patch.theme)) {
      const prevTheme = this.base.theme;
      this.base.theme = patch.theme;
      if (patch.theme === 'christmas' && prevTheme !== 'christmas') {
        if (!VALID_PALETTES.has(patch.palette)) this.base.palette = 'frostPine';
        if (!VALID_SHAPES.has(patch.coreShape)) this.base.coreShape = 'tree';
      } else if (patch.theme === 'default' && prevTheme !== 'default') {
        if (!VALID_PALETTES.has(patch.palette) && this.base.palette === 'frostPine') this.base.palette = 'cyanAmber';
        if (!VALID_SHAPES.has(patch.coreShape) && this.base.coreShape === 'tree') this.base.coreShape = 'auto';
      }
    }
    if (VALID_SHAPES.has(patch.coreShape)) this.base.coreShape = patch.coreShape;
    if (VALID_PALETTES.has(patch.palette)) this.base.palette = patch.palette;
    if (patch.dwellSeconds !== undefined && Number.isFinite(Number(patch.dwellSeconds))) {
      this.base.dwellSeconds = clamp(Math.round(Number(patch.dwellSeconds)), 4, 30);
    }
    if (patch.clearOverlay === true) {
      this.overlay = null;
      this.clearOverlayTimer();
    }

    this.base.updatedAt = Date.now();
    return this.emit('state', { pulse, cue });
  }

  triggerAction({ cue = null, pulse = true }) {
    const validCue = VALID_CUES.has(cue) ? cue : null;
    return this.emit('action', { pulse: Boolean(pulse), cue: validCue });
  }

  reset() {
    this.overlay = null;
    return this.applyPatch({ mode: 'standby', pulse: true });
  }
}

function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}

module.exports = { PetStateStore, OrbStateStore: PetStateStore, VALID_MODES, VALID_ACCENTS, VALID_SHAPES, VALID_PALETTES, VALID_THEMES, VALID_CUES };
