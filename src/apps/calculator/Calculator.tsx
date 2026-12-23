// GNOME Calculator 46: a mode menu (Basic, Advanced, Financial, Programming, Keyboard) at the start of the header bar,
// the history above an editable equation entry, and the mode's keypads. The window resizes to fit each mode as GNOME's
// does. Math comes from lib/calc (floating point, or BigInt in Programming mode); equations may also assign variables
// ("x = 5") and convert units ("5 km in mi", lib/convert).
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { ChevronDown } from "../../os/symbolic";
import {
  CalcError,
  evaluate,
  evaluateInteger,
  formatInteger,
  formatNumber,
  parseAssignment,
  type AngleUnit,
  type Base,
} from "../../lib/calc";
import { convert, parseConversion } from "../../lib/convert";
import type { FinancialFunction } from "../../lib/finance";
import { useOS, type Settings } from "../../os/store";
import { Dialog, HeaderSlot } from "../../shell/chrome";
import { MainMenu, PreferencesDialog, PrefGroup, PrefRow, type ShortcutGroup } from "../../shell/adw";
import type { AppProps } from "../registry";
import { Converter } from "./converter";
import { AdvancedKeypad, BASE_NAMES, BasicKeypad, BitPanel, FinancialKeypad, ProgrammingKeypad } from "./keypads";

type Mode = Settings["calcMode"];
const MODES: Record<Mode, { label: string; key: string; size: { w: number; h: number } }> = {
  basic: { label: "Basic", key: "B", size: { w: 360, h: 560 } },
  advanced: { label: "Advanced", key: "A", size: { w: 700, h: 600 } },
  financial: { label: "Financial", key: "F", size: { w: 640, h: 560 } },
  programming: { label: "Programming", key: "P", size: { w: 720, h: 660 } },
  keyboard: { label: "Keyboard", key: "K", size: { w: 420, h: 480 } },
};

const SHORTCUTS: ShortcutGroup[] = [
  {
    title: "Mode",
    shortcuts: Object.values(MODES).map(({ label, key }) => [`Ctrl+${key}`, `${label} mode`]),
  },
  {
    title: "Equation",
    shortcuts: [
      ["Enter", "Calculate result"],
      ["Escape", "Clear"],
      ["*", "Multiply (×)"],
      ["/", "Divide (÷)"],
      ["^", "Exponent"],
      ["x = 5", "Store a variable"],
      ["5 km in mi", "Convert units"],
    ],
  },
  { title: "General", shortcuts: [["Ctrl+,", "Preferences"]] },
];

const SYMBOL_KEYS: Record<string, string> = { "*": "×", "/": "÷", "-": "−" };
/** After a result, these continue the calculation; anything else starts a new one. */
const CONTINUES = /^[\s×÷−+^!%²]|^ mod |^[∧∨⊻<>]/;

/** `unit` is what a conversion's result is measured in. */
type HistoryItem = { expression: string; result: string; unit?: string };

