import { describe, expect, it } from 'vitest';
import {
  IPC_CHANNELS,
  isBridgeEvent,
  isBridgeResponse,
  parseBridgeLine,
  serializeBridgeRequest,
  type BridgeEvent,
  type BridgeResponse,
} from '../src/shared/ipc-types';
import {
  DEFAULT_SETTINGS,
  WALLPAPER_PRESETS,
  mergeSettings,
} from '../src/shared/settings-schema';

describe('NDJSON Bridge Protocol', () => {
  it('serializes requests with trailing newline and optional params', () => {
    const withParams = serializeBridgeRequest(42, 'audio.setAppVolume', {
      pid: 12840,
      volume: 0.65,
    });
    expect(withParams.endsWith('\n')).toBe(true);
    expect(JSON.parse(withParams)).toEqual({
      id: 42,
      cmd: 'audio.setAppVolume',
      params: { pid: 12840, volume: 0.65 },
    });

    const withoutParams = serializeBridgeRequest(1, 'system.ping');
    expect(withoutParams).toBe('{"id":1,"cmd":"system.ping"}\n');
  });

  it('parses valid success and error bridge responses', () => {
    const okLine = '{"id":42,"ok":true,"result":{"volume":0.65}}\n';
    const parsedOk = parseBridgeLine(okLine);
    expect(parsedOk).not.toBeNull();
    expect(isBridgeResponse(parsedOk)).toBe(true);
    expect(isBridgeEvent(parsedOk)).toBe(false);

    const res = parsedOk as BridgeResponse<{ volume: number }>;
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.id).toBe(42);
      expect(res.result.volume).toBe(0.65);
    }

    const errLine = '{"id":7,"ok":false,"error":"Window not found","code":"ENOENT"}';
    const parsedErr = parseBridgeLine(errLine);
    expect(isBridgeResponse(parsedErr)).toBe(true);
    if (parsedErr && isBridgeResponse(parsedErr) && !parsedErr.ok) {
      expect(parsedErr.error).toBe('Window not found');
      expect(parsedErr.code).toBe('ENOENT');
    }
  });

  it('parses unsolicited push events without id', () => {
    const eventLine = JSON.stringify({
      event: 'window.foreground',
      data: {
        hwnd: '0x001A04B2',
        title: 'Visual Studio Code',
        exe: 'Code.exe',
        pid: 4012,
        isMinimized: false,
        isMaximized: false,
        isFullscreen: false,
        isVisible: true,
        rect: { x: 12, y: 36, w: 942, h: 1032 },
      },
    });

    const parsed = parseBridgeLine(eventLine);
    expect(parsed).not.toBeNull();
    expect(isBridgeEvent(parsed)).toBe(true);
    expect(isBridgeResponse(parsed)).toBe(false);

    const evt = parsed as BridgeEvent<'window.foreground'>;
    expect(evt.event).toBe('window.foreground');
    expect(evt.data.exe).toBe('Code.exe');
    expect(evt.data.rect.w).toBe(942);
  });

  it('rejects malformed, blank, or structurally invalid NDJSON lines', () => {
    expect(parseBridgeLine('')).toBeNull();
    expect(parseBridgeLine('   \r\n')).toBeNull();
    expect(parseBridgeLine('{broken json')).toBeNull();
    expect(parseBridgeLine('{"hello":"world"}')).toBeNull();
    // Event with an `id` field is invalid by protocol spec
    expect(parseBridgeLine('{"id":1,"event":"media.changed","data":{}}')).toBeNull();
    // Response with ok:false missing error string is invalid
    expect(parseBridgeLine('{"id":2,"ok":false}')).toBeNull();
    // Response with ok:true missing result key is invalid
    expect(parseBridgeLine('{"id":3,"ok":true}')).toBeNull();
  });

  it('ensures every IPC channel constant is unique and namespaced', () => {
    const values = Object.values(IPC_CHANNELS);
    const unique = new Set(values);
    expect(unique.size).toBe(values.length);
    for (const ch of values) {
      expect(ch.startsWith('oos:')).toBe(true);
    }
  });
});

describe('OosSettings schema & mergeSettings', () => {
  it('provides atmospheric twilight wallpaper presets matching default preset id', () => {
    expect(WALLPAPER_PRESETS.length).toBeGreaterThanOrEqual(4);
    const defaultPreset = WALLPAPER_PRESETS.find(
      (p) => p.id === DEFAULT_SETTINGS.wallpaperPresetId
    );
    expect(defaultPreset).toBeDefined();
    expect(defaultPreset?.luminance).toBeLessThan(0.3);
  });

  it('deep-merges nested sections without mutating defaults and clamps numeric bounds', () => {
    const merged = mergeSettings(DEFAULT_SETTINGS, {
      glassBlurPx: 999,
      glassAlpha: 0.05,
      defaultSplitRatio: 10,
      hooks: { interceptAltTab: false },
      ambientSound: { enabled: true, volume: 2.5 },
    });

    expect(merged.glassBlurPx).toBe(64);
    expect(merged.glassAlpha).toBe(0.35);
    expect(merged.defaultSplitRatio).toBe(25);
    expect(merged.hooks.interceptAltTab).toBe(false);
    expect(merged.hooks.interceptSoloWin).toBe(true);
    expect(merged.ambientSound.enabled).toBe(true);
    expect(merged.ambientSound.volume).toBe(1);
    expect(merged.ambientSound.preset).toBe('rain');

    // Original defaults remain untouched
    expect(DEFAULT_SETTINGS.hooks.interceptAltTab).toBe(true);
    expect(DEFAULT_SETTINGS.ambientSound.enabled).toBe(false);
  });
});
