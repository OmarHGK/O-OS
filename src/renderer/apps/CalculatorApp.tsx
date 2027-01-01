import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  Copy,
  Delete,
  History,
  Trash2,
} from 'lucide-react';
import { evaluateMath } from '@shared/math-fuzzy';
import { TrafficLights, copyToClipboard } from './shared';

type CalcMode = 'basic' | 'scientific' | 'converter';

interface HistoryEntry {
  id: string;
  expression: string;
  result: string;
}

type ConverterCategoryId = 'length' | 'mass' | 'temperature' | 'data' | 'css';

interface ConverterCategory {
  id: ConverterCategoryId;
  label: string;
  units: ReadonlyArray<{ code: string; label: string }>;
  defaultFrom: string;
  defaultTo: string;
  defaultValue: string;
}

const CONVERTER_CATEGORIES: readonly ConverterCategory[] = [
  {
    id: 'length',
    label: 'Length',
    units: [
      { code: 'mm', label: 'Millimeters (mm)' },
      { code: 'cm', label: 'Centimeters (cm)' },
      { code: 'm', label: 'Meters (m)' },
      { code: 'km', label: 'Kilometers (km)' },
      { code: 'in', label: 'Inches (in)' },
      { code: 'ft', label: 'Feet (ft)' },
      { code: 'yd', label: 'Yards (yd)' },
      { code: 'mi', label: 'Miles (mi)' },
    ],
    defaultFrom: 'km',
    defaultTo: 'mi',
    defaultValue: '10',
  },
  {
    id: 'mass',
    label: 'Mass',
    units: [
      { code: 'mg', label: 'Milligrams (mg)' },
      { code: 'g', label: 'Grams (g)' },
      { code: 'kg', label: 'Kilograms (kg)' },
      { code: 'oz', label: 'Ounces (oz)' },
      { code: 'lb', label: 'Pounds (lb)' },
      { code: 't', label: 'Metric Tons (t)' },
    ],
    defaultFrom: 'kg',
    defaultTo: 'lb',
    defaultValue: '75',
  },
  {
    id: 'temperature',
    label: 'Temp',
    units: [
      { code: 'C', label: 'Celsius (°C)' },
      { code: 'F', label: 'Fahrenheit (°F)' },
      { code: 'K', label: 'Kelvin (K)' },
    ],
    defaultFrom: 'C',
    defaultTo: 'F',
    defaultValue: '24',
  },
  {
    id: 'data',
    label: 'Data',
    units: [
      { code: 'B', label: 'Bytes (B)' },
      { code: 'KB', label: 'Kilobytes (KB)' },
      { code: 'MB', label: 'Megabytes (MB)' },
      { code: 'GB', label: 'Gigabytes (GB)' },
      { code: 'TB', label: 'Terabytes (TB)' },
    ],
    defaultFrom: 'GB',
    defaultTo: 'MB',
    defaultValue: '16',
  },
  {
    id: 'css',
    label: 'CSS',
    units: [
      { code: 'px', label: 'Pixels (px)' },
      { code: 'rem', label: 'Root EM (rem)' },
      { code: 'em', label: 'EM (em)' },
      { code: 'pt', label: 'Points (pt)' },
    ],
    defaultFrom: 'px',
    defaultTo: 'rem',
    defaultValue: '24',
  },
];

