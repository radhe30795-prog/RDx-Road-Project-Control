/**
 * Road-wise Work Report aggregation (2026-12-13).
 * One simple report: per road, pavement + culverts + drain + retaining
 * wall + toe wall — total / completed / balance. Read-only; quantities
 * come from BOQ (executed = opening balance + Approved e-MB) and the
 * Pul-Puliya structures register. Nothing is invented here.
 *
 * Pavement summary measure: kilometres. Total = road length.
 * Completed km = billed top-layer progress (bituminous OGPC + CC
 * panel items, value-weighted executed vs BOQ) x total length, so a
 * road whose top layer is not yet billed shows 0 km completed even
 * when GSB/WMM are advanced; layer quantities are in the detail.
 * Drain completed uses the billed PCC drain BOQ item proportion when
 * billed quantity exists, otherwise the structures register.
 * Culverts/retaining/toe wall have no single BOQ item mapping, so
 * they use the register completedQuantity/status. No double counting.
 */

export type WorkReportRoad = {
  id: number;
  roadCode: string;
  roadName: string;
  roadLengthKm: number;
};

export type WorkReportBoqItem = {
  id: number;
  roadId: number | null;
  itemCode: string;
  chapter: string;
  description: string;
  unit: string;
  contractQty: number;
  rate: number;
  executedQty: number; // opening balance + Approved e-MB
};

export type WorkReportStructure = {
  id: number;
  roadId: number;
  structureType: string;
  chainageFrom: string;
  chainageTo: string | null;
  locationDescription: string | null;
  count: number;
  length: number | null;
  quantity: number;
  completedQuantity: number;
  unit: string;
  status: string;
};

export type TotalCompletedBalance = {
  total: number;
  completed: number;
  balance: number;
  /** True when completed exceeds total (excess / data to verify). */
  excess: boolean;
};

export type PavementDetailRow = {
  layer: string;
  itemCode: string;
  description: string;
  unit: string;
  total: number;
  completed: number;
  balance: number;
  excess: boolean;
};

export type StructureDetailRow = {
  structureType: string;
  chainage: string;
  description: string;
  unit: string;
  total: number;
  completed: number;
  balance: number;
  status: string;
  excess: boolean;
};

export type RoadWorkRow = {
  roadId: number;
  roadCode: string;
  roadName: string;
  roadLengthKm: number;
  /** Pavement length in km (total = road length). */
  pavement: TotalCompletedBalance;
  culverts: TotalCompletedBalance; // Nos
  drain: TotalCompletedBalance; // m
  retainingWall: TotalCompletedBalance; // m
  toeWall: TotalCompletedBalance; // m
  pavementDetail: PavementDetailRow[];
  structureDetail: StructureDetailRow[];
};

export type RoadWorkReport = {
  rows: RoadWorkRow[];
  total: Omit<RoadWorkRow, "roadId" | "roadCode" | "roadName" | "pavementDetail" | "structureDetail">;
  /** Drain/wall register rows whose quantity still looks like a 1 m placeholder. */
  placeholderQuantityRows: number;
};

const CULVERT_TYPES = new Set([
  "Slab Culvert",
  "HPC",
  "Box Culvert",
  "Minor Bridge",
  "Causeway",
]);

function sorOf(itemCode: string): string {
  const parts = String(itemCode || "").split("-");
  return (parts.length > 1 ? parts.slice(1).join("-") : itemCode)
    .replace(/\s+/g, "")
    .toLowerCase();
}

/** Pavement layer for a BOQ item, or null when it is not pavement work. */
export function pavementLayer(item: Pick<WorkReportBoqItem, "itemCode" | "chapter" | "description">): string | null {
  const sor = sorOf(item.itemCode);
  const desc = String(item.description || "").toLowerCase();
  const chapter = String(item.chapter || "").toLowerCase();
  if (sor.startsWith("4.1") || desc.includes("granular sub-base") || desc.includes("granular sub base")) return "GSB";
  if (sor === "4.8" || desc.includes("wet mix macadam")) return "WMM";
  if (chapter.includes("chapter 5") || chapter.includes("bituminous")) return "Bituminous (BT)";
  if (sor === "6.1" || sor === "6.8" || desc.includes("panel concrete")) return "CC Pavement";
  return null;
}

function tcb(total: number, completed: number): TotalCompletedBalance {
  const balance = total - completed;
  return { total, completed, balance, excess: balance < -0.0005 };
}

function structureTotals(structures: WorkReportStructure[], types: Set<string> | string) {
  let total = 0;
  let completed = 0;
  for (const s of structures) {
    const match = typeof types === "string" ? s.structureType === types : types.has(s.structureType);
    if (!match) continue;
    if (typeof types !== "string") {
      // Culverts: count in Nos.
      const nos = Number(s.count) > 0 ? Number(s.count) : 1;
      total += nos;
      if (s.status === "Completed") completed += nos;
      else if (Number(s.quantity) > 0 && Number(s.completedQuantity) > 0) {
        completed += nos * Math.min(Number(s.completedQuantity) / Number(s.quantity), 1);
      }
    } else {
      // Drain / walls: length in metres (quantity, fallback length).
      const qty = Number(s.quantity) > 0 ? Number(s.quantity) : Number(s.length || 0);
      total += qty;
      completed += s.status === "Completed" && Number(s.completedQuantity) <= 0
        ? qty
        : Number(s.completedQuantity || 0);
    }
  }
  return tcb(total, completed);
}

