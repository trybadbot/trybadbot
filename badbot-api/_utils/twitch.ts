import { redis } from './../base/redis';
import fetch from 'node-fetch';

export async function getToken(client_id: string, client_secret:string){
        let token = await redis.get("token_twitch_"+client_id);
        if(token) return token;
        const request = await fetch(`https://id.twitch.tv/oauth2/token?client_id=${client_id}&client_secret=${client_secret}&grant_type=client_credentials`,{
            method: "POST"
        });
        const data = await request.json();
        await redis.set("token_twitch_"+client_id, data.access_token, 'EX', data.expires_in);

        return data.access_token;
}