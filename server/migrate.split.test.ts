import { describe, expect, it } from "vitest";
import { splitMigrationStatements } from "./migrate";

describe("splitMigrationStatements", () => {
  it("semicolon inside a comment does not break the next statement (0033 regression)", () => {
    const sql = [
      "-- Phase 2 fields. Additive + idempotent; touches no data.",
      "CREATE TABLE IF NOT EXISTS `t1` (`id` int);",
      "--> statement-breakpoint",
      "CREATE TABLE IF NOT EXISTS `t2` (`id` int);",
    ].join("\n");
    const stmts = splitMigrationStatements(sql);
    expect(stmts).toHaveLength(2);
    expect(stmts[0].startsWith("CREATE TABLE")).toBe(true);
    expect(stmts[1].startsWith("CREATE TABLE")).toBe(true);
  });
  it("splits hand-written multi-statement files without breakpoints", () => {
    expect(splitMigrationStatements("ALTER TABLE a ADD COLUMN x int;\nALTER TABLE a ADD COLUMN y int;")).toHaveLength(2);
  });
});
