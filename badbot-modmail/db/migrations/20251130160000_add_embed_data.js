exports.up = async function (knex) {
    await knex.schema.table("thread_messages", table => {
        table.mediumtext("embed_data").nullable();
    });
};

exports.down = async function (knex) {
    await knex.schema.table("thread_messages", table => {
        table.dropColumn("embed_data");
    });
};
