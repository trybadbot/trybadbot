import { integer, pgTable, text, uuid } from "drizzle-orm/pg-core";

export const serversSettingsTable = pgTable('servers_settings', {
    id: uuid('id').primaryKey(),
    name: text('name'),
    members: integer('members'),
});
