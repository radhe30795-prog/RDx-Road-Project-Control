import React, { useMemo, useState } from "react";
import * as XLSX from "xlsx";
import { toast } from "sonner";
import { AlertTriangle, Download, FileSpreadsheet } from "lucide-react";
import { trpc } from "../lib/trpc";
import { OMMAS_STATUSES, sorFromItemCode } from "../../../shared/embPhase2";

/**
 * OMMAS-level e-MB Phase 2 sections (2026-12-13): Opening Balance,
 * Deviation, OMMAS Reconciliation.
 *
 * The user has NO OMMAS login. OMMAS figures are typed in manually from
 * the department (PIU) printout/PDF; source print reference + print date
 * are recorded with every entry. Nothing here syncs with OMMAS.
 * Every list shows SOR Item No + Rate together (QS identification rule).
 */

const inputCls = "mt-1 w-full p-2.5 border border-slate-200 rounded-lg bg-slate-50 text-xs";
const labelCls = "font-bold text-slate-700 text-xs";
const btnPrimary = "px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-bold shadow disabled:opacity-50";
const btnSmall = "px-2 py-1 rounded font-bold text-[10px] border transition";

function fmt(n: any, digits = 3): string {
  const v = parseFloat(String(n ?? 0));
  return isNaN(v) ? "0" : v.toLocaleString("en-IN", { maximumFractionDigits: digits });
}

