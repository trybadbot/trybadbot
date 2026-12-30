
exports.up = function(knex) {
  return knex.schema.createTable('user_languages', function(table) {
    table.string('user_id', 20).primary();
    table.string('language', 2).defaultTo('en'); // 'en' or 'ar'
    table.timestamp('created_at').defaultTo(knex.fn.now());
    table.timestamp('updated_at').defaultTo(knex.fn.now());
  });
};

exports.down = function(knex) {
  return knex.schema.dropTable('user_languages');
};
