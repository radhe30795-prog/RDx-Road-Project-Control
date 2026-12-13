import { describe, expect, it } from "vitest";
import { buildRoadWorkReport, pavementLayer } from "../shared/roadWorkReport";

// Synthetic data only — no project/bill figures.
const roads = [
  { id: 1, roadCode: "R1", roadName: "Road One", roadLengthKm: 2 },
  { id: 2, roadCode: "R2", roadName: "Road Two", roadLengthKm: 3 },
];
const boq = [
  { id: 1, roadId: 1, itemCode: "R1-4.1(d)", chapter: "Chapter 4", description: "GSB", unit: "Cum", contractQty: 100, rate: 10, executedQty: 50 },
  { id: 2, roadId: 1, itemCode: "R1-4.8", chapter: "Chapter 4", description: "Wet Mix Macadam", unit: "Cum", contractQty: 100, rate: 10, executedQty: 0 },
  { id: 3, roadId: 1, itemCode: "R1-5.13", chapter: "Chapter 5", description: "OGPC", unit: "Sqm", contractQty: 1000, rate: 1, executedQty: 0 },
  { id: 4, roadId: 1, itemCode: "R1-7.1", chapter: "Chapter 7", description: "Culvert excavation", unit: "Cum", contractQty: 500, rate: 10, executedQty: 500 },
  { id: 5, roadId: 2, itemCode: "R2-6.8", chapter: "Chapter 6", description: "Panel concrete", unit: "Cum", contractQty: 10, rate: 100, executedQty: 10 },
  { id: 6, roadId: 2, itemCode: "R2-6.1", chapter: "Chapter 6", description: "CC pavement", unit: "Cum", contractQty: 0, rate: 100, executedQty: 0 },
];
const structures = [
  { id: 1, roadId: 1, structureType: "Slab Culvert", chainageFrom: "0+300", chainageTo: null, locationDescription: "", count: 1, length: 1.5, quantity: 1, completedQuantity: 1, unit: "Nos", status: "Completed" },
  { id: 2, roadId: 1, structureType: "HPC", chainageFrom: "0+800", chainageTo: null, locationDescription: "", count: 1, length: null, quantity: 1, completedQuantity: 0, unit: "Nos", status: "Not Started" },
  { id: 3, roadId: 1, structureType: "Drain", chainageFrom: "0+100", chainageTo: "0+300", locationDescription: "", count: 1, length: 200, quantity: 200, completedQuantity: 50, unit: "Nos", status: "In Progress" },
  { id: 4, roadId: 1, structureType: "Retaining Wall", chainageFrom: "0+500", chainageTo: "0+550", locationDescription: "", count: 1, length: 50, quantity: 50, completedQuantity: 0, unit: "Nos", status: "Completed" },
  { id: 5, roadId: 2, structureType: "Toe Wall", chainageFrom: "1+000", chainageTo: "1+001", locationDescription: "", count: 1, length: 1, quantity: 1, completedQuantity: 0, unit: "Nos", status: "Not Started" },
];

describe("road-wise work report", () => {
  it("classifies pavement layers and ignores structure items", () => {
    expect(pavementLayer(boq[0])).toBe("GSB");
    expect(pavementLayer(boq[1])).toBe("WMM");
    expect(pavementLayer(boq[2])).toBe("Bituminous (BT)");
    expect(pavementLayer(boq[3])).toBeNull();
    expect(pavementLayer(boq[4])).toBe("CC Pavement");
  });

  it("pavement in km: completed from billed top layer x road length", () => {
    const r = buildRoadWorkReport(roads, boq, structures);
    // Road 1: GSB billed but top layer (OGPC) not billed -> 0 km completed of 2 km
    expect(r.rows[0].pavement).toMatchObject({ total: 2, completed: 0, balance: 2 });
    // Road 2: panel concrete fully billed -> full 3 km; zero-qty CC row excluded
    expect(r.rows[1].pavement).toMatchObject({ total: 3, completed: 3, balance: 0 });
    expect(r.rows[1].pavementDetail).toHaveLength(1);
    expect(r.total.pavement).toMatchObject({ total: 5, completed: 3, balance: 2 });
  });

  it("drain completed follows billed drain item proportion when billed", () => {
    const withDrain = [...boq, { id: 7, roadId: 1, itemCode: "R1-6.5", chapter: "Chapter 6", description: "PCC Drain", unit: "Cum", contractQty: 100, rate: 10, executedQty: 25 }];
    const r = buildRoadWorkReport(roads, withDrain, structures);
    // Register total 200 m x billed proportion 25% = 50 m (register completed also 50 here)
    expect(r.rows[0].drain.completed).toBeCloseTo(50, 5);
    const r2 = buildRoadWorkReport(roads, withDrain.map((b) => b.id === 7 ? { ...b, executedQty: 50 } : b), structures);
    expect(r2.rows[0].drain.completed).toBeCloseTo(100, 5);
  });

  it("structures: culverts in Nos, drain/walls in metres, completed status counts full", () => {
    const r = buildRoadWorkReport(roads, boq, structures);
    expect(r.rows[0].culverts).toMatchObject({ total: 2, completed: 1, balance: 1 });
    expect(r.rows[0].drain).toMatchObject({ total: 200, completed: 50, balance: 150 });
    expect(r.rows[0].retainingWall).toMatchObject({ total: 50, completed: 50, balance: 0 });
    expect(r.total.toeWall.total).toBe(1);
    expect(r.placeholderQuantityRows).toBe(1);
  });

  it("flags excess when completed exceeds total", () => {
    const r = buildRoadWorkReport(roads, boq, [
      { ...structures[2], completedQuantity: 260 },
    ]);
    expect(r.rows[0].drain.balance).toBe(-60);
    expect(r.rows[0].drain.excess).toBe(true);
  });
});
