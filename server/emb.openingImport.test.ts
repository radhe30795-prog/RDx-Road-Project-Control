import { describe, expect, it } from "vitest";
import {
  matchOpeningImport,
  normalizeSor,
  parseOpeningImportRows,
  type ImportBoqItem,
  type ImportRoad,
} from "../shared/embOpeningImport";

// Synthetic data only - no real bill figures.
const roads: ImportRoad[] = [
  { id: 1, roadId: "L001", roadName: "Alpha Road", projectId: 1 },
  { id: 2, roadId: "L002", roadName: "Beta Road", projectId: 1 },
];
const boqItems: ImportBoqItem[] = [
  { id: 11, itemCode: "L001-2.6(A)", projectId: 1, roadId: 1, rate: "500.00", unit: "Cum", contractQuantity: "1000" },
  { id: 12, itemCode: "L001-7.10(II)", projectId: 1, roadId: 1, rate: "2500.00", unit: "Cum", contractQuantity: "400" },
  // Duplicate SOR+rate in two sections of the same road.
  { id: 13, itemCode: "L002-3.4", projectId: 1, roadId: 2, rate: "800.00", unit: "Sqm", contractQuantity: "300" },
  { id: 14, itemCode: "L002-3.4", projectId: 1, roadId: 2, rate: "800.00", unit: "Sqm", contractQuantity: "100" },
];

describe("parseOpeningImportRows", () => {
  it("tolerates header aliases and skips EXAMPLE/blank rows", () => {
    const { rows, errors } = parseOpeningImportRows([
      { Road: "L001", "SOR Item No": "2.6(A)", Rate: "500", Qty: "120.5", Date: "01/12/2026", Source: "Paper MB" },
      { Road: "EXAMPLE-L000", "SOR Item No": "1.1", Rate: "100", Qty: "10" },
      { Road: "", "SOR Item No": "", Rate: "", Qty: "" },
    ]);
    expect(errors).toHaveLength(0);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ roadCode: "L001", sor: "2.6(A)", rate: 500, openingQty: 120.5, asOnDate: "2026-12-01" });
  });

  it("reports missing/invalid fields per row", () => {
    const { rows, errors } = parseOpeningImportRows([
      { RoadCode: "L001", SOR: "2.6(A)", Rate: "abc", OpeningQty: "10" },
      { RoadCode: "", SOR: "2.6(A)", Rate: "500", OpeningQty: "10" },
    ]);
    expect(rows).toHaveLength(0);
    expect(errors).toHaveLength(2);
  });
});

