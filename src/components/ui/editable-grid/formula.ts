// Safe, zero-`eval` recursive-descent spreadsheet formula parser and evaluator.
// Supports row-level arithmetic (`=qty * rate`, `=(length * width * height) * 1.05`),
// comparisons (`=`, `!=`, `<`, `<=`, `>`, `>=`), functions (`ROUND`, `IF`, `ABS`, `MIN`, `MAX`),
// and column aggregations (`SUM(col)`, `AVG(col)`, `MIN(col)`, `MAX(col)`, `COUNT(col)`).

import type { GridColumnDef, GridRowData } from './types';

type Token =
  | { kind: 'number'; value: number }
  | { kind: 'string'; value: string }
  | { kind: 'ident'; value: string }
  | { kind: 'op'; value: '+' | '-' | '*' | '/' | '%' | '=' | '==' | '!=' | '<>' | '<' | '<=' | '>' | '>=' }
  | { kind: 'lparen' }
  | { kind: 'rparen' }
  | { kind: 'comma' };

type ExprNode =
  | { kind: 'number'; value: number }
  | { kind: 'string'; value: string }
  | { kind: 'boolean'; value: boolean }
  | { kind: 'ident'; name: string }
  | { kind: 'unary'; op: '+' | '-'; operand: ExprNode }
  | { kind: 'percent'; operand: ExprNode }
  | {
      kind: 'binary';
      op: '+' | '-' | '*' | '/' | '=' | '==' | '!=' | '<>' | '<' | '<=' | '>' | '>=';
      left: ExprNode;
      right: ExprNode;
    }
  | { kind: 'call'; name: string; args: ExprNode[] };

export type FormulaValue = number | string | boolean | null;

function tokenizeFormula(input: string): Token[] {
  const src = input.trim().startsWith('=') ? input.trim().slice(1).trim() : input.trim();
  const tokens: Token[] = [];
  let i = 0;

  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }

    if (ch === '(') {
      tokens.push({ kind: 'lparen' });
      i += 1;
      continue;
    }
    if (ch === ')') {
      tokens.push({ kind: 'rparen' });
      i += 1;
      continue;
    }
    if (ch === ',') {
      tokens.push({ kind: 'comma' });
      i += 1;
      continue;
    }

    const two = src.slice(i, i + 2);
    if (two === '<=' || two === '>=' || two === '!=' || two === '==' || two === '<>') {
      tokens.push({ kind: 'op', value: two });
      i += 2;
      continue;
    }

    if (
      ch === '+' ||
      ch === '-' ||
      ch === '*' ||
      ch === '/' ||
      ch === '%' ||
      ch === '=' ||
      ch === '<' ||
      ch === '>'
    ) {
      tokens.push({ kind: 'op', value: ch });
      i += 1;
      continue;
    }

    if (ch === '"' || ch === "'") {
      const quote = ch;
      i += 1;
      let buf = '';
      while (i < src.length && src[i] !== quote) {
        if (src[i] === '\\' && i + 1 < src.length) {
          buf += src[i + 1];
          i += 2;
        } else {
          buf += src[i];
          i += 1;
        }
      }
      if (src[i] !== quote) {
        throw new Error('Unterminated string literal in formula');
      }
      i += 1;
      tokens.push({ kind: 'string', value: buf });
      continue;
    }

    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(src[i + 1] ?? ''))) {
      let numStr = '';
      let seenDot = false;
      while (i < src.length) {
        const c = src[i];
        if (/[0-9]/.test(c)) {
          numStr += c;
          i += 1;
        } else if (c === '.' && !seenDot) {
          seenDot = true;
          numStr += c;
          i += 1;
        } else {
          break;
        }
      }
      const parsed = Number.parseFloat(numStr);
      if (!Number.isFinite(parsed)) {
        throw new Error(`Invalid number "${numStr}" in formula`);
      }
      tokens.push({ kind: 'number', value: parsed });
      continue;
    }

    if (/[A-Za-z_]/.test(ch)) {
      let ident = '';
      while (i < src.length && /[A-Za-z0-9_]/.test(src[i])) {
        ident += src[i];
        i += 1;
      }
      tokens.push({ kind: 'ident', value: ident });
      continue;
    }

    throw new Error(`Unexpected character "${ch}" in formula`);
  }

  return tokens;
}

