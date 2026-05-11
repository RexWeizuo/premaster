import { Kysely, sql } from "kysely";

export async function up(db: Kysely<any>): Promise<void> {
  await db.schema
    .createTable("review_sessions")
    .addColumn("id", "uuid", (col) =>
      col.primaryKey().defaultTo(sql`gen_uuid_v7()`),
    )
    .addColumn("date", "date", (col) => col.notNull())
    .addColumn("current_round", "integer", (col) =>
      col.notNull().defaultTo(1),
    )
    .addColumn("current_index", "integer", (col) =>
      col.notNull().defaultTo(0),
    )
    .addColumn("round1_results", "jsonb", (col) =>
      col.notNull().defaultTo("{}"),
    )
    .addColumn("round2_word_ids", "jsonb", (col) =>
      col.notNull().defaultTo("[]"),
    )
    .addColumn("stats", "jsonb", (col) =>
      col.notNull().defaultTo('{"known":0,"unknown":0,"mastered":0}'),
    )
    .addColumn("workspace_id", "uuid", (col) =>
      col.references("workspaces.id").onDelete("cascade").notNull(),
    )
    .addColumn("created_at", "timestamptz", (col) =>
      col.notNull().defaultTo(sql`now()`),
    )
    .addColumn("updated_at", "timestamptz", (col) =>
      col.notNull().defaultTo(sql`now()`),
    )
    .addUniqueConstraint("review_sessions_date_workspace_unique", [
      "date",
      "workspace_id",
    ])
    .execute();
}

export async function down(db: Kysely<any>): Promise<void> {
  await db.schema.dropTable("review_sessions").execute();
}
