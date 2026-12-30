exports.up = function(knex) {
  return knex.schema
    .createTableIfNotExists("staff_activity", (table) => {
      table.string("user_id").primary();
      table.integer("messages").notNullable().defaultTo(0);
    })
    .then(() =>
      knex.schema.createTableIfNotExists("activity_cycle", (table) => {
        table.increments("id").primary();
        table.timestamp("start_date").nullable();
        table.integer("last_week_report").notNullable().defaultTo(0);
      })
    );
};

exports.down = function(knex) {
  return knex.schema
    .dropTableIfExists("staff_activity")
    .then(() => knex.schema.dropTableIfExists("activity_cycle"));
};

