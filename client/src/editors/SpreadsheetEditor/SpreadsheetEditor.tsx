import React, { useMemo, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDownAZ,
  ArrowUpZA,
  BarChart3,
  Bold,
  Columns3,
  Download,
  FunctionSquare,
  Italic,
  Plus,
  Rows3,
  Trash2,
  Underline,
} from 'lucide-react';
import type { CellContent, CellData, CellStyle, SheetTab } from '../../types';
import {
  colIndexToLetter,
  evaluateCell,
  formatEvaluatedValue,
  parseCellRef,
} from './formulaEngine';

interface Props {
  content: CellContent;
  onChange: (next: CellContent) => void;
  onExport: (format: string) => void;
}

export const SpreadsheetEditor: React.FC<Props> = ({ content, onChange, onExport }) => {
  const [selectedRef, setSelectedRef] = useState<string>('A1');
  const [editingRef, setEditingRef] = useState<string | null>(null);
  const [showChart, setShowChart] = useState(false);

  const activeSheet = useMemo(
    () => content.sheets.find((s) => s.id === content.activeSheetId) || content.sheets[0],
    [content]
  );

  const updateSheet = (updater: (sheet: SheetTab) => SheetTab) => {
    onChange({
      ...content,
      sheets: content.sheets.map((s) => (s.id === activeSheet.id ? updater(s) : s)),
    });
  };

  const setCellRaw = (ref: string, raw: string) => {
    updateSheet((sheet) => {
      const existing = sheet.cells[ref];
      const nextCells = { ...sheet.cells };
      if (raw === '' && !existing?.style) {
        delete nextCells[ref];
      } else {
        nextCells[ref] = { ...existing, raw };
      }
      return { ...sheet, cells: nextCells };
    });
  };

  const updateSelectedStyle = (patch: Partial<CellStyle>) => {
    updateSheet((sheet) => {
      const existing = sheet.cells[selectedRef] || { raw: '' };
      return {
        ...sheet,
        cells: {
          ...sheet.cells,
          [selectedRef]: {
            ...existing,
            style: { ...existing.style, ...patch },
          },
        },
      };
    });
  };

  const selectedCell: CellData = activeSheet?.cells[selectedRef] || { raw: '' };
  const selectedStyle = selectedCell.style || {};

  // Compute all evaluated values once per sheet change
  const evaluatedMap = useMemo(() => {
    const out: Record<string, ReturnType<typeof evaluateCell>> = {};
    if (!activeSheet) return out;
    for (const ref of Object.keys(activeSheet.cells)) {
      out[ref] = evaluateCell(ref, activeSheet.cells);
    }
    return out;
  }, [activeSheet]);

  // Quick numeric summary for active column
  const colSummary = useMemo(() => {
    const parsed = parseCellRef(selectedRef);
    if (!parsed || !activeSheet) return { count: 0, sum: 0, avg: 0 };
    const colLetter = colIndexToLetter(parsed.col);
    const nums: number[] = [];
    for (let r = 1; r <= activeSheet.rows; r++) {
      const v = evaluatedMap[`${colLetter}${r}`];
      if (typeof v === 'number' && Number.isFinite(v)) nums.push(v);
    }
    const sum = nums.reduce((a, b) => a + b, 0);
    return { count: nums.length, sum, avg: nums.length ? sum / nums.length : 0 };
  }, [selectedRef, activeSheet, evaluatedMap]);

  // Chart data derived from first two populated columns (label + numeric values)
  const chartData = useMemo(() => {
    if (!activeSheet) return [];
    const items: Array<{ label: string; value: number }> = [];
    for (let r = 1; r <= Math.min(activeSheet.rows, 30); r++) {
      const label = String(evaluatedMap[`A${r}`] ?? '').trim();
      const val = evaluatedMap[`E${r}`] ?? evaluatedMap[`B${r}`];
      if (label && typeof val === 'number' && Number.isFinite(val)) {
        items.push({ label, value: val });
      }
    }
    return items.slice(0, 10);
  }, [activeSheet, evaluatedMap]);

  const sortBySelectedCol = (asc: boolean) => {
    const parsed = parseCellRef(selectedRef);
    if (!parsed || !activeSheet) return;
    const colIdx = parsed.col;
    const rowIndices: number[] = [];
    for (let r = 2; r <= activeSheet.rows; r++) {
      let hasAny = false;
      for (let c = 0; c < activeSheet.cols; c++) {
        if (activeSheet.cells[`${colIndexToLetter(c)}${r}`]?.raw) {
          hasAny = true;
          break;
        }
      }
      if (hasAny) rowIndices.push(r);
    }

    const rowSnapshots = rowIndices.map((r) => {
      const rowData: Record<number, CellData> = {};
      for (let c = 0; c < activeSheet.cols; c++) {
        const cell = activeSheet.cells[`${colIndexToLetter(c)}${r}`];
        if (cell) rowData[c] = cell;
      }
      const sortVal = evaluatedMap[`${colIndexToLetter(colIdx)}${r}`] ?? '';
      return { rowData, sortVal };
    });

    rowSnapshots.sort((a, b) => {
      const av = a.sortVal;
      const bv = b.sortVal;
      if (typeof av === 'number' && typeof bv === 'number') return asc ? av - bv : bv - av;
      return asc ? String(av).localeCompare(String(bv)) : String(bv).localeCompare(String(av));
    });

    updateSheet((sheet) => {
      const nextCells = { ...sheet.cells };
      rowIndices.forEach((r) => {
        for (let c = 0; c < sheet.cols; c++) delete nextCells[`${colIndexToLetter(c)}${r}`];
      });
      rowSnapshots.forEach((snap, idx) => {
        const targetR = rowIndices[idx];
        Object.entries(snap.rowData).forEach(([cStr, cell]) => {
          nextCells[`${colIndexToLetter(Number(cStr))}${targetR}`] = cell;
        });
      });
      return { ...sheet, cells: nextCells };
    });
  };

  const addSheet = () => {
    const id = `sheet-${Date.now()}`;
    const next: SheetTab = {
      id,
      name: `Sheet ${content.sheets.length + 1}`,
      rows: 40,
      cols: 16,
      colWidths: {},
      cells: {},
    };
    onChange({ sheets: [...content.sheets, next], activeSheetId: id });
  };

  const deleteSheet = (id: string) => {
    if (content.sheets.length <= 1) return;
    const remaining = content.sheets.filter((s) => s.id !== id);
    onChange({
      sheets: remaining,
      activeSheetId: content.activeSheetId === id ? remaining[0].id : content.activeSheetId,
    });
  };

  const renameSheet = (id: string, currentName: string) => {
    const nextName = window.prompt('Rename sheet:', currentName);
    if (!nextName?.trim()) return;
    onChange({
      ...content,
      sheets: content.sheets.map((s) => (s.id === id ? { ...s, name: nextName.trim() } : s)),
    });
  };

  const moveSelection = (dRow: number, dCol: number) => {
    const parsed = parseCellRef(selectedRef);
    if (!parsed || !activeSheet) return;
    const nextR = Math.max(1, Math.min(activeSheet.rows, parsed.row + dRow));
    const nextC = Math.max(0, Math.min(activeSheet.cols - 1, parsed.col + dCol));
    setSelectedRef(`${colIndexToLetter(nextC)}${nextR}`);
  };

  if (!activeSheet) return null;

  const maxChartVal = Math.max(1, ...chartData.map((d) => Math.abs(d.value)));

  return (
    <div className="flex flex-col h-full bg-white select-none">
      {/* Spreadsheet Toolbar */}
      <div className="bg-white border-b border-slate-200 px-3 py-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1">
          <TBtn active={selectedStyle.bold} onClick={() => updateSelectedStyle({ bold: !selectedStyle.bold })} title="Bold">
            <Bold className="w-4 h-4" />
          </TBtn>
          <TBtn active={selectedStyle.italic} onClick={() => updateSelectedStyle({ italic: !selectedStyle.italic })} title="Italic">
            <Italic className="w-4 h-4" />
          </TBtn>
          <TBtn active={selectedStyle.underline} onClick={() => updateSelectedStyle({ underline: !selectedStyle.underline })} title="Underline">
            <Underline className="w-4 h-4" />
          </TBtn>
          <div className="h-5 w-px bg-slate-200 mx-1" />
          <label className="inline-flex items-center gap-1 text-[11px] text-slate-600 px-1" title="Text color">
            A
            <input
              type="color"
              value={selectedStyle.color || '#0f172a'}
              onChange={(e) => updateSelectedStyle({ color: e.target.value })}
              className="w-5 h-5 border border-slate-200 rounded cursor-pointer"
            />
          </label>
          <label className="inline-flex items-center gap-1 text-[11px] text-slate-600 px-1" title="Cell fill">
            Fill
            <input
              type="color"
              value={selectedStyle.bg || '#ffffff'}
              onChange={(e) => updateSelectedStyle({ bg: e.target.value })}
              className="w-5 h-5 border border-slate-200 rounded cursor-pointer"
            />
          </label>
          <div className="h-5 w-px bg-slate-200 mx-1" />
          <TBtn active={selectedStyle.align === 'left'} onClick={() => updateSelectedStyle({ align: 'left' })} title="Align Left">
            <AlignLeft className="w-4 h-4" />
          </TBtn>
          <TBtn active={selectedStyle.align === 'center'} onClick={() => updateSelectedStyle({ align: 'center' })} title="Align Center">
            <AlignCenter className="w-4 h-4" />
          </TBtn>
          <TBtn active={selectedStyle.align === 'right'} onClick={() => updateSelectedStyle({ align: 'right' })} title="Align Right">
            <AlignRight className="w-4 h-4" />
          </TBtn>
          <div className="h-5 w-px bg-slate-200 mx-1" />
          <select
            value={selectedStyle.format || 'general'}
            onChange={(e) => updateSelectedStyle({ format: e.target.value as CellStyle['format'] })}
            className="h-7 px-2 text-xs border border-slate-200 rounded bg-white text-slate-700"
          >
            <option value="general">General</option>
            <option value="number">Number (1,234.56)</option>
            <option value="currency">Currency ($)</option>
            <option value="percent">Percent (%)</option>
          </select>
          <div className="h-5 w-px bg-slate-200 mx-1" />
          <TBtn onClick={() => sortBySelectedCol(true)} title="Sort Column A → Z">
            <ArrowDownAZ className="w-4 h-4" />
          </TBtn>
          <TBtn onClick={() => sortBySelectedCol(false)} title="Sort Column Z → A">
            <ArrowUpZA className="w-4 h-4" />
          </TBtn>
          <TBtn onClick={() => updateSheet((s) => ({ ...s, rows: s.rows + 10 }))} title="Add 10 Rows">
            <Rows3 className="w-4 h-4" />
          </TBtn>
          <TBtn onClick={() => updateSheet((s) => ({ ...s, cols: s.cols + 4 }))} title="Add 4 Columns">
            <Columns3 className="w-4 h-4" />
          </TBtn>
          <TBtn active={showChart} onClick={() => setShowChart((v) => !v)} title="Toggle Quick Chart">
            <BarChart3 className="w-4 h-4" />
          </TBtn>
        </div>

        <div className="flex items-center gap-1.5">
          {(['xlsx', 'csv', 'json', 'pdf'] as const).map((fmt) => (
            <button
              key={fmt}
              onClick={() => onExport(fmt)}
              className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs font-medium bg-slate-100 hover:bg-emerald-600 hover:text-white text-slate-700 transition uppercase"
            >
              <Download className="w-3 h-3" /> {fmt}
            </button>
          ))}
        </div>
      </div>

      {/* Formula Bar */}
      <div className="flex items-center gap-2 px-3 py-1.5 bg-slate-50 border-b border-slate-200 text-xs">
        <div className="w-16 px-2 py-1 rounded bg-white border border-slate-300 font-mono font-semibold text-center text-slate-800">
          {selectedRef}
        </div>
        <FunctionSquare className="w-4 h-4 text-emerald-600 shrink-0" />
        <input
          type="text"
          value={selectedCell.raw}
          onChange={(e) => setCellRaw(selectedRef, e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') moveSelection(1, 0);
          }}
          placeholder="Type a value or formula, e.g. =SUM(B4:D4), =AVERAGE(B4:B6), =IF(E4>3000, &quot;High&quot;, &quot;OK&quot;)"
          className="flex-1 px-2.5 py-1 bg-white border border-slate-300 rounded font-mono text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
        />
      </div>

      {/* Grid + Optional Chart Panel */}
      <div className="flex flex-1 min-h-0 overflow-hidden">
        <div className="flex-1 overflow-auto">
          <table className="border-collapse table-fixed text-xs">
            <thead className="sticky top-0 z-10 bg-slate-100">
              <tr>
                <th className="w-11 min-w-[44px] border border-slate-300 bg-slate-200/80 text-slate-500 font-medium text-center" />
                {Array.from({ length: activeSheet.cols }).map((_, cIdx) => {
                  const colLetter = colIndexToLetter(cIdx);
                  const w = activeSheet.colWidths[cIdx] || 110;
                  return (
                    <th
                      key={colLetter}
                      style={{ width: `${w}px`, minWidth: `${w}px` }}
                      className="border border-slate-300 py-1 font-semibold text-slate-600 text-center bg-slate-100"
                    >
                      {colLetter}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: activeSheet.rows }).map((_, rIdx) => {
                const rowNum = rIdx + 1;
                return (
                  <tr key={rowNum} className="h-7">
                    <td className="sticky left-0 z-[5] bg-slate-100 border border-slate-300 text-center text-slate-500 font-mono text-[11px]">
                      {rowNum}
                    </td>
                    {Array.from({ length: activeSheet.cols }).map((__, cIdx) => {
                      const ref = `${colIndexToLetter(cIdx)}${rowNum}`;
                      const cell = activeSheet.cells[ref];
                      const isSelected = selectedRef === ref;
                      const isEditing = editingRef === ref;
                      const evaluated = evaluatedMap[ref] ?? '';
                      const displayText = formatEvaluatedValue(evaluated, cell?.style);

                      return (
                        <td
                          key={ref}
                          onClick={() => {
                            setSelectedRef(ref);
                            if (editingRef && editingRef !== ref) setEditingRef(null);
                          }}
                          onDoubleClick={() => {
                            setSelectedRef(ref);
                            setEditingRef(ref);
                          }}
                          style={{
                            backgroundColor: cell?.style?.bg || undefined,
                            color: cell?.style?.color || '#0f172a',
                            fontWeight: cell?.style?.bold ? 700 : 400,
                            fontStyle: cell?.style?.italic ? 'italic' : 'normal',
                            textDecoration: cell?.style?.underline ? 'underline' : 'none',
                            textAlign:
                              cell?.style?.align || (typeof evaluated === 'number' ? 'right' : 'left'),
                          }}
                          className={`border border-slate-200 px-1.5 py-0.5 truncate cursor-cell ${
                            isSelected ? 'ring-2 ring-inset ring-emerald-600 bg-emerald-50/30' : 'hover:bg-slate-50'
                          }`}
                        >
                          {isEditing ? (
                            <input
                              autoFocus
                              value={cell?.raw ?? ''}
                              onChange={(e) => setCellRaw(ref, e.target.value)}
                              onBlur={() => setEditingRef(null)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  setEditingRef(null);
                                  moveSelection(1, 0);
                                } else if (e.key === 'Tab') {
                                  e.preventDefault();
                                  setEditingRef(null);
                                  moveSelection(0, 1);
                                } else if (e.key === 'Escape') {
                                  setEditingRef(null);
                                }
                              }}
                              className="w-full h-full bg-white outline-none font-mono text-xs text-slate-900"
                            />
                          ) : (
                            <span className={typeof evaluated === 'string' && evaluated.startsWith('#') ? 'text-red-600 font-semibold' : ''}>
                              {displayText}
                            </span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Inline Bar Chart Side Panel */}
        {showChart && (
          <aside className="w-80 border-l border-slate-200 bg-slate-50 p-4 overflow-y-auto">
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-3 flex items-center gap-1.5">
              <BarChart3 className="w-4 h-4 text-emerald-600" /> Quick Chart Preview
            </div>
            {chartData.length === 0 ? (
              <p className="text-xs text-slate-500">
                Add labels in Column A and numeric values in Column B or E to visualize automatically.
              </p>
            ) : (
              <div className="space-y-2.5 bg-white p-3 rounded-lg border border-slate-200">
                {chartData.map((d, i) => (
                  <div key={i} className="space-y-1">
                    <div className="flex justify-between text-[11px] text-slate-700">
                      <span className="truncate font-medium max-w-[160px]">{d.label}</span>
                      <span className="font-mono text-slate-600">{d.value.toLocaleString()}</span>
                    </div>
                    <div className="h-3 bg-slate-100 rounded overflow-hidden">
                      <div
                        className="h-full bg-emerald-500 rounded transition-all"
                        style={{ width: `${Math.max(4, (Math.abs(d.value) / maxChartVal) * 100)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </aside>
        )}
      </div>

      {/* Sheet Tabs + Status Bar */}
      <div className="h-8 bg-slate-100 border-t border-slate-200 px-2 flex items-center justify-between text-xs">
        <div className="flex items-center gap-1 overflow-x-auto">
          {content.sheets.map((s) => (
            <div
              key={s.id}
              onClick={() => onChange({ ...content, activeSheetId: s.id })}
              onDoubleClick={() => renameSheet(s.id, s.name)}
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-t cursor-pointer border-t-2 ${
                s.id === activeSheet.id
                  ? 'bg-white text-emerald-700 font-semibold border-emerald-600 shadow-xs'
                  : 'text-slate-600 border-transparent hover:bg-slate-200/70'
              }`}
              title="Double-click to rename sheet"
            >
              <span>{s.name}</span>
              {content.sheets.length > 1 && (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    deleteSheet(s.id);
                  }}
                  className="text-slate-400 hover:text-red-500"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              )}
            </div>
          ))}
          <button
            onClick={addSheet}
            className="p-1 rounded text-slate-600 hover:bg-slate-200"
            title="Add new sheet"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex items-center gap-4 text-[11px] text-slate-600 pr-2">
          <span>Count: <strong>{colSummary.count}</strong></span>
          <span>Sum: <strong>{colSummary.sum.toLocaleString(undefined, { maximumFractionDigits: 2 })}</strong></span>
          <span>Avg: <strong>{colSummary.avg.toLocaleString(undefined, { maximumFractionDigits: 2 })}</strong></span>
        </div>
      </div>
    </div>
  );
};

const TBtn: React.FC<{ active?: boolean; onClick: () => void; title: string; children: React.ReactNode }> = ({
  active,
  onClick,
  title,
  children,
}) => (
  <button
    type="button"
    onClick={onClick}
    title={title}
    className={`p-1.5 rounded transition ${
      active ? 'bg-emerald-100 text-emerald-700' : 'text-slate-700 hover:bg-slate-100'
    }`}
  >
    {children}
  </button>
);
