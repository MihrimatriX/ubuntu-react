// GNOME Calculator's unit conversion: the units of each kind with the names it accepts, conversion between two of the
// same kind, and "5 km in mi" written as an equation.
import { CalcError } from "./calc";

/** `factor` turns the unit into its category's base unit; temperatures also shift by `offset`. */
export type Unit = { id: string; name: string; symbol: string; factor: number; offset?: number; aliases: string[] };
export type Category = { name: string; units: Unit[] };

const unit = (name: string, symbol: string, factor: number, aliases = "", offset?: number): Unit => ({
  id: name,
  name,
  symbol,
  factor,
  offset,
  aliases: [symbol, name.toLowerCase(), ...aliases.split(" ").filter(Boolean)],
});

const { PI } = Math;

// prettier-ignore
export const CATEGORIES: Category[] = [
  { name: "Angle", units: [
    unit("Degrees", "°", PI / 180, "degree deg"), unit("Radians", "rad", 1, "radian"), unit("Gradians", "grad", PI / 200, "gradian"),
  ] },
  { name: "Length", units: [
    unit("Millimeters", "mm", 0.001, "millimeter"), unit("Centimeters", "cm", 0.01, "centimeter"), unit("Meters", "m", 1, "meter metre"),
    unit("Kilometers", "km", 1000, "kilometer"), unit("Inches", "in", 0.0254, "inch \""), unit("Feet", "ft", 0.3048, "foot '"),
    unit("Yards", "yd", 0.9144, "yard"), unit("Miles", "mi", 1609.344, "mile"), unit("Nautical Miles", "nmi", 1852, "nauticalmiles"),
    unit("Astronomical Units", "au", 149_597_870_700, "astronomicalunits"), unit("Light Years", "ly", 9_460_730_472_580_800, "lightyear lightyears"),
  ] },
  { name: "Area", units: [
    unit("Square Centimeters", "cm²", 1e-4, "cm2"), unit("Square Meters", "m²", 1, "m2"), unit("Square Kilometers", "km²", 1e6, "km2"),
    unit("Hectares", "ha", 1e4, "hectare"), unit("Acres", "ac", 4046.8564224, "acre"), unit("Square Feet", "ft²", 0.09290304, "ft2 sqft"),
  ] },
  { name: "Volume", units: [
    unit("Milliliters", "mL", 1e-6, "milliliter"), unit("Liters", "L", 0.001, "liter litre"), unit("Cubic Meters", "m³", 1, "m3"),
    unit("US Gallons", "gal", 0.003785411784, "gallon gallons"), unit("US Quarts", "qt", 0.000946352946, "quart quarts"), unit("US Pints", "pt", 0.000473176473, "pint pints"),
    unit("US Cups", "cup", 0.0002365882365, "cups"), unit("US Fluid Ounces", "floz", 2.95735295625e-5),
  ] },
  { name: "Weight", units: [
    unit("Milligrams", "mg", 1e-6, "milligram"), unit("Grams", "g", 0.001, "gram"), unit("Kilograms", "kg", 1, "kilogram kilo kilos"),
    unit("Tonnes", "t", 1000, "tonne"), unit("Ounces", "oz", 0.028349523125, "ounce"), unit("Pounds", "lb", 0.45359237, "pound lbs"), unit("Stones", "st", 6.35029318, "stone"),
  ] },
  { name: "Duration", units: [
    unit("Milliseconds", "ms", 0.001, "millisecond"), unit("Seconds", "s", 1, "second sec"), unit("Minutes", "min", 60, "minute"),
    unit("Hours", "h", 3600, "hour hr"), unit("Days", "d", 86_400, "day"), unit("Weeks", "wk", 604_800, "week"), unit("Years", "yr", 31_557_600, "year"),
  ] },
  { name: "Temperature", units: [
    unit("Celsius", "°C", 1, "c", 273.15), unit("Fahrenheit", "°F", 5 / 9, "f", 459.67 * (5 / 9)), unit("Kelvin", "K", 1, "", 0),
  ] },
  { name: "Energy", units: [
    unit("Joules", "J", 1, "joule"), unit("Kilojoules", "kJ", 1000, "kilojoule"), unit("Calories", "cal", 4.184, "calorie"),
    unit("Kilocalories", "kcal", 4184, "kilocalorie"), unit("Kilowatt Hours", "kWh", 3.6e6), unit("Electronvolts", "eV", 1.602176634e-19, "electronvolt"),
  ] },
  { name: "Speed", units: [
    unit("Meters per Second", "m/s", 1), unit("Kilometers per Hour", "km/h", 1 / 3.6, "kph kmh"), unit("Miles per Hour", "mph", 0.44704), unit("Knots", "kn", 1852 / 3600, "knot"),
  ] },
  { name: "Digital Storage", units: [
    unit("Bits", "b", 1, "bit"), unit("Bytes", "B", 8, "byte"), unit("Kilobytes", "kB", 8e3, "kilobyte"), unit("Megabytes", "MB", 8e6, "megabyte"),
    unit("Gigabytes", "GB", 8e9, "gigabyte"), unit("Terabytes", "TB", 8e12, "terabyte"), unit("Kibibytes", "KiB", 8 * 1024, "kibibyte"),
    unit("Mebibytes", "MiB", 8 * 1024 ** 2, "mebibyte"), unit("Gibibytes", "GiB", 8 * 1024 ** 3, "gibibyte"), unit("Tebibytes", "TiB", 8 * 1024 ** 4, "tebibyte"),
  ] },
];

/** What "from" and "to" menus start with for each kind of unit. */
export const categoryOf = (wanted: Unit) => CATEGORIES.find(({ units }) => units.includes(wanted))!;
export const unitById = (id: string) => CATEGORIES.flatMap(({ units }) => units).find((item) => item.id === id);

export function convert(value: number, from: Unit, to: Unit): number {
  if (categoryOf(from) !== categoryOf(to)) throw new CalcError(`Cannot convert ${from.name} to ${to.name}`);
  const [scaled, up, down] = [value * from.factor, from.offset ?? 0, to.offset ?? 0];
  const result = scaled + up - down;
  // Temperatures subtract nearly equal numbers: what is left at 0 °C is rounding noise.
  return Math.abs(result) < Math.max(Math.abs(scaled), up, down) * 1e-14 ? 0 : result / to.factor;
}

const NAMES = CATEGORIES.flatMap(({ units }) => units).flatMap((item) =>
  item.aliases.map((alias) => ({ alias, item })),
);
/** The unit called `name`: as written first (MB is not mb), then in any case. */
const unitNamed = (name: string) =>
  (NAMES.find(({ alias }) => alias === name) ?? NAMES.find(({ alias }) => alias.toLowerCase() === name.toLowerCase()))
    ?.item;

export type Conversion = { value: string; from: Unit; to: Unit };

/** Reads "12*2 km in mi" (or "to"): the sum, and the two units. Null when it is not a conversion. */
export function parseConversion(input: string): Conversion | null {
  const parts = /^(.*?)([^\d\s().+\-−*×÷^!%]+[²³23]?)\s+(?:in|to)\s+(\S+)\s*$/i.exec(input);
  if (!parts) return null;
  const from = unitNamed(parts[2]!);
  const to = unitNamed(parts[3]!);
  return from && to ? { value: parts[1]!.trim() || "1", from, to } : null;
}
