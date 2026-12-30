import { redis } from '$lib/redis/redis.js';
import { db } from '$lib/server/db.js';
import { serversSettingsTable } from '$lib/server/schema.js';
import { asc, count, desc } from 'drizzle-orm';

export async function load({ url }) {
    let limit = Number(url.searchParams.get('limit')) || 10;
    const page = Number(url.searchParams.get('page')) || 1;

    // set an upper limit of 250 per page
    if (limit > 250) limit = 100;
    if (limit < 1) limit = 1;

    const sortBy = url.searchParams.get('sort') || 'members';
    const order = url.searchParams.get('order') || 'desc';

    let orderBy: unknown = serversSettingsTable.members;
    if (sortBy === 'name') orderBy = serversSettingsTable.name;

    if (order === 'asc') orderBy = asc(orderBy as any);
    else orderBy = desc(orderBy as any);

    const servers = await db.select()
        .from(serversSettingsTable)
        .orderBy(orderBy as any)
        .limit(limit).offset((page - 1) * limit)

    // totalPages

    // cache total count for 5 minutes
    let total = parseInt(await redis.get('badbot-servers:total') ?? '') ?? null;
    if (!total) {
        const totalSelect = await db.select({ count: count() }).from(serversSettingsTable);
        redis.setex('badbot-servers:total', 60 * 5, totalSelect[0].count);
        total = totalSelect[0].count;
    }
    const totalPages = Math.ceil(total / limit);


    return {
        servers,
        page,
        limit,
        totalPages,
        sortBy,
        order,
    };
}