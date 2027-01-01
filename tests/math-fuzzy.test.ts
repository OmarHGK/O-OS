import { describe, expect, it } from 'vitest';
import {
  evaluateMath,
  fuzzyFilter,
  fuzzyMatch,
  fuzzyScore,
} from '../src/shared/math-fuzzy';

describe('fuzzyMatch & fuzzyScore', () => {
  it('matches empty query with neutral score 0', () => {
    const res = fuzzyMatch('', 'Visual Studio Code');
    expect(res).toEqual({ matched: true, score: 0, indices: [] });
    expect(fuzzyScore('', 'Visual Studio Code')).toBe(0);
  });

  it('rejects non-matching subsequences', () => {
    expect(fuzzyMatch('xyz', 'Visual Studio Code')).toEqual({
      matched: false,
      score: -1,
      indices: [],
    });
    expect(fuzzyMatch('longerquery', 'short').matched).toBe(false);
    expect(fuzzyScore('zzz', 'Finder')).toBe(-1);
  });

  it('ranks exact > prefix > word-boundary acronym > scattered subsequence', () => {
    const exact = fuzzyScore('code', 'Code');
    const prefix = fuzzyScore('code', 'Code Editor');
    const acronym = fuzzyScore('vsc', 'Visual Studio Code');
    const scattered = fuzzyScore('vsc', 'Advance System Care');

    expect(exact).toBeGreaterThan(prefix);
    expect(prefix).toBeGreaterThan(0);
    expect(acronym).toBeGreaterThan(scattered);
  });

  it('captures exact matched character indices for highlighting', () => {
    const res = fuzzyMatch('vsc', 'Visual Studio Code');
    expect(res.matched).toBe(true);
    expect(res.indices).toEqual([0, 7, 14]);
  });

  it('rewards camelCase boundaries', () => {
    const camel = fuzzyScore('am', 'ActivityMonitor');
    const mid = fuzzyScore('am', 'Parameter');
    expect(camel).toBeGreaterThan(mid);
  });
});

describe('fuzzyFilter', () => {
  const apps = [
    { id: '1', name: 'Spotify', category: 'Media' },
    { id: '2', name: 'Visual Studio Code', category: 'Developer' },
    { id: '3', name: 'System Settings', category: 'Utility' },
    { id: '4', name: 'O-OS Finder', category: 'Files' },
    { id: '5', name: 'Calculator', category: 'Utility' },
  ];

  it('returns all items when query is blank', () => {
    const hits = fuzzyFilter(apps, '   ', (a) => a.name);
    expect(hits.map((h) => h.item.id)).toEqual(['1', '2', '3', '4', '5']);
  });

  it('filters and ranks multi-field candidates', () => {
    const hits = fuzzyFilter(apps, 'dev', (a) => [a.name, a.category]);
    expect(hits.length).toBe(1);
    expect(hits[0].item.name).toBe('Visual Studio Code');
  });

  it('ranks primary name match ahead of secondary category match', () => {
    const items = [
      { name: 'Notes', tags: 'media' },
      { name: 'Media Player', tags: 'audio' },
    ];
    const hits = fuzzyFilter(items, 'media', (x) => [x.name, x.tags]);
    expect(hits[0].item.name).toBe('Media Player');
  });
});

describe('evaluateMath — arithmetic & precedence', () => {
  it('evaluates basic arithmetic with standard precedence', () => {
    const r1 = evaluateMath('2 + 3 * 4');
    expect(r1.ok).toBe(true);
    if (r1.ok) {
      expect(r1.value).toBe(14);
      expect(r1.formatted).toBe('14');
    }

    const r2 = evaluateMath('(2 + 3) * (10 - 4) / 3');
    expect(r2.ok).toBe(true);
    if (r2.ok) expect(r2.value).toBe(10);
  });

  it('handles right-associative exponentiation and unary minus', () => {
    const r1 = evaluateMath('2^3^2');
    expect(r1.ok && r1.value).toBe(512);

    const r2 = evaluateMath('-5^2');
    expect(r2.ok && r2.value).toBe(-25);

    const r3 = evaluateMath('(-5)^2');
    expect(r3.ok && r3.value).toBe(25);

    const r4 = evaluateMath('2**-3');
    expect(r4.ok && r4.value).toBeCloseTo(0.125, 10);
  });

  it('eliminates IEEE-754 floating noise in formatted output', () => {
    const r = evaluateMath('0.1 + 0.2');
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.formatted).toBe('0.3');
    }
  });

  it('supports implicit multiplication and unicode operators', () => {
    const r1 = evaluateMath('2(3 + 4)');
    expect(r1.ok && r1.value).toBe(14);

    const r2 = evaluateMath('6 × 7 ÷ 2');
    expect(r2.ok && r2.value).toBe(21);

    const r3 = evaluateMath('= 3(4 + 1)');
    expect(r3.ok && r3.value).toBe(15);
  });
});