class FormulaParser {
  private pos = 0;
  private readonly tokens: readonly Token[];

  constructor(tokens: readonly Token[]) {
    this.tokens = tokens;
  }

  parse(): ExprNode {
    if (this.tokens.length === 0) {
      return { kind: 'number', value: 0 };
    }
    const expr = this.parseComparison();
    if (this.pos < this.tokens.length) {
      throw new Error('Unexpected trailing tokens in formula');
    }
    return expr;
  }

  private peek(): Token | undefined {
    return this.tokens[this.pos];
  }

  private consume(): Token {
    const tok = this.tokens[this.pos];
    if (!tok) throw new Error('Unexpected end of formula');
    this.pos += 1;
    return tok;
  }

  private parseComparison(): ExprNode {
    let left = this.parseAdditive();
    while (true) {
      const next = this.peek();
      if (
        next?.kind === 'op' &&
        (next.value === '=' ||
          next.value === '==' ||
          next.value === '!=' ||
          next.value === '<>' ||
          next.value === '<' ||
          next.value === '<=' ||
          next.value === '>' ||
          next.value === '>=')
      ) {
        this.consume();
        const right = this.parseAdditive();
        left = { kind: 'binary', op: next.value, left, right };
      } else {
        break;
      }
    }
    return left;
  }

  private parseAdditive(): ExprNode {
    let left = this.parseMultiplicative();
    while (true) {
      const next = this.peek();
      if (next?.kind === 'op' && (next.value === '+' || next.value === '-')) {
        this.consume();
        const right = this.parseMultiplicative();
        left = { kind: 'binary', op: next.value, left, right };
      } else {
        break;
      }
    }
    return left;
  }

  private parseMultiplicative(): ExprNode {
    let left = this.parseUnary();
    while (true) {
      const next = this.peek();
      if (next?.kind === 'op' && (next.value === '*' || next.value === '/')) {
        this.consume();
        const right = this.parseUnary();
        left = { kind: 'binary', op: next.value, left, right };
      } else {
        break;
      }
    }
    return left;
  }

  private parseUnary(): ExprNode {
    const next = this.peek();
    if (next?.kind === 'op' && (next.value === '+' || next.value === '-')) {
      this.consume();
      return { kind: 'unary', op: next.value, operand: this.parseUnary() };
    }
    return this.parsePostfix();
  }

  private parsePostfix(): ExprNode {
    let node = this.parsePrimary();
    while (true) {
      const next = this.peek();
      if (next?.kind === 'op' && next.value === '%') {
        this.consume();
        node = { kind: 'percent', operand: node };
      } else {
        break;
      }
    }
    return node;
  }

  private parsePrimary(): ExprNode {
    const tok = this.consume();
    if (tok.kind === 'number') {
      return { kind: 'number', value: tok.value };
    }
    if (tok.kind === 'string') {
      return { kind: 'string', value: tok.value };
    }
    if (tok.kind === 'lparen') {
      const inner = this.parseComparison();
      const close = this.consume();
      if (close.kind !== 'rparen') {
        throw new Error('Expected closing parenthesis in formula');
      }
      return inner;
    }
    if (tok.kind === 'ident') {
      const upper = tok.value.toUpperCase();
      if (this.peek()?.kind === 'lparen') {
        this.consume(); // '('
        const args: ExprNode[] = [];
        if (this.peek()?.kind !== 'rparen') {
          while (true) {
            args.push(this.parseComparison());
            if (this.peek()?.kind === 'comma') {
              this.consume();
            } else {
              break;
            }
          }
        }
        const close = this.consume();
        if (close.kind !== 'rparen') {
          throw new Error(`Expected ")" after ${tok.value}(...)`);
        }
        return { kind: 'call', name: upper, args };
      }
      if (upper === 'TRUE') {
        return { kind: 'boolean', value: true };
      }
      if (upper === 'FALSE') {
        return { kind: 'boolean', value: false };
      }
      return { kind: 'ident', name: tok.value };
    }

    throw new Error('Unexpected token in formula');
  }
}

