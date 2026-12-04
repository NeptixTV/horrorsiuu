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

describe('audio settings after 1.4.4', () => {
  it('puts the values the stutter auto-fix raised back to the clean defaults, keeps the output device', async () => {
    withSaved({ audioProfile: 3, latencyHint: 'playback', latencyMs: 250, audioEngine: 'simple', lookahead: 0.35, outputDeviceId: 'my-device', outputVolume: 0.8 });
    const { loadPersisted } = await import('../state/ui');
    const s = loadPersisted();
    expect(s).toMatchObject({ latencyHint: 'playback', latencyMs: 0, audioEngine: 'full', lookahead: 0.2, audioProfile: 4, outputDeviceId: 'my-device', outputVolume: 0.8 });
  });

  it('leaves settings alone once they were migrated', async () => {
    withSaved({ audioProfile: 4, latencyHint: 'interactive', latencyMs: 40, audioEngine: 'simple', lookahead: 0.3 });
    const { loadPersisted } = await import('../state/ui');
    expect(loadPersisted()).toMatchObject({ latencyHint: 'interactive', latencyMs: 40, audioEngine: 'simple', lookahead: 0.3, audioProfile: 4 });
  });
});