export default function Calculator({ windowId, args }: AppProps) {
  const settings = useOS((state) => state.settings);
  const setSetting = useOS((state) => state.setSetting);
  const mode = settings.calcMode;
  const programming = mode === "programming";
  const base = settings.calcBase;
  const [expression, setExpressionState] = useState("");
  // Mirrors the latest expression so "=" never evaluates a stale value when keys arrive within one frame.
  const latest = useRef("");
  const [error, setError] = useState("");
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [answer, setAnswer] = useState<{ float: number; int: bigint }>({ float: 0, int: 0n });
  const [evaluated, setEvaluated] = useState(false);
  const [financial, setFinancial] = useState<FinancialFunction | null>(null);
  const [prefsOpen, setPrefsOpen] = useState(false);
  const entry = useRef<HTMLInputElement>(null);
  const historyEnd = useRef<HTMLDivElement>(null);

  // Where the caret (or selection) goes after the next render; applied before paint so fast typing never
  // lands in the wrong place.
  const selection = useRef<[number, number] | null>(null);
  const setExpression = (next: string, caret = next.length, selectFrom = caret) => {
    latest.current = next;
    selection.current = [selectFrom, caret];
    setExpressionState(next);
    setError("");
  };
  useLayoutEffect(() => {
    if (!selection.current) return;
    entry.current?.setSelectionRange(...selection.current);
    selection.current = null;
  });

  useEffect(() => {
    entry.current?.focus();
  }, []);
  useEffect(() => {
    historyEnd.current?.scrollIntoView({ block: "end" });
  }, [history]);

  /** GNOME resizes the window to fit each mode's keypads (also on start, for the mode it remembered). */
  const fitWindow = (next: Mode) => {
    const os = useOS.getState();
    const win = os.windows.find((candidate) => candidate.id === windowId);
    if (win && win.state === "normal") os.moveWindow(windowId, { ...win.rect, ...MODES[next].size });
  };
  useEffect(() => {
    fitWindow(mode);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the window opens
  }, []);
  const setMode = (next: Mode) => {
    setSetting("calcMode", next);
    fitWindow(next);
    entry.current?.focus();
  };

  function calculate() {
    const input = latest.current;
    if (!input.trim()) return;
    try {
      let result: string;
      let unit: string | undefined;
      if (programming) {
        const value = evaluateInteger(input, { base, wordSize: settings.calcWordSize, ans: answer.int });
        result = formatInteger(value, base);
        setAnswer({ float: Number(value), int: value });
      } else {
        const compute = (text: string) =>
          evaluate(text, { angle: settings.calcAngle, ans: answer.float, variables: settings.calcVariables });
        const conversion = parseConversion(input);
        const assignment = conversion ? null : parseAssignment(input);
        let value = compute(conversion?.value ?? assignment?.value ?? input);
        if (conversion) {
          value = convert(value, conversion.from, conversion.to);
          unit = conversion.to.symbol;
        }
        if (assignment) setSetting("calcVariables", { ...settings.calcVariables, [assignment.name]: value });
        result = formatNumber(value);
        setAnswer({ float: value, int: Number.isInteger(value) ? BigInt(value) : 0n });
      }
      setHistory((current) => [...current, { expression: input, result, unit }].slice(-100));
      // Select the result: typing a digit replaces it, an operator continues from it (see insert()).
      setExpression(result, result.length, 0);
      setEvaluated(true);
    } catch (caught) {
      if (!(caught instanceof CalcError)) throw caught;
      setError(caught.message);
    }
  }

  // An equation handed over by the Activities search: show it with its result.
  const receive = useEffectEvent((text: string) => {
    if (programming) setMode("basic");
    setExpression(text);
    calculate();
  });
  useEffect(() => {
    if (args?.[0]) receive(args[0]);
  }, [args]);

  /** Inserts at the caret (or over the selection), as typing into GNOME's equation entry does. */
  function insert(text: string) {
    if (text === "=") return calculate();
    if (text === "clear") return setExpression("");
    const input = entry.current;
    const current = latest.current;
    let start = input?.selectionStart ?? current.length;
    let end = input?.selectionEnd ?? current.length;
    if (text === "⌫") {
      if (start === end) start = Math.max(0, start - 1);
      return setExpression(current.slice(0, start) + current.slice(end), start);
    }
    if (evaluated && start === 0 && end === current.length) {
      if (CONTINUES.test(text)) start = end = current.length;
    }
    setEvaluated(false);
    setExpression(current.slice(0, start) + text + current.slice(end), start + text.length);
    input?.focus();
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    const modeKey = Object.entries(MODES).find(([, { key }]) => key.toLowerCase() === event.key.toLowerCase());
    if (event.ctrlKey && !event.shiftKey && modeKey) setMode(modeKey[0] as Mode);
    else if (event.ctrlKey && event.key === ",") setPrefsOpen(true);
    else if (event.ctrlKey || event.altKey || event.metaKey) return;
    else if (event.key === "Enter") calculate();
    // "x =" starts an assignment; after anything else "=" works the sum out.
    else if (event.key === "=" && !(!programming && /^\s*[\p{L}_]+\s*$/u.test(latest.current))) calculate();
    else if (event.key === "Escape") setExpression("");
    else if (SYMBOL_KEYS[event.key]) insert(SYMBOL_KEYS[event.key]!);
    else if (event.key.length === 1 && evaluated && CONTINUES.test(event.key)) insert(event.key);
    else {
      if (event.key.length === 1) setEvaluated(false);
      return;
    }
    event.preventDefault();
  }

  // What the unit converter converts: the equation so far, else the last answer.
  let shown = answer.float;
  if (mode === "advanced" && expression.trim()) {
    try {
      shown = evaluate(expression, { angle: settings.calcAngle, ans: answer.float, variables: settings.calcVariables });
    } catch {
      // Incomplete input: keep showing the last good value.
    }
  }

  // Programming mode: the value the bit panel and the base conversions show.
  let current = answer.int;
  if (programming && expression.trim()) {
    try {
      current = evaluateInteger(expression, { base, wordSize: settings.calcWordSize, ans: answer.int });
    } catch {
      // Incomplete input: keep showing the last good value.
    }
  }

  const setBase = (next: Base) => {
    setSetting("calcBase", next);
    if (expression.trim()) setExpression(formatInteger(current, next));
  };

  const modeButton = useRef<HTMLButtonElement>(null);
  const openModes = () =>
    modeButton.current &&
    useOS.getState().openPopover(
      modeButton.current,
      (Object.keys(MODES) as Mode[]).map((id) => ({
        label: MODES[id].label,
        checked: id === mode,
        shortcut: `Ctrl+${MODES[id].key}`,
        action: () => setMode(id),
      })),
      "start",
    );

  return (
    <div className="relative flex h-full flex-col bg-window">
      <HeaderSlot windowId={windowId}>
        <button
          ref={modeButton}
          aria-label="Mode"
          aria-haspopup="menu"
          onClick={openModes}
          className="btn btn-flat gap-1.5 font-bold"
        >
          {MODES[mode].label}
          <ChevronDown className="size-4" />
        </button>
      </HeaderSlot>
      <MainMenu
        windowId={windowId}
        appId="calculator"
        shortcuts={SHORTCUTS}
        items={[
          { label: "Clear History", disabled: !history.length, action: () => setHistory([]) },
          {
            label: "Clear Variables",
            disabled: !Object.keys(settings.calcVariables).length,
            action: () => setSetting("calcVariables", {}),
          },
          "separator",
          { label: "Preferences", shortcut: "Ctrl+,", action: () => setPrefsOpen(true) },
        ]}
      />

      <div className="flex min-h-32 flex-1 flex-col border-b border-line bg-view">
        <div aria-label="History" className="flex-1 overflow-y-auto px-3 pt-2 text-sm">
          {history.map((item, index) => (
            <div key={index} className="flex items-baseline justify-between gap-3 py-0.5">
              <button
                title="Insert equation"
                className="min-w-0 truncate text-left text-fg-dim hover:text-fg"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => insert(item.expression)}
              >
                {item.expression}
              </button>
              <button
                title="Insert result"
                className="shrink-0 font-bold hover:text-accent"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => insert(item.result)}
              >
                = {item.result} {item.unit}
              </button>
            </div>
          ))}
          <div ref={historyEnd} />
        </div>
        <input
          ref={entry}
          aria-label="Equation"
          spellCheck={false}
          autoComplete="off"
          value={expression}
          placeholder="0"
          onChange={(event) => {
            latest.current = event.target.value;
            setExpressionState(event.target.value);
            setError("");
          }}
          onKeyDown={onKeyDown}
          className="w-full bg-transparent px-3 pt-1 text-right text-3xl tabular-nums outline-none placeholder:text-fg"
        />
        <div aria-live="polite" className="flex h-7 items-center justify-end gap-3 px-3 text-sm">
          {error ? (
            <span className="text-red-500">{error}</span>
          ) : (
            programming &&
            ([16, 10, 8, 2] as Base[])
              .filter((other) => other !== base)
              .map((other) => (
                <span key={other} className="truncate text-fg-dim">
                  {formatInteger(current, other)}
                  <sub>{other}</sub>
                </span>
              ))
          )}
        </div>
      </div>

      <div className={mode === "keyboard" ? "hidden" : "flex flex-col gap-3 p-2"}>
        {mode === "advanced" && <Converter value={shown} onPress={insert} />}
        {programming && (
          <BitPanel
            value={current}
            wordSize={settings.calcWordSize}
            onToggle={(bit) => {
              const next = BigInt.asIntN(settings.calcWordSize, current ^ (1n << BigInt(bit)));
              setAnswer({ float: Number(next), int: next });
              setExpression(formatInteger(next, base));
            }}
          />
        )}
        <div className="flex gap-4">
          {mode === "advanced" && <AdvancedKeypad onPress={insert} />}
          {mode === "financial" && <FinancialKeypad onOpen={setFinancial} />}
          {programming && <ProgrammingKeypad onPress={insert} base={base} onBase={setBase} />}
          <div className={mode === "basic" ? "flex-1" : "w-[340px] shrink-0"}>
            <BasicKeypad onPress={insert} base={programming ? base : null} />
          </div>
        </div>
      </div>

      {financial && (
        <FinancialDialog
          fn={financial}
          onCancel={() => setFinancial(null)}
          onResult={(value) => {
            setFinancial(null);
            setExpression(formatNumber(value));
            setAnswer({ float: value, int: 0n });
            setEvaluated(true);
            entry.current?.focus();
          }}
        />
      )}
      {prefsOpen && (
        <Preferences
          onClose={() => {
            setPrefsOpen(false);
            entry.current?.focus();
          }}
        />
      )}
    </div>
  );
}