export default function EmbPhase2Sections(props: {
  projectId: number | null | undefined;
  isAdmin: boolean;
  roads: any[] | undefined;
}) {
  const { projectId, isAdmin, roads } = props;
  const [tab, setTab] = useState<"opening" | "deviation" | "ommas">("opening");

  const utils = trpc.useUtils();
  const { data: boqData } = trpc.boq.list.useQuery(
    { projectId: projectId ?? undefined },
    { enabled: !!projectId }
  );
  const { data: allMeasurements } = trpc.measurements.list.useQuery(
    { projectId: projectId ?? undefined },
    { enabled: !!projectId }
  );
  const { data: openingRows, refetch: refetchOpening } = trpc.measurements.openingBalances.useQuery(
    { projectId: projectId ?? 0 },
    { enabled: !!projectId }
  );
  const { data: deviationRows, refetch: refetchDeviation } = trpc.measurements.deviationOverview.useQuery(
    { projectId: projectId ?? 0 },
    { enabled: !!projectId }
  );
  const { data: recon, refetch: refetchRecon } = trpc.measurements.ommasReconciliation.useQuery(
    { projectId: projectId ?? 0 },
    { enabled: !!projectId }
  );

  const saveOpening = trpc.measurements.saveOpeningBalance.useMutation();
  const deleteOpening = trpc.measurements.deleteOpeningBalance.useMutation();
  const saveDeviation = trpc.measurements.saveDeviation.useMutation();
  const bulkOmmas = trpc.measurements.bulkUpdateOmmas.useMutation();

  const approvedByBoq = useMemo(() => {
    const map = new Map<number, number>();
    (allMeasurements || []).forEach(({ mb }: any) => {
      if (mb.status === "Approved") {
        map.set(mb.boqItemId, (map.get(mb.boqItemId) || 0) + parseFloat(String(mb.calculatedQuantity || 0)));
      }
    });
    return map;
  }, [allMeasurements]);

  // ---------- Opening balance form ----------
  const [obRoadId, setObRoadId] = useState<number>(0);
  const [obBoqId, setObBoqId] = useState<number>(0);
  const [obQty, setObQty] = useState("");
  const [obDate, setObDate] = useState("");
  const [obSource, setObSource] = useState("");
  const [obRemarks, setObRemarks] = useState("");
  const obBoqOptions = useMemo(
    () => (boqData || []).filter(({ boq }: any) => !obRoadId || boq.roadId === obRoadId),
    [boqData, obRoadId]
  );
  const obSelectedBoq = obBoqOptions.find(({ boq }: any) => boq.id === obBoqId)?.boq;
  const obApprovedQty = obBoqId ? approvedByBoq.get(obBoqId) || 0 : 0;
  const obExisting = (openingRows || []).find((r: any) => r.opening.boqItemId === obBoqId);

  const handleSaveOpening = async () => {
    if (!projectId || !obRoadId || !obBoqId || obQty === "") {
      toast.error("Select road, BOQ item and enter opening quantity.");
      return;
    }
    if (obApprovedQty > 0 && !window.confirm(
      `WARNING: This item already has ${fmt(obApprovedQty)} Approved e-MB quantity in RDx. ` +
      `Opening balance is only for paper-MB quantity NOT already in e-MB. Adding it will double-count in RA abstracts. Continue?`
    )) return;
    try {
      await saveOpening.mutateAsync({
        projectId, roadId: obRoadId, boqItemId: obBoqId, openingQty: obQty,
        asOnDate: obDate || undefined, sourceRef: obSource.trim() || undefined,
        remarks: obRemarks.trim() || undefined,
      });
      toast.success("Opening balance saved. It will appear in RA abstract Previous quantity.");
      setObQty(""); setObSource(""); setObRemarks("");
      refetchOpening(); refetchDeviation();
      utils.measurements.list.invalidate();
    } catch (err: any) {
      toast.error(err.message || "Failed to save opening balance");
    }
  };

  // ---------- Deviation form ----------
  const [devItem, setDevItem] = useState<any | null>(null);
  const [devRecordId, setDevRecordId] = useState<number | undefined>(undefined);
  const [devSanctionedQty, setDevSanctionedQty] = useState("");
  const [devReason, setDevReason] = useState("");
  const [devRef, setDevRef] = useState("");
  const [devDate, setDevDate] = useState("");
  const [devStatus, setDevStatus] = useState<"Proposed" | "Sanctioned" | "Rejected">("Proposed");
  const [devRemarks, setDevRemarks] = useState("");

  const openDeviationForm = (item: any, record?: any) => {
    setDevItem(item);
    setDevRecordId(record?.id);
    setDevSanctionedQty(record ? String(record.sanctionedQty) : String(item.excessQty ?? ""));
    setDevReason(record?.reason || "");
    setDevRef(record?.sanctionRef || "");
    setDevDate(record?.sanctionDate || "");
    setDevStatus(record?.status || "Proposed");
    setDevRemarks(record?.remarks || "");
  };

  const handleSaveDeviation = async () => {
    if (!projectId || !devItem) return;
    try {
      await saveDeviation.mutateAsync({
        id: devRecordId, projectId, roadId: devItem.roadId, boqItemId: devItem.boqItemId,
        excessQtySnapshot: String(devItem.excessQty ?? ""),
        sanctionedQty: devSanctionedQty || "0",
        reason: devReason.trim() || undefined,
        sanctionRef: devRef.trim() || undefined,
        sanctionDate: devDate || undefined,
        status: devStatus, remarks: devRemarks.trim() || undefined,
      });
      toast.success("Deviation record saved.");
      setDevItem(null);
      refetchDeviation();
    } catch (err: any) {
      toast.error(err.message || "Failed to save deviation record");
    }
  };

  const exportDeviationStatement = () => {
    const rows: any[][] = [[
      "Road", "SOR Item No", "Description", "Rate (Rs)", "Unit",
      "Agreement Qty", "Opening Qty", "Approved e-MB Qty", "Cumulative Qty",
      "Excess Qty", "Excess %", "Sanctioned Deviation Qty", "Unsanctioned Excess Qty",
      "Deviation Status", "Reason", "Sanction Reference", "Sanction Date",
    ]];
    (deviationRows || []).forEach((r: any) => {
      const rec = r.records?.[0];
      rows.push([
        `${r.roadCode} ${r.roadName}`, r.sor, r.description, r.rate, r.unit,
        r.agreementQty, r.openingQty, r.approvedQty, r.cumulativeQty,
        r.excessQty, r.excessPercent, r.sanctionedQty, r.unsanctionedExcessQty,
        rec?.status || "No record", rec?.reason || "", rec?.sanctionRef || "", rec?.sanctionDate || "",
      ]);
    });
    const ws = XLSX.utils.aoa_to_sheet(rows);
    ws["!cols"] = rows[0].map(() => ({ wch: 16 }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Deviation Statement");
    XLSX.writeFile(wb, `Deviation_Statement_${new Date().toISOString().split("T")[0]}.xlsx`);
    toast.success("Deviation statement downloaded.");
  };

  // ---------- OMMAS reconciliation ----------
  const [mismatchOnly, setMismatchOnly] = useState(false);
  const [reconItem, setReconItem] = useState<any | null>(null);
  const [reconEdits, setReconEdits] = useState<Record<number, any>>({});
  const [commonSourceRef, setCommonSourceRef] = useState("");
  const [commonPrintDate, setCommonPrintDate] = useState("");

  const openReconModal = (item: any) => {
    setReconItem(item);
    const edits: Record<number, any> = {};
    item.entries.forEach((e: any) => {
      edits[e.id] = { ommasStatus: e.ommasStatus, ommasQty: e.ommasQty, ommasRef: e.ommasRef };
    });
    setReconEdits(edits);
    setCommonSourceRef(item.entries.find((e: any) => e.ommasSourceRef)?.ommasSourceRef || "");
    setCommonPrintDate(item.entries.find((e: any) => e.ommasPrintDate)?.ommasPrintDate || "");
  };

  const handleSaveRecon = async () => {
    if (!reconItem) return;
    try {
      const items = reconItem.entries.map((e: any) => ({
        id: e.id,
        ommasStatus: reconEdits[e.id]?.ommasStatus,
        ommasQty: reconEdits[e.id]?.ommasQty === "" ? null : reconEdits[e.id]?.ommasQty,
        ommasRef: reconEdits[e.id]?.ommasRef || null,
        ommasSourceRef: commonSourceRef.trim() || null,
        ommasPrintDate: commonPrintDate || null,
      }));
      const res: any = await bulkOmmas.mutateAsync({ items });
      toast.success(`OMMAS data saved for ${res?.updated ?? items.length} entries (from department printout).`);
      setReconItem(null);
      refetchRecon();
      utils.measurements.list.invalidate();
    } catch (err: any) {
      toast.error(err.message || "Failed to save OMMAS data");
    }
  };

  if (!projectId) return null;

  const tabBtn = (key: typeof tab, label: string) => (
    <button
      onClick={() => setTab(key)}
      className={`px-3 py-2 rounded-lg text-xs font-bold border transition ${
        tab === key ? "bg-slate-900 text-white border-slate-900" : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
      }`}
    >
      {label}
    </button>
  );

  return (
    <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-4 space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {tabBtn("opening", "Opening Balance")}
        {tabBtn("deviation", "Deviation")}
        {tabBtn("ommas", "OMMAS Reconciliation")}
        <span className="text-[11px] text-slate-400 ml-1">
          OMMAS-level control: paper-MB opening, deviation sanction, department-print reconciliation.
        </span>
      </div>

      {tab === "opening" && (
        <div className="space-y-4">
          <div className="bg-red-50 border border-red-200 rounded-lg p-3 text-xs text-red-800 flex gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              <strong>Double-count warning:</strong> Opening balance is ONLY for quantity billed on the
              paper MB before e-MB, which is <strong>not</strong> already present as Approved e-MB entries.
              If RA-01 / RA-02 quantities are already in this system, do not enter them again here —
              Previous quantity in every RA abstract will double.
            </span>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div>
              <label className={labelCls}>Road *</label>
              <select value={obRoadId} onChange={(e) => { setObRoadId(parseInt(e.target.value)); setObBoqId(0); }} className={inputCls}>
                <option value={0}>Select road</option>
                {(roads || []).map((r: any) => (
                  <option key={r.id} value={r.id}>{r.roadId} - {r.roadName}</option>
                ))}
              </select>
            </div>
            <div className="col-span-2">
              <label className={labelCls}>BOQ Item (SOR + Rate) *</label>
              <select value={obBoqId} onChange={(e) => setObBoqId(parseInt(e.target.value))} className={inputCls}>
                <option value={0}>Select BOQ item</option>
                {obBoqOptions.map(({ boq }: any) => (
                  <option key={boq.id} value={boq.id}>
                    SOR {sorFromItemCode(boq.itemCode)} @ ₹{boq.rate}/{boq.unit} — {boq.chapter}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls}>Opening Quantity *</label>
              <input type="number" step="0.001" min="0" value={obQty} onChange={(e) => setObQty(e.target.value)} className={inputCls} placeholder="0.000" />
            </div>
            <div>
              <label className={labelCls}>As-on Date</label>
              <input type="date" value={obDate} onChange={(e) => setObDate(e.target.value)} className={inputCls} />
            </div>
            <div>
              <label className={labelCls}>Source (Paper MB No / Last RA Bill)</label>
              <input type="text" value={obSource} onChange={(e) => setObSource(e.target.value)} className={inputCls} placeholder="e.g. Paper MB-4 Pg 32 / RA-02" />
            </div>
            <div className="col-span-2">
              <label className={labelCls}>Remarks</label>
              <input type="text" value={obRemarks} onChange={(e) => setObRemarks(e.target.value)} className={inputCls} />
            </div>
          </div>

          {obBoqId > 0 && (
            <div className={`rounded-lg p-3 text-xs border ${obApprovedQty > 0 ? "bg-red-50 border-red-200 text-red-800" : "bg-emerald-50 border-emerald-200 text-emerald-800"}`}>
              SOR {sorFromItemCode(obSelectedBoq?.itemCode)} @ ₹{obSelectedBoq?.rate}/{obSelectedBoq?.unit} —
              existing <strong>Approved e-MB quantity: {fmt(obApprovedQty)} {obSelectedBoq?.unit}</strong>
              {obExisting ? <> • existing opening balance: <strong>{fmt(obExisting.opening.openingQty)}</strong> (saving will update it)</> : " • no opening balance recorded yet"}
              {obApprovedQty > 0 && " — overlap risk: only add paper-MB quantity above this Approved quantity."}
            </div>
          )}

          <button onClick={handleSaveOpening} disabled={saveOpening.isPending} className={btnPrimary}>
            {obExisting ? "Update Opening Balance" : "Save Opening Balance"}
          </button>

          <div className="overflow-auto">
            <table className="w-full text-left text-xs min-w-[900px]">
              <thead className="bg-slate-900 text-white uppercase tracking-wider text-[10px]">
                <tr>
                  <th className="p-2.5">Road</th><th className="p-2.5">SOR + Rate</th>
                  <th className="p-2.5 text-right">Opening Qty</th>
                  <th className="p-2.5 text-right">Approved e-MB Qty</th>
                  <th className="p-2.5">As-on / Source</th><th className="p-2.5">Entered By</th>
                  <th className="p-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {!(openingRows || []).length ? (
                  <tr><td colSpan={7} className="p-4 text-center text-slate-400">No opening balances recorded. RA abstracts use Approved e-MB quantity only.</td></tr>
                ) : (openingRows || []).map((r: any) => (
                  <tr key={r.opening.id} className="hover:bg-slate-50">
                    <td className="p-2.5 font-semibold">{r.road?.roadId} • {r.road?.roadName}</td>
                    <td className="p-2.5 font-mono">SOR {r.sor} @ ₹{fmt(r.boq?.rate, 2)}/{r.boq?.unit}
                      <span className="block text-[10px] text-slate-400 font-sans truncate max-w-[220px]">{r.boq?.description}</span></td>
                    <td className="p-2.5 text-right font-mono font-bold">{fmt(r.opening.openingQty)}</td>
                    <td className={`p-2.5 text-right font-mono ${r.approvedEmbQty > 0 ? "text-red-600 font-bold" : ""}`}>{fmt(r.approvedEmbQty)}</td>
                    <td className="p-2.5">{r.opening.asOnDate || "—"}<span className="block text-[10px] text-slate-400">{r.opening.sourceRef || ""}</span></td>
                    <td className="p-2.5 text-[10px] text-slate-500 max-w-[160px] truncate" title={r.opening.enteredBy || ""}>{r.opening.enteredBy || "—"}</td>
                    <td className="p-2.5 text-right whitespace-nowrap">
                      <button className={`${btnSmall} bg-amber-50 text-amber-700 border-amber-200`} onClick={() => {
                        setObRoadId(r.opening.roadId); setObBoqId(r.opening.boqItemId);
                        setObQty(String(r.opening.openingQty)); setObDate(r.opening.asOnDate || "");
                        setObSource(r.opening.sourceRef || ""); setObRemarks(r.opening.remarks || "");
                      }}>Edit</button>
                      {isAdmin && (
                        <button className={`${btnSmall} bg-red-50 text-red-700 border-red-200 ml-1`} onClick={async () => {
                          if (!window.confirm("Delete this opening balance? RA Previous quantity will change.")) return;
                          try { await deleteOpening.mutateAsync({ id: r.opening.id }); toast.success("Opening balance deleted."); refetchOpening(); refetchDeviation(); }
                          catch (err: any) { toast.error(err.message || "Delete failed"); }
                        }}>Delete</button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === "deviation" && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-slate-500">
              Items where cumulative quantity (opening + Approved e-MB) exceeds agreement quantity.
              Non-admin approval beyond agreement + sanctioned deviation is blocked; Admin/GM can approve (audit-logged as override).
            </p>
            <button onClick={exportDeviationStatement} disabled={!(deviationRows || []).length} className={`${btnPrimary} inline-flex items-center gap-1.5`}>
              <Download className="w-3.5 h-3.5" /> Deviation Statement (Excel)
            </button>
          </div>
          <div className="overflow-auto">
            <table className="w-full text-left text-xs min-w-[1050px]">
              <thead className="bg-slate-900 text-white uppercase tracking-wider text-[10px]">
                <tr>
                  <th className="p-2.5">Road</th><th className="p-2.5">SOR + Rate</th>
                  <th className="p-2.5 text-right">Agreement</th><th className="p-2.5 text-right">Cumulative</th>
                  <th className="p-2.5 text-right">Excess</th><th className="p-2.5 text-right">Sanctioned</th>
                  <th className="p-2.5 text-right">Unsanctioned</th><th className="p-2.5">Deviation Record</th>
                  <th className="p-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {!(deviationRows || []).length ? (
                  <tr><td colSpan={9} className="p-4 text-center text-slate-400">No item is beyond agreement quantity. No deviation needed.</td></tr>
                ) : (deviationRows || []).map((r: any) => (
                  <tr key={r.boqItemId} className="hover:bg-slate-50">
                    <td className="p-2.5 font-semibold">{r.roadCode}<span className="block text-[10px] text-slate-400 font-normal truncate max-w-[140px]">{r.roadName}</span></td>
                    <td className="p-2.5 font-mono">SOR {r.sor} @ ₹{fmt(r.rate, 2)}/{r.unit}
                      <span className="block text-[10px] text-slate-400 font-sans truncate max-w-[200px]">{r.description}</span></td>
                    <td className="p-2.5 text-right font-mono">{fmt(r.agreementQty)}</td>
                    <td className="p-2.5 text-right font-mono font-bold">{fmt(r.cumulativeQty)}
                      <span className="block text-[9px] text-slate-400 font-normal">Open {fmt(r.openingQty)} + Appr {fmt(r.approvedQty)}</span></td>
                    <td className="p-2.5 text-right font-mono text-red-600 font-bold">{fmt(r.excessQty)}
                      <span className="block text-[9px] font-normal">({fmt(r.excessPercent, 2)}%)</span></td>
                    <td className="p-2.5 text-right font-mono text-emerald-700">{fmt(r.sanctionedQty)}</td>
                    <td className={`p-2.5 text-right font-mono font-bold ${r.unsanctionedExcessQty > 0 ? "text-red-600" : "text-emerald-600"}`}>{fmt(r.unsanctionedExcessQty)}</td>
                    <td className="p-2.5">
                      {r.records?.length ? r.records.map((rec: any) => (
                        <button key={rec.id} onClick={() => openDeviationForm(r, rec)}
                          className="block text-left text-[10px] mb-1 px-1.5 py-0.5 rounded bg-slate-100 hover:bg-slate-200"
                          title="Edit deviation record">
                          {rec.status} • {fmt(rec.sanctionedQty)} {r.unit}{rec.sanctionRef ? ` • ${rec.sanctionRef}` : ""}
                        </button>
                      )) : <span className="text-[10px] text-red-500 font-bold">No record</span>}
                    </td>
                    <td className="p-2.5 text-right">
                      <button className={`${btnSmall} bg-indigo-50 text-indigo-700 border-indigo-200`} onClick={() => openDeviationForm(r)}>
                        + Deviation
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === "ommas" && (
        <div className="space-y-3">
          <div className="bg-blue-50 border border-blue-200 rounded-lg p-3 text-xs text-blue-800 flex gap-2">
            <FileSpreadsheet className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              OMMAS data is <strong>entered manually from the department (PIU) printout / PDF</strong> —
              there is no OMMAS login or automatic sync. Record the print reference and print date with
              every entry so each quantity traces back to the department print it came from.
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {OMMAS_STATUSES.map((s) => (
              <span key={s} className="px-2 py-1 rounded-full bg-slate-100 border border-slate-200 text-[10px] font-bold text-slate-600">
                {s}: {recon?.summary?.[s] ?? 0}
              </span>
            ))}
            <label className="ml-auto flex items-center gap-1.5 text-xs font-semibold text-slate-600">
              <input type="checkbox" checked={mismatchOnly} onChange={(e) => setMismatchOnly(e.target.checked)} />
              Mismatches only
            </label>
          </div>
          <div className="overflow-auto">
            <table className="w-full text-left text-xs min-w-[950px]">
              <thead className="bg-slate-900 text-white uppercase tracking-wider text-[10px]">
                <tr>
                  <th className="p-2.5">Road</th><th className="p-2.5">SOR + Rate</th>
                  <th className="p-2.5 text-right">RDx Approved Qty</th>
                  <th className="p-2.5 text-right">OMMAS Qty (from print)</th>
                  <th className="p-2.5 text-right">Difference</th>
                  <th className="p-2.5 text-center">Status</th>
                  <th className="p-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {!(recon?.rows || []).filter((r: any) => !mismatchOnly || r.isMismatch).length ? (
                  <tr><td colSpan={7} className="p-4 text-center text-slate-400">
                    {mismatchOnly ? "No mismatches. RDx and department print quantities agree." : "No e-MB entries yet for reconciliation."}
                  </td></tr>
                ) : (recon?.rows || []).filter((r: any) => !mismatchOnly || r.isMismatch).map((r: any) => (
                  <tr key={r.boqItemId} className="hover:bg-slate-50">
                    <td className="p-2.5 font-semibold">{r.roadCode}<span className="block text-[10px] text-slate-400 font-normal truncate max-w-[140px]">{r.roadName}</span></td>
                    <td className="p-2.5 font-mono">SOR {r.sor} @ ₹{fmt(r.rate, 2)}/{r.unit}
                      <span className="block text-[10px] text-slate-400 font-sans">{r.entryCount} entries</span></td>
                    <td className="p-2.5 text-right font-mono font-bold">{fmt(r.rdxApprovedQty)}</td>
                    <td className="p-2.5 text-right font-mono">{r.hasOmmasData ? fmt(r.ommasQty) : <span className="text-slate-400">Not entered</span>}</td>
                    <td className={`p-2.5 text-right font-mono font-bold ${r.isMismatch ? "text-red-600" : "text-emerald-600"}`}>{fmt(r.differenceQty)}</td>
                    <td className="p-2.5 text-center">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${r.isMismatch ? "bg-red-100 text-red-800" : "bg-emerald-100 text-emerald-800"}`}>
                        {r.isMismatch ? (r.hasOmmasData ? "Mismatch" : "Print data pending") : "Reconciled"}
                      </span>
                    </td>
                    <td className="p-2.5 text-right">
                      <button className={`${btnSmall} bg-blue-600 text-white border-blue-600`} onClick={() => openReconModal(r)}>
                        Enter from Print
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Deviation record modal */}
      {devItem && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl space-y-3 my-8">
            <h2 className="text-lg font-bold text-slate-900">{devRecordId ? "Edit" : "Add"} Deviation Record</h2>
            <div className="text-xs bg-amber-50 border border-amber-200 rounded-lg p-3 text-amber-800">
              {devItem.roadCode} • <strong className="font-mono">SOR {devItem.sor} @ ₹{fmt(devItem.rate, 2)}/{devItem.unit}</strong><br />
              Agreement {fmt(devItem.agreementQty)} • Cumulative {fmt(devItem.cumulativeQty)} • Excess {fmt(devItem.excessQty)} ({fmt(devItem.excessPercent, 2)}%)
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div><label className={labelCls}>Sanctioned Qty</label>
                <input type="number" step="0.001" min="0" value={devSanctionedQty} onChange={(e) => setDevSanctionedQty(e.target.value)} className={inputCls} /></div>
              <div><label className={labelCls}>Status</label>
                <select value={devStatus} onChange={(e) => setDevStatus(e.target.value as any)} className={inputCls}>
                  <option>Proposed</option><option>Sanctioned</option><option>Rejected</option>
                </select></div>
              <div><label className={labelCls}>Sanction Reference</label>
                <input type="text" value={devRef} onChange={(e) => setDevRef(e.target.value)} className={inputCls} placeholder="EE letter no / order" /></div>
              <div><label className={labelCls}>Sanction Date</label>
                <input type="date" value={devDate} onChange={(e) => setDevDate(e.target.value)} className={inputCls} /></div>
            </div>
            <div><label className={labelCls}>Reason for Deviation</label>
              <textarea rows={2} value={devReason} onChange={(e) => setDevReason(e.target.value)} className={inputCls} placeholder="Site condition / drawing change / extra length..." /></div>
            <div><label className={labelCls}>Remarks</label>
              <input type="text" value={devRemarks} onChange={(e) => setDevRemarks(e.target.value)} className={inputCls} /></div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button onClick={() => setDevItem(null)} className="px-4 py-2 border border-slate-200 rounded-lg text-slate-600 font-semibold text-xs">Cancel</button>
              <button onClick={handleSaveDeviation} disabled={saveDeviation.isPending} className={btnPrimary}>Save Deviation</button>
            </div>
          </div>
        </div>
      )}

      {/* OMMAS print entry modal: all entries of one item, one save */}
      {reconItem && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-3xl w-full p-6 shadow-2xl space-y-3 my-8">
            <h2 className="text-lg font-bold text-slate-900">OMMAS Entry from Department Printout</h2>
            <div className="text-xs bg-blue-50 border border-blue-200 rounded-lg p-3 text-blue-800">
              {reconItem.roadCode} • <strong className="font-mono">SOR {reconItem.sor} @ ₹{fmt(reconItem.rate, 2)}/{reconItem.unit}</strong>
              {" "}• RDx Approved {fmt(reconItem.rdxApprovedQty)} {reconItem.unit}.
              Type the OMMAS position from the PIU print/PDF — no OMMAS login is used.
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div><label className={labelCls}>Source Print / Abstract Reference (applies to all rows)</label>
                <input type="text" value={commonSourceRef} onChange={(e) => setCommonSourceRef(e.target.value)} className={inputCls} placeholder="e.g. PIU abstract print RA-03" /></div>
              <div><label className={labelCls}>Print Date (applies to all rows)</label>
                <input type="date" value={commonPrintDate} onChange={(e) => setCommonPrintDate(e.target.value)} className={inputCls} /></div>
            </div>
            <div className="overflow-auto max-h-[45vh]">
              <table className="w-full text-left text-xs min-w-[700px]">
                <thead className="bg-slate-900 text-white uppercase tracking-wider text-[10px] sticky top-0">
                  <tr>
                    <th className="p-2">MB No / Date</th><th className="p-2 text-right">RDx Qty</th>
                    <th className="p-2">OMMAS Status</th><th className="p-2 text-right">OMMAS Qty</th>
                    <th className="p-2">OMMAS Ref</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {reconItem.entries.map((e: any) => (
                    <tr key={e.id}>
                      <td className="p-2 font-mono font-bold">{e.mbNo}
                        <span className="block text-[10px] text-slate-400 font-normal">{e.mbDate} • {e.status} • {e.locationFrom} → {e.locationTo}</span></td>
                      <td className="p-2 text-right font-mono">{fmt(e.calculatedQuantity)}</td>
                      <td className="p-2">
                        <select value={reconEdits[e.id]?.ommasStatus || "Not Entered"}
                          onChange={(ev) => setReconEdits((p) => ({ ...p, [e.id]: { ...p[e.id], ommasStatus: ev.target.value } }))}
                          className="p-1.5 border border-slate-200 rounded bg-slate-50 text-xs">
                          {OMMAS_STATUSES.map((s) => <option key={s}>{s}</option>)}
                        </select>
                      </td>
                      <td className="p-2">
                        <input type="number" step="0.001" min="0" value={reconEdits[e.id]?.ommasQty ?? ""}
                          onChange={(ev) => setReconEdits((p) => ({ ...p, [e.id]: { ...p[e.id], ommasQty: ev.target.value } }))}
                          className="w-28 p-1.5 border border-slate-200 rounded bg-slate-50 text-xs font-mono text-right" placeholder="—" />
                      </td>
                      <td className="p-2">
                        <input type="text" value={reconEdits[e.id]?.ommasRef ?? ""}
                          onChange={(ev) => setReconEdits((p) => ({ ...p, [e.id]: { ...p[e.id], ommasRef: ev.target.value } }))}
                          className="w-36 p-1.5 border border-slate-200 rounded bg-slate-50 text-xs" placeholder="OMMAS entry ref" />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button onClick={() => setReconItem(null)} className="px-4 py-2 border border-slate-200 rounded-lg text-slate-600 font-semibold text-xs">Cancel</button>
              <button onClick={handleSaveRecon} disabled={bulkOmmas.isPending} className={btnPrimary}>
                Save All Entries
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
