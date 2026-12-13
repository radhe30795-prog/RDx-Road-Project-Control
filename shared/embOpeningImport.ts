/**
 * Opening Balance bulk Excel import (Phase 2.1, 2026-12-13).
 * Pure parsing + matching shared by client (preview) and server
 * (re-validation before commit) so both always agree.
 *
 * Sheet "Import_Ready" (or first sheet), columns:
 *   RoadCode, SOR, Rate, OpeningQty, AsOn, SourceRef
 * Header aliases are tolerated case-insensitively.
 *
 * Matching rule (QS identification): road by code (or name), BOQ item by
 * SOR Item No + Rate together (rate tolerance 0.01). SOR notation variants
 * are matched after normalizing case/spaces/punctuation.
 *
 * Duplicate BOQ rows: the same road+SOR+rate can exist in two BOQ
 * sections. The file quantity is the TOTAL for that item, so it is split
 * across the duplicate BOQ rows in proportion to their agreement
 * quantities (equal split if all agreement quantities are zero). This
 * keeps the RA abstract total exact and avoids a false deviation flag
 * against only one section. The split is always shown as a preview
 * warning - never silent.
 *
 * Duplicate rows inside the file (same road+SOR+rate) are merged by
 * summing quantity, with a warning, so re-import stays idempotent.
 *
 * Negative OpeningQty is an ADJUSTMENT row: where Approved e-MB quantity
 * already in the ERP exceeds the approved billed cumulative for an
 * item, the net opening delta for that item is negative. It is matched
 * and written like any other row (flagged in preview) so that
 * opening + Approved equals the approved billed quantity exactly and
 * the ERP cumulative matches the approved bill total. Zero is skipped.
 */

import { sorFromItemCode } from "./embPhase2";

export interface OpeningImportRow {
  rowNumber: number; // 1-based data row in sheet (header excluded)
  roadCode: string;
  /** Optional road name - wins over RoadCode when present. Needed when
   *  two ERP roads share a base code (e.g. L021 Purkela / L021B Rajkheta,
   *  T01 Kot / T01B Udumkela) and the file uses the base code for both. */
  roadName?: string;
  sor: string;
  rate: number;
  openingQty: number;
  asOnDate?: string;
  sourceRef?: string;
}

export interface OpeningImportParseError {
  rowNumber: number;
  message: string;
}

export interface ImportRoad {
  id: number;
  roadId: string; // road code, e.g. L026
  roadName: string;
  projectId: number;
}

export interface ImportBoqItem {
  id: number;
  itemCode: string;
  projectId: number;
  roadId: number | null;
  rate: string | number;
  unit?: string;
  description?: string;
  contractQuantity?: string | number;
  revisedQuantity?: string | number | null;
}

export interface ExistingOpening {
  roadId: number;
  boqItemId: number;
  openingQty: string | number;
}

export interface OpeningImportPart {
  boqItemId: number;
  roadId: number;
  qty: number;
}

export interface OpeningImportPreviewRow {
  row: OpeningImportRow;
  status: "matched" | "unmatched" | "rejected" | "skipped-zero";
  reason?: string;
  warnings: string[];
  roadId?: number;
  roadCodeMatched?: string;
  unit?: string;
  description?: string;
  /** BOQ rows the quantity will be written to (split when duplicates) */
  parts: OpeningImportPart[];
  /** existing opening qty summed over the matched BOQ rows */
  existingOpeningQty: number;
  amount: number;
  /** negative-quantity adjustment row (see header note) */
  isAdjustment?: boolean;
}

export interface OpeningImportPreview {
  rows: OpeningImportPreviewRow[];
  summary: {
    parsed: number;
    matched: number;
    unmatched: number;
    rejected: number;
    skippedZero: number;
    duplicatesInFileMerged: number;
    withExistingOpening: number;
    /** matched negative-quantity adjustment rows and their (negative) amount */
    adjustments: number;
    adjustmentAmount: number;
    totalOpeningAmount: number;
    /** amount that will be written under the chosen mode */
    amountToWriteReplace: number;
    amountToWriteSkip: number;
  };
}

