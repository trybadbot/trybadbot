exports.up = async function(knex) {
  await knex.schema.table("threads", table => {
    table.string("log_message_id", 32).nullable();
  });
};

exports.down = async function(knex) {
  await knex.schema.table("threads", table => {
    table.dropColumn("log_message_id");
  });
};