describe("matchOpeningImport", () => {
  it("matches by road + SOR + rate, with SOR notation variants", () => {
    const preview = matchOpeningImport({
      rows: [
        { rowNumber: 1, roadCode: "l001", sor: "7.10 (ii)", rate: 2500, openingQty: 40 },
        { rowNumber: 2, roadCode: "Alpha Road", sor: "L001-2.6(A)", rate: 500.004, openingQty: 10 },
      ],
      roads, boqItems, existingOpening: [],
    });
    expect(preview.summary.matched).toBe(2);
    expect(preview.summary.totalOpeningAmount).toBe(40 * 2500 + 10 * 500.004);
  });

  it("skips zero, flags unmatched with rate reason", () => {
    const preview = matchOpeningImport({
      rows: [
        { rowNumber: 2, roadCode: "L001", sor: "2.6(A)", rate: 500, openingQty: 0 },
        { rowNumber: 3, roadCode: "L001", sor: "2.6(A)", rate: 999, openingQty: 5 },
        { rowNumber: 4, roadCode: "L999", sor: "2.6(A)", rate: 500, openingQty: 5 },
      ],
      roads, boqItems, existingOpening: [],
    });
    expect(preview.summary).toMatchObject({ matched: 0, rejected: 0, skippedZero: 1, unmatched: 2 });
    expect(preview.rows[1].reason).toContain("does not match BOQ rate");
    expect(preview.rows[2].reason).toContain("not found");
  });

  it("negative adjustment rows match, are flagged, and net into the total", () => {
    // Synthetic: Approved already in ERP exceeds approved billed qty on
    // one item, so its net opening delta is negative. Opening total must
    // be the NET delta so opening + Approved = approved billed total.
    const preview = matchOpeningImport({
      rows: [
        { rowNumber: 1, roadCode: "L001", sor: "2.6(A)", rate: 500, openingQty: 100 },
        { rowNumber: 2, roadCode: "L001", sor: "7.10(II)", rate: 2500, openingQty: -8 },
      ],
      roads, boqItems, existingOpening: [],
    });
    expect(preview.summary.matched).toBe(2);
    expect(preview.summary.adjustments).toBe(1);
    expect(preview.summary.adjustmentAmount).toBe(-8 * 2500);
    expect(preview.summary.totalOpeningAmount).toBe(100 * 500 - 8 * 2500);
    expect(preview.summary.amountToWriteReplace).toBe(preview.summary.totalOpeningAmount);
    const adj = preview.rows[1];
    expect(adj.isAdjustment).toBe(true);
    expect(adj.parts[0].qty).toBe(-8);
    expect(adj.warnings.join(" ")).toContain("Adjustment row");
    // Re-import in skip mode: existing negative opening also counts as
    // existing, so nothing is rewritten.
    const second = matchOpeningImport({
      rows: [
        { rowNumber: 1, roadCode: "L001", sor: "2.6(A)", rate: 500, openingQty: 100 },
        { rowNumber: 2, roadCode: "L001", sor: "7.10(II)", rate: 2500, openingQty: -8 },
      ],
      roads, boqItems,
      existingOpening: [
        { roadId: 1, boqItemId: 11, openingQty: "100" },
        { roadId: 1, boqItemId: 12, openingQty: "-8" },
      ],
    });
    expect(second.summary.withExistingOpening).toBe(2);
    expect(second.summary.amountToWriteSkip).toBe(0);
  });

  it("splits duplicate BOQ sections by agreement qty, total exact, with warning", () => {
    const preview = matchOpeningImport({
      rows: [{ rowNumber: 1, roadCode: "L002", sor: "3.4", rate: 800, openingQty: 80 }],
      roads, boqItems, existingOpening: [],
    });
    const row = preview.rows[0];
    expect(row.status).toBe("matched");
    expect(row.parts).toHaveLength(2);
    expect(row.parts[0].qty).toBe(60); // 300/(300+100) of 80
    expect(row.parts[1].qty).toBe(20);
    expect(row.warnings.join(" ")).toContain("Duplicate BOQ rows");
  });

  it("merges duplicate file rows and is idempotent under replace totals", () => {
    const rows = [
      { rowNumber: 1, roadCode: "L001", sor: "2.6(A)", rate: 500, openingQty: 30 },
      { rowNumber: 2, roadCode: "L001", sor: "2.6(A)", rate: 500, openingQty: 20 },
    ];
    const first = matchOpeningImport({ rows, roads, boqItems, existingOpening: [] });
    expect(first.summary.duplicatesInFileMerged).toBe(1);
    expect(first.rows[0].row.openingQty).toBe(50);
    // Re-import after writing: same matched total, existing flagged,
    // skip-mode writes nothing, replace-mode writes the same amount.
    const second = matchOpeningImport({
      rows, roads, boqItems,
      existingOpening: [{ roadId: 1, boqItemId: 11, openingQty: "50" }],
    });
    expect(second.summary.withExistingOpening).toBe(1);
    expect(second.summary.amountToWriteSkip).toBe(0);
    expect(second.summary.amountToWriteReplace).toBe(first.summary.totalOpeningAmount);
  });

  it("normalizeSor handles case, spaces and punctuation", () => {
    expect(normalizeSor("7.10 (II)")).toBe(normalizeSor("7.10(ii)"));
    expect(normalizeSor("2.6-A")).toBe(normalizeSor("2.6.A"));
  });
});

