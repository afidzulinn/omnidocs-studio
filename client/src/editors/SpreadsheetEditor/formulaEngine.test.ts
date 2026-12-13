import { describe, expect, it } from 'vitest';
import { evaluateCell, formatEvaluatedValue } from './formulaEngine';
import type { CellData } from '../../types';

describe('Spreadsheet Formula Engine', () => {
  const cells: Record<string, CellData> = {
    A1: { raw: '10' },
    A2: { raw: '20' },
    A3: { raw: '30' },
    B1: { raw: '=SUM(A1:A3)' },
    B2: { raw: '=AVERAGE(A1:A3)' },
    B3: { raw: '=IF(B1>50, "High", "Low")' },
    C1: { raw: '=(A1 + A2) * 2 - 5' },
    D1: { raw: '=D2' },
    D2: { raw: '=D1' },
  };

  it('evaluates SUM, AVERAGE, IF, and arithmetic expressions', () => {
    expect(evaluateCell('B1', cells)).toBe(60);
    expect(evaluateCell('B2', cells)).toBe(20);
    expect(evaluateCell('B3', cells)).toBe('High');
    expect(evaluateCell('C1', cells)).toBe(55);
  });

  it('detects circular references cleanly', () => {
    expect(evaluateCell('D1', cells)).toBe('#CYCLE!');
  });

  it('formats currency and percentages', () => {
    expect(formatEvaluatedValue(1250.5, { format: 'currency' })).toBe('$1,250.50');
    expect(formatEvaluatedValue(0.256, { format: 'percent' })).toBe('25.6%');
  });
});
