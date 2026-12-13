import { describe, expect, it } from "vitest";
import {
  abstractQuantities,
  deviationCalc,
  reconciliationCalc,
  sorFromItemCode,
  validateDeviationApprove,
} from "../shared/embPhase2";

describe("opening balance abstract math", () => {
  it("adds opening qty to Previous only; Current unchanged", () => {
    const r = abstractQuantities({ openingQty: 120.5, previousApprovedQty: 30, currentQty: 45.25 });
    expect(r.previousQty).toBe(150.5);
    expect(r.currentQty).toBe(45.25);
    expect(r.uptoQty).toBe(195.75);
  });

  it("with no opening balance the abstract is identical to pre-Phase-2", () => {
    const r = abstractQuantities({ openingQty: 0, previousApprovedQty: 30, currentQty: 45.25 });
    expect(r).toEqual({ previousQty: 30, currentQty: 45.25, uptoQty: 75.25 });
  });

  it("opening-only item (no e-MB entries yet) still shows in Previous", () => {
    const r = abstractQuantities({ openingQty: 500, previousApprovedQty: 0, currentQty: 0 });
    expect(r).toEqual({ previousQty: 500, currentQty: 0, uptoQty: 500 });
  });
});

describe("deviation calculation", () => {
  it("flags excess over agreement with percent", () => {
    const c = deviationCalc({ agreementQty: 1000, cumulativeQty: 1150, sanctionedQty: 0 });
    expect(c.excessQty).toBe(150);
    expect(c.excessPercent).toBe(15);
    expect(c.isDeviation).toBe(true);
    expect(c.isCoveredBySanction).toBe(false);
    expect(c.unsanctionedExcessQty).toBe(150);
  });

  it("sanctioned deviation covers the excess", () => {
    const c = deviationCalc({ agreementQty: 1000, cumulativeQty: 1150, sanctionedQty: 200 });
    expect(c.allowedQty).toBe(1200);
    expect(c.unsanctionedExcessQty).toBe(0);
    expect(c.isCoveredBySanction).toBe(true);
  });

  it("within agreement is not a deviation", () => {
    const c = deviationCalc({ agreementQty: 1000, cumulativeQty: 999.999, sanctionedQty: 0 });
    expect(c.isDeviation).toBe(false);
    expect(c.excessQty).toBe(0);
  });
});

describe("deviation approve guard", () => {
  const base = {
    sor: "7.10(II)",
    rate: 4576,
    unit: "Cum",
    agreementQty: 1000,
    sanctionedQty: 0,
    cumulativeAfterQty: 1100,
  };

  it("blocks non-admin approval beyond agreement + sanction, naming SOR + rate", () => {
    const r = validateDeviationApprove({ ...base, actorRole: "qs_billing_engineer" });
    expect(r.ok).toBe(false);
    expect(r.error).toContain("7.10(II)");
    expect(r.error).toContain("4576");
    expect(r.error).toContain("agreement qty 1000");
    expect(r.error).toContain("cumulative after approval 1100");
  });

  it("never blocks Admin/GM; flags the override for audit", () => {
    const r = validateDeviationApprove({ ...base, actorRole: "admin" });
    expect(r.ok).toBe(true);
    expect(r.adminOverride).toBe(true);
  });

  it("allows approval covered by sanctioned deviation", () => {
    const r = validateDeviationApprove({ ...base, actorRole: "project_manager", sanctionedQty: 150 });
    expect(r.ok).toBe(true);
    expect(r.adminOverride).toBe(false);
  });
});

describe("OMMAS reconciliation difference", () => {
  it("flags mismatch when OMMAS qty lags RDx Approved", () => {
    const r = reconciliationCalc({ rdxApprovedQty: 800, ommasQty: 650, hasOmmasData: true });
    expect(r.differenceQty).toBe(150);
    expect(r.isMismatch).toBe(true);
  });

  it("no OMMAS data yet is a mismatch against approved qty, never invented", () => {
    const r = reconciliationCalc({ rdxApprovedQty: 800, ommasQty: 0, hasOmmasData: false });
    expect(r.hasOmmasData).toBe(false);
    expect(r.isMismatch).toBe(true);
  });

  it("equal quantities reconcile", () => {
    const r = reconciliationCalc({ rdxApprovedQty: 800, ommasQty: 800, hasOmmasData: true });
    expect(r.differenceQty).toBe(0);
    expect(r.isMismatch).toBe(false);
  });
});

describe("SOR extraction (SOR + Rate identification)", () => {
  it("extracts SOR from road-prefixed item code", () => {
    expect(sorFromItemCode("L026-7.10(II)")).toBe("7.10(II)");
    expect(sorFromItemCode("7.10(II)")).toBe("7.10(II)");
  });
});