export function buildRoadWorkReport(
  roads: WorkReportRoad[],
  boqItems: WorkReportBoqItem[],
  structures: WorkReportStructure[],
): RoadWorkReport {
  let placeholderQuantityRows = 0;
  for (const s of structures) {
    if (["Drain", "Retaining Wall", "Toe Wall"].includes(s.structureType) && Number(s.quantity) === 1) {
      placeholderQuantityRows++;
    }
  }

  const rows: RoadWorkRow[] = roads.map((road) => {
    const items = boqItems.filter((b) => b.roadId === road.id);
    const pavementDetail: PavementDetailRow[] = [];
    for (const item of items) {
      const layer = pavementLayer(item);
      if (!layer) continue;
      // Zero-quantity BOQ rows (item not applicable on this road) add noise.
      if (Number(item.contractQty) <= 0 && Number(item.executedQty) <= 0) continue;
      const t = tcb(Number(item.contractQty), Number(item.executedQty));
      pavementDetail.push({
        layer,
        itemCode: item.itemCode,
        description: item.description,
        unit: item.unit,
        ...t,
      });
    }
    // Completed pavement km from billed top layer only (BT OGPC + CC).
    let topContractValue = 0;
    let topExecutedValue = 0;
    for (const item of items) {
      const sor = sorOf(item.itemCode);
      if (sor !== "5.13" && sor !== "6.1" && sor !== "6.8") continue;
      topContractValue += Number(item.contractQty) * Number(item.rate);
      topExecutedValue += Number(item.executedQty) * Number(item.rate);
    }
    const topProportion = topContractValue > 0 ? topExecutedValue / topContractValue : 0;
    const pavementCompletedKm = Number(road.roadLengthKm || 0) * topProportion;

    const roadStructures = structures.filter((s) => s.roadId === road.id);
    const structureDetail: StructureDetailRow[] = roadStructures.map((s) => {
      const isCulvert = CULVERT_TYPES.has(s.structureType);
      const total = isCulvert
        ? (Number(s.count) > 0 ? Number(s.count) : 1)
        : (Number(s.quantity) > 0 ? Number(s.quantity) : Number(s.length || 0));
      const completed = s.status === "Completed" && Number(s.completedQuantity) <= 0
        ? total
        : isCulvert && Number(s.quantity) > 0
          ? total * Math.min(Number(s.completedQuantity || 0) / Number(s.quantity), 1)
          : Number(s.completedQuantity || 0);
      const t = tcb(total, completed);
      return {
        structureType: s.structureType,
        chainage: s.chainageTo ? `${s.chainageFrom} – ${s.chainageTo}` : s.chainageFrom,
        description: s.locationDescription || "",
        unit: isCulvert ? "Nos" : "m",
        ...t,
        status: s.status,
      };
    });

    return {
      roadId: road.id,
      roadCode: road.roadCode,
      roadName: road.roadName,
      roadLengthKm: Number(road.roadLengthKm || 0),
      pavement: tcb(Number(road.roadLengthKm || 0), pavementCompletedKm),
      culverts: structureTotals(roadStructures, CULVERT_TYPES),
      drain: (() => {
        const register = structureTotals(roadStructures, "Drain");
        const drainItem = items.find((i) => sorOf(i.itemCode) === "6.5");
        if (drainItem && Number(drainItem.contractQty) > 0 && Number(drainItem.executedQty) > 0 && register.total > 0) {
          const proportion = Number(drainItem.executedQty) / Number(drainItem.contractQty);
          return tcb(register.total, register.total * proportion);
        }
        return register;
      })(),
      retainingWall: structureTotals(roadStructures, "Retaining Wall"),
      toeWall: structureTotals(roadStructures, "Toe Wall"),
      pavementDetail,
      structureDetail,
    };
  });


  const sum = (pick: (r: RoadWorkRow) => TotalCompletedBalance) =>
    tcb(
      rows.reduce((a, r) => a + pick(r).total, 0),
      rows.reduce((a, r) => a + pick(r).completed, 0),
    );

  return {
    rows,
    total: {
      roadLengthKm: rows.reduce((a, r) => a + r.roadLengthKm, 0),
      pavement: sum((r) => r.pavement),
      culverts: sum((r) => r.culverts),
      drain: sum((r) => r.drain),
      retainingWall: sum((r) => r.retainingWall),
      toeWall: sum((r) => r.toeWall),
    },
    placeholderQuantityRows,
  };
}
