import { describe, expect, it } from "vitest";
import {
  actorLabel,
  initialEmbStatus,
  validateEmbEdit,
  validateEmbTransition,
  type EmbActor,
} from "../shared/embWorkflow";

const admin: EmbActor = { id: 1, name: "Radheshyam Tripathi", email: "imreal.rdx@gmail.com", role: "admin" };
const qs: EmbActor = { id: 2, name: "QS One", email: "qs@example.com", role: "qs_billing_engineer" };
const pm: EmbActor = { id: 3, name: "PM One", email: "pm@example.com", role: "project_manager" };

describe("e-MB workflow (OMMAS-level Phase 1)", () => {
  it("admin can record, check, approve and edit own entries at any stage", () => {
    const own = actorLabel(admin);
    expect(initialEmbStatus(admin, "Approved")).toBe("Approved");
    expect(validateEmbTransition({ from: "Draft", to: "Approved", actor: admin, submittedBy: own }).ok).toBe(true);
    expect(validateEmbTransition({ from: "Submitted", to: "Checked", actor: admin, submittedBy: own }).ok).toBe(true);
    expect(validateEmbTransition({ from: "Approved", to: "Draft", actor: admin }).ok).toBe(true);
    expect(validateEmbEdit({ status: "Approved", actor: admin }).ok).toBe(true);
  });

  it("non-admin cannot skip stages", () => {
    expect(initialEmbStatus(qs, "Approved")).toBe("Draft");
    expect(validateEmbTransition({ from: "Draft", to: "Approved", actor: qs }).ok).toBe(false);
    expect(validateEmbTransition({ from: "Draft", to: "Checked", actor: qs }).ok).toBe(false);
    expect(validateEmbTransition({ from: "Submitted", to: "Approved", actor: pm }).ok).toBe(false);
    expect(validateEmbTransition({ from: "Draft", to: "Submitted", actor: qs }).ok).toBe(true);
  });

  it("non-admin self-check and self-approve are blocked, another officer is allowed", () => {
    const submittedBy = actorLabel(qs);
    expect(validateEmbTransition({ from: "Submitted", to: "Checked", actor: qs, submittedBy }).ok).toBe(false);
    expect(validateEmbTransition({ from: "Submitted", to: "Checked", actor: pm, submittedBy }).ok).toBe(true);
    expect(
      validateEmbTransition({ from: "Checked", to: "Approved", actor: pm, submittedBy, checkedBy: actorLabel(pm) }).ok,
    ).toBe(false);
    expect(
      validateEmbTransition({ from: "Checked", to: "Approved", actor: qs, submittedBy: actorLabel(pm), checkedBy: actorLabel(pm) }).ok,
    ).toBe(true);
  });

  it("return needs remarks for non-admin, optional for admin", () => {
    expect(validateEmbTransition({ from: "Submitted", to: "Draft", actor: pm }).ok).toBe(false);
    expect(validateEmbTransition({ from: "Checked", to: "Rejected", actor: pm, remarks: "Chainage wrong" }).ok).toBe(true);
    expect(validateEmbTransition({ from: "Checked", to: "Draft", actor: admin }).ok).toBe(true);
  });

  it("approved/submitted entries are locked for non-admin edits", () => {
    expect(validateEmbEdit({ status: "Approved", actor: qs }).ok).toBe(false);
    expect(validateEmbEdit({ status: "Submitted", actor: pm }).ok).toBe(false);
    expect(validateEmbEdit({ status: "Draft", actor: qs }).ok).toBe(true);
    expect(validateEmbEdit({ status: "Rejected", actor: qs }).ok).toBe(true);
  });
});
