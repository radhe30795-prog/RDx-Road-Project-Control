import { describe, expect, it } from "vitest";
import {
  billedDifference,
  boqBalanceQty,
  cumulativeExecutedAmount,
  executedWithOpening,
  measurementValueWithOpening,
  mergeExecutedByItem,
  overallProgressPercent,
  roadProgressPercent,
  theoreticalConsumptionQty,
} from "../shared/openingPropagation";

// Synthetic data only. Rule: executed = opening (paper-MB delta) +
// Approved e-MB (RA-01/02 style entries already in the ERP).

describe("executed = opening + Approved e-MB", () => {
  it("adds the opening delta on top of Approved entries, no double count", () => {
    expect(executedWithOpening({ openingQty: 120.5, approvedQty: 30 })).toBe(150.5);
  });

  it("zero opening is identical to Approved-only arithmetic", () => {
    expect(executedWithOpening({ openingQty: 0, approvedQty: 30 })).toBe(30);
    expect(executedWithOpening({ openingQty: 0, approvedQty: 0 })).toBe(0);
  });

  it("opening-only item (no Approved e-MB yet) still has executed qty", () => {
    expect(executedWithOpening({ openingQty: 500, approvedQty: 0 })).toBe(500);
  });
});

describe("Sync BOQ merge (opening must survive a recalculation)", () => {
  it("union of opening + Approved items; opening never overwritten by Approved sum", () => {
    const opening = new Map([[1, 120.5], [2, 500]]);
    const approved = new Map([[1, 30], [3, 75]]);
    const merged = mergeExecutedByItem(opening, approved);
    expect(merged.get(1)).toBe(150.5); // opening + Approved
    expect(merged.get(2)).toBe(500); // opening only, kept
    expect(merged.get(3)).toBe(75); // Approved only, unchanged
    expect(merged.size).toBe(3);
  });

  it("zero opening: merge is exactly the Approved map", () => {
    const approved = new Map([[1, 30], [3, 75.25]]);
    const merged = mergeExecutedByItem(new Map(), approved);
    expect(Array.from(merged.entries())).toEqual(Array.from(approved.entries()));
  });

  it("re-import / re-sync is idempotent (same inputs, same executed)", () => {
    const opening = new Map([[1, 120.5]]);
    const approved = new Map([[1, 30]]);
    const first = mergeExecutedByItem(opening, approved).get(1);
    const second = mergeExecutedByItem(opening, approved).get(1);
    expect(first).toBe(second);
    expect(first).toBe(150.5);
  });
});

describe("BOQ balance", () => {
  it("balance shrinks by opening + Approved", () => {
    expect(boqBalanceQty(1000, executedWithOpening({ openingQty: 120.5, approvedQty: 30 }))).toBe(849.5);
  });

  it("over-executed (deviation) balance floors at 0, as BOQ sync did", () => {
    expect(boqBalanceQty(100, 130)).toBe(0);
  });
});

describe("road progress % (value-weighted, opening included via executed)", () => {
  const items = (exec1: number, exec2: number) => [
    { contractQty: 1000, executedQty: exec1, rate: 100 },
    { contractQty: 500, executedQty: exec2, rate: 200 },
  ];

  it("opening raises road progress without any new e-MB entry", () => {
    const before = roadProgressPercent(items(300, 100)); // Approved only
    const after = roadProgressPercent(items(
      executedWithOpening({ openingQty: 200, approvedQty: 300 }),
      executedWithOpening({ openingQty: 150, approvedQty: 100 })
    ));
    expect(before).toBe(25);
    expect(after).toBe(50);
  });

  it("zero opening: identical to the pre-opening sync formula", () => {
    expect(roadProgressPercent(items(300, 100))).toBe(25);
  });

  it("deviation excess is capped per item at contract qty (never >100)", () => {
    expect(roadProgressPercent(items(1500, 900))).toBe(100);
  });

  it("no priced BOQ value returns null (stored progress left untouched)", () => {
    expect(roadProgressPercent([{ contractQty: 0, executedQty: 10, rate: 100 }])).toBeNull();
    expect(roadProgressPercent([])).toBeNull();
  });
});

