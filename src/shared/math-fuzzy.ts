// ============================================================================
// Pure Fuzzy Search
// ============================================================================

export interface FuzzyMatchResult {
  matched: boolean;
  score: number;
  indices: number[];
}

export interface FuzzyFilterHit<T> {
  item: T;
  score: number;
  indices: number[];
}

const WORD_SEPARATORS = new Set([' ', '-', '_', '/', '\\', '.', ':']);

function isUpper(ch: string): boolean {
  return ch >= 'A' && ch <= 'Z';
}

function isLower(ch: string): boolean {
  return ch >= 'a' && ch <= 'z';
}

function isBoundary(target: string, idx: number): number {
  if (idx === 0) return 36;
  const prev = target[idx - 1];
  if (WORD_SEPARATORS.has(prev)) return 30;
  if (isLower(prev) && isUpper(target[idx])) return 26;
  return 0;
}

/**
 * Case-insensitive subsequence fuzzy matcher using optimal dynamic programming
 * so word-boundary acronyms (e.g. `vsc` -> `Visual Studio Code`), camelCase
 * boundaries, exact/prefix matches, and consecutive streaks always win.
 */
export function fuzzyMatch(query: string, target: string): FuzzyMatchResult {
  const q = query.trim();
  if (q.length === 0) {
    return { matched: true, score: 0, indices: [] };
  }
  if (target.length === 0 || q.length > target.length) {
    return { matched: false, score: -1, indices: [] };
  }

  const qLower = q.toLowerCase();
  const tLower = target.toLowerCase();

  if (tLower === qLower) {
    const indices = Array.from({ length: target.length }, (_, i) => i);
    return { matched: true, score: 1000 + target.length * 10, indices };
  }

  const qLen = qLower.length;
  const tLen = tLower.length;

  // Quick subsequence feasibility check before DP
  {
    let qi = 0;
    for (let ti = 0; ti < tLen && qi < qLen; ti++) {
      if (tLower[ti] === qLower[qi]) qi += 1;
    }
    if (qi !== qLen) {
      return { matched: false, score: -1, indices: [] };
    }
  }

  const NEG_INF = -1e9;
  // dp[qi][ti] = best score matching q[0..qi] ending at target[ti]
  const dp: number[][] = Array.from({ length: qLen }, () =>
    new Array<number>(tLen).fill(NEG_INF)
  );
  const parent: number[][] = Array.from({ length: qLen }, () =>
    new Array<number>(tLen).fill(-1)
  );
  const streak: number[][] = Array.from({ length: qLen }, () =>
    new Array<number>(tLen).fill(0)
  );

  for (let ti = 0; ti < tLen; ti++) {
    if (tLower[ti] === qLower[0]) {
      const boundary = isBoundary(target, ti);
      const caseBonus = target[ti] === q[0] ? 2 : 0;
      const leadPenalty = Math.min(18, ti * 2);
      dp[0][ti] = 10 + boundary + caseBonus - leadPenalty;
      streak[0][ti] = 1;
    }
  }

  for (let qi = 1; qi < qLen; qi++) {
    for (let ti = qi; ti < tLen; ti++) {
      if (tLower[ti] !== qLower[qi]) continue;

      const boundary = isBoundary(target, ti);
      const caseBonus = target[ti] === q[qi] ? 2 : 0;
      let bestPrevScore = NEG_INF;
      let bestPrevIdx = -1;
      let bestStreak = 1;

      for (let prevTi = qi - 1; prevTi < ti; prevTi++) {
        const prevScore = dp[qi - 1][prevTi];
        if (prevScore <= NEG_INF / 2) continue;

        let transition = 10 + boundary + caseBonus;
        let nextStreak = 1;

        if (prevTi === ti - 1) {
          nextStreak = streak[qi - 1][prevTi] + 1;
          transition += 18 + nextStreak * 4;
        } else {
          const gap = ti - prevTi - 1;
          // Smaller gap penalty when landing cleanly on a word/camelCase boundary
          transition -= boundary > 0 ? Math.min(6, Math.floor(gap * 0.5)) : Math.min(16, gap * 2);
        }

        const candidate = prevScore + transition;
        if (candidate > bestPrevScore) {
          bestPrevScore = candidate;
          bestPrevIdx = prevTi;
          bestStreak = nextStreak;
        }
      }

      if (bestPrevIdx !== -1) {
        dp[qi][ti] = bestPrevScore;
        parent[qi][ti] = bestPrevIdx;
        streak[qi][ti] = bestStreak;
      }
    }
  }

  let bestEndIdx = -1;
  let bestScore = NEG_INF;
  for (let ti = qLen - 1; ti < tLen; ti++) {
    if (dp[qLen - 1][ti] > bestScore) {
      bestScore = dp[qLen - 1][ti];
      bestEndIdx = ti;
    }
  }

  if (bestEndIdx === -1) {
    return { matched: false, score: -1, indices: [] };
  }

  // Reconstruct optimal matched indices
  const indices = new Array<number>(qLen);
  let cur = bestEndIdx;
  for (let qi = qLen - 1; qi >= 0; qi--) {
    indices[qi] = cur;
    cur = parent[qi][cur];
  }

  let finalScore = bestScore;

  // Full acronym bonus when every matched character lands on a start/word/camelCase boundary
  if (qLen >= 2 && indices.every((idx) => isBoundary(target, idx) > 0)) {
    finalScore += 35;
  }

  // Prefix bonus
  if (tLower.startsWith(qLower)) {
    finalScore += 140;
  }

  // Contiguous substring bonus
  const subIdx = tLower.indexOf(qLower);
  if (subIdx >= 0) {
    finalScore += 50 - Math.min(30, subIdx);
  }

  // Mild compactness tie-breaker
  finalScore -= Math.min(24, Math.floor((tLen - qLen) * 0.4));

  return {
    matched: true,
    score: Math.max(1, Math.round(finalScore)),
    indices,
  };
}

