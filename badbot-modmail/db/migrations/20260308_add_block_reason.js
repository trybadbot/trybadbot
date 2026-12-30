exports.up = function(knex) {
  return knex.schema.hasColumn("blocked_users", "reason").then(exists => {
    if (!exists) {
      return knex.schema.alterTable("blocked_users", (table) => {
        table.text("reason").nullable();
      });
    }
  });
};

exports.down = function(knex) {
  return knex.schema.hasColumn("blocked_users", "reason").then(exists => {
    if (exists) {
      return knex.schema.alterTable("blocked_users", (table) => {
        table.dropColumn("reason");
      });
    }
  });
};

