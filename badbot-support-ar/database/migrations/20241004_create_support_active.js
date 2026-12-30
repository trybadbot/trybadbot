exports.up = function(knex) {
  return knex.schema.createTable('support_active', (table) => {
    table.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    table.string('role_id', 20).notNullable();
    table.string('support_id', 20).notNullable();
    table.text('reason').notNullable();
    table.timestamp('created_at', { useTz: true }).defaultTo(knex.fn.now());
    
    table.index(['role_id', 'support_id']);
    table.index('created_at');
  });
};

exports.down = function(knex) {
  return knex.schema.dropTableIfExists('support_active');
};