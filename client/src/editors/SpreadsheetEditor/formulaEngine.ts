import type { CellData, CellStyle, SheetTab } from '../../types';

export function colIndexToLetter(index: number): string {
  let letter = '';
  let n = index + 1;
  while (n > 0) {
    const rem = (n - 1) % 26;
    letter = String.fromCharCode(65 + rem) + letter;
    n = Math.floor((n - 1) / 26);
  }
  return letter;
}

export function letterToColIndex(col: string): number {
  let idx = 0;
  const upper = col.toUpperCase();
  for (let i = 0; i < upper.length; i++) {
    idx = idx * 26 + (upper.charCodeAt(i) - 64);
  }
  return idx - 1;
}

export function parseCellRef(ref: string): { col: number; row: number } | null {
  const m = ref.trim().toUpperCase().match(/^\$?([A-Z]+)\$?(\d+)$/);
  if (!m) return null;
  return { col: letterToColIndex(m[1]), row: Number(m[2]) };
}

export function expandRangeMatrix(startRef: string, endRef: string): string[][] {
  const s = parseCellRef(startRef);
  const e = parseCellRef(endRef);
  if (!s || !e) return [];
  const minC = Math.min(s.col, e.col);
  const maxC = Math.max(s.col, e.col);
  const minR = Math.min(s.row, e.row);
  const maxR = Math.max(s.row, e.row);
  const matrix: string[][] = [];
  for (let r = minR; r <= maxR; r++) {
    const rowRefs: string[] = [];
    for (let c = minC; c <= maxC; c++) {
      rowRefs.push(`${colIndexToLetter(c)}${r}`);
    }
    matrix.push(rowRefs);
  }
  return matrix;
}

export function expandRange(startRef: string, endRef: string): string[] {
  return expandRangeMatrix(startRef, endRef).flat();
}

export type EvalValue = number | string | boolean;

interface RangeArg {
  kind: 'range';
  matrix: EvalValue[][];
  flat: EvalValue[];
}

type FnArg = EvalValue | RangeArg;

function isRangeArg(a: FnArg): a is RangeArg {
  return typeof a === 'object' && a !== null && 'kind' in a && a.kind === 'range';
}

interface Token {
  type: 'num' | 'str' | 'ident' | 'op' | 'lparen' | 'rparen' | 'comma' | 'colon';
  value: string;
}

function tokenize(expr: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === '"') {
      let s = '';
      i++;
      while (i < expr.length && expr[i] !== '"') s += expr[i++];
      i++;
      tokens.push({ type: 'str', value: s });
      continue;
    }
    // Quoted sheet reference e.g. 'Q3 Summary'!B2
    if (ch === "'") {
      let sheetName = '';
      i++;
      while (i < expr.length && expr[i] !== "'") sheetName += expr[i++];
      i++; // closing '
      if (expr[i] === '!') {
        i++;
        let cellPart = '';
        while (i < expr.length && /[A-Za-z0-9_$]/.test(expr[i])) cellPart += expr[i++];
        tokens.push({ type: 'ident', value: `${sheetName}!${cellPart.toUpperCase()}` });
        continue;
      }
      tokens.push({ type: 'str', value: sheetName });
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let num = '';
      while (i < expr.length && /[0-9.]/.test(expr[i])) num += expr[i++];
      tokens.push({ type: 'num', value: num });
      continue;
    }
    if (/[A-Za-z_$]/.test(ch)) {
      let id = '';
      while (i < expr.length && /[A-Za-z0-9_.$!]/.test(expr[i])) id += expr[i++];
      tokens.push({ type: 'ident', value: id });
      continue;
    }
    const two = expr.slice(i, i + 2);
    if (two === '<=' || two === '>=' || two === '<>' || two === '!=') {
      tokens.push({ type: 'op', value: two });
      i += 2;
      continue;
    }
    if ('+-*/^=<>&'.includes(ch)) {
      tokens.push({ type: 'op', value: ch });
      i++;
      continue;
    }
    if (ch === '(') { tokens.push({ type: 'lparen', value: '(' }); i++; continue; }
    if (ch === ')') { tokens.push({ type: 'rparen', value: ')' }); i++; continue; }
    if (ch === ',') { tokens.push({ type: 'comma', value: ',' }); i++; continue; }
    if (ch === ':') { tokens.push({ type: 'colon', value: ':' }); i++; continue; }
    throw new Error(`Unexpected token: ${ch}`);
  }
  return tokens;
}