export function fuzzyScore(query: string, target: string): number {
  return fuzzyMatch(query, target).score;
}

export function fuzzyFilter<T>(
  items: readonly T[],
  query: string,
  getText: (item: T) => string | readonly string[]
): FuzzyFilterHit<T>[] {
  const q = query.trim();
  if (q.length === 0) {
    return items.map((item) => ({ item, score: 0, indices: [] }));
  }

  const hits: Array<FuzzyFilterHit<T> & { originalIndex: number }> = [];

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const fields = getText(item);
    const list = typeof fields === 'string' ? [fields] : fields;

    let best: FuzzyMatchResult | null = null;
    for (let f = 0; f < list.length; f++) {
      const res = fuzzyMatch(q, list[f]);
      if (res.matched) {
        // Primary field gets full score + priority; secondary fields (category/tags/path) are down-weighted
        const weightedScore =
          f === 0 ? res.score + 200 : Math.max(1, Math.round(res.score * 0.35));
        if (!best || weightedScore > best.score) {
          best = { matched: true, score: weightedScore, indices: res.indices };
        }
      }
    }

    if (best) {
      hits.push({
        item,
        score: best.score,
        indices: best.indices,
        originalIndex: i,
      });
    }
  }

  hits.sort((a, b) => b.score - a.score || a.originalIndex - b.originalIndex);
  return hits.map(({ item, score, indices }) => ({ item, score, indices }));
}

// ============================================================================
// Safe Recursive-Descent Math Evaluator & Unit Converter (Zero eval/Function)
// ============================================================================

export type MathEvalResult =
  | {
      ok: true;
      value: number;
      formatted: string;
      unit?: string;
      expression: string;
    }
  | {
      ok: false;
      error: string;
    };

type TokenType =
  | 'number'
  | 'ident'
  | 'op'
  | 'lparen'
  | 'rparen'
  | 'comma'
  | 'percent'
  | 'eof';

interface Token {
  type: TokenType;
  value: string;
  pos: number;
}

const CONSTANTS: Record<string, number> = {
  pi: Math.PI,
  e: Math.E,
  tau: Math.PI * 2,
  phi: (1 + Math.sqrt(5)) / 2,
};

