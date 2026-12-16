/**
 * Creates or updates the database tables. Only adds what is missing: never drops, empties or
 * rewrites anything, so it is safe to run again, and on the live database.
 *
 * Usage: npm run db:migrate
 */
import { migrate } from "../src/lib/server/db.ts";
import { requireDatabase } from "./db-env.ts";

requireDatabase();
try {
  const { applied, current } = await migrate();
  console.log(applied.length ? `Applied migration${applied.length > 1 ? "s" : ""} ${applied.join(", ")}.` : "Already up to date.");
  console.log(`Database schema version: ${current}`);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