describe('evaluateMath — functions, constants & percentages', () => {
  it('supports built-in math functions and constants', () => {
    const r1 = evaluateMath('sqrt(144) + abs(-8)');
    expect(r1.ok && r1.value).toBe(20);

    const r2 = evaluateMath('sin(pi / 2) + cos(0)');
    expect(r2.ok).toBe(true);
    if (r2.ok) expect(r2.value).toBeCloseTo(2, 10);

    const r3 = evaluateMath('log(1000) + ln(e)');
    expect(r3.ok).toBe(true);
    if (r3.ok) expect(r3.value).toBeCloseTo(4, 10);

    const r4 = evaluateMath('max(3, 9, 5) + min(10, 4)');
    expect(r4.ok && r4.value).toBe(13);

    const r5 = evaluateMath('tan(0)');
    expect(r5.ok && r5.value).toBe(0);
  });

  it('supports percentages and modulo', () => {
    const r1 = evaluateMath('50%');
    expect(r1.ok && r1.value).toBe(0.5);

    const r2 = evaluateMath('200 + 15%');
    expect(r2.ok && r2.value).toBe(230);

    const r3 = evaluateMath('15% of 240');
    expect(r3.ok && r3.value).toBe(36);

    const r4 = evaluateMath('10 % 3');
    expect(r4.ok && r4.value).toBe(1);
  });
});

describe('evaluateMath — unit conversions', () => {
  it('converts length, mass, temperature, CSS, and data units', () => {
    const kmToMi = evaluateMath('10 km to mi');
    expect(kmToMi.ok).toBe(true);
    if (kmToMi.ok) {
      expect(kmToMi.value).toBeCloseTo(6.2137119, 5);
      expect(kmToMi.unit).toBe('mi');
    }

    const cToF = evaluateMath('100 c to f');
    expect(cToF.ok).toBe(true);
    if (cToF.ok) {
      expect(cToF.value).toBe(212);
      expect(cToF.formatted).toBe('212 °F');
    }

    const fToC = evaluateMath('32 f in c');
    expect(fToC.ok && fToC.value).toBe(0);

    const kgToLb = evaluateMath('10 kg to lb');
    expect(kgToLb.ok).toBe(true);
    if (kgToLb.ok) expect(kgToLb.value).toBeCloseTo(22.046226, 4);

    const pxToRem = evaluateMath('24 px to rem');
    expect(pxToRem.ok).toBe(true);
    if (pxToRem.ok) {
      expect(pxToRem.value).toBe(1.5);
      expect(pxToRem.formatted).toBe('1.5 rem');
    }

    const gbToMb = evaluateMath('2 gb to mb');
    expect(gbToMb.ok && gbToMb.value).toBe(2048);
  });

  it('rejects incompatible unit conversions cleanly', () => {
    const bad = evaluateMath('10 km to kg');
    expect(bad.ok).toBe(false);
  });
});

describe('evaluateMath — safety & error handling', () => {
  it('handles division by zero, mismatched parens, and unknown identifiers safely', () => {
    expect(evaluateMath('10 / 0').ok).toBe(false);
    expect(evaluateMath('(1 + 2').ok).toBe(false);
    expect(evaluateMath('process.exit(1)').ok).toBe(false);
    expect(evaluateMath('globalThis').ok).toBe(false);
    expect(evaluateMath('').ok).toBe(false);
  });
});