const FUNCTIONS: Record<string, (...args: number[]) => number> = {
  sqrt: (x) => Math.sqrt(x),
  cbrt: (x) => Math.cbrt(x),
  sin: (x) => Math.sin(x),
  cos: (x) => Math.cos(x),
  tan: (x) => Math.tan(x),
  asin: (x) => Math.asin(x),
  acos: (x) => Math.acos(x),
  atan: (x) => Math.atan(x),
  log: (x) => Math.log10(x),
  log10: (x) => Math.log10(x),
  log2: (x) => Math.log2(x),
  ln: (x) => Math.log(x),
  abs: (x) => Math.abs(x),
  floor: (x) => Math.floor(x),
  ceil: (x) => Math.ceil(x),
  round: (x) => Math.round(x),
  exp: (x) => Math.exp(x),
  min: (...xs) => Math.min(...xs),
  max: (...xs) => Math.max(...xs),
  pow: (a, b) => Math.pow(a, b),
};

interface UnitDef {
  group: 'length' | 'mass' | 'css' | 'data' | 'time' | 'volume' | 'angle';
  toBase: number;
  label: string;
}

const LINEAR_UNITS: Record<string, UnitDef> = {
  // Length (base: meters)
  mm: { group: 'length', toBase: 0.001, label: 'mm' },
  cm: { group: 'length', toBase: 0.01, label: 'cm' },
  m: { group: 'length', toBase: 1, label: 'm' },
  km: { group: 'length', toBase: 1000, label: 'km' },
  in: { group: 'length', toBase: 0.0254, label: 'in' },
  inch: { group: 'length', toBase: 0.0254, label: 'in' },
  inches: { group: 'length', toBase: 0.0254, label: 'in' },
  ft: { group: 'length', toBase: 0.3048, label: 'ft' },
  feet: { group: 'length', toBase: 0.3048, label: 'ft' },
  yd: { group: 'length', toBase: 0.9144, label: 'yd' },
  mi: { group: 'length', toBase: 1609.344, label: 'mi' },
  mile: { group: 'length', toBase: 1609.344, label: 'mi' },
  miles: { group: 'length', toBase: 1609.344, label: 'mi' },

  // Mass (base: grams)
  mg: { group: 'mass', toBase: 0.001, label: 'mg' },
  g: { group: 'mass', toBase: 1, label: 'g' },
  kg: { group: 'mass', toBase: 1000, label: 'kg' },
  oz: { group: 'mass', toBase: 28.349523125, label: 'oz' },
  lb: { group: 'mass', toBase: 453.59237, label: 'lb' },
  lbs: { group: 'mass', toBase: 453.59237, label: 'lb' },
  t: { group: 'mass', toBase: 1_000_000, label: 't' },

  // CSS / Typography (base: px, 1rem = 16px, 1pt = 4/3 px)
  px: { group: 'css', toBase: 1, label: 'px' },
  rem: { group: 'css', toBase: 16, label: 'rem' },
  em: { group: 'css', toBase: 16, label: 'em' },
  pt: { group: 'css', toBase: 4 / 3, label: 'pt' },

  // Digital data (base: bytes, binary 1024)
  b: { group: 'data', toBase: 1, label: 'B' },
  kb: { group: 'data', toBase: 1024, label: 'KB' },
  mb: { group: 'data', toBase: 1024 ** 2, label: 'MB' },
  gb: { group: 'data', toBase: 1024 ** 3, label: 'GB' },
  tb: { group: 'data', toBase: 1024 ** 4, label: 'TB' },

  // Time (base: seconds)
  ms: { group: 'time', toBase: 0.001, label: 'ms' },
  s: { group: 'time', toBase: 1, label: 's' },
  sec: { group: 'time', toBase: 1, label: 's' },
  min: { group: 'time', toBase: 60, label: 'min' },
  h: { group: 'time', toBase: 3600, label: 'h' },
  hr: { group: 'time', toBase: 3600, label: 'h' },
  hrs: { group: 'time', toBase: 3600, label: 'h' },
  d: { group: 'time', toBase: 86400, label: 'd' },
  day: { group: 'time', toBase: 86400, label: 'd' },
  days: { group: 'time', toBase: 86400, label: 'd' },

  // Volume (base: ml)
  ml: { group: 'volume', toBase: 1, label: 'ml' },
  l: { group: 'volume', toBase: 1000, label: 'L' },
  cup: { group: 'volume', toBase: 236.5882365, label: 'cup' },
  cups: { group: 'volume', toBase: 236.5882365, label: 'cup' },
  floz: { group: 'volume', toBase: 29.5735295625, label: 'fl oz' },
  gal: { group: 'volume', toBase: 3785.411784, label: 'gal' },

  // Angle (base: radians)
  rad: { group: 'angle', toBase: 1, label: 'rad' },
  deg: { group: 'angle', toBase: Math.PI / 180, label: 'deg' },
};

