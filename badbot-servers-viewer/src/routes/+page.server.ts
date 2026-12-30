import * as crypto from 'node:crypto';
import { redirect } from '@sveltejs/kit';

import { env } from '$env/dynamic/private';
import { redis } from '$lib/redis/redis.js';

export const load = (async ({ cookies }) => {
    // if cookie exists, redirect to dashboard
    const token = cookies.get('token');
    if (token) return redirect(301, '/dash');

    return {};
});

export const actions = {
    async default({ cookies, request }) {
        const data = await request.formData();

        const auth = data.get('auth');
        if (!auth) return redirect(302, '/');

        // validate auth
        // "****" is the redacted placeholder and must never work as a password
        if (env.DASH_AUTH === '****' || auth !== env.DASH_AUTH) return redirect(302, '/');

        const token = crypto.randomBytes(16).toString('hex');

        cookies.set('token', token, {
            path: '/',
            httpOnly: true,
            secure: false,
            expires: new Date(Date.now() + 1000 * 60 * 60),
        });

        // add to redis
        redis.setex(`badbot-servers:token:${token}`, 60 * 60, '1');

        return redirect(302, '/dash');
    }
};
