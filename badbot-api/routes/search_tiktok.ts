import { Request, Response } from "express";
import axios from "axios";
import configs from "../configs";

export default async function searchTikTok(req: Request, res: Response) {
  const query = (req.body.query || req.query.q) as string;
 if (!query || typeof query !== "string") {
  return res.status(400).json({ error: "Missing or invalid query parameter" });
}

  try {
    const response = await axios.get(
      `https://tiktok-scraper2.p.rapidapi.com/user/info?user_name=${query}`,
      {
        headers: {
          "x-rapidapi-host": "tiktok-scraper2.p.rapidapi.com",
          "x-rapidapi-key": configs.tiktok.api_key || ""
        }
      }
    );
    const user = response.data;
    if (!user) return res.json({ data: [] });

    const users = user
  ? [
      {
        id: user.uniqueId,
        name: user.nickname,
        thumbnail_url: user.avatarThumb || user.avatarMedium || user.avatarLarger,
        verified: user.verified
      }
    ]
  : [];
    return res.json({ data: users.slice(0, 3) });
  } catch (err: any) {
    console.error("TikTok search error:", err.response?.data || err.message);
    return res.status(500).json({ error: "TikTok API request failed" });
  }
}