const TEMP_ALIASES: Record<string, 'C' | 'F' | 'K'> = {
  c: 'C',
  '°c': 'C',
  celsius: 'C',
  f: 'F',
  '°f': 'F',
  fahrenheit: 'F',
  k: 'K',
  kelvin: 'K',
};

function convertUnits(
  value: number,
  fromRaw: string,
  toRaw: string
): { value: number; unit: string } | null {
  const from = fromRaw.toLowerCase();
  const to = toRaw.toLowerCase();

  const tempFrom = TEMP_ALIASES[from];
  const tempTo = TEMP_ALIASES[to];
  if (tempFrom && tempTo) {
    let celsius: number;
    if (tempFrom === 'C') celsius = value;
    else if (tempFrom === 'F') celsius = ((value - 32) * 5) / 9;
    else celsius = value - 273.15;

    let result: number;
    if (tempTo === 'C') result = celsius;
    else if (tempTo === 'F') result = (celsius * 9) / 5 + 32;
    else result = celsius + 273.15;

    const unitLabel = tempTo === 'K' ? 'K' : `°${tempTo}`;
    return { value: result, unit: unitLabel };
  }

  const uFrom = LINEAR_UNITS[from];
  const uTo = LINEAR_UNITS[to];
  if (!uFrom || !uTo || uFrom.group !== uTo.group) {
    return null;
  }

  const baseVal = value * uFrom.toBase;
  return {
    value: baseVal / uTo.toBase,
    unit: uTo.label,
  };
}

function formatNumber(n: number): string {
  if (!Number.isFinite(n)) return String(n);
  if (Object.is(n, -0)) return '0';

  // Eliminate tiny floating-point representation noise (e.g. 0.1 + 0.2)
  const rounded = Number(n.toPrecision(12));
  if (Math.abs(rounded) >= 1e12 || (Math.abs(rounded) > 0 && Math.abs(rounded) < 1e-7)) {
    return rounded.toExponential(6).replace(/\.?0+e/, 'e');
  }
  const fixed = rounded.toFixed(10).replace(/\.?0+$/, '');
  return fixed === '-0' ? '0' : fixed;
}

function tokenize(input: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;

  while (i < input.length) {
    const ch = input[i];

    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }

    // Unicode math symbols normalization
    if (ch === 'π') {
      tokens.push({ type: 'ident', value: 'pi', pos: i });
      i += 1;
      continue;
    }
    if (ch === '×') {
      tokens.push({ type: 'op', value: '*', pos: i });
      i += 1;
      continue;
    }
    if (ch === '÷') {
      tokens.push({ type: 'op', value: '/', pos: i });
      i += 1;
      continue;
    }
    if (ch === '−') {
      tokens.push({ type: 'op', value: '-', pos: i });
      i += 1;
      continue;
    }

    // Number literal (with optional decimal and scientific notation like 1e-3)
    if ((ch >= '0' && ch <= '9') || (ch === '.' && i + 1 < input.length && input[i + 1] >= '0' && input[i + 1] <= '9')) {
      const start = i;
      let hasDot = false;
      while (i < input.length) {
        const c = input[i];
        if (c >= '0' && c <= '9') {
          i += 1;
        } else if (c === '.' && !hasDot) {
          hasDot = true;
          i += 1;
        } else if (c === '_') {
          i += 1;
        } else {
          break;
        }
      }
      // Optional scientific notation: only if followed by optional +/- and digit
      if (i < input.length && (input[i] === 'e' || input[i] === 'E')) {
        const next = input[i + 1];
        const next2 = input[i + 2];
        if (
          (next >= '0' && next <= '9') ||
          ((next === '+' || next === '-') && next2 >= '0' && next2 <= '9')
        ) {
          i += 1;
          if (input[i] === '+' || input[i] === '-') i += 1;
          while (i < input.length && input[i] >= '0' && input[i] <= '9') {
            i += 1;
          }
        }
      }
      tokens.push({
        type: 'number',
        value: input.slice(start, i).replace(/_/g, ''),
        pos: start,
      });
      continue;
    }

    // Identifier (function or constant)
    if ((ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z')) {
      const start = i;
      while (
        i < input.length &&
        ((input[i] >= 'a' && input[i] <= 'z') ||
          (input[i] >= 'A' && input[i] <= 'Z') ||
          (input[i] >= '0' && input[i] <= '9'))
      ) {
        i += 1;
      }
      tokens.push({
        type: 'ident',
        value: input.slice(start, i).toLowerCase(),
        pos: start,
      });
      continue;
    }

    // Operators
    if (ch === '*' && input[i + 1] === '*') {
      tokens.push({ type: 'op', value: '^', pos: i });
      i += 2;
      continue;
    }
    if (ch === '+' || ch === '-' || ch === '*' || ch === '/' || ch === '^') {
      tokens.push({ type: 'op', value: ch, pos: i });
      i += 1;
      continue;
    }
    if (ch === '%') {
      tokens.push({ type: 'percent', value: '%', pos: i });
      i += 1;
      continue;
    }
    if (ch === '(') {
      tokens.push({ type: 'lparen', value: '(', pos: i });
      i += 1;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'rparen', value: ')', pos: i });
      i += 1;
      continue;
    }
    if (ch === ',') {
      tokens.push({ type: 'comma', value: ',', pos: i });
      i += 1;
      continue;
    }

    throw new Error(`Unexpected character "${ch}" at position ${i}`);
  }

  tokens.push({ type: 'eof', value: '', pos: input.length });
  return tokens;
}

