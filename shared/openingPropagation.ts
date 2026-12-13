/**
 * Opening-balance propagation math (2026-12-13).
 *
 * Rule (user-fixed): executed quantity for a BOQ item =
 * paper-MB opening balance (work billed before e-MB started, e.g. the
 * 3rd+4th RA delta) + Approved e-MB quantity (RA-01/02 entries already
 * in the ERP are Approved entries, separate from the opening delta, so
 * there is no double count). Every screen that shows executed /
 * cumulative quantity or amount must use this sum. With opening = 0
 * every helper below reduces to the pre-opening arithmetic exactly.
 *
 * Pure functions only; server/db.ts applies them to stored BOQ rows so
 * BOQ page, dashboard road progress, reports, billing generation and
 * activity sync all inherit the same executed quantity.
 */

function round3(n: number): number {
  return parseFloat(n.toFixed(3));
}

/** Executed quantity = opening + Approved e-MB. Zero opening = Approved only. */
export function executedWithOpening(params: {
  openingQty: number;
  approvedQty: number;
}): number {
  return round3((params.openingQty || 0) + (params.approvedQty || 0));
}

/**
 * Merge opening and Approved quantities per BOQ item into executed
 * quantities. Items with only an opening balance (no Approved e-MB yet)
 * are included — a sync must never drop them, and must never overwrite
 * executed with the Approved sum alone (that would erase the opening).
 */
export function mergeExecutedByItem(
  openingByItem: Map<number, number>,
  approvedByItem: Map<number, number>
): Map<number, number> {
  const out = new Map<number, number>();
  for (const [id, qty] of Array.from(approvedByItem.entries())) {
    out.set(id, executedWithOpening({ openingQty: 0, approvedQty: qty }));
  }
  for (const [id, qty] of Array.from(openingByItem.entries())) {
    out.set(
      id,
      executedWithOpening({ openingQty: qty, approvedQty: approvedByItem.get(id) || 0 })
    );
  }
  return out;
}

/** Balance quantity after executed, floored at 0 (same as BOQ sync). */
export function boqBalanceQty(contractQty: number, executedQty: number): number {
  return round3(Math.max(0, (contractQty || 0) - (executedQty || 0)));
}

export interface RoadProgressItem {
  contractQty: number;
  executedQty: number;
  rate: number;
}

/**
 * Value-weighted road progress % from BOQ items: executed value (capped
 * per item at contract qty, so deviation excess cannot push a road past
 * 100) over contract value. Identical formula to the existing
 * "Sync BOQ from e-MB" road-progress recalculation. Returns null when
 * the road has no priced BOQ value (caller leaves stored progress as-is).
 */
export function roadProgressPercent(items: RoadProgressItem[]): number | null {
  let contractVal = 0;
  let execVal = 0;
  for (const it of items) {
    const cq = it.contractQty || 0;
    const rate = it.rate || 0;
    if (cq <= 0 || rate <= 0) continue;
    contractVal += cq * rate;
    // Floor at 0: a negative adjustment opening must never make an
    // item contribute negative progress (executed = opening + Approved
    // is the approved billed qty, which is never below zero).
    execVal += Math.max(0, Math.min(it.executedQty || 0, cq)) * rate;
  }
  if (contractVal <= 0) return null;
  return parseFloat(Math.min(100, (execVal / contractVal) * 100).toFixed(2));
}

/**
 * Theoretical material consumption for executed work: opening work also
 * consumed material, so it counts beside measured e-MB quantity.
 * Zero opening = measured x factor, exactly as before.
 */
export function theoreticalConsumptionQty(params: {
  measuredQty: number;
  openingQty: number;
  factor: number;
}): number {
  return round3(((params.measuredQty || 0) + (params.openingQty || 0)) * params.factor);
}

/**
 * Total measurement value including the paper-MB opening amount.
 * Zero opening amount = entry value total, exactly as before.
 */
export function measurementValueWithOpening(
  entryValueTotal: number,
  openingAmount: number
): number {
  return parseFloat(((entryValueTotal || 0) + (openingAmount || 0)).toFixed(2));
}

/**
 * Cumulative executed gross with its two components, for display:
 * Approved e-MB amount (entries already in the ERP) + paper-MB opening
 * amount (billed before e-MB, entered as opening delta) = cumulative.
 * With net-delta opening rows (negative adjustments where
 * Approved exceeds the approved billed cumulative) this cumulative
 * equals the approved billed total exactly.
 */
export function cumulativeExecutedAmount(params: {
  approvedEmbAmount: number;
  openingAmount: number;
}): { approvedEmbAmount: number; openingAmount: number; cumulativeAmount: number } {
  const approvedEmbAmount = parseFloat((params.approvedEmbAmount || 0).toFixed(2));
  const openingAmount = parseFloat((params.openingAmount || 0).toFixed(2));
  return {
    approvedEmbAmount,
    openingAmount,
    cumulativeAmount: parseFloat((approvedEmbAmount + openingAmount).toFixed(2)),
  };
}

export type BilledDifferenceKind = "unset" | "pending" | "matched" | "billed-exceeds-erp";

/**
 * Difference between ERP cumulative executed gross and the Admin-entered
 * Billed Cumulative (Approved) department figure.
 * Positive (ERP above billed) = deduction / adjustment still pending in
 * the next RA bill. Zero = matched. Negative is reported honestly as
 * billed exceeding ERP — never relabelled as a pending deduction.
 * No billed figure entered yet = unset, no invented amount.
 */
export function billedDifference(params: {
  erpCumulativeAmount: number;
  billedAmount: number | null | undefined;
}): { difference: number | null; kind: BilledDifferenceKind } {
  if (params.billedAmount === null || params.billedAmount === undefined) {
    return { difference: null, kind: "unset" };
  }
  const difference = parseFloat(
    ((params.erpCumulativeAmount || 0) - params.billedAmount).toFixed(2)
  );
  if (Math.abs(difference) < 0.005) return { difference: 0, kind: "matched" };
  return difference > 0
    ? { difference, kind: "pending" }
    : { difference, kind: "billed-exceeds-erp" };
}

/**
 * Overall project progress %: VALUE-WEIGHTED, never a plain average of
 * road percentages (a small road at 0% must not drag down a large road
 * at 60%). Executed amount (opening net + Approved, per item floored
 * at zero) over agreement BOQ amount (contract qty x rate). Executed
 * is not capped per item here so the % tracks billed amount over
 * agreement amount. Returns null when there is no priced BOQ.
 */
export function overallProgressPercent(items: RoadProgressItem[], agreementAmount?: number | null): number | null {
  let contractVal = 0;
  let execVal = 0;
  for (const it of items) {
    const cq = it.contractQty || 0;
    const rate = it.rate || 0;
    if (rate <= 0) continue;
    if (cq > 0) contractVal += cq * rate;
    execVal += Math.max(0, it.executedQty || 0) * rate;
  }
  // Agreement amount (user-set) is the denominator when present,
  // otherwise total BOQ amount.
  const denominator = agreementAmount && agreementAmount > 0 ? agreementAmount : contractVal;
  if (denominator <= 0) return null;
  return parseFloat(Math.min(100, (execVal / denominator) * 100).toFixed(2));
}
