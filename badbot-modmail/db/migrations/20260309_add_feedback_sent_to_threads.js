exports.up = function(knex) {
  return knex.schema.hasColumn("threads", "feedback_sent").then(exists => {
    if (!exists) {
      return knex.schema.alterTable("threads", (table) => {
        table.boolean("feedback_sent").notNullable().defaultTo(false);
      });
    }
  });
};

exports.down = function(knex) {
  return knex.schema.hasColumn("threads", "feedback_sent").then(exists => {
    if (exists) {
      return knex.schema.alterTable("threads", (table) => {
        table.dropColumn("feedback_sent");
      });
    }
  });
};

