import { describe, expect, it } from "vitest";
import { weekRange } from "../src/dates";
import { formatWeeklyReport } from "../src/report/format";
import { buildWeeklyReport, closeRate, formatRate } from "../src/report/weekly";
import { memoryDb, seedTeam } from "./helpers";

const THIS_WEEK = weekRange("2026-12-11");

describe("close rate math", () => {
  it("divides closed by total", () => {
    expect(closeRate(1, 2)).toBe(0.5);
    expect(closeRate(3, 8)).toBe(0.375);
    expect(closeRate(0, 4)).toBe(0);
  });

  it("returns null instead of dividing by zero", () => {
    expect(closeRate(0, 0)).toBeNull();
  });

  it("formats rates", () => {
    expect(formatRate(0.5)).toBe("50%");
    expect(formatRate(0.375)).toBe("37.5%");
    expect(formatRate(1 / 3)).toBe("33.3%");
    expect(formatRate(0)).toBe("0%");
    expect(formatRate(1)).toBe("100%");
    expect(formatRate(null)).toBe("n/a");
  });
});

describe("week range", () => {
  it("is Monday to Sunday for any day of the week", () => {
    expect(THIS_WEEK).toEqual({ from: "2026-12-07", to: "2026-12-13" });
    expect(weekRange("2026-12-07")).toEqual(THIS_WEEK); // Monday
    expect(weekRange("2026-12-12")).toEqual(THIS_WEEK); // Saturday, report day
    expect(weekRange("2026-12-13")).toEqual(THIS_WEEK); // Sunday
    expect(weekRange("2026-12-14").from).toBe("2026-12-14");
  });
});

describe("buildWeeklyReport", () => {
  it("counts calls and closed deals per rep for the week only", () => {
    const db = memoryDb();
    seedTeam(db);
    const report = buildWeeklyReport(db, THIS_WEEK);
    const byName = Object.fromEntries(report.reps.map((r) => [r.name, r]));

    expect(byName["John Carter"]).toMatchObject({ totalCalls: 3, closed: 1, closeRate: 1 / 3 });
    expect(byName["Sarah Mitchell"]).toMatchObject({ totalCalls: 2, closed: 1, closeRate: 0.5, verbalNoPayment: 1 });
    expect(byName["Mike Reynolds"]).toMatchObject({ totalCalls: 1, closed: 0, closeRate: 0, needsReview: 1 });
  });

  it("lists a rep with zero calls this week with rate n/a", () => {
    const db = memoryDb();
    seedTeam(db);
    const anna = buildWeeklyReport(db, THIS_WEEK).reps.find((r) => r.name === "Anna Kowalski");
    expect(anna).toMatchObject({ totalCalls: 0, closed: 0, closeRate: null });
  });

  it("team totals are the sum of the reps", () => {
    const db = memoryDb();
    seedTeam(db);
    const { team } = buildWeeklyReport(db, THIS_WEEK);
    expect(team).toMatchObject({ totalCalls: 6, closed: 2, closeRate: 2 / 6, verbalNoPayment: 1, needsReview: 1 });
  });

  it("a week with no calls at all gives zeros and n/a, not an error", () => {
    const db = memoryDb();
    seedTeam(db);
    const report = buildWeeklyReport(db, weekRange("2027-03-01"));
    expect(report.team).toMatchObject({ totalCalls: 0, closed: 0, closeRate: null });
    expect(report.reps.every((r) => r.totalCalls === 0 && r.closeRate === null)).toBe(true);
  });

  it("verbal closes and name-only matches are not counted as closed", () => {
    const db = memoryDb();
    seedTeam(db);
    const lastWeek = buildWeeklyReport(db, weekRange("2026-12-04"));
    // Last week: John 1 closed, Sarah 1 closed (paid after approval), Anna 1 lost.
    expect(lastWeek.team).toMatchObject({ totalCalls: 3, closed: 2 });
  });
});

describe("formatWeeklyReport", () => {
  it("shows each rep, the team total and the n/a rate", () => {
    const db = memoryDb();
    seedTeam(db);
    const text = formatWeeklyReport(buildWeeklyReport(db, THIS_WEEK));
    expect(text).toContain("Dec 7 to Dec 13");
    expect(text).toContain("*John Carter*: 3 calls, 1 closed, close rate 33.3%");
    expect(text).toContain("*Sarah Mitchell*: 2 calls, 1 closed, close rate 50%  _(1 verbal close, payment not found)_");
    expect(text).toContain("*Mike Reynolds*: 1 call, 0 closed, close rate 0%  _(1 possible payment, needs review)_");
    expect(text).toContain("*Anna Kowalski*: 0 calls, 0 closed, close rate n/a");
    expect(text).toContain("*Team total*: 6 calls, 2 closed, close rate 33.3%");
  });

  it("handles an empty database", () => {
    const text = formatWeeklyReport(buildWeeklyReport(memoryDb(), THIS_WEEK));
    expect(text).toContain("No calls have been ingested yet.");
  });
});