function FinancialDialog({
  fn,
  onCancel,
  onResult,
}: {
  fn: FinancialFunction;
  onCancel: () => void;
  onResult: (value: number) => void;
}) {
  const [values, setValues] = useState(() => fn.fields.map(() => ""));
  const [problem, setProblem] = useState("");
  const ready = values.every((value) => value.trim() !== "" && Number.isFinite(Number(value)));
  const run = () => {
    try {
      const result = fn.compute(values.map(Number));
      if (!Number.isFinite(result)) throw new CalcError("Result is not a finite number");
      onResult(result);
    } catch (caught) {
      if (!(caught instanceof CalcError)) throw caught;
      setProblem(caught.message);
    }
  };
  return (
    <Dialog
      title={fn.title}
      onCancel={onCancel}
      actions={[{ label: "Calculate", style: "accent", disabled: !ready, run }]}
    >
      <div className="flex flex-col gap-3">
        {fn.fields.map((field, index) => (
          <label key={field} className="flex flex-col gap-1 text-sm">
            {field}
            <input
              autoFocus={index === 0}
              inputMode="decimal"
              aria-label={field}
              value={values[index]}
              onChange={(event) => {
                setProblem("");
                setValues(values.map((value, other) => (other === index ? event.target.value : value)));
              }}
              className="field"
            />
          </label>
        ))}
        {problem && <p className="text-sm text-red-500">{problem}</p>}
      </div>
    </Dialog>
  );
}