function prettifyExpression(expr: string): string {
  return expr
    .replace(/\*/g, '×')
    .replace(/\//g, '÷')
    .replace(/sqrt\(/g, '√(')
    .replace(/\bpi\b/g, 'π');
}

function autoCloseParens(expr: string): string {
  let depth = 0;
  for (const ch of expr) {
    if (ch === '(') depth += 1;
    else if (ch === ')') depth = Math.max(0, depth - 1);
  }
  return depth > 0 ? `${expr}${')'.repeat(depth)}` : expr;
}

function prepareExpression(expr: string, angleMode: 'deg' | 'rad'): string {
  let prepared = autoCloseParens(expr.trim());
  if (angleMode === 'deg') {
    // Convert trig function inputs from degrees to radians cleanly for evaluateMath
    prepared = prepared.replace(/\b(sin|cos|tan)\(([^()]+)\)/g, '$1(($2) * pi / 180)');
  }
  return prepared;
}

function formatDisplayNumber(raw: string): string {
  if (!/^-?\d+(\.\d+)?$/.test(raw)) return raw;
  const [intPart, decPart] = raw.split('.');
  const formattedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return decPart !== undefined ? `${formattedInt}.${decPart}` : formattedInt;
}

export function CalculatorApp(): React.ReactElement {
  const [mode, setMode] = useState<CalcMode>('basic');
  const [angleMode, setAngleMode] = useState<'deg' | 'rad'>('deg');
  const [expr, setExpr] = useState<string>('');
  const [lastExpr, setLastExpr] = useState<string>('');
  const [display, setDisplay] = useState<string>('0');
  const [errorText, setErrorText] = useState<string | null>(null);
  const [justEvaluated, setJustEvaluated] = useState<boolean>(false);
  const [copied, setCopied] = useState<boolean>(false);

  // History tape
  const [historyOpen, setHistoryOpen] = useState<boolean>(false);
  const [history, setHistory] = useState<HistoryEntry[]>([
    { id: 'h-init', expression: '1920 / 16 * 9', result: '1080' },
  ]);

  // Unit Converter state
  const [convCatId, setConvCatId] = useState<ConverterCategoryId>('css');
  const [convFrom, setConvFrom] = useState<string>('px');
  const [convTo, setConvTo] = useState<string>('rem');
  const [convValue, setConvValue] = useState<string>('24');

  const convCategory = useMemo(
    () => CONVERTER_CATEGORIES.find((c) => c.id === convCatId) ?? CONVERTER_CATEGORIES[0],
    [convCatId]
  );

  // Live instant preview while typing
  const livePreview = useMemo(() => {
    if (!expr.trim() || justEvaluated) return null;
    const res = evaluateMath(prepareExpression(expr, angleMode));
    if (!res.ok) return null;
    if (res.formatted === expr.trim()) return null;
    return res.formatted;
  }, [expr, angleMode, justEvaluated]);

  // Live converter evaluation via evaluateMath
  const converterResult = useMemo(() => {
    const cleanVal = convValue.trim();
    if (!cleanVal) return { ok: false as const, text: '0' };
    const res = evaluateMath(`${cleanVal} ${convFrom} to ${convTo}`);
    if (res.ok) {
      return { ok: true as const, text: res.formatted, rawValue: res.value };
    }
    return { ok: false as const, text: '—' };
  }, [convValue, convFrom, convTo]);

  const handleClear = useCallback(() => {
    setExpr('');
    setLastExpr('');
    setDisplay('0');
    setErrorText(null);
    setJustEvaluated(false);
  }, []);

  const handleBackspace = useCallback(() => {
    setErrorText(null);
    if (justEvaluated) {
      setExpr('');
      setDisplay('0');
      setJustEvaluated(false);
      return;
    }
    setExpr((prev) => {
      const next = prev.slice(0, -1);
      setDisplay(next || '0');
      return next;
    });
  }, [justEvaluated]);

  const appendToken = useCallback(
    (token: string, isOperator = false) => {
      setErrorText(null);
      setExpr((prev) => {
        const base = justEvaluated ? (isOperator ? prev : '') : prev;
        const next = `${base}${token}`;
        setDisplay(next);
        return next;
      });
      setJustEvaluated(false);
    },
    [justEvaluated]
  );

  const handleToggleSign = useCallback(() => {
    setErrorText(null);
    setExpr((prev) => {
      if (!prev) return '-';
      const next = prev.startsWith('-') ? prev.slice(1) : `-(${prev})`;
      setDisplay(next);
      return next;
    });
    setJustEvaluated(false);
  }, []);

  const handleEvaluate = useCallback(() => {
    const source = expr.trim();
    if (!source) return;
    const res = evaluateMath(prepareExpression(source, angleMode));
    if (res.ok) {
      setLastExpr(prettifyExpression(source));
      setDisplay(res.formatted);
      setExpr(res.formatted);
      setErrorText(null);
      setJustEvaluated(true);
      setHistory((prev) => [
        { id: `h-${Date.now()}`, expression: prettifyExpression(source), result: res.formatted },
        ...prev.slice(0, 29),
      ]);
    } else {
      setErrorText(res.error);
    }
  }, [expr, angleMode]);

  const handleCopyResult = useCallback(() => {
    const target = mode === 'converter' ? converterResult.text : display;
    if (!target || target === '—') return;
    void copyToClipboard(target).then((ok) => {
      if (ok) {
        setCopied(true);
        setTimeout(() => setCopied(false), 1400);
      }
    });
  }, [mode, converterResult.text, display]);

  // Physical Keyboard Support
  useEffect(() => {
    if (mode === 'converter') return;

    const onKeyDown = (e: KeyboardEvent): void => {
      const target = e.target as HTMLElement | null;
      if (target?.tagName === 'INPUT' || target?.tagName === 'SELECT') return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') {
        e.preventDefault();
        handleCopyResult();
        return;
      }

      if (e.key >= '0' && e.key <= '9') {
        e.preventDefault();
        appendToken(e.key, false);
      } else if (e.key === '.') {
        e.preventDefault();
        appendToken('.', false);
      } else if (e.key === '+' || e.key === '-' || e.key === '*' || e.key === '/' || e.key === '^') {
        e.preventDefault();
        appendToken(e.key, true);
      } else if (e.key === '(' || e.key === ')') {
        e.preventDefault();
        appendToken(e.key, false);
      } else if (e.key === '%') {
        e.preventDefault();
        appendToken('%', true);
      } else if (e.key === 'Enter' || e.key === '=') {
        e.preventDefault();
        handleEvaluate();
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        handleBackspace();
      } else if (e.key === 'Escape' || e.key === 'Delete') {
        e.preventDefault();
        handleClear();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mode, appendToken, handleEvaluate, handleBackspace, handleClear, handleCopyResult]);

  const selectConverterCategory = (cat: ConverterCategory): void => {
    setConvCatId(cat.id);
    setConvFrom(cat.defaultFrom);
    setConvTo(cat.defaultTo);
    setConvValue(cat.defaultValue);
  };

  const shownDisplay = justEvaluated ? formatDisplayNumber(display) : prettifyExpression(display);
  const displayFontSize =
    shownDisplay.length > 16
      ? 'text-[22px]'
      : shownDisplay.length > 11
        ? 'text-[28px]'
        : 'text-[36px]';

  return (
    <div className="glass flex h-full w-full flex-col overflow-hidden rounded-[20px] text-white/90">
      {/* ==================== TITLEBAR ==================== */}
      <header className="drag-region flex h-10 shrink-0 items-center justify-between border-b border-white/[0.06] bg-[#10131c]/85 px-3.5 text-[12px]">
        <div className="flex items-center gap-2.5">
          <TrafficLights compact hideMaximize />
          <span className="font-medium text-white/75">Calculator</span>
        </div>

        <div className="no-drag flex items-center gap-1">
          {mode !== 'converter' && (
            <button
              type="button"
              onClick={() => setHistoryOpen((o) => !o)}
              title="Toggle Calculation History"
              className={`flex h-6 w-6 items-center justify-center rounded-md transition ${
                historyOpen
                  ? 'bg-white/[0.15] text-white'
                  : 'text-white/50 hover:bg-white/[0.08] hover:text-white'
              }`}
            >
              <History size={13} strokeWidth={1.7} />
            </button>
          )}
          <button
            type="button"
            onClick={handleCopyResult}
            title="Copy Result (Ctrl+C)"
            className="flex h-6 items-center gap-1 rounded-md px-1.5 text-white/55 transition hover:bg-white/[0.08] hover:text-white"
          >
            {copied ? <Check size={12} className="text-[#28c840]" /> : <Copy size={12} />}
            <span className="text-[11px]">{copied ? 'Copied' : 'Copy'}</span>
          </button>
        </div>
      </header>

      {/* ==================== MODE SWITCHER ==================== */}
      <div className="flex shrink-0 items-center justify-between gap-2 px-3 pt-2.5 pb-1 text-[12px]">
        <div className="grid flex-1 grid-cols-3 rounded-xl border border-white/[0.07] bg-white/[0.04] p-0.5">
          {(
            [
              { id: 'basic', label: 'Basic' },
              { id: 'scientific', label: 'Scientific' },
              { id: 'converter', label: 'Converter' },
            ] as const
          ).map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setMode(m.id)}
              className={`rounded-[9px] py-1 text-center transition ${
                mode === m.id
                  ? 'bg-white/[0.14] font-medium text-white'
                  : 'text-white/50 hover:text-white/85'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
        {mode === 'scientific' && (
          <button
            type="button"
            onClick={() => setAngleMode((a) => (a === 'deg' ? 'rad' : 'deg'))}
            className="mono rounded-lg border border-white/[0.08] bg-white/[0.05] px-2 py-1 text-[11px] uppercase text-white/75 hover:bg-white/[0.12] hover:text-white"
          >
            {angleMode}
          </button>
        )}
      </div>

      {/* ==================== BODY ==================== */}
      {mode === 'converter' ? (
        /* ==================== UNIT CONVERTER MODE ==================== */
        <div className="app-body flex flex-1 flex-col justify-between overflow-y-auto p-3.5 text-[12px]">
          <div className="space-y-3.5">
            {/* Category Pills */}
            <div className="flex flex-wrap gap-1">
              {CONVERTER_CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => selectConverterCategory(cat)}
                  className={`rounded-lg px-2.5 py-1 font-medium transition ${
                    convCatId === cat.id
                      ? 'bg-white text-black'
                      : 'bg-white/[0.05] text-white/60 hover:bg-white/[0.10] hover:text-white'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>

            {/* From Card */}
            <div className="space-y-2 rounded-2xl border border-white/[0.07] bg-white/[0.03] p-3">
              <div className="flex items-center justify-between text-white/45">
                <span>From</span>
                <select
                  value={convFrom}
                  onChange={(e) => setConvFrom(e.target.value)}
                  className="rounded-md border border-white/[0.08] bg-[#141822] px-2 py-1 text-[12px] text-white outline-none"
                >
                  {convCategory.units.map((u) => (
                    <option key={u.code} value={u.code}>
                      {u.label}
                    </option>
                  ))}
                </select>
              </div>
              <input
                type="text"
                inputMode="decimal"
                value={convValue}
                onChange={(e) => setConvValue(e.target.value)}
                placeholder="0"
                className="mono w-full bg-transparent text-right text-[26px] font-light text-white outline-none"
              />
            </div>

            {/* Swap Button */}
            <div className="flex justify-center">
              <button
                type="button"
                onClick={() => {
                  setConvFrom(convTo);
                  setConvTo(convFrom);
                }}
                title="Swap units"
                className="flex h-8 w-8 items-center justify-center rounded-full border border-white/[0.10] bg-white/[0.07] text-white/80 transition hover:bg-white/[0.16] hover:text-white"
              >
                <ArrowLeftRight size={14} strokeWidth={1.7} />
              </button>
            </div>

            {/* To Card */}
            <div className="space-y-2 rounded-2xl border border-white/[0.08] bg-black/30 p-3">
              <div className="flex items-center justify-between text-white/45">
                <span>To</span>
                <select
                  value={convTo}
                  onChange={(e) => setConvTo(e.target.value)}
                  className="rounded-md border border-white/[0.08] bg-[#141822] px-2 py-1 text-[12px] text-white outline-none"
                >
                  {convCategory.units.map((u) => (
                    <option key={u.code} value={u.code}>
                      {u.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="mono truncate text-right text-[26px] font-light text-white">
                {converterResult.text}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={handleCopyResult}
            className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-xl bg-white/[0.10] py-2 font-medium text-white transition hover:bg-white/[0.18]"
          >
            {copied ? <Check size={13} /> : <Copy size={13} />}
            <span>{copied ? 'Copied to Clipboard' : 'Copy Converted Result'}</span>
          </button>
        </div>
      ) : (
        /* ==================== BASIC & SCIENTIFIC MODES ==================== */
        <div className="flex min-h-0 flex-1 flex-col">
          {/* Collapsible Calculation History Tape */}
          {historyOpen && (
            <div className="max-h-32 shrink-0 overflow-y-auto border-b border-white/[0.07] bg-black/35 px-3.5 py-2 text-[12px]">
              <div className="mb-1.5 flex items-center justify-between text-white/40">
                <span>History Tape</span>
                {history.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setHistory([])}
                    className="flex items-center gap-1 text-white/40 hover:text-white/80"
                  >
                    <Trash2 size={11} />
                    <span>Clear</span>
                  </button>
                )}
              </div>
              {history.length === 0 ? (
                <div className="py-2 text-center text-white/30">No calculations yet</div>
              ) : (
                <div className="space-y-1">
                  {history.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setExpr(item.result);
                        setDisplay(item.result);
                        setLastExpr(item.expression);
                        setJustEvaluated(true);
                      }}
                      className="flex w-full items-center justify-between rounded-lg px-2 py-1 text-left transition hover:bg-white/[0.07]"
                    >
                      <span className="mono truncate text-white/45">{item.expression}</span>
                      <span className="mono ml-2 shrink-0 font-medium text-white/90">
                        = {formatDisplayNumber(item.result)}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Display Readout */}
          <div className="flex shrink-0 flex-col justify-end px-4 pt-3 pb-3 text-right">
            <div className="mono h-4 truncate text-[12px] text-white/40">
              {errorText ? (
                <span className="text-rose-300/90">{errorText}</span>
              ) : (
                lastExpr || ' '
              )}
            </div>
            <div
              className={`mono mt-1 truncate font-light tracking-[-0.03em] text-white ${displayFontSize}`}
            >
              {shownDisplay}
            </div>
            <div className="mono mt-0.5 h-4 truncate text-[12px] text-white/38">
              {livePreview ? `= ${formatDisplayNumber(livePreview)}` : ' '}
            </div>
          </div>

          {/* Scientific Keypad Strip */}
          {mode === 'scientific' && (
            <div className="grid shrink-0 grid-cols-5 gap-1.5 border-t border-white/[0.06] bg-black/20 px-3 pt-2.5 pb-1 text-[12px]">
              {(
                [
                  { label: 'sin', tok: 'sin(' },
                  { label: 'cos', tok: 'cos(' },
                  { label: 'tan', tok: 'tan(' },
                  { label: 'log', tok: 'log(' },
                  { label: 'ln', tok: 'ln(' },
                  { label: '√', tok: 'sqrt(' },
                  { label: 'xʸ', tok: '^', op: true },
                  { label: 'π', tok: 'pi' },
                  { label: 'e', tok: 'e' },
                  { label: '%', tok: '%', op: true },
                ] as ReadonlyArray<{ label: string; tok: string; op?: boolean }>
              ).map((btn) => (
                <button
                  key={btn.label}
                  type="button"
                  onClick={() => appendToken(btn.tok, Boolean(btn.op))}
                  className="mono flex h-9 items-center justify-center rounded-xl bg-white/[0.06] text-white/80 transition hover:bg-white/[0.13] hover:text-white active:scale-95"
                >
                  {btn.label}
                </button>
              ))}
            </div>
          )}

          {/* Core Braun / Sequoia Tactile 4-Column Keypad */}
          <div className="grid flex-1 grid-cols-4 gap-2 bg-black/25 p-3 text-[14px] font-medium">
            <button
              type="button"
              onClick={handleClear}
              className="flex items-center justify-center rounded-2xl bg-white/[0.09] text-white/85 transition hover:bg-white/[0.16] active:scale-95"
            >
              AC
            </button>
            <button
              type="button"
              onClick={() => appendToken('(', false)}
              className="mono flex items-center justify-center rounded-2xl bg-white/[0.09] text-white/80 transition hover:bg-white/[0.16] active:scale-95"
            >
              (
            </button>
            <button
              type="button"
              onClick={() => appendToken(')', false)}
              className="mono flex items-center justify-center rounded-2xl bg-white/[0.09] text-white/80 transition hover:bg-white/[0.16] active:scale-95"
            >
              )
            </button>
            <button
              type="button"
              onClick={() => appendToken('/', true)}
              className="flex items-center justify-center rounded-2xl bg-white/[0.15] text-[17px] text-white transition hover:bg-white/[0.24] active:scale-95"
            >
              ÷
            </button>

            {['7', '8', '9'].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => appendToken(d, false)}
                className="mono flex items-center justify-center rounded-2xl bg-white/[0.05] text-[16px] text-white/92 transition hover:bg-white/[0.12] active:scale-95"
              >
                {d}
              </button>
            ))}
            <button
              type="button"
              onClick={() => appendToken('*', true)}
              className="flex items-center justify-center rounded-2xl bg-white/[0.15] text-[17px] text-white transition hover:bg-white/[0.24] active:scale-95"
            >
              ×
            </button>

            {['4', '5', '6'].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => appendToken(d, false)}
                className="mono flex items-center justify-center rounded-2xl bg-white/[0.05] text-[16px] text-white/92 transition hover:bg-white/[0.12] active:scale-95"
              >
                {d}
              </button>
            ))}
            <button
              type="button"
              onClick={() => appendToken('-', true)}
              className="flex items-center justify-center rounded-2xl bg-white/[0.15] text-[17px] text-white transition hover:bg-white/[0.24] active:scale-95"
            >
              −
            </button>

            {['1', '2', '3'].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => appendToken(d, false)}
                className="mono flex items-center justify-center rounded-2xl bg-white/[0.05] text-[16px] text-white/92 transition hover:bg-white/[0.12] active:scale-95"
              >
                {d}
              </button>
            ))}
            <button
              type="button"
              onClick={() => appendToken('+', true)}
              className="flex items-center justify-center rounded-2xl bg-white/[0.15] text-[17px] text-white transition hover:bg-white/[0.24] active:scale-95"
            >
              +
            </button>

            <button
              type="button"
              onClick={handleToggleSign}
              title="Negate"
              className="mono flex items-center justify-center rounded-2xl bg-white/[0.05] text-[14px] text-white/75 transition hover:bg-white/[0.12] active:scale-95"
            >
              ±
            </button>
            <button
              type="button"
              onClick={() => appendToken('0', false)}
              className="mono flex items-center justify-center rounded-2xl bg-white/[0.05] text-[16px] text-white/92 transition hover:bg-white/[0.12] active:scale-95"
            >
              0
            </button>
            <button
              type="button"
              onClick={() => appendToken('.', false)}
              className="mono flex items-center justify-center rounded-2xl bg-white/[0.05] text-[18px] text-white/92 transition hover:bg-white/[0.12] active:scale-95"
            >
              .
            </button>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={handleBackspace}
                title="Backspace"
                className="flex items-center justify-center rounded-2xl bg-white/[0.09] text-white/80 transition hover:bg-white/[0.16] active:scale-95"
              >
                <Delete size={15} strokeWidth={1.7} />
              </button>
              <button
                type="button"
                onClick={handleEvaluate}
                className="flex items-center justify-center rounded-2xl bg-white text-[17px] font-semibold text-black transition hover:opacity-90 active:scale-95"
              >
                =
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
