/**
 * Date patterns in the letters of Unicode TR35 (as in Swift's DateFormatter), a common subset:
 * the symbols in `DATE_PATTERN_SYMBOLS`. Other letters are refused; any other character, and text
 * in single quotes, is copied as is (`''` is one quote). Names are English.
 */
export type DatePattern = ReadonlyArray<
  string | { readonly letter: string; readonly count: number }
>;

/** The key shown beside a pattern field: each symbol with its output for 3 Feb 2026, 21:05:07.045. */
export const DATE_PATTERN_SYMBOLS: ReadonlyArray<readonly [symbol: string, example: string]> = [
  ["yyyy", "2026"],
  ["yy", "26"],
  ["MMMM", "February"],
  ["MMM", "Feb"],
  ["MM", "02"],
  ["M", "2"],
  ["dd", "03"],
  ["d", "3"],
  ["EEEE", "Tuesday"],
  ["EEE", "Tue"],
  ["HH", "21"],
  ["hh", "09"],
  ["h", "9"],
  ["a", "PM"],
  ["mm", "05"],
  ["ss", "07"],
  ["SSS", "045"],
  ["'at'", "at"],
];

const LETTERS = new Set(["y", "M", "d", "E", "H", "h", "a", "m", "s", "S"]);

const names = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", options);
const MONTH = { long: names({ month: "long" }), short: names({ month: "short" }) };
const WEEKDAY = { long: names({ weekday: "long" }), short: names({ weekday: "short" }) };

export type DatePatternError =
  | { readonly error: "unclosedQuote" }
  | { readonly error: "unknownLetter"; readonly letter: string };

/** The pattern's parts, or why it is refused. */
export function parseDatePattern(pattern: string): DatePattern | DatePatternError {
  const parts: Array<DatePattern[number]> = [];
  let literal = "";
  let index = 0;
  while (index < pattern.length) {
    const char = pattern[index]!;
    if (char === "'") {
      if (pattern[index + 1] === "'") {
        literal += "'";
        index += 2;
        continue;
      }
      const end = pattern.indexOf("'", index + 1);
      if (end === -1) return { error: "unclosedQuote" };
      literal += pattern.slice(index + 1, end);
      index = end + 1;
      continue;
    }
    if (/[A-Za-z]/.test(char)) {
      if (!LETTERS.has(char)) return { error: "unknownLetter", letter: char };
      let count = 1;
      while (pattern[index + count] === char) count++;
      if (literal) parts.push(literal);
      literal = "";
      parts.push({ letter: char, count });
      index += count;
      continue;
    }
    literal += char;
    index++;
  }
  if (literal) parts.push(literal);
  return parts;
}

const pad = (value: number, count: number) => String(value).padStart(count, "0");

function field(letter: string, count: number, date: Date): string {
  switch (letter) {
    case "y":
      return count === 2 ? pad(date.getFullYear() % 100, 2) : pad(date.getFullYear(), count);
    case "M":
      if (count >= 4) return MONTH.long.format(date);
      if (count === 3) return MONTH.short.format(date);
      return pad(date.getMonth() + 1, count);
    case "d":
      return pad(date.getDate(), count);
    case "E":
      return (count >= 4 ? WEEKDAY.long : WEEKDAY.short).format(date);
    case "H":
      return pad(date.getHours(), count);
    case "h":
      return pad(date.getHours() % 12 || 12, count);
    case "a":
      return date.getHours() < 12 ? "AM" : "PM";
    case "m":
      return pad(date.getMinutes(), count);
    case "s":
      return pad(date.getSeconds(), count);
    default:
      // "S": fractions of a second, to `count` digits.
      return pad(date.getMilliseconds(), 3).padEnd(count, "0").slice(0, count);
  }
}

export function formatDatePattern(pattern: DatePattern, date: Date): string {
  return pattern
    .map((part) => (typeof part === "string" ? part : field(part.letter, part.count, date)))
    .join("");
}
