import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { aggregateViewRows, fillDailySeries, incrementPageViewAtomically, runSerialized } from "./analytics";

describe("page view aggregation", () => {
  it("uses SQLite/Postgres atomic upsert instead of read-modify-write", async () => {
    const calls: string[] = [];
    const payload = {
      db: {
        name: "sqlite",
        packageName: "@payloadcms/db-sqlite",
        client: {
          execute: async ({ sql }: { sql: string }) => {
            calls.push(sql);
            return {};
          },
        },
      },
    };
    const result = await incrementPageViewAtomically(payload as never, "home", "en", "2026-11-29T00:00:00.000Z");
    assert.equal(result, true);
    assert.match(calls[0], /ON CONFLICT/);
    assert.match(calls[0], /COUNT|count/);
  });

  it("serializes concurrent increments for the same counter", async () => {
    let count = 0;
    await Promise.all(
      Array.from({ length: 100 }, () =>
        runSerialized("home|en|2026-11-29", async () => {
          const snapshot = count;
          await Promise.resolve();
          count = snapshot + 1;
        }),
      ),
    );
    assert.equal(count, 100);
  });

  it("sums every slug across locale and day rows", () => {
    assert.deepEqual(aggregateViewRows([
      { slug: "home", count: 2 },
      { slug: "home", count: 3 },
      { slug: "pricing", count: 7 },
    ]), { home: 5, pricing: 7 });
  });

  it("fills missing UTC dates and keeps the requested window", () => {
    const rows = [
      { date: "2026-11-27T00:00:00.000Z", count: 4 },
      { date: "2026-11-29T00:00:00.000Z", count: 6 },
    ];
    assert.deepEqual(fillDailySeries(rows, new Date("2026-11-29T12:00:00.000Z"), 3), [
      { date: "2026-11-27", count: 4 },
      { date: "2026-11-28", count: 0 },
      { date: "2026-11-29", count: 6 },
    ]);
  });
});
