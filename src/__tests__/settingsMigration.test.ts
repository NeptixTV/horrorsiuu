import { afterEach, describe, expect, it, vi } from 'vitest';

// The saved settings are read from localStorage when the module loads.
function withSaved(saved: Record<string, unknown>) {
  const store: Record<string, string> = { 'goofy-studio-ui': JSON.stringify(saved) };
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store[k] ?? null,
    setItem: (k: string, v: string) => { store[k] = v; },
    removeItem: (k: string) => { delete store[k]; },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('audio settings after 1.5.1', () => {
  it('puts every setting of the sound path back to the clean test build values, keeps the rest', async () => {
    withSaved({
      audioProfile: 4, latencyHint: 'interactive', latencyMs: 250, sampleRate: 48000, audioEngine: 'simple', lookahead: 0.35, outputDeviceId: 'my-device',
      autoStabilize: false, limiter: false, meterFps: 30, outputVolume: 0.8, theme: 'purple', inputDeviceId: 'my-mic',
    });
    const { loadPersisted } = await import('../state/ui');
    expect(loadPersisted()).toMatchObject({
      outputDeviceId: '', latencyHint: 'playback', latencyMs: 0, sampleRate: 0, audioEngine: 'full', lookahead: 0.2, autoStabilize: true, limiter: true, meterFps: 60, audioProfile: 5,
      // not part of the sound path: kept
      outputVolume: 0.8, theme: 'purple', inputDeviceId: 'my-mic',
    });
  });

  it('leaves settings alone once they were migrated (a device picked later stays)', async () => {
    withSaved({ audioProfile: 5, latencyHint: 'interactive', latencyMs: 40, audioEngine: 'simple', lookahead: 0.3, outputDeviceId: 'my-device' });
    const { loadPersisted } = await import('../state/ui');
    expect(loadPersisted()).toMatchObject({ latencyHint: 'interactive', latencyMs: 40, audioEngine: 'simple', lookahead: 0.3, audioProfile: 5, outputDeviceId: 'my-device' });
  });
});
