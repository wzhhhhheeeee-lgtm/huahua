export class SoundEffects {
  private context: AudioContext | null = null
  private muted = false

  isMuted(): boolean {
    return this.muted
  }

  toggleMute(): boolean {
    this.muted = !this.muted
    return this.muted
  }

  setMuted(muted: boolean): boolean {
    this.muted = muted
    return this.muted
  }

  playJump(): void {
    this.tone(280, 540, 0.09, 'triangle', 0.08)
  }

  playLand(): void {
    this.tone(150, 85, 0.05, 'sine', 0.06)
  }

  playStitch(): void {
    this.tone(440, 880, 0.14, 'square', 0.06)
  }

  playWaterSplash(): void {
    this.tone(360, 180, 0.11, 'sine', 0.07)
  }

  playXray(): void {
    this.tone(620, 920, 0.14, 'sawtooth', 0.04)
  }

  playFountain(): void {
    this.tone(300, 920, 0.3, 'sine', 0.07)
    this.tone(160, 480, 0.24, 'triangle', 0.035)
  }

  playKey(): void {
    this.tone(660, 990, 0.16, 'triangle', 0.09)
  }

  playShard(): void {
    this.tone(880, 1760, 0.13, 'triangle', 0.07)
    this.tone(1320, 1980, 0.1, 'sine', 0.04)
  }

  playWind(): void {
    this.tone(220, 480, 0.16, 'sawtooth', 0.035)
  }

  playPortal(): void {
    this.tone(523, 1046, 0.28, 'sine', 0.1)
  }

  playFail(): void {
    this.tone(260, 110, 0.2, 'sawtooth', 0.07)
  }

  playSpring(): void {
    this.tone(240, 760, 0.16, 'triangle', 0.09)
  }

  playBoost(): void {
    this.tone(360, 1080, 0.14, 'sawtooth', 0.045)
  }

  playParry(): void {
    this.tone(580, 1280, 0.11, 'square', 0.055)
    this.tone(880, 1480, 0.09, 'triangle', 0.05)
  }

  playBarrel(): void {
    this.tone(180, 90, 0.08, 'square', 0.07)
    this.tone(420, 160, 0.18, 'sawtooth', 0.06)
  }

  playStomp(): void {
    this.tone(420, 180, 0.07, 'square', 0.06)
    this.tone(320, 620, 0.09, 'triangle', 0.07)
  }

  playCrumble(): void {
    this.tone(160, 70, 0.14, 'sawtooth', 0.05)
  }

  playWallJump(): void {
    this.tone(320, 640, 0.09, 'triangle', 0.07)
  }

  dispose(): void {
    if (!this.context) return
    void this.context.close().catch(() => undefined)
    this.context = null
  }

  private tone(
    startFreq: number,
    endFreq: number,
    durationSec: number,
    type: OscillatorType,
    volume: number,
  ): void {
    if (this.muted || typeof window === 'undefined') return
    const ctx = this.ensureContext()
    if (!ctx) return

    try {
      const now = ctx.currentTime
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = type
      osc.frequency.setValueAtTime(startFreq, now)
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + durationSec)
      gain.gain.setValueAtTime(volume, now)
      gain.gain.exponentialRampToValueAtTime(0.001, now + durationSec)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(now)
      osc.stop(now + durationSec)
    } catch {
      // Ignore audio scheduling errors in restricted environments.
    }
  }

  private ensureContext(): AudioContext | null {
    if (this.context) {
      if (this.context.state === 'suspended') {
        void this.context.resume().catch(() => undefined)
      }
      return this.context
    }
    const AudioCtx = window.AudioContext
    if (!AudioCtx) return null
    this.context = new AudioCtx()
    return this.context
  }
}
