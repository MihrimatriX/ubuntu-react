// GNOME Calculator 46's keypads: the basic grid every mode shares, and the panel each other mode adds to its
// left (Advanced functions, Financial dialogs, Programming digits and boolean operators), plus the
// Programming mode's 64-bit panel. Buttons never take focus, so the entry keeps its caret.
import type { ReactNode } from "react";
import { FINANCIAL, type FinancialFunction } from "../../lib/finance";
import type { Base } from "../../lib/calc";

/** [label, text inserted (defaults to the label), accessible name] */
type Key = [label: string, insert?: string, name?: string];

// prettier-ignore
const BASIC: Key[] = [
  ["7"], ["8"], ["9"], ["÷", "÷", "Divide"], ["⌫", "⌫", "Backspace"], ["C", "clear", "Clear"],
  ["4"], ["5"], ["6"], ["×", "×", "Multiply"], ["("], [")"],
  ["1"], ["2"], ["3"], ["−", "−", "Subtract"], ["x²", "²", "Square"], ["√", "√(", "Square root"],
  ["0"], [".", ".", "Decimal point"], ["%", "%", "Percent"], ["+", "+", "Add"], ["=", "=", "Calculate"],
];

// prettier-ignore
const ADVANCED: Key[] = [
  ["xʸ", "^", "Exponent"], ["π", "π", "Pi"], ["e", "e", "Euler’s number"], ["n!", "!", "Factorial"], ["mod", " mod ", "Modulus"],
  ["sin", "sin("], ["cos", "cos("], ["tan", "tan("], ["ln", "ln(", "Natural logarithm"], ["log", "log(", "Logarithm"],
  ["sin⁻¹", "asin(", "Inverse sine"], ["cos⁻¹", "acos(", "Inverse cosine"], ["tan⁻¹", "atan(", "Inverse tangent"],
  ["eˣ", "e^", "Natural exponential"], ["10ˣ", "10^", "Power of ten"],
  ["sinh", "sinh("], ["cosh", "cosh("], ["tanh", "tanh("], ["∛", "∛(", "Cube root"], ["|x|", "abs(", "Absolute value"],
];

// prettier-ignore
const PROGRAMMING: Key[] = [
  ["A"], ["B"], ["C", "C", "Hex digit C"], ["D"],
  ["E", "E", "Hex digit E"], ["F"], ["<<", "<<", "Shift left"], [">>", ">>", "Shift right"],
  ["AND", "∧"], ["OR", "∨"], ["XOR", "⊻"], ["NOT", "¬"],
  ["mod", " mod ", "Modulus"], ["n!", "!", "Factorial"],
];

const isDigit = (label: string, insert: string) => /^[\dA-F.]$/.test(label) && insert !== "clear";

function KeyButton({
  keyDef: [label, insert = label, name],
  onPress,
  disabled,
  className = "",
}: {
  keyDef: Key;
  onPress: (text: string) => void;
  disabled?: boolean;
  className?: string;
}) {
  const style = insert === "=" ? "btn-accent" : isDigit(label, insert) ? "bg-view font-medium" : "";
  return (
    <button
      aria-label={name ?? label}
      title={name}
      disabled={disabled}
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => onPress(insert)}
      className={`btn !h-auto min-h-11 text-base disabled:opacity-40 ${style} ${className}`}
    >
      {label}
    </button>
  );
}

const Grid = ({ columns, children }: { columns: number; children: ReactNode }) => (
  <div className="grid flex-1 gap-1.5" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
    {children}
  </div>
);

/** Digits a base does not have, and the operators Programming mode leaves out, are disabled. */
export function BasicKeypad({ onPress, base }: { onPress: (text: string) => void; base: Base | null }) {
  const disabled = (label: string) =>
    base !== null && ((/^\d$/.test(label) && Number(label) >= base) || [".", "%", "√"].includes(label));
  return (
    <Grid columns={6}>
      {BASIC.map((key) => (
        <KeyButton
          key={key[0]}
          keyDef={key}
          onPress={onPress}
          disabled={disabled(key[0])}
          className={key[0] === "=" ? "col-span-2" : ""}
        />
      ))}
    </Grid>
  );
}

export function AdvancedKeypad({ onPress }: { onPress: (text: string) => void }) {
  return (
    <Grid columns={5}>
      {ADVANCED.map((key) => (
        <KeyButton key={key[0]} keyDef={key} onPress={onPress} className="text-sm" />
      ))}
    </Grid>
  );
}

export function FinancialKeypad({ onOpen }: { onOpen: (fn: FinancialFunction) => void }) {
  return (
    <Grid columns={2}>
      {FINANCIAL.map((fn) => (
        <button
          key={fn.id}
          aria-label={fn.title}
          title={fn.title}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => onOpen(fn)}
          className="btn !h-auto min-h-9 text-sm"
        >
          {fn.label}
        </button>
      ))}
    </Grid>
  );
}

export const BASE_NAMES: Record<Base, string> = { 2: "Binary", 8: "Octal", 10: "Decimal", 16: "Hexadecimal" };

export function ProgrammingKeypad({
  onPress,
  base,
  onBase,
}: {
  onPress: (text: string) => void;
  base: Base;
  onBase: (base: Base) => void;
}) {
  return (
    <div className="flex flex-1 flex-col gap-1.5">
      <select
        aria-label="Number base"
        value={base}
        onChange={(event) => onBase(Number(event.target.value) as Base)}
        className="field h-9"
      >
        {([2, 8, 10, 16] as Base[]).map((value) => (
          <option key={value} value={value}>
            {BASE_NAMES[value]}
          </option>
        ))}
      </select>
      <Grid columns={4}>
        {PROGRAMMING.map((key, index) => (
          <KeyButton
            key={key[0]}
            keyDef={key}
            onPress={onPress}
            disabled={index < 6 && base !== 16}
            className={`text-sm ${index >= 12 ? "col-span-2" : ""}`}
          />
        ))}
      </Grid>
    </div>
  );
}

/** 64 clickable bits in four rows of sixteen, high bits first; bits above the word size are inactive. */
export function BitPanel({
  value,
  wordSize,
  onToggle,
}: {
  value: bigint;
  wordSize: number;
  onToggle: (bit: number) => void;
}) {
  const unsigned = BigInt.asUintN(wordSize, value);
  return (
    <div role="group" aria-label="Bits" className="grid grid-cols-2 gap-x-8 gap-y-1.5 px-2 font-mono text-sm">
      {[63, 47, 31, 15].map((high) => (
        <div key={high} className="flex flex-col">
          <div className="flex justify-between">
            {[0, 4, 8, 12].map((offset) => (
              <div key={offset} className="flex">
                {[0, 1, 2, 3].map((index) => {
                  const bit = high - offset - index;
                  const on = (unsigned >> BigInt(bit)) & 1n;
                  return (
                    <button
                      key={bit}
                      aria-label={`Bit ${bit}`}
                      aria-pressed={on === 1n}
                      disabled={bit >= wordSize}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => onToggle(bit)}
                      className="w-3.5 rounded text-center hover:bg-hover disabled:opacity-30"
                    >
                      {String(on)}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
          <div className="flex justify-between px-0.5 text-[10px] leading-none text-fg-dim">
            <span>{high}</span>
            <span>{high - 15}</span>
          </div>
        </div>
      ))}
    </div>
  );
}
