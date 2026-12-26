// Stands in for the database that Cloudflare gives each progress record.
import { DatabaseSync } from "node:sqlite";

export function recordStorage() {
  const db = new DatabaseSync(":memory:");
  return {
    sql: { exec: (query, ...values) => { const rows = db.prepare(query).all(...values); return { toArray: () => rows }; } },
    transactionSync(work) {
      db.exec("BEGIN");
      try {
        const result = work();
        db.exec("COMMIT");
        return result;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
  };
}
