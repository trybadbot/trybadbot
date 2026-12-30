import fetch from "node-fetch";
import configs from "../configs";
import { Request, Response } from "express";

export default async function YoutubeSearch(req: Request, res: Response) {
    const apiKey = configs.youtube.apiKey;
    if (!apiKey) {
        return res.status(500).json({ error: "YouTube API key not configured" });
    }

    const query = req.query.q;
    if (!query) {
        return res.status(400).json({ error: "Missing query" });
    }

    if (typeof query !== 'string') {
        return res.status(400).json({ error: "Invalid query parameter" });
    }

    const url = `https://www.googleapis.com/youtube/v3/search?part=snippet&type=channel&q=${encodeURIComponent(query)}&key=${apiKey}`;
    const request = await fetch(url);

    if (!request.ok) {
        return res.status(request.status).json({ error: "YouTube API request failed" });
    }

    const data = await request.json();

    return res.json(
        data.items?.map((ch: any) => ({
            id: ch.id.channelId,
            name: ch.snippet.title,
            thumbnail_url: ch.snippet.thumbnails?.high?.url || ch.snippet.thumbnails?.default?.url || null
        })) || []
    );
}