class MathParser {
  private pos = 0;

  constructor(private readonly tokens: Token[]) {}

  private peek(): Token {
    return this.tokens[this.pos];
  }

  private next(): Token {
    return this.tokens[this.pos++];
  }

  parse(): number {
    const val = this.parseAddSub();
    if (this.peek().type !== 'eof') {
      throw new Error(`Unexpected token "${this.peek().value}"`);
    }
    return val;
  }

  private parseAddSub(): number {
    let left = this.parseMulDiv();
    while (this.peek().type === 'op' && (this.peek().value === '+' || this.peek().value === '-')) {
      const op = this.next().value;
      const rightStartPos = this.pos;
      const right = this.parseMulDiv();
      // Support natural percentage addition/subtraction: e.g. 200 + 15% => 230
      const endedWithPercent =
        this.pos > rightStartPos && this.tokens[this.pos - 1]?.type === 'percent';
      if (endedWithPercent) {
        left = op === '+' ? left + left * right : left - left * right;
      } else {
        left = op === '+' ? left + right : left - right;
      }
    }
    return left;
  }

  private parseMulDiv(): number {
    let left = this.parseUnary();
    while (true) {
      const tok = this.peek();
      if (tok.type === 'op' && (tok.value === '*' || tok.value === '/')) {
        this.next();
        const right = this.parseUnary();
        if (tok.value === '/') {
          if (right === 0) throw new Error('Division by zero');
          left /= right;
        } else {
          left *= right;
        }
      } else if (
        tok.type === 'percent' &&
        this.canStartPrimary(this.tokens[this.pos + 1])
      ) {
        // Modulo operator: `10 % 3`
        this.next();
        const right = this.parseUnary();
        if (right === 0) throw new Error('Modulo by zero');
        left %= right;
      } else if (tok.type === 'lparen' || tok.type === 'ident') {
        // Implicit multiplication: `2pi`, `3(4+5)`, `(2)(3)`, `2sqrt(9)`
        const right = this.parsePower();
        left *= right;
      } else {
        break;
      }
    }
    return left;
  }

  private canStartPrimary(tok: Token | undefined): boolean {
    if (!tok) return false;
    return (
      tok.type === 'number' ||
      tok.type === 'ident' ||
      tok.type === 'lparen' ||
      (tok.type === 'op' && (tok.value === '+' || tok.value === '-'))
    );
  }

  private parseUnary(): number {
    const tok = this.peek();
    if (tok.type === 'op' && (tok.value === '+' || tok.value === '-')) {
      this.next();
      const val = this.parseUnary();
      return tok.value === '-' ? -val : val;
    }
    return this.parsePower();
  }

  private parsePower(): number {
    const base = this.parsePostfix();
    if (this.peek().type === 'op' && this.peek().value === '^') {
      this.next();
      // Right-associative exponentiation, allowing unary sign on exponent (e.g. 2^-3)
      const exponent = this.parseUnary();
      return Math.pow(base, exponent);
    }
    return base;
  }

