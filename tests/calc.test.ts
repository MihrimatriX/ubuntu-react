import { describe, expect, test } from "bun:test";
import { evaluate, evaluateInteger, formatInteger, formatNumber, parseAssignment } from "../src/lib/calc";
import { convert, parseConversion } from "../src/lib/convert";
import { FINANCIAL } from "../src/lib/finance";

test("precedence and associativity", () => {
  expect(evaluate("1+2*3")).toBe(7);
  expect(evaluate("(1+2)*3")).toBe(9);
  expect(evaluate("2^3^2")).toBe(512);
  expect(evaluate("10-4-3")).toBe(3);
  expect(evaluate("8/2/2")).toBe(2);
});

test("unary minus, postfix operators, display symbols", () => {
  expect(evaluate("-2^2")).toBe(-4);
  expect(evaluate("3*-2")).toBe(-6);
  expect(evaluate("5!")).toBe(120);
  expect(evaluate("50%*200")).toBe(100);
  expect(evaluate("6×7÷2−1")).toBe(20);
  expect(evaluate("+3")).toBe(3);
});

test("functions, constants, implicit multiplication, degrees", () => {
  expect(evaluate("sqrt(16)+√(9)")).toBe(7);
  expect(evaluate("2π")).toBeCloseTo(2 * Math.PI);
  expect(evaluate("sin(90)", { degrees: true })).toBeCloseTo(1);
  expect(evaluate("log(1000)")).toBeCloseTo(3);
  expect(evaluate("2(3+1)")).toBe(8);
});

test("errors", () => {
  expect(() => evaluate("1/0")).toThrow("Division by zero");
  expect(() => evaluate("(1+2")).toThrow("Mismatched");
  expect(() => evaluate("1+")).toThrow("Malformed");
  expect(() => evaluate("2#3")).toThrow("Unknown symbol");
  expect(() => evaluate("2.5!")).toThrow("Factorial");
});

test("formatNumber hides float noise", () => {
  expect(formatNumber(evaluate("0.1+0.2"))).toBe("0.3");
  expect(formatNumber(1 / 3)).toBe("0.333333333333");
});

test("advanced functions, angle units and ans", () => {
  expect(evaluate("asin(1)", { angle: "degrees" })).toBeCloseTo(90);
  expect(evaluate("sin(200)", { angle: "gradians" })).toBe(0);
  expect(evaluate("sin(180)", { angle: "degrees" })).toBe(0);
  expect(evaluate("∛(27)+abs(−4)")).toBe(7);
  expect(evaluate("sinh(0)+cosh(0)")).toBe(1);
  expect(evaluate("3²+2^-1")).toBe(9.5);
  expect(evaluate("17 mod 5")).toBe(2);
  expect(evaluate("−7 mod 5")).toBe(3);
  expect(evaluate("ans×2", { ans: 21 })).toBe(42);
});

test("programming mode: bases, word size and boolean operators", () => {
  expect(evaluateInteger("FF+1", { base: 16 })).toBe(256n);
  expect(evaluateInteger("1010∧0110", { base: 2 })).toBe(2n);
  expect(evaluateInteger("12∨5⊻1", { base: 10 })).toBe(12n);
  expect(evaluateInteger("1<<4", { base: 10 })).toBe(16n);
  expect(evaluateInteger("¬0", { base: 10, wordSize: 8 })).toBe(-1n);
  expect(evaluateInteger("7F+1", { base: 16, wordSize: 8 })).toBe(-128n);
  expect(evaluateInteger("17/5", { base: 10 })).toBe(3n);
  expect(evaluateInteger("Amod3", { base: 16 })).toBe(1n);
  expect(evaluateInteger("ans+1", { base: 16, ans: 9n })).toBe(10n);
  expect(evaluateInteger("2^63", { base: 10 })).toBe(-(2n ** 63n));
  expect(formatInteger(255n, 16)).toBe("FF");
  expect(formatInteger(-5n, 2)).toBe("-101");
  expect(() => evaluateInteger("2", { base: 2 })).toThrow("Unknown symbol");
  expect(() => evaluateInteger("sin(1)", { base: 10 })).toThrow();
});

test("financial functions", () => {
  const fn = (id: string) => FINANCIAL.find((candidate) => candidate.id === id)!.compute;
  expect(fn("pmt")([1000, 0.01, 12])).toBeCloseTo(88.8488, 3);
  expect(fn("fv")([100, 0.05, 10])).toBeCloseTo(1257.789, 2);
  expect(fn("pv")([100, 0.05, 10])).toBeCloseTo(772.1735, 3);
  expect(fn("ctrm")([0.05, 2000, 1000])).toBeCloseTo(14.2067, 3);
  expect(fn("rate")([2000, 1000, 10])).toBeCloseTo(0.07177, 4);
  expect(fn("sln")([10000, 1000, 9])).toBe(1000);
  expect(fn("syd")([10000, 1000, 5, 1])).toBe(3000);
  expect(fn("ddb")([10000, 5, 2])).toBe(2400);
  expect(fn("gpm")([75, 0.25])).toBe(100);
  expect(fn("term")([100, 1257.789, 0.05])).toBeCloseTo(10, 3);
  expect(() => fn("gpm")([75, 1])).toThrow("Margin");
});

test("variables: assignment, use, implicit multiplication and reserved names", () => {
  expect(parseAssignment("x = 5+2")).toEqual({ name: "x", value: "5+2" });
  expect(parseAssignment("5+2")).toBeNull();
  expect(() => parseAssignment("pi = 3")).toThrow("reserved");
  expect(evaluate("2x+energy", { variables: { x: 7, energy: 1 } })).toBe(15);
  // The constant still works next to a longer name that starts with it.
  expect(evaluate("e+energy", { variables: { energy: 1 } })).toBeCloseTo(Math.E + 1);
});

describe("unit conversion", () => {
  const converted = (text: string) => {
    const { value, from, to } = parseConversion(text)!;
    return Number(formatNumber(convert(evaluate(value), from, to)));
  };
  test("reads sums with units, in any case, with short and long names", () => {
    expect(converted("5 km in mi")).toBeCloseTo(3.10685596, 7);
    expect(converted("2*3 ft to m")).toBeCloseTo(1.8288);
    expect(converted("1 GiB in MB")).toBeCloseTo(1073.741824);
    expect(converted("10 Pounds in kg")).toBeCloseTo(4.5359237);
    expect(converted("5 in in cm")).toBeCloseTo(12.7);
    expect(parseConversion("5 km")).toBeNull();
    expect(parseConversion("5 apples in mi")).toBeNull();
  });
  test("temperatures shift as well as scale", () => {
    expect(converted("100 °C in °F")).toBe(212);
    expect(converted("32 f to c")).toBe(0);
    expect(converted("0 K in °C")).toBe(-273.15);
  });
  test("different kinds of unit do not mix", () => {
    expect(() => converted("3 kg in km")).toThrow("Cannot convert Kilograms to Kilometers");
  });
});
