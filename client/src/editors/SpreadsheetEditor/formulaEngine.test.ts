import { describe, expect, it } from 'vitest';
import { evaluateCell, expandRange } from './formulaEngine';
import type { CellData, SheetTab } from '../../types';

describe('OmniDocs Spreadsheet Formula Engine (Standard + Enterprise Advanced)', () => {
  it('evaluates arithmetic, SUM, AVERAGE, and IF formulas', () => {
    const cells: Record<string, CellData> = {
      A1: { raw: '100' },
      A2: { raw: '200' },
      A3: { raw: '300' },
      A4: { raw: '=SUM(A1:A3)' },
      A5: { raw: '=AVERAGE(A1:A3)' },
      A6: { raw: '=IF(A4>500, "Over", "Under")' },
    };
    expect(evaluateCell('A4', cells)).toBe(600);
    expect(evaluateCell('A5', cells)).toBe(200);
    expect(evaluateCell('A6', cells)).toBe('Over');
  });

  it('detects division by zero and circular references safely', () => {
    const cells: Record<string, CellData> = {
      B1: { raw: '=10/0' },
      C1: { raw: '=C2+1' },
      C2: { raw: '=C1+1' },
      D1: { raw: '=IFERROR(B1, 0)' },
    };
    expect(evaluateCell('B1', cells)).toBe('#DIV/0!');
    expect(evaluateCell('C1', cells)).toBe('#CYCLE!');
    expect(evaluateCell('D1', cells)).toBe(0);
  });

  it('expands rectangular cell ranges cleanly', () => {
    expect(expandRange('A1', 'B2')).toEqual(['A1', 'B1', 'A2', 'B2']);
  });

  it('evaluates VLOOKUP, XLOOKUP, INDEX, MATCH, SUMIF, COUNTIF, AVERAGEIF', () => {
    const cells: Record<string, CellData> = {
      A1: { raw: 'Product' }, B1: { raw: 'Category' }, C1: { raw: 'Sales' },
      A2: { raw: 'Docs' }, B2: { raw: 'Core' }, C2: { raw: '1500' },
      A3: { raw: 'Sheets' }, B3: { raw: 'Core' }, C3: { raw: '2500' },
      A4: { raw: 'PDF' }, B4: { raw: 'Pro' }, C4: { raw: '900' },
      E1: { raw: '=VLOOKUP("Sheets", A2:C4, 3, FALSE)' },
      E2: { raw: '=XLOOKUP("PDF", A2:A4, C2:C4, 0)' },
      E3: { raw: '=XLOOKUP("Missing", A2:A4, C2:C4, "Not Found")' },
      E4: { raw: '=INDEX(C2:C4, MATCH("Docs", A2:A4, 0))' },
      E5: { raw: '=SUMIF(B2:B4, "Core", C2:C4)' },
      E6: { raw: '=COUNTIF(C2:C4, ">1000")' },
      E7: { raw: '=AVERAGEIF(B2:B4, "Core", C2:C4)' },
    };
    expect(evaluateCell('E1', cells)).toBe(2500);
    expect(evaluateCell('E2', cells)).toBe(900);
    expect(evaluateCell('E3', cells)).toBe('Not Found');
    expect(evaluateCell('E4', cells)).toBe(1500);
    expect(evaluateCell('E5', cells)).toBe(4000);
    expect(evaluateCell('E6', cells)).toBe(2);
    expect(evaluateCell('E7', cells)).toBe(2000);
  });

  it('evaluates cross-sheet references like Sheet2!A1 and Sheet2!B1:B3', () => {
    const sheet1: SheetTab = {
      id: 's1',
      name: 'Summary',
      rows: 10,
      cols: 5,
      colWidths: {},
      cells: {
        A1: { raw: '=Data!B1 + Data!B2' },
        A2: { raw: '=SUM(Data!B1:B3)' },
        A3: { raw: '=VLOOKUP("Gamma", Data!A1:B3, 2, FALSE)' },
      },
    };
    const sheet2: SheetTab = {
      id: 's2',
      name: 'Data',
      rows: 10,
      cols: 5,
      colWidths: {},
      cells: {
        A1: { raw: 'Alpha' }, B1: { raw: '10' },
        A2: { raw: 'Beta' }, B2: { raw: '20' },
        A3: { raw: 'Gamma' }, B3: { raw: '30' },
      },
    };
    const all = [sheet1, sheet2];
    expect(evaluateCell('A1', sheet1.cells, new Set(), all, sheet1.name)).toBe(30);
    expect(evaluateCell('A2', sheet1.cells, new Set(), all, sheet1.name)).toBe(60);
    expect(evaluateCell('A3', sheet1.cells, new Set(), all, sheet1.name)).toBe(30);
  });

  it('evaluates financial (PMT, NPV), statistical (STDEV), multi-criteria (SUMIFS, COUNTIFS), text & date functions', () => {
    const cells: Record<string, CellData> = {
      A1: { raw: 'East' }, B1: { raw: 'Pro' }, C1: { raw: '100' },
      A2: { raw: 'East' }, B2: { raw: 'Core' }, C2: { raw: '200' },
      A3: { raw: 'West' }, B3: { raw: 'Pro' }, C3: { raw: '300' },
      D1: { raw: '=SUMIFS(C1:C3, A1:A3, "East", B1:B3, "Pro")' },
      D2: { raw: '=COUNTIFS(B1:B3, "Pro", C1:C3, ">=100")' },
      D3: { raw: '=ROUND(STDEV(C1:C3), 2)' },
      D4: { raw: '=ROUND(PMT(0.05/12, 12, 12000), 2)' },
      D5: { raw: '=ROUND(NPV(0.1, 110, 121), 2)' },
      D6: { raw: '=PROPER("omnidocs studio")' },
      D7: { raw: '=DATEDIF("2026-01-01", "2026-01-31", "D")' },
    };
    expect(evaluateCell('D1', cells)).toBe(100);
    expect(evaluateCell('D2', cells)).toBe(2);
    expect(evaluateCell('D3', cells)).toBe(100);
    expect(evaluateCell('D4', cells)).toBe(-1027.29);
    expect(evaluateCell('D5', cells)).toBe(200);
    expect(evaluateCell('D6', cells)).toBe('Omnidocs Studio');
    expect(evaluateCell('D7', cells)).toBe(30);
  });
});
