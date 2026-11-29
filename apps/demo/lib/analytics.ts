import { getPayloadClient } from "./payload";
import type { Locale } from "./i18n";
import type { Where } from "payload";

const incrementQueues = new Map<string, Promise<void>>();

type AnalyticsPayload = Awaited<ReturnType<typeof getPayloadClient>>;

export async function incrementPageViewAtomically(
  payload: AnalyticsPayload,
  slug: string,
  locale: Locale,
  date: string,
): Promise<boolean> {
  const db = payload.db as unknown as {
    name?: string;
    packageName?: string;
    pool?: { query: (sql: string, args: unknown[]) => Promise<unknown> };
    client?: { execute: (args: { sql: string; args: unknown[] }) => Promise<unknown> };
    drizzle?: { $client?: { execute: (args: { sql: string; args: unknown[] }) => Promise<unknown> } };
  };

  try {
    if (db.name === "postgres" || db.packageName?.includes("db-postgres")) {
      if (!db.pool) return false;
      await db.pool.query(
        'INSERT INTO "page_views" ("slug", "locale", "date", "count") VALUES ($1, $2, $3, 1) ON CONFLICT ("slug", "locale", "date") DO UPDATE SET "count" = "page_views"."count" + 1',
        [slug, locale, date],
      );
      return true;
    }

    if (db.name === "sqlite" || db.packageName?.includes("db-sqlite")) {
      const sqliteClient = db.drizzle?.$client ?? db.client;
      if (!sqliteClient) return false;
      await sqliteClient.execute({
        sql: 'INSERT INTO "page_views" ("slug", "locale", "date", "count") VALUES (?, ?, ?, 1) ON CONFLICT ("slug", "locale", "date") DO UPDATE SET "count" = "page_views"."count" + 1',
        args: [slug, locale, date],
      });
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

export async function runSerialized<T>(key: string, operation: () => Promise<T>): Promise<T> {
  const previous = incrementQueues.get(key) ?? Promise.resolve();
  const result = previous.catch(() => undefined).then(operation);
  const tail = result.then(() => undefined, () => undefined);
  incrementQueues.set(key, tail);
  try {
    return await result;
  } finally {
    if (incrementQueues.get(key) === tail) incrementQueues.delete(key);
  }
}

function todayDateOnly(): string {
  // Full ISO timestamp at UTC day-start, not a bare "YYYY-MM-DD" string -
  // Payload's `date` field stores/returns full ISO timestamps, and an
  // `equals` query with just a date part silently never matches the stored
  // value, so every request would think no row exists yet for the day.
  return new Date().toISOString().slice(0, 10) + "T00:00:00.000Z";
}

// Increments today's (slug, locale) view counter, creating it if this is the
// first view of the day. Never throws - analytics must never break the page
// it's tracking. Called via Next's `after()` from PageRenderer so it runs
// without adding latency to the response, but is still guaranteed to run
// (unlike a plain un-awaited call, which can be cut off once the response
// is sent on some hosting platforms).
//
// Two concurrent visitors can both miss the day's row in `find()` and both
// attempt `create()` - the collection's unique (slug, locale, date) index
// rejects the second one, which is caught below and retried as an update
// against the row the first request just created.
export async function recordPageView(slug: string, locale: Locale) {
  const date = todayDateOnly();
  await runSerialized(`${slug}|${locale}|${date}`, async () => {
    try {
      const payload = await getPayloadClient();
      if (await incrementPageViewAtomically(payload, slug, locale, date)) return;

      const existing = await payload.find({
        collection: "page-views",
        where: {
          slug: { equals: slug },
          locale: { equals: locale },
          date: { equals: date },
        },
        limit: 1,
        overrideAccess: true,
      });

      const doc = existing.docs[0];
      if (doc) {
        await payload.update({
          collection: "page-views",
          id: doc.id,
          data: { count: (doc.count ?? 0) + 1 },
          overrideAccess: true,
        });
      } else {
        try {
          await payload.create({
            collection: "page-views",
            data: { slug, locale, date, count: 1 },
            overrideAccess: true,
          });
        } catch {
          const raced = await payload.find({
            collection: "page-views",
            where: {
              slug: { equals: slug },
              locale: { equals: locale },
              date: { equals: date },
            },
            limit: 1,
            overrideAccess: true,
          });
          const racedDoc = raced.docs[0];
          if (racedDoc) {
            await payload.update({
              collection: "page-views",
              id: racedDoc.id,
              data: { count: (racedDoc.count ?? 0) + 1 },
              overrideAccess: true,
            });
          }
        }
      }
    } catch {
      // Swallow - a tracking failure should never surface to a visitor.
    }
  });
}

// Total views per slug across every locale/day - used by the dashboard's
// Pages and Overview tabs. One query for every page's rows rather than one
// query per page.
export function aggregateViewRows(rows: Array<{ slug?: string; count?: number }>): Record<string, number> {
  const totals: Record<string, number> = {};
  for (const view of rows) {
    if (!view.slug) continue;
    totals[view.slug] = (totals[view.slug] ?? 0) + (view.count ?? 0);
  }
  return totals;
}

export async function getViewCountsBySlug(): Promise<Record<string, number>> {
  const payload = await getPayloadClient();
  const totals: Record<string, number> = {};
  let page = 1;

  while (true) {
    const result = await payload.find({
      collection: "page-views",
      limit: 200,
      page,
      pagination: true,
      overrideAccess: true,
    });

    for (const view of result.docs) {
      if (!view.slug) continue;
      totals[String(view.slug)] =
        (totals[String(view.slug)] ?? 0) + Number(view.count ?? 0);
    }

    if (!result.hasNextPage) break;
    page += 1;
  }
  return totals;
}

// Site-wide view totals per day for the last N days (today inclusive),
// across every page/locale - used by the Analytics tab. Zero-view days are
// filled in so callers always get exactly `days` entries in order.
export function fillDailySeries(
  rows: Array<{ date: string; count: number }>,
  now: Date,
  days: number,
): { date: string; count: number }[] {
  const totals = new Map<string, number>();
  for (const view of rows) {
    const day = view.date.slice(0, 10);
    totals.set(day, (totals.get(day) ?? 0) + (view.count ?? 0));
  }

  const series: { date: string; count: number }[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const date = new Date(now);
    date.setUTCDate(date.getUTCDate() - i);
    const key = date.toISOString().slice(0, 10);
    series.push({ date: key, count: totals.get(key) ?? 0 });
  }
  return series;
}

export async function getDailyViewTotals(days: number): Promise<{ date: string; count: number }[]> {
  const cutoff = new Date();
  cutoff.setUTCDate(cutoff.getUTCDate() - (days - 1));
  cutoff.setUTCHours(0, 0, 0, 0);

  const payload = await getPayloadClient();
  const totals = new Map<string, number>();
  let page = 1;

  while (true) {
    const result = await payload.find({
      collection: "page-views",
      limit: 200,
      page,
      pagination: true,
      where: { date: { greater_than_equal: cutoff.toISOString() } },
      overrideAccess: true,
    });

    for (const view of result.docs) {
      const day = String(view.date).slice(0, 10);
      totals.set(day, (totals.get(day) ?? 0) + Number(view.count ?? 0));
    }

    if (!result.hasNextPage) break;
    page += 1;
  }

  const series: { date: string; count: number }[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const date = new Date();
    date.setUTCDate(date.getUTCDate() - i);
    const key = date.toISOString().slice(0, 10);
    series.push({ date: key, count: totals.get(key) ?? 0 });
  }
  return series;
}
