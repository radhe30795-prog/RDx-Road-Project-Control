import React, { useState } from "react";
import { ChevronDown, ChevronRight, FileDown, Loader2, Printer } from "lucide-react";
import * as XLSX from "xlsx";
import { trpc } from "../lib/trpc";

type TCB = { total: number; completed: number; balance: number; excess: boolean };

const fmt = (n: number, digits = 0) =>
  n.toLocaleString("en-IN", { minimumFractionDigits: digits, maximumFractionDigits: digits });
const fmtQty = (n: number) => fmt(n, Math.abs(n) % 1 > 0.0005 ? 2 : 0);

function Cells({ value, digits = 0 }: { value: TCB; digits?: number }) {
  const f = (n: number) => (digits ? fmt(n, digits) : fmtQty(n));
  return (
    <>
      <td className="px-2 py-2 text-right tabular-nums">{f(value.total)}</td>
      <td className="px-2 py-2 text-right tabular-nums font-semibold text-emerald-700">{f(value.completed)}</td>
      <td className={`px-2 py-2 text-right tabular-nums ${value.excess ? "font-bold text-rose-700" : ""}`}>
        {f(value.balance)}{value.excess ? " *" : ""}
      </td>
    </>
  );
}

const PRINT_CSS = `
@media print {
  @page { size: A4 landscape; margin: 8mm; }
  html, body { background: #fff !important; }
  .rwr-root { padding: 0 !important; max-width: none !important; }
  .rwr-title { font-size: 16px !important; }
  .rwr-subtitle { font-size: 8.5px !important; line-height: 1.35 !important; max-width: none !important; margin-top: 2px !important; }
  .rwr-head { margin-bottom: 6px !important; }
  .rwr-wrap { overflow: visible !important; border: none !important; border-radius: 0 !important; box-shadow: none !important; }
  .rwr-table { min-width: 0 !important; width: 100% !important; table-layout: fixed; font-size: 8.5px !important; }
  .rwr-table col:first-child { width: 16%; }
  .rwr-table col:not(:first-child) { width: 5.6%; }
  .rwr-table th, .rwr-table td { padding: 2px 3px !important; overflow-wrap: break-word; }
  .rwr-table thead { display: table-header-group; }
  .rwr-table tr { break-inside: avoid; }
  .rwr-table thead tr, .rwr-table tbody tr:last-child { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .rwr-road-name { padding-left: 0 !important; font-size: 7.5px !important; }
  .rwr-detail { display: grid !important; grid-template-columns: 1fr 1fr !important; gap: 10px !important; }
  .rwr-detail table { font-size: 7.5px !important; }
  .rwr-footnote { font-size: 8px !important; margin-top: 4px !important; }
}
`;