describe("material theoretical consumption", () => {
  it("opening work counts toward theoretical consumption", () => {
    expect(theoreticalConsumptionQty({ measuredQty: 800, openingQty: 200, factor: 1.25 })).toBe(1250);
  });

  it("zero opening is identical to measured x factor", () => {
    expect(theoreticalConsumptionQty({ measuredQty: 800, openingQty: 0, factor: 1.25 })).toBe(1000);
  });
});

describe("total measurement value", () => {
  it("adds paper-MB opening amount to e-MB entry value", () => {
    expect(measurementValueWithOpening(1000000, 250000.5)).toBe(1250000.5);
  });

  it("zero opening amount is identical to entry value total", () => {
    expect(measurementValueWithOpening(1000000, 0)).toBe(1000000);
  });
});

describe("cumulative executed gross display (Opening + Approved e-MB)", () => {
  it("shows both components and their sum", () => {
    const r = cumulativeExecutedAmount({ approvedEmbAmount: 4000000, openingAmount: 3250000.5 });
    expect(r.approvedEmbAmount).toBe(4000000);
    expect(r.openingAmount).toBe(3250000.5);
    expect(r.cumulativeAmount).toBe(7250000.5);
  });

  it("zero opening: cumulative is exactly the Approved e-MB amount", () => {
    const r = cumulativeExecutedAmount({ approvedEmbAmount: 4000000, openingAmount: 0 });
    expect(r.cumulativeAmount).toBe(4000000);
  });
});

describe("billed cumulative difference (synthetic amounts only)", () => {
  it("ERP above billed = deduction / adjustment pending", () => {
    const r = billedDifference({ erpCumulativeAmount: 7250000.5, billedAmount: 7200000 });
    expect(r).toEqual({ difference: 50000.5, kind: "pending" });
  });

  it("equal amounts = matched, zero difference", () => {
    expect(billedDifference({ erpCumulativeAmount: 7200000, billedAmount: 7200000 }))
      .toEqual({ difference: 0, kind: "matched" });
  });

  it("billed above ERP is reported honestly, not as pending deduction", () => {
    const r = billedDifference({ erpCumulativeAmount: 7100000, billedAmount: 7200000 });
    expect(r).toEqual({ difference: -100000, kind: "billed-exceeds-erp" });
  });

  it("no billed figure entered yet = unset, no invented amount", () => {
    expect(billedDifference({ erpCumulativeAmount: 7250000.5, billedAmount: null }))
      .toEqual({ difference: null, kind: "unset" });
    expect(billedDifference({ erpCumulativeAmount: 7250000.5, billedAmount: undefined }).kind)
      .toBe("unset");
  });
});

describe("negative adjustment opening (net delta)", () => {
  it("executed equals approved billed qty, never negative", () => {
    // Approved in ERP 50, approved billed cumulative 42 -> opening -8.
    expect(executedWithOpening({ openingQty: -8, approvedQty: 50 })).toBe(42);
    const merged = mergeExecutedByItem(new Map([[11, -8]]), new Map([[11, 50]]));
    expect(merged.get(11)).toBe(42);
  });
  it("road progress floors a negative executed contribution at zero", () => {
    const pct = roadProgressPercent([
      { contractQty: 100, executedQty: -5, rate: 10 },
      { contractQty: 100, executedQty: 50, rate: 10 },
    ]);
    expect(pct).toBe(25);
  });
});

describe("overall progress value-weighted", () => {
  it("weights by BOQ value, not plain road average", () => {
    // Big road 60% of 900 value, small road 0% of 100: plain average
    // would say 30%, value-weighted says 54%.
    const pct = overallProgressPercent([
      { contractQty: 90, executedQty: 54, rate: 10 },
      { contractQty: 10, executedQty: 0, rate: 10 },
    ]);
    expect(pct).toBe(54);
  });
  it("negative adjustment executed floors at zero, no priced BOQ = null", () => {
    expect(overallProgressPercent([{ contractQty: 10, executedQty: -2, rate: 10 }])).toBe(0);
    expect(overallProgressPercent([])).toBeNull();
  });
});
