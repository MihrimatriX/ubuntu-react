// Advanced mode's unit converter: the value of the equation in one unit, shown in another. The two units always
// measure the same thing; picking one of another kind moves the other along.
import { useState } from "react";
import { formatNumber } from "../../lib/calc";
import { CATEGORIES, categoryOf, convert, unitById, type Unit } from "../../lib/convert";
import { SwapVertical } from "../../os/symbolic";

const short = (value: number) => formatNumber(Number(value.toPrecision(8)));

export function Converter({ value, onPress }: { value: number; onPress: (text: string) => void }) {
  const [from, setFrom] = useState(() => unitById("Kilometers")!);
  const [to, setTo] = useState(() => unitById("Miles")!);
  const result = convert(value, from, to);
  const pick = (next: Unit, change: (unit: Unit) => void, other: Unit, changeOther: (unit: Unit) => void) => {
    change(next);
    const { units } = categoryOf(next);
    if (!units.includes(other) || other === next) changeOther(units.find((unit) => unit !== next)!);
  };
  const menu = (label: string, unit: Unit, onPick: (unit: Unit) => void) => (
    <select
      aria-label={label}
      className="field min-w-0 max-w-44"
      value={unit.id}
      onChange={(event) => onPick(unitById(event.target.value)!)}
    >
      {CATEGORIES.map((category) => (
        <optgroup key={category.name} label={category.name}>
          {category.units.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
  return (
    <div role="group" aria-label="Unit Conversion" className="flex items-center gap-2 text-sm">
      {menu("Convert from", from, (unit) => pick(unit, setFrom, to, setTo))}
      <button
        aria-label="Switch Conversion Units"
        title="Switch Conversion Units"
        className="btn btn-flat"
        onClick={() => {
          setFrom(to);
          setTo(from);
        }}
      >
        <SwapVertical className="size-4 rotate-90" />
      </button>
      {menu("Convert to", to, (unit) => pick(unit, setTo, from, setFrom))}
      <button
        title="Insert result"
        className="ml-auto min-w-0 truncate tabular-nums hover:text-accent"
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => onPress(formatNumber(result))}
      >
        {short(value)} {from.symbol} = <b>{short(result)}</b> {to.symbol}
      </button>
    </div>
  );
}