export function toNumeric(val: unknown): number {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (typeof val === 'boolean') return val ? 1 : 0;
  if (typeof val === 'string') {
    const cleaned = val.replace(/[,$₹€£%\s]/g, '');
    if (!cleaned) return 0;
    const parsed = Number.parseFloat(cleaned);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

function isTruthy(val: FormulaValue): boolean {
  if (typeof val === 'boolean') return val;
  if (typeof val === 'number') return val !== 0;
  if (typeof val === 'string') return val.length > 0 && val.toLowerCase() !== 'false';
  return false;
}

export interface FormulaEvalContext {
  getCellValue: (rowId: string, colKey: string) => unknown;
  currentRowId: string;
  aggregationRows: readonly GridRowData[];
  knownColumnKeys: ReadonlySet<string>;
}

const astCache = new Map<string, ExprNode>();

export function parseFormulaAst(formula: string): ExprNode {
  const key = formula.trim();
  const cached = astCache.get(key);
  if (cached) return cached;
  const ast = new FormulaParser(tokenizeFormula(key)).parse();
  if (astCache.size > 500) {
    astCache.clear();
  }
  astCache.set(key, ast);
  return ast;
}

function evalNode(node: ExprNode, ctx: FormulaEvalContext): FormulaValue {
  switch (node.kind) {
    case 'number':
      return node.value;
    case 'string':
      return node.value;
    case 'boolean':
      return node.value;
    case 'ident': {
      const raw = ctx.getCellValue(ctx.currentRowId, node.name);
      if (typeof raw === 'number' || typeof raw === 'string' || typeof raw === 'boolean') {
        return raw;
      }
      return raw === null || raw === undefined ? 0 : String(raw);
    }
    case 'unary': {
      const val = toNumeric(evalNode(node.operand, ctx));
      return node.op === '-' ? -val : val;
    }
    case 'percent': {
      return toNumeric(evalNode(node.operand, ctx)) / 100;
    }
    case 'binary': {
      const l = evalNode(node.left, ctx);
      const r = evalNode(node.right, ctx);
      switch (node.op) {
        case '+':
          return toNumeric(l) + toNumeric(r);
        case '-':
          return toNumeric(l) - toNumeric(r);
        case '*':
          return toNumeric(l) * toNumeric(r);
        case '/': {
          const denom = toNumeric(r);
          return denom === 0 ? 0 : toNumeric(l) / denom;
        }
        case '=':
        case '==': {
          if (typeof l === 'string' && typeof r === 'string') return l === r;
          if (typeof l === 'boolean' && typeof r === 'boolean') return l === r;
          return toNumeric(l) === toNumeric(r);
        }
        case '!=':
        case '<>': {
          if (typeof l === 'string' && typeof r === 'string') return l !== r;
          if (typeof l === 'boolean' && typeof r === 'boolean') return l !== r;
          return toNumeric(l) !== toNumeric(r);
        }
        case '<':
          return toNumeric(l) < toNumeric(r);
        case '<=':
          return toNumeric(l) <= toNumeric(r);
        case '>':
          return toNumeric(l) > toNumeric(r);
        case '>=':
          return toNumeric(l) >= toNumeric(r);
      }
      return 0;
    }
    case 'call': {
      const fn = node.name;
      if (fn === 'IF') {
        const cond = node.args[0] ? evalNode(node.args[0], ctx) : false;
        if (isTruthy(cond)) {
          return node.args[1] ? evalNode(node.args[1], ctx) : 0;
        }
        return node.args[2] ? evalNode(node.args[2], ctx) : 0;
      }
      if (fn === 'ABS') {
        return Math.abs(toNumeric(node.args[0] ? evalNode(node.args[0], ctx) : 0));
      }
      if (fn === 'ROUND') {
        const num = toNumeric(node.args[0] ? evalNode(node.args[0], ctx) : 0);
        const decimals = Math.max(
          0,
          Math.min(10, Math.trunc(toNumeric(node.args[1] ? evalNode(node.args[1], ctx) : 0)))
        );
        const factor = 10 ** decimals;
        return Math.round((num + Number.EPSILON) * factor) / factor;
      }

      if (fn === 'SUM' || fn === 'AVG' || fn === 'MIN' || fn === 'MAX' || fn === 'COUNT') {
        // Column aggregation mode: e.g. `=SUM(amount)`, `=AVG(rate)`, `=MIN(rate)`, `=MAX(rate)`
        if (
          node.args.length === 1 &&
          node.args[0].kind === 'ident' &&
          ctx.knownColumnKeys.has(node.args[0].name)
        ) {
          const colKey = node.args[0].name;
          const nums: number[] = [];
          let nonEmptyCount = 0;
          for (const row of ctx.aggregationRows) {
            const cellVal = ctx.getCellValue(row.id, colKey);
            if (cellVal !== null && cellVal !== undefined && cellVal !== '') {
              nonEmptyCount += 1;
              const num = toNumeric(cellVal);
              nums.push(num);
            }
          }
          if (fn === 'COUNT') return nonEmptyCount;
          if (nums.length === 0) return 0;
          if (fn === 'SUM') return nums.reduce((acc, v) => acc + v, 0);
          if (fn === 'AVG') return nums.reduce((acc, v) => acc + v, 0) / nums.length;
          if (fn === 'MIN') return Math.min(...nums);
          return Math.max(...nums);
        }

        // Row-level multi-argument mode: e.g. `=SUM(a, b, c)` or `=MAX(0, qty - 5)`
        const vals = node.args.map((arg) => evalNode(arg, ctx));
        if (fn === 'COUNT') {
          return vals.filter((v) => v !== null && v !== '').length;
        }
        const nums = vals.map(toNumeric);
        if (nums.length === 0) return 0;
        if (fn === 'SUM') return nums.reduce((acc, v) => acc + v, 0);
        if (fn === 'AVG') return nums.reduce((acc, v) => acc + v, 0) / nums.length;
        if (fn === 'MIN') return Math.min(...nums);
        return Math.max(...nums);
      }

      throw new Error(`Unsupported formula function "${fn}"`);
    }
  }
}

export function evaluateFormulaExpression(
  formula: string,
  ctx: FormulaEvalContext
): FormulaValue {
  const ast = parseFormulaAst(formula);
  return evalNode(ast, ctx);
}

/**
 * Evaluates all row/column formulas and hierarchical group rollups across a grid dataset
 * without mutating the input array. Protects against circular cell/column references.
 */
export function recalculateGridRows(
  rows: readonly GridRowData[],
  columns: readonly GridColumnDef[],
  excludedRowIds?: ReadonlySet<string>
): GridRowData[] {
  if (rows.length === 0) return [];

  const knownColumnKeys = new Set(columns.map((c) => c.key));
  const colByKey = new Map(columns.map((c) => [c.key, c]));

  // Clone values map for computation
  const rowMap = new Map<string, GridRowData>();
  const childrenByParent = new Map<string, GridRowData[]>();

  for (const r of rows) {
    const copy: GridRowData = {
      ...r,
      values: { ...r.values },
      ...(r.formulas ? { formulas: { ...r.formulas } } : {}),
    };
    rowMap.set(copy.id, copy);
    if (copy.parentId && !excludedRowIds?.has(copy.id)) {
      const list = childrenByParent.get(copy.parentId) ?? [];
      list.push(copy);
      childrenByParent.set(copy.parentId, list);
    }
  }

  const isGroupRow = (row: GridRowData): boolean =>
    Boolean(row.isGroup || (childrenByParent.get(row.id)?.length ?? 0) > 0);

  const leafRows = Array.from(rowMap.values()).filter(
    (r) => !excludedRowIds?.has(r.id) && !isGroupRow(r)
  );

  const computedCache = new Map<string, unknown>();
  const visiting = new Set<string>();

  const getDescendantLeaves = (groupRowId: string, seenGroups = new Set<string>()): GridRowData[] => {
    if (seenGroups.has(groupRowId)) return [];
    seenGroups.add(groupRowId);
    const children = childrenByParent.get(groupRowId) ?? [];
    const leaves: GridRowData[] = [];
    for (const child of children) {
      if (excludedRowIds?.has(child.id)) continue;
      if (isGroupRow(child)) {
        leaves.push(...getDescendantLeaves(child.id, seenGroups));
      } else {
        leaves.push(child);
      }
    }
    return leaves;
  };

  const getCellValue = (rowId: string, colKey: string): unknown => {
    const cacheKey = `${rowId}::${colKey}`;
    if (computedCache.has(cacheKey)) {
      return computedCache.get(cacheKey);
    }
    if (visiting.has(cacheKey)) {
      // Break circular reference safely
      return 0;
    }

    const row = rowMap.get(rowId);
    if (!row) return 0;
    const col = colByKey.get(colKey);

    const cellFormula = row.formulas?.[colKey];
    const effectiveFormula =
      cellFormula ??
      (typeof row.values[colKey] === 'string' && String(row.values[colKey]).trim().startsWith('=')
        ? String(row.values[colKey]).trim()
        : undefined) ??
      col?.formula;

    visiting.add(cacheKey);
    try {
      if (effectiveFormula) {
        const groupRow = isGroupRow(row);
        const aggRows = groupRow ? getDescendantLeaves(row.id) : leafRows;
        try {
          const evaluated = evaluateFormulaExpression(effectiveFormula, {
            getCellValue,
            currentRowId: rowId,
            aggregationRows: aggRows,
            knownColumnKeys,
          });
          computedCache.set(cacheKey, evaluated);
          return evaluated;
        } catch {
          computedCache.set(cacheKey, 0);
          return 0;
        }
      }

      // Hierarchical parent rollup for numeric columns without an explicit formula
      if (
        isGroupRow(row) &&
        col &&
        (col.type === 'number' || col.type === 'currency' || col.type === 'percent')
      ) {
        const descLeaves = getDescendantLeaves(row.id);
        if (descLeaves.length > 0) {
          const nums = descLeaves.map((leaf) => toNumeric(getCellValue(leaf.id, colKey)));
          let rolled = 0;
          if (col.summary === 'avg') {
            rolled = nums.reduce((a, b) => a + b, 0) / nums.length;
          } else if (col.summary === 'min') {
            rolled = Math.min(...nums);
          } else if (col.summary === 'max') {
            rolled = Math.max(...nums);
          } else if (col.summary === 'count') {
            rolled = descLeaves.length;
          } else {
            rolled = nums.reduce((a, b) => a + b, 0);
          }
          computedCache.set(cacheKey, rolled);
          return rolled;
        }
      }

      const raw = row.values[colKey];
      computedCache.set(cacheKey, raw);
      return raw;
    } finally {
      visiting.delete(cacheKey);
    }
  };

  for (const row of rowMap.values()) {
    for (const col of columns) {
      const val = getCellValue(row.id, col.key);
      row.values[col.key] = val;
    }
  }

  return rows.map((r) => rowMap.get(r.id)!);
}

/** Computes column summary aggregation (`sum | avg | count | min | max`) across active leaf rows. */
export function computeColumnSummary(
  rows: readonly GridRowData[],
  col: GridColumnDef,
  excludedRowIds?: ReadonlySet<string>
): number | null {
  if (!col.summary) return null;

  const parentIds = new Set<string>();
  for (const r of rows) {
    if (r.parentId && !excludedRowIds?.has(r.id)) {
      parentIds.add(r.parentId);
    }
  }

  const activeLeaves = rows.filter(
    (r) => !excludedRowIds?.has(r.id) && !r.isGroup && !parentIds.has(r.id)
  );

  if (col.summary === 'count') {
    return activeLeaves.filter((r) => {
      const v = r.values[col.key];
      return v !== null && v !== undefined && v !== '';
    }).length;
  }

  const nums: number[] = [];
  for (const r of activeLeaves) {
    const v = r.values[col.key];
    if (v !== null && v !== undefined && v !== '') {
      nums.push(toNumeric(v));
    }
  }
  if (nums.length === 0) return 0;

  switch (col.summary) {
    case 'sum':
      return nums.reduce((acc, n) => acc + n, 0);
    case 'avg':
      return nums.reduce((acc, n) => acc + n, 0) / nums.length;
    case 'min':
      return Math.min(...nums);
    case 'max':
      return Math.max(...nums);
  }
}