function toNum(v: EvalValue): number {
  if (typeof v === 'number') return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function matchesCriterion(val: EvalValue, criterion: EvalValue): boolean {
  const critStr = String(criterion).trim();
  const opMatch = critStr.match(/^(>=|<=|<>|!=|>|<|=)(.*)$/);
  if (opMatch) {
    const [, op, rhsRaw] = opMatch;
    const rhsNum = Number(rhsRaw.trim());
    const lhsNum = Number(val);
    if (Number.isFinite(rhsNum) && Number.isFinite(lhsNum) && val !== '') {
      if (op === '>') return lhsNum > rhsNum;
      if (op === '<') return lhsNum < rhsNum;
      if (op === '>=') return lhsNum >= rhsNum;
      if (op === '<=') return lhsNum <= rhsNum;
      if (op === '=') return lhsNum === rhsNum;
      if (op === '<>' || op === '!=') return lhsNum !== rhsNum;
    }
    const lhsStr = String(val).toLowerCase();
    const rhsStr = rhsRaw.trim().toLowerCase();
    if (op === '=') return lhsStr === rhsStr;
    if (op === '<>' || op === '!=') return lhsStr !== rhsStr;
    return false;
  }
  if (typeof val === 'number' && typeof criterion === 'number') return val === criterion;
  return String(val).toLowerCase() === critStr.toLowerCase();
}

function isErrorValue(v: EvalValue): boolean {
  return typeof v === 'string' && v.startsWith('#') && (v.endsWith('!') || v.endsWith('?') || v === '#N/A');
}

export function evaluateCell(
  ref: string,
  cells: Record<string, CellData>,
  visiting = new Set<string>(),
  allSheets?: SheetTab[],
  currentSheetName = '__current__'
): EvalValue {
  const cleanRef = ref.replace(/\$/g, '').toUpperCase();
  const visitKey = `${currentSheetName}!${cleanRef}`;
  if (visiting.has(visitKey)) return '#CYCLE!';
  const cell = cells[cleanRef];
  if (!cell || cell.raw === '') return '';
  const raw = cell.raw.trim();

  if (!raw.startsWith('=')) {
    if (raw !== '' && !Number.isNaN(Number(raw))) return Number(raw);
    return cell.raw;
  }

  visiting.add(visitKey);

  const resolveSheetAndRef = (ident: string): { targetCells: Record<string, CellData>; sheetLabel: string; cellRef: string } | null => {
    const bangIdx = ident.indexOf('!');
    if (bangIdx !== -1) {
      const sheetName = ident.slice(0, bangIdx).trim();
      const cellPart = ident.slice(bangIdx + 1).replace(/\$/g, '').toUpperCase();
      if (!parseCellRef(cellPart)) return null;
      const found = allSheets?.find((s) => s.name.toLowerCase() === sheetName.toLowerCase());
      if (!found) return null;
      return { targetCells: found.cells, sheetLabel: found.name, cellRef: cellPart };
    }
    const cellPart = ident.replace(/\$/g, '').toUpperCase();
    if (!parseCellRef(cellPart)) return null;
    return { targetCells: cells, sheetLabel: currentSheetName, cellRef: cellPart };
  };

  try {
    const tokens = tokenize(raw.slice(1));
    let pos = 0;

    const peek = () => tokens[pos];
    const consume = () => tokens[pos++];

    const evalComparison = (): EvalValue => {
      let left = evalConcat();
      while (peek()?.type === 'op' && ['=', '<>', '!=', '<', '>', '<=', '>='].includes(peek().value)) {
        const op = consume().value;
        const right = evalConcat();
        if (op === '=') left = typeof left === 'string' && typeof right === 'string'
          ? left.toLowerCase() === right.toLowerCase()
          : left === right;
        else if (op === '<>' || op === '!=') left = left !== right;
        else if (op === '<') left = toNum(left) < toNum(right);
        else if (op === '>') left = toNum(left) > toNum(right);
        else if (op === '<=') left = toNum(left) <= toNum(right);
        else if (op === '>=') left = toNum(left) >= toNum(right);
      }
      return left;
    };

    const evalConcat = (): EvalValue => {
      let left = evalAddSub();
      while (peek()?.type === 'op' && peek().value === '&') {
        consume();
        const right = evalAddSub();
        left = `${left}${right}`;
      }
      return left;
    };

    const evalAddSub = (): EvalValue => {
      let left = evalMulDiv();
      while (peek()?.type === 'op' && (peek().value === '+' || peek().value === '-')) {
        const op = consume().value;
        const right = evalMulDiv();
        if (isErrorValue(left)) return left;
        if (isErrorValue(right)) return right;
        left = op === '+' ? toNum(left) + toNum(right) : toNum(left) - toNum(right);
      }
      return left;
    };

    const evalMulDiv = (): EvalValue => {
      let left = evalPower();
      while (peek()?.type === 'op' && (peek().value === '*' || peek().value === '/')) {
        const op = consume().value;
        const right = evalPower();
        if (isErrorValue(left)) return left;
        if (isErrorValue(right)) return right;
        if (op === '/') {
          const denom = toNum(right);
          if (denom === 0) return '#DIV/0!';
          left = toNum(left) / denom;
        } else {
          left = toNum(left) * toNum(right);
        }
      }
      return left;
    };

    const evalPower = (): EvalValue => {
      let left = evalUnary();
      while (peek()?.type === 'op' && peek().value === '^') {
        consume();
        const right = evalUnary();
        left = Math.pow(toNum(left), toNum(right));
      }
      return left;
    };

    const evalUnary = (): EvalValue => {
      if (peek()?.type === 'op' && (peek().value === '-' || peek().value === '+')) {
        const op = consume().value;
        const v = evalUnary();
        return op === '-' ? -toNum(v) : toNum(v);
      }
      return evalPrimary();
    };

    const collectRawArgs = (): FnArg[] => {
      const out: FnArg[] = [];
      if (peek()?.type === 'rparen') return out;
      while (pos < tokens.length) {
        if (peek()?.type === 'ident' && tokens[pos + 1]?.type === 'colon' && tokens[pos + 2]?.type === 'ident') {
          const startIdent = consume().value;
          consume(); // :
          const endIdent = consume().value;
          const startResolved = resolveSheetAndRef(startIdent);
          const endCellRef = endIdent.includes('!') ? endIdent.split('!')[1].replace(/\$/g, '').toUpperCase() : endIdent.replace(/\$/g, '').toUpperCase();
          if (!startResolved || !parseCellRef(endCellRef)) {
            out.push('#REF!');
          } else {
            const refMatrix = expandRangeMatrix(startResolved.cellRef, endCellRef);
            const matrix = refMatrix.map((row) =>
              row.map((cid) =>
                evaluateCell(cid, startResolved.targetCells, new Set(visiting), allSheets, startResolved.sheetLabel)
              )
            );
            out.push({ kind: 'range', matrix, flat: matrix.flat() });
          }
        } else {
          out.push(evalComparison());
        }
        if (peek()?.type === 'comma') consume();
        else break;
      }
      return out;
    };

    const flattenArgs = (args: FnArg[]): EvalValue[] => {
      const vals: EvalValue[] = [];
      for (const a of args) {
        if (isRangeArg(a)) {
          for (const v of a.flat) {
            if (v !== '') vals.push(v);
          }
        } else {
          vals.push(a);
        }
      }
      return vals;
    };

    const evalFunction = (rawName: string): EvalValue => {
      const name = rawName.toUpperCase();
      consume(); // '('
      const rawArgs = collectRawArgs();
      if (peek()?.type === 'rparen') consume();
      const flat = flattenArgs(rawArgs);
      const nums = flat.map((a) => (typeof a === 'number' ? a : Number(a))).filter((n) => Number.isFinite(n));
      const scalar = (idx: number, fallback: EvalValue = ''): EvalValue => {
        const a = rawArgs[idx];
        if (a === undefined) return fallback;
        return isRangeArg(a) ? (a.flat[0] ?? fallback) : a;
      };

      switch (name) {
        case 'SUM':
          return nums.reduce((a, b) => a + b, 0);
        case 'AVERAGE':
        case 'AVG':
          return nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : 0;
        case 'MIN':
          return nums.length ? Math.min(...nums) : 0;
        case 'MAX':
          return nums.length ? Math.max(...nums) : 0;
        case 'COUNT':
          return nums.length;
        case 'COUNTA':
          return flat.filter((a) => a !== '').length;
        case 'MEDIAN': {
          if (!nums.length) return 0;
          const sorted = [...nums].sort((a, b) => a - b);
          const mid = Math.floor(sorted.length / 2);
          return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
        }
        case 'ROUND':
          return Number(toNum(scalar(0, 0)).toFixed(Math.max(0, toNum(scalar(1, 0)))));
        case 'ABS':
          return Math.abs(toNum(scalar(0, 0)));
        case 'SQRT':
          return Math.sqrt(toNum(scalar(0, 0)));
        case 'POWER':
          return Math.pow(toNum(scalar(0, 0)), toNum(scalar(1, 1)));
        case 'IF': {
          const cond = Boolean(scalar(0, false));
          return cond ? scalar(1, true) : scalar(2, false);
        }
        case 'IFERROR': {
          const val = scalar(0, '');
          return isErrorValue(val) ? scalar(1, '') : val;
        }
        case 'AND':
          return flat.every((v) => Boolean(v));
        case 'OR':
          return flat.some((v) => Boolean(v));
        case 'NOT':
          return !Boolean(scalar(0, false));
        case 'SUMIF': {
          const range = rawArgs[0];
          const criterion = scalar(1, '');
          const sumRange = rawArgs[2] ?? range;
          if (!isRangeArg(range) || !isRangeArg(sumRange)) return '#VALUE!';
          let total = 0;
          for (let i = 0; i < range.flat.length; i++) {
            if (matchesCriterion(range.flat[i], criterion)) {
              const v = sumRange.flat[i];
              if (typeof v === 'number' && Number.isFinite(v)) total += v;
              else if (v !== '' && Number.isFinite(Number(v))) total += Number(v);
            }
          }
          return total;
        }
        case 'COUNTIF': {
          const range = rawArgs[0];
          const criterion = scalar(1, '');
          if (!isRangeArg(range)) return '#VALUE!';
          let cnt = 0;
          for (const v of range.flat) {
            if (matchesCriterion(v, criterion)) cnt++;
          }
          return cnt;
        }
        case 'AVERAGEIF': {
          const range = rawArgs[0];
          const criterion = scalar(1, '');
          const avgRange = rawArgs[2] ?? range;
          if (!isRangeArg(range) || !isRangeArg(avgRange)) return '#VALUE!';
          let total = 0;
          let cnt = 0;
          for (let i = 0; i < range.flat.length; i++) {
            if (matchesCriterion(range.flat[i], criterion)) {
              const n = Number(avgRange.flat[i]);
              if (avgRange.flat[i] !== '' && Number.isFinite(n)) {
                total += n;
                cnt++;
              }
            }
          }
          return cnt ? total / cnt : '#DIV/0!';
        }
        case 'VLOOKUP': {
          const lookupVal = scalar(0, '');
          const table = rawArgs[1];
          const colIdx = Math.floor(toNum(scalar(2, 1)));
          const approx = rawArgs[3] === undefined ? true : Boolean(scalar(3, true));
          if (!isRangeArg(table) || colIdx < 1) return '#VALUE!';
          if (table.matrix.length === 0 || colIdx > table.matrix[0].length) return '#REF!';
          if (!approx) {
            for (const row of table.matrix) {
              if (String(row[0]).toLowerCase() === String(lookupVal).toLowerCase()) {
                return row[colIdx - 1] ?? '';
              }
            }
            return '#N/A';
          }
          // Approximate match (last value <= lookupVal)
          let bestRow: EvalValue[] | null = null;
          for (const row of table.matrix) {
            if (String(row[0]).toLowerCase() === String(lookupVal).toLowerCase()) return row[colIdx - 1] ?? '';
            if (typeof lookupVal === 'number' && typeof row[0] === 'number' && row[0] <= lookupVal) {
              bestRow = row;
            }
          }
          return bestRow ? (bestRow[colIdx - 1] ?? '') : '#N/A';
        }
        case 'XLOOKUP': {
          const lookupVal = scalar(0, '');
          const lookupArr = rawArgs[1];
          const returnArr = rawArgs[2];
          const notFound = rawArgs[3] !== undefined ? scalar(3, '#N/A') : '#N/A';
          if (!isRangeArg(lookupArr) || !isRangeArg(returnArr)) return '#VALUE!';
          for (let i = 0; i < lookupArr.flat.length; i++) {
            if (String(lookupArr.flat[i]).toLowerCase() === String(lookupVal).toLowerCase()) {
              return returnArr.flat[i] ?? '';
            }
          }
          return notFound;
        }
        case 'INDEX': {
          const arr = rawArgs[0];
          const rowNum = Math.floor(toNum(scalar(1, 1)));
          const colNum = rawArgs[2] !== undefined ? Math.floor(toNum(scalar(2, 1))) : 1;
          if (!isRangeArg(arr)) return '#VALUE!';
          const r = arr.matrix[rowNum - 1];
          if (!r || colNum < 1 || colNum > r.length) return '#REF!';
          return r[colNum - 1] ?? '';
        }
        case 'MATCH': {
          const lookupVal = scalar(0, '');
          const lookupArr = rawArgs[1];
          if (!isRangeArg(lookupArr)) return '#VALUE!';
          for (let i = 0; i < lookupArr.flat.length; i++) {
            if (String(lookupArr.flat[i]).toLowerCase() === String(lookupVal).toLowerCase()) {
              return i + 1;
            }
          }
          return '#N/A';
        }
        case 'CONCAT':
        case 'CONCATENATE':
          return flat.map(String).join('');
        case 'TEXTJOIN': {
          const delim = String(scalar(0, ''));
          const ignoreEmpty = Boolean(scalar(1, true));
          const items = flattenArgs(rawArgs.slice(2));
          return items
            .map(String)
            .filter((s) => (!ignoreEmpty ? true : s !== ''))
            .join(delim);
        }
        case 'LEFT':
          return String(scalar(0, '')).slice(0, Math.max(0, Math.floor(toNum(scalar(1, 1)))));
        case 'RIGHT': {
          const s = String(scalar(0, ''));
          const n = Math.max(0, Math.floor(toNum(scalar(1, 1))));
          return n === 0 ? '' : s.slice(-n);
        }
        case 'MID': {
          const s = String(scalar(0, ''));
          const start = Math.max(1, Math.floor(toNum(scalar(1, 1))));
          const len = Math.max(0, Math.floor(toNum(scalar(2, 0))));
          return s.slice(start - 1, start - 1 + len);
        }
        case 'UPPER':
          return String(scalar(0, '')).toUpperCase();
        case 'LOWER':
          return String(scalar(0, '')).toLowerCase();
        case 'LEN':
          return String(scalar(0, '')).length;
        case 'TRIM':
          return String(scalar(0, '')).trim();
        case 'TODAY':
          return new Date().toISOString().slice(0, 10);
        case 'NOW':
          return new Date().toISOString().slice(0, 16).replace('T', ' ');
        case 'SUMIFS': {
          const sumRange = rawArgs[0];
          if (!isRangeArg(sumRange)) return '#VALUE!';
          let total = 0;
          for (let i = 0; i < sumRange.flat.length; i++) {
            let ok = true;
            for (let p = 1; p + 1 < rawArgs.length; p += 2) {
              const cRange = rawArgs[p];
              const crit = scalar(p + 1, '');
              if (!isRangeArg(cRange) || !matchesCriterion(cRange.flat[i] ?? '', crit)) {
                ok = false;
                break;
              }
            }
            if (ok) {
              const n = Number(sumRange.flat[i]);
              if (sumRange.flat[i] !== '' && Number.isFinite(n)) total += n;
            }
          }
          return total;
        }
        case 'COUNTIFS': {
          const firstRange = rawArgs[0];
          if (!isRangeArg(firstRange)) return '#VALUE!';
          let cnt = 0;
          for (let i = 0; i < firstRange.flat.length; i++) {
            let ok = true;
            for (let p = 0; p + 1 < rawArgs.length; p += 2) {
              const cRange = rawArgs[p];
              const crit = scalar(p + 1, '');
              if (!isRangeArg(cRange) || !matchesCriterion(cRange.flat[i] ?? '', crit)) {
                ok = false;
                break;
              }
            }
            if (ok) cnt++;
          }
          return cnt;
        }
        case 'STDEV':
        case 'STDEV.S': {
          if (nums.length < 2) return '#DIV/0!';
          const mean = nums.reduce((a, b) => a + b, 0) / nums.length;
          const variance = nums.reduce((acc, v) => acc + (v - mean) ** 2, 0) / (nums.length - 1);
          return Math.sqrt(variance);
        }
        case 'VAR':
        case 'VAR.S': {
          if (nums.length < 2) return '#DIV/0!';
          const mean = nums.reduce((a, b) => a + b, 0) / nums.length;
          return nums.reduce((acc, v) => acc + (v - mean) ** 2, 0) / (nums.length - 1);
        }
        case 'PMT': {
          const rate = toNum(scalar(0, 0));
          const nper = toNum(scalar(1, 1));
          const pv = toNum(scalar(2, 0));
          if (nper === 0) return '#DIV/0!';
          if (rate === 0) return -pv / nper;
          return -(pv * rate * Math.pow(1 + rate, nper)) / (Math.pow(1 + rate, nper) - 1);
        }
        case 'FV': {
          const rate = toNum(scalar(0, 0));
          const nper = toNum(scalar(1, 0));
          const pmt = toNum(scalar(2, 0));
          const pv = toNum(scalar(3, 0));
          if (rate === 0) return -(pv + pmt * nper);
          const factor = Math.pow(1 + rate, nper);
          return -(pv * factor + pmt * ((factor - 1) / rate));
        }
        case 'PV': {
          const rate = toNum(scalar(0, 0));
          const nper = toNum(scalar(1, 0));
          const pmt = toNum(scalar(2, 0));
          if (rate === 0) return -pmt * nper;
          return -pmt * ((1 - Math.pow(1 + rate, -nper)) / rate);
        }
        case 'NPV': {
          const rate = toNum(scalar(0, 0));
          const cfs = flattenArgs(rawArgs.slice(1)).map(toNum);
          return cfs.reduce((acc, cf, idx) => acc + cf / Math.pow(1 + rate, idx + 1), 0);
        }
        case 'ROUNDUP': {
          const v = toNum(scalar(0, 0));
          const d = Math.pow(10, Math.max(0, Math.floor(toNum(scalar(1, 0)))));
          return (v >= 0 ? Math.ceil(v * d) : Math.floor(v * d)) / d;
        }
        case 'ROUNDDOWN': {
          const v = toNum(scalar(0, 0));
          const d = Math.pow(10, Math.max(0, Math.floor(toNum(scalar(1, 0)))));
          return (v >= 0 ? Math.floor(v * d) : Math.ceil(v * d)) / d;
        }
        case 'INT':
          return Math.floor(toNum(scalar(0, 0)));
        case 'MOD': {
          const n = toNum(scalar(0, 0));
          const d = toNum(scalar(1, 1));
          if (d === 0) return '#DIV/0!';
          return ((n % d) + d) % d;
        }
        case 'PRODUCT':
          return nums.length ? nums.reduce((a, b) => a * b, 1) : 0;
        case 'LN':
          return Math.log(toNum(scalar(0, 1)));
        case 'LOG':
          return Math.log10(toNum(scalar(0, 1)));
        case 'EXP':
          return Math.exp(toNum(scalar(0, 0)));
        case 'PI':
          return Math.PI;
        case 'PROPER':
          return String(scalar(0, '')).replace(/\b\w+/g, (w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase());
        case 'SUBSTITUTE': {
          const text = String(scalar(0, ''));
          const oldTxt = String(scalar(1, ''));
          const newTxt = String(scalar(2, ''));
          return oldTxt ? text.split(oldTxt).join(newTxt) : text;
        }
        case 'FIND': {
          const needle = String(scalar(0, ''));
          const hay = String(scalar(1, ''));
          const start = Math.max(1, Math.floor(toNum(scalar(2, 1)))) - 1;
          const idx = hay.indexOf(needle, start);
          return idx === -1 ? '#VALUE!' : idx + 1;
        }
        case 'SEARCH': {
          const needle = String(scalar(0, '')).toLowerCase();
          const hay = String(scalar(1, '')).toLowerCase();
          const start = Math.max(1, Math.floor(toNum(scalar(2, 1)))) - 1;
          const idx = hay.indexOf(needle, start);
          return idx === -1 ? '#VALUE!' : idx + 1;
        }
        case 'REPT':
          return String(scalar(0, '')).repeat(Math.max(0, Math.min(1000, Math.floor(toNum(scalar(1, 0))))));
        case 'VALUE': {
          const n = Number(String(scalar(0, '')).replace(/[$,%\s]/g, ''));
          return Number.isFinite(n) ? n : '#VALUE!';
        }
        case 'YEAR': {
          const d = new Date(String(scalar(0, '')));
          return Number.isNaN(d.getTime()) ? '#VALUE!' : d.getUTCFullYear();
        }
        case 'MONTH': {
          const d = new Date(String(scalar(0, '')));
          return Number.isNaN(d.getTime()) ? '#VALUE!' : d.getUTCMonth() + 1;
        }
        case 'DAY': {
          const d = new Date(String(scalar(0, '')));
          return Number.isNaN(d.getTime()) ? '#VALUE!' : d.getUTCDate();
        }
        case 'DATEDIF': {
          const d1 = new Date(String(scalar(0, '')));
          const d2 = new Date(String(scalar(1, '')));
          const unit = String(scalar(2, 'D')).toUpperCase();
          if (Number.isNaN(d1.getTime()) || Number.isNaN(d2.getTime())) return '#VALUE!';
          const days = Math.floor((d2.getTime() - d1.getTime()) / 86_400_000);
          if (unit === 'Y') return Math.floor(days / 365);
          if (unit === 'M') return Math.floor(days / 30);
          return days;
        }
        case 'UNIQUE': {
          const arr = rawArgs[0];
          if (!isRangeArg(arr)) return scalar(0, '');
          return Array.from(new Set(arr.flat.filter((v) => v !== '').map(String))).join(', ');
        }
        default:
          return '#NAME?';
      }
    };

    const evalPrimary = (): EvalValue => {
      const tok = peek();
      if (!tok) return 0;
      if (tok.type === 'num') {
        consume();
        return Number(tok.value);
      }
      if (tok.type === 'str') {
        consume();
        return tok.value;
      }
      if (tok.type === 'lparen') {
        consume();
        const val = evalComparison();
        if (peek()?.type === 'rparen') consume();
        return val;
      }
      if (tok.type === 'ident') {
        consume();
        if (peek()?.type === 'lparen') return evalFunction(tok.value);
        const upper = tok.value.toUpperCase();
        if (upper === 'TRUE') return true;
        if (upper === 'FALSE') return false;
        const resolved = resolveSheetAndRef(tok.value);
        if (resolved) {
          return evaluateCell(
            resolved.cellRef,
            resolved.targetCells,
            new Set(visiting),
            allSheets,
            resolved.sheetLabel
          );
        }
        return tok.value.includes('!') ? '#REF!' : '#NAME?';
      }
      return '#ERR!';
    };

    return evalComparison();
  } catch {
    return '#ERROR!';
  }
}

export function formatEvaluatedValue(value: EvalValue, style?: CellStyle): string {
  if (value === '') return '';
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  if (typeof value === 'string') return value;
  if (!Number.isFinite(value)) return '#NUM!';

  const fmt = style?.format || 'general';
  if (fmt === 'currency') {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(value);
  }
  if (fmt === 'percent') {
    return `${(value * 100).toFixed(1)}%`;
  }
  if (fmt === 'number') {
    return new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(value);
  }
  return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(4)));
}
