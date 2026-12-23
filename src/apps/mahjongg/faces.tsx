// The pictures on the Mahjongg tiles, drawn at 60 × 80: circles, bamboo sticks and Chinese characters.
const RED = "#c7162b";
const GREEN = "#1f7a3d";
const BLUE = "#1c5fa8";

/** Rows of a number's pattern, as column positions 0–2. */
const PATTERNS: number[][][] = [
  [],
  [[1]],
  [[1], [1]],
  [[0], [1], [2]],
  [[0, 2], [0, 2]],
  [[0, 2], [1], [0, 2]],
  [[0, 2], [0, 2], [0, 2]],
  [[1], [0, 1, 2], [0, 1, 2]],
  [[0, 1, 2], [0.5, 1.5], [0, 1, 2]],
  [[0, 1, 2], [0, 1, 2], [0, 1, 2]],
]; // prettier-ignore
const NUMERALS = " 一二三四五六七八九";
const SIGNS: Record<string, [text: string, color: string]> = {
  wE: ["東", BLUE],
  wS: ["南", BLUE],
  wW: ["西", BLUE],
  wN: ["北", BLUE],
  gR: ["中", RED],
  gG: ["發", GREEN],
  s1: ["春", GREEN],
  s2: ["夏", RED],
  s3: ["秋", "#b8620b"],
  s4: ["冬", BLUE],
  f1: ["梅", RED],
  f2: ["蘭", "#7a3da8"],
  f3: ["菊", "#b8860b"],
  f4: ["竹", GREEN],
};
const NAMES: Record<string, string> = {
  wE: "East Wind", wS: "South Wind", wW: "West Wind", wN: "North Wind",
  gR: "Red Dragon", gG: "Green Dragon", gW: "White Dragon",
}; // prettier-ignore
const SUIT_NAMES: Record<string, string> = { d: "Dots", b: "Bamboo", c: "Characters", s: "Season", f: "Flower" };
export const faceName = (face: string) => NAMES[face] ?? `${SUIT_NAMES[face[0]!]} ${face[1]}`;

const serif = '"Noto Serif CJK TC", "Songti TC", "MingLiU", "SimSun", serif';

export function Face({ face }: { face: string }) {
  const number = Number(face[1]);
  const suit = face[0]!;
  if (suit === "d" || suit === "b") {
    const rows = PATTERNS[number]!;
    return rows.flatMap((columns, row) =>
      columns.map((column, index) => {
        const x = 14 + column * 16;
        const y = 40 + (row - (rows.length - 1) / 2) * (rows.length > 2 ? 23 : 30);
        const color = [GREEN, RED, BLUE][(row + index) % 3]!;
        if (suit === "d") {
          const radius = number === 1 ? 20 : 7;
          return (
            <g
              key={`${row}-${index}`}
              fill="none"
              stroke={number === 1 ? RED : color}
              strokeWidth={number === 1 ? 4 : 2.5}
            >
              <circle cx={x} cy={y} r={radius} />
              <circle cx={x} cy={y} r={radius / 2.6} fill={number === 1 ? GREEN : color} stroke="none" />
            </g>
          );
        }
        const height = number === 1 ? 44 : 18;
        return (
          <g key={`${row}-${index}`} stroke={number === 1 || color === BLUE ? GREEN : color} strokeLinecap="round">
            <path d={`M${x} ${y - height / 2}v${height}`} strokeWidth={number === 1 ? 9 : 5} />
            <path d={`M${x} ${y - height / 2 + 1}v${height - 2}`} stroke="#fff9" strokeWidth="1.2" />
            <path d={`M${x - 4} ${y}h8`} strokeWidth="2.5" />
          </g>
        );
      }),
    );
  }
  if (suit === "c")
    return (
      <g textAnchor="middle" fontFamily={serif} fontWeight="700">
        <text x="30" y="36" fontSize="30" fill={BLUE}>
          {NUMERALS[number]}
        </text>
        <text x="30" y="68" fontSize="30" fill={RED}>
          萬
        </text>
      </g>
    );
  if (face === "gW")
    return <rect x="13" y="16" width="34" height="48" rx="3" fill="none" stroke={BLUE} strokeWidth="4" />;
  const [text, color] = SIGNS[face]!;
  const small = suit === "s" || suit === "f";
  return (
    <g textAnchor="middle" fill={color}>
      <text x="30" y={small ? 64 : 54} fontSize={small ? 32 : 42} fontFamily={serif} fontWeight="700">
        {text}
      </text>
      {small && (
        <text x="30" y="30" fontSize="22">
          {suit === "s" ? "☀︎" : "✿"}
        </text>
      )}
    </g>
  );
}