const ANGLES: Record<AngleUnit, string> = { degrees: "Degrees", radians: "Radians", gradians: "Gradians" };

function Preferences({ onClose }: { onClose: () => void }) {
  const settings = useOS((state) => state.settings);
  const setSetting = useOS((state) => state.setSetting);
  return (
    <PreferencesDialog onClose={onClose}>
      <PrefGroup>
        <PrefRow title="Angle Units" subtitle="Used by sin, cos, tan and their inverses">
          <select
            aria-label="Angle Units"
            value={settings.calcAngle}
            onChange={(event) => setSetting("calcAngle", event.target.value as AngleUnit)}
            className="field"
          >
            {Object.entries(ANGLES).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </PrefRow>
        <PrefRow title="Word Size" subtitle="Programming mode">
          <select
            aria-label="Word Size"
            value={settings.calcWordSize}
            onChange={(event) => setSetting("calcWordSize", Number(event.target.value) as Settings["calcWordSize"])}
            className="field"
          >
            {[8, 16, 32, 64].map((bits) => (
              <option key={bits} value={bits}>
                {bits}-bit
              </option>
            ))}
          </select>
        </PrefRow>
        <PrefRow title="Number Base" subtitle="Programming mode">
          <span className="text-sm text-fg-dim">{BASE_NAMES[settings.calcBase]}</span>
        </PrefRow>
      </PrefGroup>
    </PreferencesDialog>
  );
}