export default function RoadWorkReportPage() {
  const { data, isLoading } = trpc.reports.roadWork.useQuery();
  const [openRoad, setOpenRoad] = useState<number | null>(null);

  const downloadExcel = () => {
    if (!data) return;
    const head = [
      "Road", "Length (km)",
      "Pavement Total (km)", "Pavement Completed (km)", "Pavement Balance (km)",
      "Culverts Total (Nos)", "Culverts Completed (Nos)", "Culverts Balance (Nos)",
      "Drain Total (m)", "Drain Completed (m)", "Drain Balance (m)",
      "Retaining Wall Total (m)", "Retaining Wall Completed (m)", "Retaining Wall Balance (m)",
      "Toe Wall Total (m)", "Toe Wall Completed (m)", "Toe Wall Balance (m)",
    ];
    const line = (name: string, km: number, r: any) => [
      name, km,
      +r.pavement.total.toFixed(2), +r.pavement.completed.toFixed(2), +r.pavement.balance.toFixed(2),
      r.culverts.total, r.culverts.completed, r.culverts.balance,
      r.drain.total, r.drain.completed, r.drain.balance,
      r.retainingWall.total, r.retainingWall.completed, r.retainingWall.balance,
      r.toeWall.total, r.toeWall.completed, r.toeWall.balance,
    ];
    const summary = [
      ["Road-wise Work Report"],
      ["Pavement completed km = billed top-layer (BT/CC) progress x road length. Executed = opening balance + Approved e-MB. Drain completed from billed drain item where billed, otherwise register; culverts/walls from structures register."],
      [],
      head,
      ...data.rows.map((r) => line(`${r.roadCode} — ${r.roadName}`, r.roadLengthKm, r)),
      line("TOTAL", data.total.roadLengthKm, data.total),
    ];
    const pavementDetail = [
      ["Road", "Layer", "Item", "Description", "Unit", "Total Qty", "Completed Qty", "Balance Qty"],
      ...data.rows.flatMap((r) => r.pavementDetail.map((d) => [
        `${r.roadCode} — ${r.roadName}`, d.layer, d.itemCode, d.description, d.unit,
        d.total, d.completed, d.balance,
      ])),
    ];
    const structureDetail = [
      ["Road", "Type", "Chainage", "Description", "Unit", "Total", "Completed", "Balance", "Status"],
      ...data.rows.flatMap((r) => r.structureDetail.map((d) => [
        `${r.roadCode} — ${r.roadName}`, d.structureType, d.chainage, d.description, d.unit,
        d.total, d.completed, d.balance, d.status,
      ])),
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(summary), "Summary");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(pavementDetail), "Pavement Detail");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(structureDetail), "Structures Detail");
    XLSX.writeFile(wb, "Road-wise_Work_Report.xlsx");
  };

  return (
    <div className="rwr-root mx-auto max-w-[1400px] p-4 sm:p-6">
      <style>{PRINT_CSS}</style>
      <div className="rwr-head mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="rwr-title text-2xl font-black text-slate-900">Road-wise Work Report</h1>
          <p className="hidden text-[10px] font-semibold text-slate-600 print:block">RDx Road Project Control · Generated {new Date().toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })}</p>
          <p className="rwr-subtitle mt-1 max-w-3xl text-sm text-slate-600">
            Pavement, culverts, drain, retaining wall and toe wall — total, completed and balance
            for every road. Pavement is in kilometres: total is the road length and completed
            length is the billed top-layer (bituminous / CC) progress applied to that length, so
            GSB/WMM progress is seen in the layer detail until the top layer is billed. Executed
            quantity is opening balance plus Approved e-MB. Drain completion follows the billed
            drain item where billed, otherwise the structures register; culvert and wall figures
            are from the structures register. Click a road for detail.
          </p>
        </div>
        <div className="flex gap-2 print:hidden">
          <button onClick={downloadExcel} disabled={!data}
            className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-800 disabled:opacity-50">
            <FileDown className="h-4 w-4" /> Download Excel
          </button>
          <button onClick={() => window.print()}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-bold text-slate-800 hover:bg-slate-50">
            <Printer className="h-4 w-4" /> Print
          </button>
        </div>
      </div>

      {isLoading || !data ? (
        <div className="flex items-center gap-2 py-16 text-slate-600">
          <Loader2 className="h-5 w-5 animate-spin" /> Loading report…
        </div>
      ) : (
        <div className="rwr-wrap overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
          <table className="rwr-table w-full min-w-[1180px] border-collapse text-sm">
            <colgroup>{Array.from({ length: 16 }).map((_, i) => <col key={i} />)}</colgroup>
            <thead>
              <tr className="bg-slate-900 text-white">
                <th rowSpan={2} className="px-3 py-2 text-left align-bottom">Road</th>
                <th colSpan={3} className="border-l border-slate-700 px-2 py-2 text-center">Pavement (km)</th>
                <th colSpan={3} className="border-l border-slate-700 px-2 py-2 text-center">Culverts (Nos)</th>
                <th colSpan={3} className="border-l border-slate-700 px-2 py-2 text-center">Drain (m)</th>
                <th colSpan={3} className="border-l border-slate-700 px-2 py-2 text-center">Retaining Wall (m)</th>
                <th colSpan={3} className="border-l border-slate-700 px-2 py-2 text-center">Toe Wall (m)</th>
              </tr>
              <tr className="bg-slate-700 text-xs text-white">
                {Array.from({ length: 5 }).map((_, i) => (
                  <React.Fragment key={i}>
                    <th className="border-l border-slate-600 px-2 py-1.5 text-right font-semibold">Total</th>
                    <th className="px-2 py-1.5 text-right font-semibold">Completed</th>
                    <th className="px-2 py-1.5 text-right font-semibold">Balance</th>
                  </React.Fragment>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.rows.map((r) => (
                <React.Fragment key={r.roadId}>
                  <tr
                    onClick={() => setOpenRoad(openRoad === r.roadId ? null : r.roadId)}
                    className="cursor-pointer border-t border-slate-100 hover:bg-amber-50"
                  >
                    <td className="px-3 py-2">
                      <span className="inline-flex items-center gap-1 font-bold text-slate-900">
                        {openRoad === r.roadId
                          ? <ChevronDown className="h-4 w-4 print:hidden" />
                          : <ChevronRight className="h-4 w-4 print:hidden" />}
                        {r.roadCode}
                      </span>
                      <span className="rwr-road-name block pl-5 text-xs text-slate-500">
                        {r.roadName} · {fmt(r.roadLengthKm, 2)} km
                      </span>
                    </td>
                    <Cells value={r.pavement} digits={2} />
                    <Cells value={r.culverts} />
                    <Cells value={r.drain} />
                    <Cells value={r.retainingWall} />
                    <Cells value={r.toeWall} />
                  </tr>
                  {openRoad === r.roadId && (
                    <tr className="border-t border-amber-100 bg-amber-50/50">
                      <td colSpan={16} className="px-4 py-3">
                        <div className="rwr-detail grid gap-4 lg:grid-cols-2">
                          <div>
                            <h3 className="mb-1 text-sm font-black text-slate-800">Pavement — layer-wise</h3>
                            <table className="w-full border-collapse text-xs">
                              <thead>
                                <tr className="bg-slate-200 text-left">
                                  <th className="px-2 py-1">Layer</th><th className="px-2 py-1">Item</th>
                                  <th className="px-2 py-1 text-right">Total</th>
                                  <th className="px-2 py-1 text-right">Completed</th>
                                  <th className="px-2 py-1 text-right">Balance</th>
                                  <th className="px-2 py-1">Unit</th>
                                </tr>
                              </thead>
                              <tbody>
                                {r.pavementDetail.map((d, i) => (
                                  <tr key={i} className="border-t border-slate-200">
                                    <td className="px-2 py-1 font-semibold">{d.layer}</td>
                                    <td className="px-2 py-1" title={d.description}>{d.itemCode}</td>
                                    <td className="px-2 py-1 text-right tabular-nums">{fmtQty(d.total)}</td>
                                    <td className="px-2 py-1 text-right tabular-nums">{fmtQty(d.completed)}</td>
                                    <td className={`px-2 py-1 text-right tabular-nums ${d.excess ? "font-bold text-rose-700" : ""}`}>{fmtQty(d.balance)}{d.excess ? " *" : ""}</td>
                                    <td className="px-2 py-1">{d.unit}</td>
                                  </tr>
                                ))}
                                {r.pavementDetail.length === 0 && (
                                  <tr><td colSpan={6} className="px-2 py-2 text-slate-500">No pavement BOQ items on this road.</td></tr>
                                )}
                              </tbody>
                            </table>
                          </div>
                          <div>
                            <h3 className="mb-1 text-sm font-black text-slate-800">Structures — chainage-wise</h3>
                            <table className="w-full border-collapse text-xs">
                              <thead>
                                <tr className="bg-slate-200 text-left">
                                  <th className="px-2 py-1">Type</th><th className="px-2 py-1">Chainage</th>
                                  <th className="px-2 py-1 text-right">Total</th>
                                  <th className="px-2 py-1 text-right">Completed</th>
                                  <th className="px-2 py-1 text-right">Balance</th>
                                  <th className="px-2 py-1">Unit</th><th className="px-2 py-1">Status</th>
                                </tr>
                              </thead>
                              <tbody>
                                {r.structureDetail.map((d, i) => (
                                  <tr key={i} className="border-t border-slate-200">
                                    <td className="px-2 py-1 font-semibold">{d.structureType}</td>
                                    <td className="px-2 py-1" title={d.description}>{d.chainage}</td>
                                    <td className="px-2 py-1 text-right tabular-nums">{fmtQty(d.total)}</td>
                                    <td className="px-2 py-1 text-right tabular-nums">{fmtQty(d.completed)}</td>
                                    <td className={`px-2 py-1 text-right tabular-nums ${d.excess ? "font-bold text-rose-700" : ""}`}>{fmtQty(d.balance)}{d.excess ? " *" : ""}</td>
                                    <td className="px-2 py-1">{d.unit}</td>
                                    <td className="px-2 py-1">{d.status}</td>
                                  </tr>
                                ))}
                                {r.structureDetail.length === 0 && (
                                  <tr><td colSpan={7} className="px-2 py-2 text-slate-500">No structures in the register for this road.</td></tr>
                                )}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              ))}
              <tr className="border-t-2 border-slate-900 bg-slate-100 font-black text-slate-900">
                <td className="px-3 py-2">TOTAL
                  <span className="block text-xs font-semibold text-slate-500">{fmt(data.total.roadLengthKm, 2)} km</span>
                </td>
                <Cells value={data.total.pavement} digits={2} />
                <Cells value={data.total.culverts} />
                <Cells value={data.total.drain} />
                <Cells value={data.total.retainingWall} />
                <Cells value={data.total.toeWall} />
              </tr>
            </tbody>
          </table>
        </div>
      )}

      <p className="rwr-footnote mt-3 text-xs text-slate-500">
        * Balance is negative: completed quantity exceeds the BOQ / register total — excess work or
        quantity to be verified.
        {data && data.placeholderQuantityRows > 0
          ? ` Note: ${data.placeholderQuantityRows} drain/wall register row(s) still carry a quantity of 1 m and should be corrected in the structures register.`
          : ""}
      </p>
    </div>
  );
}
