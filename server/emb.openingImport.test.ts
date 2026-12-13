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

  it("rejects negative, skips zero, flags unmatched with rate reason", () => {
    const preview = matchOpeningImport({
      rows: [
        { rowNumber: 1, roadCode: "L001", sor: "2.6(A)", rate: 500, openingQty: -5 },
        { rowNumber: 2, roadCode: "L001", sor: "2.6(A)", rate: 500, openingQty: 0 },
        { rowNumber: 3, roadCode: "L001", sor: "2.6(A)", rate: 999, openingQty: 5 },
        { rowNumber: 4, roadCode: "L999", sor: "2.6(A)", rate: 500, openingQty: 5 },
      ],
      roads, boqItems, existingOpening: [],
    });
    expect(preview.summary).toMatchObject({ matched: 0, rejected: 1, skippedZero: 1, unmatched: 2 });
    expect(preview.rows[2].reason).toContain("does not match BOQ rate");
    expect(preview.rows[3].reason).toContain("not found");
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
