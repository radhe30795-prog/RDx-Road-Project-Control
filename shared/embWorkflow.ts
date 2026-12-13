/**
 * OMMAS-level e-MB workflow rules (Phase 1, 2026-12-13).
 *
 * Single source of truth for measurement-entry stage transitions.
 * Used by the server (enforcement) and the client (button visibility).
 *
 * Rules:
 * - Admin/GM: FULL rights at every stage (user correction 2026-12-13) —
 *   record, submit, check, approve, return and edit, including own and
 *   already-Approved entries. No mandatory reason. Every action is still
 *   written to the audit log with actor + old/new values.
 * - Non-admin commercial roles (PM, QS/Billing): stages cannot be skipped
 *   (Draft -> Submitted -> Checked -> Approved), returning an entry needs
 *   remarks, self-check / self-approve is blocked, and entries are locked
 *   for editing once Submitted (editable only in Draft / Rejected).
 */

export type EmbStatus = "Draft" | "Submitted" | "Checked" | "Approved" | "Rejected";

export interface EmbActor {
  id?: number | null;
  name?: string | null;
  email?: string | null;
  role: string;
}

/** Human-readable actor identity stored in submittedBy / checkedBy / audit. */
export function actorLabel(actor: EmbActor): string {
  const who = actor.name?.trim() || actor.email?.trim() || "Unknown user";
  return actor.email && actor.name ? `${who} <${actor.email}> (${actor.role})` : `${who} (${actor.role})`;
}

export function isEmbAdmin(actor: EmbActor): boolean {
  return actor.role === "admin";
}

/** True when a stored submittedBy/checkedBy label belongs to this actor. */
export function isSameActor(storedLabel: string | null | undefined, actor: EmbActor): boolean {
  if (!storedLabel) return false;
  if (storedLabel === actorLabel(actor)) return true;
  // Legacy entries stored only a role string (e.g. "qs_billing_engineer");
  // those cannot be attributed to a person, so they never match here.
  if (actor.email && storedLabel.includes(actor.email)) return true;
  return false;
}

const FORWARD: Record<EmbStatus, EmbStatus[]> = {
  Draft: ["Submitted"],
  Submitted: ["Checked", "Draft", "Rejected"],
  Checked: ["Approved", "Draft", "Rejected"],
  Approved: [],
  Rejected: ["Draft"],
};

export function isReturnTransition(from: EmbStatus, to: EmbStatus): boolean {
  return (from === "Submitted" || from === "Checked") && (to === "Draft" || to === "Rejected");
}

export interface TransitionCheck {
  ok: boolean;
  error?: string;
}

export function validateEmbTransition(params: {
  from: EmbStatus;
  to: EmbStatus;
  actor: EmbActor;
  submittedBy?: string | null;
  checkedBy?: string | null;
  remarks?: string | null;
}): TransitionCheck {
  const { from, to, actor } = params;
  if (from === to) return { ok: true };
  // Admin/GM is never blocked (explicit user rule).
  if (isEmbAdmin(actor)) return { ok: true };

  if (!FORWARD[from].includes(to)) {
    return {
      ok: false,
      error: `e-MB stage cannot jump from ${from} to ${to}. Follow Draft -> Submitted -> Checked -> Approved.`,
    };
  }
  if (isReturnTransition(from, to) && !params.remarks?.trim()) {
    return { ok: false, error: "Remarks are mandatory when returning an e-MB entry." };
  }
  if (to === "Checked" && isSameActor(params.submittedBy, actor)) {
    return { ok: false, error: "You recorded/submitted this entry, so you cannot check it yourself. Another officer must check it." };
  }
  if (to === "Approved" && (isSameActor(params.submittedBy, actor) || isSameActor(params.checkedBy, actor))) {
    return { ok: false, error: "You submitted or checked this entry, so you cannot approve it yourself. Another officer must approve it." };
  }
  return { ok: true };
}

/** Quantity/rate/dimension edits: admin always; others only Draft/Rejected. */
export function validateEmbEdit(params: { status: EmbStatus; actor: EmbActor }): TransitionCheck {
  if (isEmbAdmin(params.actor)) return { ok: true };
  if (params.status === "Draft" || params.status === "Rejected") return { ok: true };
  return {
    ok: false,
    error: `This e-MB entry is ${params.status} and locked for editing. Return it to Draft (with remarks) before editing, or ask Admin/GM.`,
  };
}

/** Status a newly created entry starts in. Admin may record at any stage. */
export function initialEmbStatus(actor: EmbActor, requested?: EmbStatus | null): EmbStatus {
  if (isEmbAdmin(actor) && requested) return requested;
  return "Draft";
}
