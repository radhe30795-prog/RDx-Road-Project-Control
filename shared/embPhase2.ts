/**
 * OMMAS-level e-MB Phase 2 pure calculations (2026-12-13):
 * opening balance abstract math, deviation excess + approve guard,
 * OMMAS reconciliation difference. Shared by server (enforcement) and
 * client (display) so both always agree. Unit-tested in
 * server/emb.phase2.test.ts.
 *
 * Admin rule (user, absolute): Admin/GM is never blocked by the deviation
 * guard; the approval is audit-logged as an override instead.
 */

export const OMMAS_STATUSES = [
  "Not Entered",
  "Entered",
  "Checked",
  "Approved",
  "Billed",
  "Paid",
  "Returned",
] as const;
export type OmmasStatus = (typeof OMMAS_STATUSES)[number];

export const DEVIATION_STATUSES = ["Proposed", "Sanctioned", "Rejected"] as const;
export type DeviationStatus = (typeof DEVIATION_STATUSES)[number];

const EPS = 0.001;

function round3(n: number): number {
  return parseFloat(n.toFixed(3));
}

/** SOR part of a BOQ itemCode (format ROADCODE-SOR, e.g. L026-7.10(II)). */
export function sorFromItemCode(itemCode: string | null | undefined): string {
  const code = itemCode || "";
  return code.includes("-") ? code.split("-").slice(1).join("-") : code;
}

/**
 * RA abstract quantities with a paper-MB opening balance.
 * Previous = opening + Approved e-MB before the period; Current is the
 * period's Approved quantity; Up-to-date = Previous + Current.
 * With openingQty = 0 this is exactly the pre-Phase-2 arithmetic.
 */
export function abstractQuantities(params: {
  openingQty: number;
  previousApprovedQty: number;
  currentQty: number;
}): { previousQty: number; currentQty: number; uptoQty: number } {
  const previousQty = round3(params.openingQty + params.previousApprovedQty);
  const currentQty = round3(params.currentQty);
  return { previousQty, currentQty, uptoQty: round3(previousQty + currentQty) };
}

export interface DeviationCalc {
  agreementQty: number;
  cumulativeQty: number;
  sanctionedQty: number;
  /** agreement + sanctioned deviation: quantity payable without objection */
  allowedQty: number;
  /** cumulative beyond agreement quantity (0 when within) */
  excessQty: number;
  excessPercent: number;
  /** cumulative beyond agreement + sanctioned (0 when covered) */
  unsanctionedExcessQty: number;
  isDeviation: boolean;
  isCoveredBySanction: boolean;
}

export function deviationCalc(params: {
  agreementQty: number;
  cumulativeQty: number;
  sanctionedQty: number;
}): DeviationCalc {
  const agreementQty = round3(params.agreementQty);
  const cumulativeQty = round3(params.cumulativeQty);
  const sanctionedQty = round3(Math.max(0, params.sanctionedQty));
  const allowedQty = round3(agreementQty + sanctionedQty);
  const excessQty = round3(Math.max(0, cumulativeQty - agreementQty));
  const unsanctionedExcessQty = round3(Math.max(0, cumulativeQty - allowedQty));
  return {
    agreementQty,
    cumulativeQty,
    sanctionedQty,
    allowedQty,
    excessQty,
    excessPercent: agreementQty > 0 ? parseFloat(((excessQty / agreementQty) * 100).toFixed(2)) : 0,
    unsanctionedExcessQty,
    isDeviation: excessQty > EPS,
    isCoveredBySanction: excessQty > EPS && unsanctionedExcessQty <= EPS,
  };
}

export interface DeviationApproveCheck {
  ok: boolean;
  /** true when Admin/GM approves beyond agreement + sanction (audit it) */
  adminOverride: boolean;
  error?: string;
  calc: DeviationCalc;
}

/**
 * Guard for approving an entry: cumulative quantity AFTER this approval
 * (opening + already-Approved + this entry) must stay within agreement +
 * sanctioned deviation. Non-admin is blocked with a named error; Admin/GM
 * is never blocked and the caller audit-logs the override.
 */
export function validateDeviationApprove(params: {
  actorRole: string;
  sor: string;
  rate: number;
  unit: string;
  agreementQty: number;
  sanctionedQty: number;
  cumulativeAfterQty: number;
}): DeviationApproveCheck {
  const calc = deviationCalc({
    agreementQty: params.agreementQty,
    cumulativeQty: params.cumulativeAfterQty,
    sanctionedQty: params.sanctionedQty,
  });
  if (calc.unsanctionedExcessQty <= EPS) return { ok: true, adminOverride: false, calc };
  if (params.actorRole === "admin") return { ok: true, adminOverride: true, calc };
  return {
    ok: false,
    adminOverride: false,
    calc,
    error:
      `Deviation not sanctioned for SOR ${params.sor} @ ₹${params.rate}/${params.unit}: ` +
      `agreement qty ${calc.agreementQty}, cumulative after approval ${calc.cumulativeQty}, ` +
      `sanctioned deviation ${calc.sanctionedQty} (allowed ${calc.allowedQty}). ` +
      `Record/sanction the deviation first, or ask Admin/GM to approve.`,
  };
}

export interface ReconciliationCalc {
  rdxApprovedQty: number;
  ommasQty: number;
  /** RDx Approved minus OMMAS quantity (positive = OMMAS is behind) */
  differenceQty: number;
  hasOmmasData: boolean;
  isMismatch: boolean;
}

export function reconciliationCalc(params: {
  rdxApprovedQty: number;
  ommasQty: number;
  hasOmmasData: boolean;
}): ReconciliationCalc {
  const rdxApprovedQty = round3(params.rdxApprovedQty);
  const ommasQty = round3(params.ommasQty);
  const differenceQty = round3(rdxApprovedQty - ommasQty);
  return {
    rdxApprovedQty,
    ommasQty,
    differenceQty,
    hasOmmasData: params.hasOmmasData,
    isMismatch: Math.abs(differenceQty) > EPS,
  };
}
