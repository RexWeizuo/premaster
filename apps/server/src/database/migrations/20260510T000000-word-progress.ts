import { Kysely, sql } from "kysely";

export async function up(db: Kysely<any>): Promise<void> {
  // Word progress tracking for spaced repetition
  await db.schema
    .createTable("word_progress")
    .addColumn("id", "uuid", (col) =>
      col.primaryKey().defaultTo(sql`gen_uuid_v7()`),
    )
    .addColumn("page_id", "uuid", (col) =>
      col.notNull().unique(),
    )
    .addColumn("status", "varchar", (col) => col.defaultTo("new"))
    .addColumn("review_count", "integer", (col) =>
      col.notNull().defaultTo(0),
    )
    .addColumn("forget_count", "integer", (col) =>
      col.notNull().defaultTo(0),
    )
    .addColumn("next_review_date", "date", (col) => col)
    .addColumn("last_review_date", "date", (col) => col)
    .addColumn("today_round", "integer", (col) =>
      col.notNull().defaultTo(0),
    )
    .addColumn("user_notes", "text", (col) => col.defaultTo(""))
    .addColumn("user_meaning", "text", (col) => col.defaultTo(""))
    .addColumn("workspace_id", "uuid", (col) =>
      col.references("workspaces.id").onDelete("cascade").notNull(),
    )
    .addColumn("created_at", "timestamptz", (col) =>
      col.notNull().defaultTo(sql`now()`),
    )
    .addColumn("updated_at", "timestamptz", (col) =>
      col.notNull().defaultTo(sql`now()`),
    )
    .execute();

  // App config for key-value storage (session state, settings)
  await db.schema
    .createTable("app_config")
    .addColumn("id", "uuid", (col) =>
      col.primaryKey().defaultTo(sql`gen_uuid_v7()`),
    )
    .addColumn("key", "varchar", (col) => col.notNull().unique())
    .addColumn("value", "text", (col) => col.notNull().defaultTo(""))
    .addColumn("workspace_id", "uuid", (col) =>
      col.references("workspaces.id").onDelete("cascade").notNull(),
    )
    .addColumn("updated_at", "timestamptz", (col) =>
      col.notNull().defaultTo(sql`now()`),
    )
    .execute();
}

export async function down(db: Kysely<any>): Promise<void> {
  await db.schema.dropTable("word_progress").execute();
  await db.schema.dropTable("app_config").execute();
}