describe("duplicate base road codes (L021 / L021B pattern)", () => {
  const dupRoads: ImportRoad[] = [
    { id: 1, roadId: "L021", roadName: "L021-Purkela To Kadampara", projectId: 1 },
    { id: 2, roadId: "L021B", roadName: "L021-PMGSY Road To Rajkheta", projectId: 1 },
  ];
  const dupBoq: ImportBoqItem[] = [
    { id: 21, itemCode: "L021-2.3", projectId: 1, roadId: 1, rate: "7.00", contractQuantity: "1000" },
    { id: 22, itemCode: "L021B-2.3", projectId: 1, roadId: 2, rate: "7.00", contractQuantity: "900" },
    { id: 23, itemCode: "L021B-9.9", projectId: 1, roadId: 2, rate: "123.00", contractQuantity: "50" },
  ];
  it("item only on variant road matches there with warning", () => {
    const p = matchOpeningImport({
      rows: [{ rowNumber: 1, roadCode: "L021", sor: "9.9", rate: 123, openingQty: 5 }],
      roads: dupRoads, boqItems: dupBoq, existingOpening: [],
    });
    expect(p.summary.matched).toBe(1);
    expect(p.rows[0].roadCodeMatched).toBe("L021B");
    expect(p.rows[0].warnings.join(" ")).toContain("variant road");
  });
  it("item on both roads matches exact code and warns to add RoadName", () => {
    const p = matchOpeningImport({
      rows: [{ rowNumber: 1, roadCode: "L021", sor: "2.3", rate: 7, openingQty: 5 }],
      roads: dupRoads, boqItems: dupBoq, existingOpening: [],
    });
    expect(p.rows[0].roadCodeMatched).toBe("L021");
    expect(p.rows[0].warnings.join(" ")).toContain("RoadName");
  });
  it("RoadName wins over base code", () => {
    const p = matchOpeningImport({
      rows: [{ rowNumber: 1, roadCode: "L021", roadName: "Rajkheta", sor: "2.3", rate: 7, openingQty: 5 }],
      roads: dupRoads, boqItems: dupBoq, existingOpening: [],
    });
    expect(p.summary.matched).toBe(1);
    expect(p.rows[0].roadCodeMatched).toBe("L021B");
  });
  it("parses RoadName column", () => {
    const { rows } = parseOpeningImportRows([
      { RoadCode: "L021", RoadName: "Rajkheta", SOR: "2.3", Rate: "7", OpeningQty: "5" },
    ]);
    expect(rows[0].roadName).toBe("Rajkheta");
  });
});

describe("combined SOR labels (A + B)", () => {
  const combBoq: ImportBoqItem[] = [
    { id: 31, itemCode: "L001-7.1(I)(i)", projectId: 1, roadId: 1, rate: "100.00", contractQuantity: "500" },
    { id: 32, itemCode: "L001-7.10(II)", projectId: 1, roadId: 1, rate: "900.00", contractQuantity: "200" },
    { id: 33, itemCode: "L001-7.1(II)", projectId: 1, roadId: 1, rate: "900.00", contractQuantity: "60" },
    { id: 34, itemCode: "L002-8.2", projectId: 1, roadId: 2, rate: "300.00", contractQuantity: "100" },
  ];
  it("identical components match that SOR with warning", () => {
    const p = matchOpeningImport({
      rows: [{ rowNumber: 1, roadCode: "L001", sor: "7.1 (I) (i) + 7.1 (I) (i)", rate: 100, openingQty: 10 }],
      roads, boqItems: combBoq, existingOpening: [],
    });
    expect(p.summary.matched).toBe(1);
    expect(p.rows[0].warnings.join(" ")).toContain("Combined SOR");
  });
  it("only one component at the rate matches it and names it", () => {
    const p = matchOpeningImport({
      rows: [{ rowNumber: 1, roadCode: "L002", sor: "8.1 + 8.2", rate: 300, openingQty: 10 }],
      roads, boqItems: combBoq, existingOpening: [],
    });
    expect(p.summary.matched).toBe(1);
    expect(p.rows[0].warnings.join(" ")).toContain("component 8.2");
  });
  it("both components at same rate is ambiguous - unmatched, never guessed", () => {
    const p = matchOpeningImport({
      rows: [{ rowNumber: 1, roadCode: "L001", sor: "7.1 (II) + 7.10 (II)", rate: 900, openingQty: 10 }],
      roads, boqItems: combBoq, existingOpening: [],
    });
    expect(p.summary.matched).toBe(0);
    expect(p.summary.unmatched).toBe(1);
    expect(p.rows[0].reason).toContain("ambiguous");
  });
});
