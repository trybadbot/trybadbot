exports.up = async function (knex) {
  await knex.schema.table("threads", table => {
    table.integer("friendly_id").unsigned().nullable();
  });

  const threads = await knex("threads")
    .select("id", "user_id", "friendly_id", "created_at")
    .orderBy("user_id")
    .orderBy("created_at");

  const counters = new Map();
  for (const thread of threads) {
    const userId = thread.user_id;
    const current = counters.get(userId) || 0;
    const nextValue = current + 1;
    counters.set(userId, nextValue);

    await knex("threads")
      .where("id", thread.id)
      .update({ friendly_id: nextValue });
  }
};

exports.down = async function (knex) {
  await knex.schema.table("threads", table => {
    table.dropColumn("friendly_id");
  });
};

