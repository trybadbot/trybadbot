import { Request, Response } from "express";
import { getGuilds } from "../../_utils/guilds";

export default async function Guilds(req: Request, res: Response) {
    const guilds = await getGuilds(req.headers.authorization!, true, {user: res.locals.user_id}, res);
    try {
        if (guilds.error) return res.status(guilds.status || 500).json(guilds);
        return res.json(guilds);
    } catch(_err) {
        console.error("Guilds error on send", guilds);
        return res.status(401).json({error: "something went wrong"})
    }

}