const HEADER_ALIASES: Record<string, string[]> = {
  roadCode: ["roadcode", "road", "roadid", "roadno", "roadnumber"],
  roadName: ["roadname", "nameofroad", "roadfullname"],
  sor: ["sor", "itemno", "soritemno", "soritem", "itemcode", "item"],
  rate: ["rate", "rateinr", "raters", "unitrate"],
  openingQty: ["openingqty", "openingquantity", "qty", "quantity", "openingbalanceqty", "openingbalance"],
  asOnDate: ["ason", "asondate", "date", "openingdate"],
  sourceRef: ["sourceref", "sourcereference", "source", "reference", "ref"],
};

function normalizeHeader(h: string): string {
  return h.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function parseNumber(v: unknown): number {
  if (typeof v === "number") return v;
  const s = String(v ?? "").replace(/[₹,\s]/g, "");
  if (s === "" || s === "-") return NaN;
  return parseFloat(s);
}

/** Normalize a date cell to YYYY-MM-DD when recognizable, else keep text. */
export function normalizeImportDate(v: unknown): string | undefined {
  const s = String(v ?? "").trim();
  if (!s) return undefined;
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const dmy = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmy) {
    const [, d, m, y] = dmy;
    return `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
  }
  // Excel serial date (days since 1899-12-30)
  const n = parseFloat(s);
  if (!isNaN(n) && n > 20000 && n < 80000) {
    const dt = new Date(Date.UTC(1899, 11, 30) + Math.floor(n) * 86400000);
    return dt.toISOString().slice(0, 10);
  }
  return s.slice(0, 20);
}

/**
 * Parse sheet rows (objects keyed by header text, as XLSX sheet_to_json
 * produces) into import rows. EXAMPLE rows are skipped silently.
 */
export function parseOpeningImportRows(
  sheetRows: Record<string, unknown>[]
): { rows: OpeningImportRow[]; errors: OpeningImportParseError[] } {
  const rows: OpeningImportRow[] = [];
  const errors: OpeningImportParseError[] = [];
  if (!sheetRows.length) return { rows, errors };

  const headerMap = new Map<string, string>(); // normalized header -> field
  for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
    for (const a of aliases) headerMap.set(a, field);
  }
  const fieldOf = (row: Record<string, unknown>) => {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(row)) {
      const field = headerMap.get(normalizeHeader(key));
      if (field && out[field] === undefined) out[field] = value;
    }
    return out;
  };

  sheetRows.forEach((raw, idx) => {
    const rowNumber = idx + 1;
    const f = fieldOf(raw);
    const roadCode = String(f.roadCode ?? "").trim();
    const roadName = String(f.roadName ?? "").trim() || undefined;
    const sorRaw = String(f.sor ?? "").trim();
    if (!roadCode && !roadName && !sorRaw) return; // blank row
    if (/^example/i.test(roadCode) || /^example/i.test(sorRaw)) return;
    const rate = parseNumber(f.rate);
    const openingQty = parseNumber(f.openingQty);
    if (!roadCode && !roadName) { errors.push({ rowNumber, message: "RoadCode/RoadName is missing" }); return; }
    if (!sorRaw) { errors.push({ rowNumber, message: "SOR is missing" }); return; }
    if (isNaN(rate)) { errors.push({ rowNumber, message: `Rate is not a number for SOR ${sorRaw}` }); return; }
    if (isNaN(openingQty)) { errors.push({ rowNumber, message: `OpeningQty is not a number for SOR ${sorRaw}` }); return; }
    rows.push({
      rowNumber,
      roadCode,
      roadName,
      // Tolerate a full itemCode (ROAD-SOR) in the SOR column.
      sor: sorFromItemCode(sorRaw),
      rate,
      openingQty,
      asOnDate: normalizeImportDate(f.asOnDate),
      sourceRef: String(f.sourceRef ?? "").trim() || undefined,
    });
  });
  return { rows, errors };
}

/** SOR comparison key: case/space/punctuation-insensitive. */
export function normalizeSor(sor: string): string {
  return String(sor || "")
    .toUpperCase()
    .replace(/\s+/g, "")
    .replace(/[.]+$/g, "")
    .replace(/-/g, ".");
}

function round3(n: number): number {
  return parseFloat(n.toFixed(3));
}

function agreementQtyOf(boq: ImportBoqItem): number {
  const revised = parseFloat(String(boq.revisedQuantity ?? 0));
  if (revised > 0) return revised;
  return parseFloat(String(boq.contractQuantity ?? 0)) || 0;
}

/**
 * Match parsed rows against roads + BOQ items of one project.
 * Pure function: client preview and server commit use the same result.
 */
export function matchOpeningImport(params: {
  rows: OpeningImportRow[];
  roads: ImportRoad[];
  boqItems: ImportBoqItem[];
  existingOpening: ExistingOpening[];
}): OpeningImportPreview {
  const { roads, boqItems, existingOpening } = params;

  // Zero rows are skipped BEFORE merging. Negative rows are adjustment
  // rows and stay valid - they are flagged, never hidden.
  const previewRows: OpeningImportPreviewRow[] = [];
  const validRows: OpeningImportRow[] = [];
  for (const row of params.rows) {
    if (row.openingQty === 0) {
      previewRows.push({
        row, status: "skipped-zero", warnings: [], parts: [], existingOpeningQty: 0,
        amount: 0, reason: "Zero quantity - skipped",
      });
    } else {
      validRows.push(row);
    }
  }

  // Merge duplicate rows inside the file (same road+SOR+rate) by summing.
  const merged = new Map<string, { row: OpeningImportRow; mergedCount: number }>();
  let duplicatesInFileMerged = 0;
  for (const row of validRows) {
    const key = `${row.roadCode.toUpperCase()}|${(row.roadName || "").toUpperCase()}|${normalizeSor(row.sor)}|${row.rate.toFixed(2)}`;
    const prev = merged.get(key);
    if (prev) {
      prev.row = { ...prev.row, openingQty: round3(prev.row.openingQty + row.openingQty) };
      prev.mergedCount += 1;
      duplicatesInFileMerged += 1;
    } else {
      merged.set(key, { row: { ...row }, mergedCount: 1 });
    }
  }

  const existingByBoq = new Map<number, number>();
  for (const e of existingOpening) {
    existingByBoq.set(e.boqItemId, parseFloat(String(e.openingQty || 0)));
  }

  for (const { row, mergedCount } of Array.from(merged.values())) {
    const warnings: string[] = [];
    if (mergedCount > 1) {
      warnings.push(`${mergedCount} duplicate rows in file merged (quantities summed)`);
    }
    if (row.openingQty < 0) {
      warnings.push(
        `Adjustment row: negative opening quantity ${row.openingQty} - Approved e-MB exceeds approved billed cumulative for this item, net delta written as-is`
      );
    }
    const base: OpeningImportPreviewRow = {
      row, status: "unmatched", warnings, parts: [],
      existingOpeningQty: 0, amount: round3(row.openingQty * row.rate),
      isAdjustment: row.openingQty < 0,
    };

    // ---- Road resolution ----
    // RoadName (when given) wins: exact normalized name, else unique
    // contains-match. Without it, candidate roads are the exact code
    // plus base-code variants (L021 -> L021 + L021B, T01 -> T01 + T01B)
    // because bill files use the base code for both roads while ERP
    // stores the second road with a B suffix.
    const normName = (v: string) =>
      v.toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim();
    let candidateRoads: ImportRoad[] = [];
    if (row.roadName) {
      const want = normName(row.roadName);
      const exact = roads.filter((r) => normName(r.roadName) === want);
      const contains = roads.filter((r) => {
        const have = normName(r.roadName);
        // ERP names carry a code prefix (L021-Purkela To ...): also
        // compare with the first token (the code) stripped.
        const stripped = have.split(" ").slice(1).join(" ");
        return have.includes(want) || want.includes(have) ||
          (stripped && (stripped.includes(want) || want.includes(stripped)));
      });
      candidateRoads = exact.length ? exact : contains;
      if (!candidateRoads.length) {
        previewRows.push({ ...base, reason: `Road name "${row.roadName}" not found in this project` });
        continue;
      }
      if (candidateRoads.length > 1) {
        previewRows.push({
          ...base,
          reason: `Road name "${row.roadName}" matches ${candidateRoads.length} roads (${candidateRoads.map((r) => r.roadId).join(", ")}) - use the full road name`,
        });
        continue;
      }
    } else {
      const roadKey = row.roadCode.trim().toUpperCase();
      candidateRoads = roads.filter((r) => {
        const code = r.roadId.trim().toUpperCase();
        return code === roadKey || code === `${roadKey}B`;
      });
      if (!candidateRoads.length) {
        const byName = roads.filter((r) => normName(r.roadName) === normName(row.roadCode));
        candidateRoads = byName;
      }
      if (!candidateRoads.length) {
        previewRows.push({ ...base, reason: `Road "${row.roadCode}" not found in this project` });
        continue;
      }
    }

    // BOQ candidates per candidate road (SOR + Rate together).
    // Combined labels ("7.1 (II) + 7.10 (II)") come from bill forms that
    // group two SOR notations under one rate. Try each component with
    // the rate: exactly one distinct component matching = match with a
    // warning naming it; two distinct components both matching the same
    // rate = ambiguous, unmatched - never guess which section.
    const sorComponents = Array.from(
      new Map(
        row.sor.split("+").map((s) => s.trim()).filter(Boolean)
          .map((s) => [normalizeSor(s), s] as const)
      ).values()
    );
    const isCombined = row.sor.includes("+");
    const sorKeyOf = (road: ImportRoad, sorText: string) => {
      const text = sorText.trim().toUpperCase().startsWith(`${road.roadId.trim().toUpperCase()}-`)
        ? sorFromItemCode(sorText)
        : sorText;
      return normalizeSor(text);
    };
    const perRoad = candidateRoads.map((road) => {
      const componentMatches = sorComponents
        .map((comp) => ({
          comp,
          items: boqItems.filter(
            (b) =>
              b.roadId === road.id &&
              normalizeSor(sorFromItemCode(b.itemCode)) === sorKeyOf(road, comp) &&
              Math.abs(parseFloat(String(b.rate || 0)) - row.rate) <= 0.01
          ),
        }))
        .filter((m) => m.items.length > 0);
      const ambiguous = componentMatches.length > 1;
      return {
        road,
        ambiguous,
        ambiguousComponents: componentMatches.map((m) => m.comp),
        chosenComponent: componentMatches.length === 1 ? componentMatches[0].comp : undefined,
        candidates: ambiguous ? [] : (componentMatches[0]?.items ?? []),
      };
    });
    const roadsWithItem = perRoad.filter((p) => p.candidates.length > 0);
    if (!roadsWithItem.length && perRoad.some((p) => p.ambiguous)) {
      const amb = perRoad.find((p) => p.ambiguous)!;
      previewRows.push({
        ...base, roadId: amb.road.id, roadCodeMatched: amb.road.roadId,
        reason: `Combined SOR "${row.sor}" is ambiguous on ${amb.road.roadId}: both ${amb.ambiguousComponents.join(" and ")} exist in BOQ at \u20B9${row.rate} - split the quantity per SOR in the file, not guessed`,
      });
      continue;
    }
    if (!roadsWithItem.length) {
      const first = perRoad[0];
      const sorOnly = boqItems.filter(
        (b) => b.roadId === first.road.id &&
          sorComponents.some((comp) => normalizeSor(sorFromItemCode(b.itemCode)) === sorKeyOf(first.road, comp))
      );
      previewRows.push({
        ...base, roadId: first.road.id, roadCodeMatched: first.road.roadId,
        reason: sorOnly.length
          ? `SOR ${row.sor} exists on ${first.road.roadId} but rate \u20B9${row.rate} does not match BOQ rate \u20B9${sorOnly.map((b) => b.rate).join(" / \u20B9")}`
          : `SOR ${row.sor} @ \u20B9${row.rate} not found in BOQ of road ${candidateRoads.map((r) => r.roadId).join(" / ")}`,
      });
      continue;
    }
    // Prefer the exact-code road; warn when the item also exists on the
    // variant road so a wrong-road row is visible, never silent.
    const exactCode = row.roadCode.trim().toUpperCase();
    const chosen =
      roadsWithItem.find((p) => p.road.roadId.trim().toUpperCase() === exactCode) ||
      roadsWithItem[0];
    const road = chosen.road;
    const candidates = chosen.candidates;
    if (isCombined && chosen.chosenComponent) {
      warnings.push(
        `Combined SOR "${row.sor}" matched to component ${chosen.chosenComponent} @ \u20B9${row.rate} on ${road.roadId} (only component present in BOQ at this rate)`
      );
    }
    if (!row.roadName && roadsWithItem.length > 1) {
      warnings.push(
        `SOR ${row.sor} @ \u20B9${row.rate} also exists on ${roadsWithItem.filter((p) => p.road.id !== road.id).map((p) => p.road.roadId).join(", ")} - matched to ${road.roadId} by road code. Add a RoadName column if this row belongs to the other road.`
      );
    } else if (!row.roadName && road.roadId.trim().toUpperCase() !== exactCode) {
      warnings.push(
        `Road code ${row.roadCode} item found on variant road ${road.roadId} (${road.roadName}) - matched there.`
      );
    }

    // Split across duplicate BOQ rows proportional to agreement qty.
    const weights = candidates.map(agreementQtyOf);
    const totalWeight = weights.reduce((s, w) => s + w, 0);
    const parts: OpeningImportPart[] = candidates.map((b, i) => ({
      boqItemId: b.id,
      roadId: road.id,
      qty: round3(
        totalWeight > 0
          ? (row.openingQty * weights[i]) / totalWeight
          : row.openingQty / candidates.length
      ),
    }));
    // Rounding remainder goes to the first part so the total is exact.
    const splitSum = round3(parts.reduce((s, p) => s + p.qty, 0));
    if (parts.length && splitSum !== round3(row.openingQty)) {
      parts[0].qty = round3(parts[0].qty + (round3(row.openingQty) - splitSum));
    }
    if (candidates.length > 1) {
      warnings.push(
        `Duplicate BOQ rows for SOR ${row.sor} @ ₹${row.rate} on ${road.roadId} (${candidates.length} sections) - quantity split by agreement qty: ` +
        parts.map((p) => `#${p.boqItemId}=${p.qty}`).join(", ")
      );
    }

    const existingOpeningQty = round3(
      parts.reduce((s, p) => s + (existingByBoq.get(p.boqItemId) || 0), 0)
    );
    if (existingOpeningQty !== 0) {
      warnings.push(`Existing opening balance ${existingOpeningQty} already recorded for this item`);
    }

    previewRows.push({
      ...base,
      status: "matched",
      roadId: road.id,
      roadCodeMatched: road.roadId,
      unit: candidates[0].unit,
      description: candidates[0].description,
      parts,
      existingOpeningQty,
    });
  }

  previewRows.sort((a, b) => a.row.rowNumber - b.row.rowNumber);
  const matched = previewRows.filter((r) => r.status === "matched");
  const summary = {
    parsed: params.rows.length,
    matched: matched.length,
    unmatched: previewRows.filter((r) => r.status === "unmatched").length,
    rejected: previewRows.filter((r) => r.status === "rejected").length,
    skippedZero: previewRows.filter((r) => r.status === "skipped-zero").length,
    duplicatesInFileMerged,
    withExistingOpening: matched.filter((r) => r.existingOpeningQty !== 0).length,
    adjustments: matched.filter((r) => r.isAdjustment).length,
    adjustmentAmount: round3(matched.filter((r) => r.isAdjustment).reduce((s, r) => s + r.amount, 0)),
    totalOpeningAmount: round3(matched.reduce((s, r) => s + r.amount, 0)),
    amountToWriteReplace: round3(matched.reduce((s, r) => s + r.amount, 0)),
    amountToWriteSkip: round3(
      matched.filter((r) => r.existingOpeningQty === 0).reduce((s, r) => s + r.amount, 0)
    ),
  };
  return { rows: previewRows, summary };
}
