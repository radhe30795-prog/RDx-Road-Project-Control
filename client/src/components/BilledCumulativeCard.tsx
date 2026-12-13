import React, { useEffect, useState } from "react";
import { toast } from "sonner";
import { trpc } from "../lib/trpc";
import { billedDifference } from "@shared/openingPropagation";

/**
 * Billed Cumulative (Approved) card (2026-12-13).
 *
 * Shows the Admin/GM-entered department-approved billed gross
 * cumulative beside the ERP cumulative executed gross (Approved e-MB +
 * paper-MB opening, computed by the caller). Difference = ERP - Billed:
 * positive is labelled "Deduction / adjustment pending", zero is
 * matched, negative is shown honestly as billed exceeding ERP.
 * No amount is hardcoded or seeded — until Admin sets it, the card
 * prompts "Set billed cumulative".
 */
export default function BilledCumulativeCard(props: {
  projectId: number | null | undefined;
  erpCumulativeAmount: number;
  isAdmin: boolean;
}) {
  const { projectId, erpCumulativeAmount, isAdmin } = props;
  const utils = trpc.useUtils();
  const { data: billed, refetch } = trpc.measurements.billedCumulative.useQuery(
    { projectId: projectId ?? 0 },
    { enabled: !!projectId }
  );
  const save = trpc.measurements.saveBilledCumulative.useMutation();

  const [editing, setEditing] = useState(false);
  const [label, setLabel] = useState("Billed Cumulative (Approved)");
  const [amount, setAmount] = useState("");
  const [asOnDate, setAsOnDate] = useState("");
  const [sourceRef, setSourceRef] = useState("");

  useEffect(() => {
    if (billed) {
      setLabel(billed.label || "Billed Cumulative (Approved)");
      setAmount(String(billed.grossAmount ?? ""));
      setAsOnDate(billed.asOnDate || "");
      setSourceRef(billed.sourceRef || "");
    }
  }, [billed]);

  const billedAmount = billed ? parseFloat(String(billed.grossAmount || 0)) : null;
  const diff = billedDifference({ erpCumulativeAmount, billedAmount });
  const cr = (n: number) => `₹${(n / 10000000).toFixed(2)} Cr`;
  const full = (n: number) =>
    `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;

  async function handleSave() {
    if (!projectId) return;
    const amt = parseFloat(amount);
    if (isNaN(amt) || amt < 0) {
      toast.error("Enter a valid billed cumulative gross amount (₹).");
      return;
    }
    try {
      await save.mutateAsync({
        projectId,
        label: label.trim() || undefined,
        grossAmount: String(amt),
        asOnDate: asOnDate || undefined,
        sourceRef: sourceRef.trim() || undefined,
      });
      toast.success("Billed Cumulative (Approved) saved.");
      setEditing(false);
      refetch();
      utils.measurements.billedCumulative.invalidate();
    } catch (err: any) {
      toast.error(err.message || "Failed to save billed cumulative");
    }
  }

  const inputCls =
    "mt-1 w-full p-2.5 border border-slate-200 rounded-lg bg-slate-50 text-xs";

  return (
    <div className="bg-white p-4 sm:p-5 rounded-xl border-2 border-blue-200 shadow-sm space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <span className="text-xs font-bold uppercase tracking-wider text-blue-700 block">
            {billed?.label || "Billed Cumulative (Approved)"}
          </span>
          {billedAmount !== null ? (
            <>
              <span className="text-3xl font-black text-slate-900">{cr(billedAmount)}</span>
              <span className="text-xs text-slate-500 block mt-1">
                {full(billedAmount)}
                {billed?.asOnDate ? ` • As on ${billed.asOnDate}` : ""}
                {billed?.sourceRef ? ` • ${billed.sourceRef}` : ""}
                {billed?.enteredBy ? ` • Entered by ${billed.enteredBy}` : ""}
              </span>
            </>
          ) : (
            <>
              <span className="text-xl font-black text-slate-400">Not set yet</span>
              <span className="text-xs text-slate-500 block mt-1">
                {isAdmin
                  ? "Set billed cumulative — enter the department-approved billed gross amount."
                  : "Admin/GM will enter the department-approved billed gross amount here."}
              </span>
            </>
          )}
        </div>
        <div className="text-xs sm:text-sm text-slate-600 space-y-1 text-right">
          <div>
            ERP Cumulative (Approved e-MB + Opening):{" "}
            <strong className="text-slate-900">{cr(erpCumulativeAmount)}</strong>
          </div>
          {diff.kind === "pending" && diff.difference !== null && (
            <div className="text-amber-700 font-bold">
              Deduction / adjustment pending: {cr(diff.difference)}
              <span className="block text-[11px] font-semibold text-amber-600">
                ERP is above billed by {full(diff.difference)} — to be adjusted in the next RA bill.
              </span>
            </div>
          )}
          {diff.kind === "matched" && (
            <div className="text-emerald-700 font-bold">
              Matched — ERP cumulative equals billed cumulative.
            </div>
          )}
          {diff.kind === "billed-exceeds-erp" && diff.difference !== null && (
            <div className="text-red-700 font-bold">
              Billed exceeds ERP cumulative by {cr(Math.abs(diff.difference))}
              <span className="block text-[11px] font-semibold text-red-500">
                Check opening balance / Approved e-MB entries — this is not a pending deduction.
              </span>
            </div>
          )}
          {diff.kind === "unset" && (
            <div className="text-slate-400 text-[11px]">
              Difference will show after the billed amount is set.
            </div>
          )}
        </div>
      </div>

      {isAdmin && !editing && (
        <button
          onClick={() => setEditing(true)}
          className="px-3 py-1.5 bg-blue-700 hover:bg-blue-800 text-white rounded-lg text-xs font-bold"
        >
          {billed ? "Edit billed cumulative" : "Set billed cumulative"}
        </button>
      )}

      {isAdmin && editing && (
        <div className="border border-slate-200 rounded-lg p-3 bg-slate-50 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="text-xs font-bold text-slate-700">
              Label
              <input className={inputCls} value={label} onChange={(e) => setLabel(e.target.value)} />
            </label>
            <label className="text-xs font-bold text-slate-700">
              Billed gross amount (₹)
              <input
                className={inputCls}
                type="number"
                min="0"
                step="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="Department-approved billed gross"
              />
            </label>
            <label className="text-xs font-bold text-slate-700">
              As on date
              <input
                className={inputCls}
                type="date"
                value={asOnDate}
                onChange={(e) => setAsOnDate(e.target.value)}
              />
            </label>
            <label className="text-xs font-bold text-slate-700">
              Source reference
              <input
                className={inputCls}
                value={sourceRef}
                onChange={(e) => setSourceRef(e.target.value)}
                placeholder="Bill Form / RA bill reference"
              />
            </label>
          </div>
          <div className="flex gap-2">
            <button
              onClick={handleSave}
              disabled={save.isPending}
              className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-bold disabled:opacity-50"
            >
              {save.isPending ? "Saving..." : "Save billed cumulative"}
            </button>
            <button
              onClick={() => setEditing(false)}
              className="px-4 py-2 bg-white border border-slate-300 text-slate-700 rounded-lg text-xs font-bold"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
