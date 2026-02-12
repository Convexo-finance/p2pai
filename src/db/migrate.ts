/**
 * Run database migrations.
 * Usage: npx tsx src/db/migrate.ts
 */
import { initializeDb, closeDb } from "./index.js";

const dbPath = process.env.DATABASE_PATH ?? "./data/p2pai.db";

console.log(`Migrating database at: ${dbPath}`);
initializeDb(dbPath);
closeDb();
console.log("Database migration complete.");
