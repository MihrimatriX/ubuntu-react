// GNOME Calculator's financial functions, with the dialog fields (and their order) it asks for.
import { CalcError } from "./calc";

export type FinancialFunction = {
  id: string;
  /** The keypad label. */
  label: string;
  title: string;
  fields: string[];
  compute: (values: number[]) => number;
};

const positive = (value: number, what: string) => {
  if (!(value > 0)) throw new CalcError(`${what} must be greater than zero`);
  return value;
};

export const FINANCIAL: FinancialFunction[] = [
  {
    id: "ctrm",
    label: "Ctrm",
    title: "Compounding Term",
    fields: ["Periodic Interest Rate", "Future Value", "Present Value"],
    compute: ([rate = 0, future = 0, present = 0]) =>
      Math.log(future / positive(present, "Present Value")) / Math.log(1 + positive(rate, "Interest rate")),
  },
  {
    id: "ddb",
    label: "Ddb",
    title: "Double-Declining Depreciation",
    fields: ["Cost", "Life", "Period"],
    compute: ([cost = 0, life = 0, period = 0]) => {
      positive(life, "Life");
      let depreciation = 0;
      let total = 0;
      for (let year = 0; year < period; year++) {
        depreciation = ((cost - total) * 2) / life;
        total += depreciation;
      }
      return depreciation;
    },
  },
  {
    id: "fv",
    label: "Fv",
    title: "Future Value",
    fields: ["Periodic Payment", "Periodic Interest Rate", "Number of Periods"],
    compute: ([payment = 0, rate = 0, periods = 0]) =>
      rate === 0 ? payment * periods : (payment * ((1 + rate) ** periods - 1)) / rate,
  },
  {
    id: "gpm",
    label: "Gpm",
    title: "Gross Profit Margin",
    fields: ["Cost", "Margin"],
    compute: ([cost = 0, margin = 0]) => {
      if (margin >= 1) throw new CalcError("Margin must be less than 1");
      return cost / (1 - margin);
    },
  },
  {
    id: "pmt",
    label: "Pmt",
    title: "Periodic Payment",
    fields: ["Principal", "Periodic Interest Rate", "Term"],
    compute: ([principal = 0, rate = 0, term = 0]) =>
      rate === 0 ? principal / positive(term, "Term") : (principal * rate) / (1 - (1 + rate) ** -term),
  },
  {
    id: "pv",
    label: "Pv",
    title: "Present Value",
    fields: ["Periodic Payment", "Periodic Interest Rate", "Number of Periods"],
    compute: ([payment = 0, rate = 0, periods = 0]) =>
      rate === 0 ? payment * periods : (payment * (1 - (1 + rate) ** -periods)) / rate,
  },
  {
    id: "rate",
    label: "Rate",
    title: "Periodic Interest Rate",
    fields: ["Future Value", "Present Value", "Term"],
    compute: ([future = 0, present = 0, term = 0]) =>
      (future / positive(present, "Present Value")) ** (1 / positive(term, "Term")) - 1,
  },
  {
    id: "sln",
    label: "Sln",
    title: "Straight-Line Depreciation",
    fields: ["Cost", "Salvage", "Life"],
    compute: ([cost = 0, salvage = 0, life = 0]) => (cost - salvage) / positive(life, "Life"),
  },
  {
    id: "syd",
    label: "Syd",
    title: "Sum-of-the-Years'-Digits Depreciation",
    fields: ["Cost", "Salvage", "Life", "Period"],
    compute: ([cost = 0, salvage = 0, life = 0, period = 0]) =>
      ((cost - salvage) * (life - period + 1)) / ((positive(life, "Life") * (life + 1)) / 2),
  },
  {
    id: "term",
    label: "Term",
    title: "Payment Period",
    fields: ["Periodic Payment", "Future Value", "Periodic Interest Rate"],
    compute: ([payment = 0, future = 0, rate = 0]) =>
      Math.log(1 + (future * positive(rate, "Interest rate")) / positive(payment, "Periodic Payment")) /
      Math.log(1 + rate),
  },
];