  private parsePostfix(): number {
    let value = this.parsePrimary();
    while (
      this.peek().type === 'percent' &&
      !this.canStartPrimary(this.tokens[this.pos + 1])
    ) {
      this.next();
      value /= 100;
    }
    return value;
  }

  private parsePrimary(): number {
    const tok = this.peek();

    if (tok.type === 'number') {
      this.next();
      const n = Number(tok.value);
      if (!Number.isFinite(n)) throw new Error(`Invalid number "${tok.value}"`);
      return n;
    }

    if (tok.type === 'ident') {
      this.next();
      if (this.peek().type === 'lparen') {
        const fn = FUNCTIONS[tok.value];
        if (!fn) throw new Error(`Unknown function "${tok.value}"`);
        this.next(); // '('
        const args: number[] = [];
        if (this.peek().type !== 'rparen') {
          args.push(this.parseAddSub());
          while (this.peek().type === 'comma') {
            this.next();
            args.push(this.parseAddSub());
          }
        }
        if (this.peek().type !== 'rparen') {
          throw new Error(`Expected ")" after arguments to ${tok.value}`);
        }
        this.next(); // ')'
        if (args.length === 0) {
          throw new Error(`Function "${tok.value}" requires at least one argument`);
        }
        return fn(...args);
      }

      if (tok.value in CONSTANTS) {
        return CONSTANTS[tok.value];
      }
      throw new Error(`Unknown identifier "${tok.value}"`);
    }

    if (tok.type === 'lparen') {
      this.next();
      const inner = this.parseAddSub();
      if (this.peek().type !== 'rparen') {
        throw new Error('Mismatched parenthesis: expected ")"');
      }
      this.next();
      return inner;
    }

    throw new Error(`Unexpected token "${tok.value || 'end of input'}"`);
  }
}

function evalPureExpression(expr: string): number {
  const tokens = tokenize(expr);
  const parser = new MathParser(tokens);
  const value = parser.parse();
  if (!Number.isFinite(value)) {
    throw new Error('Result is not a finite number');
  }
  return value;
}

/**
 * Safely evaluates arithmetic expressions, math functions, percentages, and unit
 * conversions without using `eval` or `new Function`.
 */
export function evaluateMath(rawInput: string): MathEvalResult {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { ok: false, error: 'Empty expression' };
  }

  // Strip optional leading '=' (e.g., "= 2 + 2")
  const expression = trimmed.startsWith('=') ? trimmed.slice(1).trim() : trimmed;
  if (!expression) {
    return { ok: false, error: 'Empty expression' };
  }

  // Pattern 1: "X% of Y" (e.g. "15% of 240")
  const pctOfMatch = /^(.+?)\s*%\s+of\s+(.+)$/i.exec(expression);
  if (pctOfMatch) {
    try {
      const pct = evalPureExpression(pctOfMatch[1]);
      const base = evalPureExpression(pctOfMatch[2]);
      const value = (pct / 100) * base;
      return {
        ok: true,
        value,
        formatted: formatNumber(value),
        expression,
      };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Invalid percentage expression',
      };
    }
  }

  // Pattern 2: Unit conversion "<expr> <fromUnit> to|in <toUnit>"
  const unitMatch =
    /^(.+?)\s*(°?[a-zA-Z]+)\s+(?:to|in)\s+(°?[a-zA-Z]+)$/i.exec(expression);
  if (unitMatch) {
    const [, exprPart, fromUnit, toUnit] = unitMatch;
    try {
      const numVal = evalPureExpression(exprPart);
      const converted = convertUnits(numVal, fromUnit, toUnit);
      if (converted) {
        return {
          ok: true,
          value: converted.value,
          formatted: `${formatNumber(converted.value)} ${converted.unit}`,
          unit: converted.unit,
          expression,
        };
      }
      return {
        ok: false,
        error: `Unsupported unit conversion: ${fromUnit} to ${toUnit}`,
      };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Invalid unit expression',
      };
    }
  }

  // Pattern 3: Pure arithmetic / scientific expression
  try {
    const value = evalPureExpression(expression);
    return {
      ok: true,
      value,
      formatted: formatNumber(value),
      expression,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Invalid expression',
    };
  }
}
