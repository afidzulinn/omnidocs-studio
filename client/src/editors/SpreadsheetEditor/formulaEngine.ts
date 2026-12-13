import type { CellData, CellStyle } from '../../types';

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
  const m = ref.trim().toUpperCase().match(/^([A-Z]+)(\d+)$/);
  if (!m) return null;
  return { col: letterToColIndex(m[1]), row: Number(m[2]) };
}

export function expandRange(startRef: string, endRef: string): string[] {
  const s = parseCellRef(startRef);
  const e = parseCellRef(endRef);
  if (!s || !e) return [];
  const minC = Math.min(s.col, e.col);
  const maxC = Math.max(s.col, e.col);
  const minR = Math.min(s.row, e.row);
  const maxR = Math.max(s.row, e.row);
  const out: string[] = [];
  for (let r = minR; r <= maxR; r++) {
    for (let c = minC; c <= maxC; c++) {
      out.push(`${colIndexToLetter(c)}${r}`);
    }
  }
  return out;
}

export type EvalValue = number | string | boolean;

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
      while (i < expr.length && expr[i] !== '"') {
        s += expr[i++];
      }
      i++;
      tokens.push({ type: 'str', value: s });
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let num = '';
      while (i < expr.length && /[0-9.]/.test(expr[i])) num += expr[i++];
      tokens.push({ type: 'num', value: num });
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      let id = '';
      while (i < expr.length && /[A-Za-z0-9_.]/.test(expr[i])) id += expr[i++];
      tokens.push({ type: 'ident', value: id.toUpperCase() });
      continue;
    }
    const two = expr.slice(i, i + 2);
    if (two === '<=' || two === '>=' || two === '<>' || two === '!=') {
      tokens.push({ type: 'op', value: two });
      i += 2;
      continue;
    }
    if ('+-*/^=<>'.includes(ch)) {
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

export function evaluateCell(
  ref: string,
  cells: Record<string, CellData>,
  visiting = new Set<string>()
): EvalValue {
  const key = ref.toUpperCase();
  if (visiting.has(key)) return '#CYCLE!';
  const cell = cells[key];
  if (!cell || cell.raw === '') return '';
  const raw = cell.raw.trim();

  if (!raw.startsWith('=')) {
    if (raw !== '' && !Number.isNaN(Number(raw))) return Number(raw);
    return cell.raw;
  }

  visiting.add(key);
  try {
    const tokens = tokenize(raw.slice(1));
    let pos = 0;

    const peek = () => tokens[pos];
    const consume = () => tokens[pos++];

    const evalComparison = (): EvalValue => {
      let left = evalAddSub();
      while (peek()?.type === 'op' && ['=', '<>', '!=', '<', '>', '<=', '>='].includes(peek().value)) {
        const op = consume().value;
        const right = evalAddSub();
        if (op === '=') left = left === right;
        else if (op === '<>' || op === '!=') left = left !== right;
        else if (op === '<') left = toNum(left) < toNum(right);
        else if (op === '>') left = toNum(left) > toNum(right);
        else if (op === '<=') left = toNum(left) <= toNum(right);
        else if (op === '>=') left = toNum(left) >= toNum(right);
      }
      return left;
    };

    const evalAddSub = (): EvalValue => {
      let left = evalMulDiv();
      while (peek()?.type === 'op' && (peek().value === '+' || peek().value === '-')) {
        const op = consume().value;
        const right = evalMulDiv();
        left = op === '+' ? toNum(left) + toNum(right) : toNum(left) - toNum(right);
      }
      return left;
    };

    const evalMulDiv = (): EvalValue => {
      let left = evalPower();
      while (peek()?.type === 'op' && (peek().value === '*' || peek().value === '/')) {
        const op = consume().value;
        const right = evalPower();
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

    const collectArgValues = (): EvalValue[] => {
      const vals: EvalValue[] = [];
      if (peek()?.type === 'rparen') return vals;
      while (pos < tokens.length) {
        if (peek()?.type === 'ident' && tokens[pos + 1]?.type === 'colon' && tokens[pos + 2]?.type === 'ident') {
          const start = consume().value;
          consume(); // :
          const end = consume().value;
          for (const cellId of expandRange(start, end)) {
            const v = evaluateCell(cellId, cells, new Set(visiting));
            if (v !== '') vals.push(v);
          }
        } else {
          vals.push(evalComparison());
        }
        if (peek()?.type === 'comma') consume();
        else break;
      }
      return vals;
    };

    const evalFunction = (name: string): EvalValue => {
      consume(); // '('
      const args = collectArgValues();
      if (peek()?.type === 'rparen') consume();
      const nums = args.map((a) => (typeof a === 'number' ? a : Number(a))).filter((n) => Number.isFinite(n));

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
          return args.filter((a) => a !== '').length;
        case 'MEDIAN': {
          if (!nums.length) return 0;
          const sorted = [...nums].sort((a, b) => a - b);
          const mid = Math.floor(sorted.length / 2);
          return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
        }
        case 'ROUND':
          return Number(toNum(args[0] ?? 0).toFixed(Math.max(0, toNum(args[1] ?? 0))));
        case 'ABS':
          return Math.abs(toNum(args[0] ?? 0));
        case 'SQRT':
          return Math.sqrt(toNum(args[0] ?? 0));
        case 'POWER':
          return Math.pow(toNum(args[0] ?? 0), toNum(args[1] ?? 1));
        case 'IF': {
          const cond = Boolean(args[0]);
          return cond ? (args[1] ?? true) : (args[2] ?? false);
        }
        case 'CONCAT':
        case 'CONCATENATE':
          return args.map(String).join('');
        case 'UPPER':
          return String(args[0] ?? '').toUpperCase();
        case 'LOWER':
          return String(args[0] ?? '').toLowerCase();
        case 'LEN':
          return String(args[0] ?? '').length;
        case 'TRIM':
          return String(args[0] ?? '').trim();
        case 'TODAY':
          return new Date().toISOString().slice(0, 10);
        case 'NOW':
          return new Date().toISOString().slice(0, 16).replace('T', ' ');
        default:
          return `#NAME?`;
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
        if (tok.value === 'TRUE') return true;
        if (tok.value === 'FALSE') return false;
        if (parseCellRef(tok.value)) {
          return evaluateCell(tok.value, cells, new Set(visiting));
        }
        return '#NAME?';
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
