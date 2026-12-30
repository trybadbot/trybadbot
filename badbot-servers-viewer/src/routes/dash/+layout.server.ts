import { redis } from '$lib/redis/redis.js';
import { redirect } from '@sveltejs/kit';

export async function load({ cookies }) {
    const token = cookies.get('token');
    if (!token) return redirect(302, '/');

    // validate token exists
    const key = `badbot-servers:token:${token}`;
    const exists = await redis.exists(key);

    if (!exists) return redirect(302, '/');

    return {};
}
