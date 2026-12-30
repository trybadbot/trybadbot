import fetch from "node-fetch";
import { getToken } from "../_utils/twitch";
import { prisma } from "../base/prisma";
export default async function TwitchSearch (req: any, res: any){
    const app = await prisma.twitchApp.findFirst({});
    if(!app) return res.status(500);
    const request = await fetch(`https://api.twitch.tv/helix/search/channels?query=${req.query.q}`,{
        headers: {
            "Client-Id" : app.client_id,
            "Authorization" : `Bearer ${(await getToken(app.client_id, app.client_secret))}`
        }
    })
    const data = await request.json();


    return res.json(data.data?.map((ch: any) => ({id: ch.id, name: ch.display_name, thumbnail_url: ch.thumbnail_url})) || []);
}