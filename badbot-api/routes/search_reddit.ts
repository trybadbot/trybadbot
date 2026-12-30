import { getRedditToken } from '../_utils/reddit';
import fetch from 'node-fetch';

export default async function searchReddit(req: any, res: any) {
  try {
    const token = await getRedditToken();

    const response = await fetch(`https://oauth.reddit.com/search?q=${req.query.q}`, {
      headers: {
        Authorization: `Bearer ${token}`,
        'User-Agent': 'BadBot API'
      }
    });

    const data = await response.json();

    if (!data.data || !Array.isArray(data.data.children)) {
      return res.status(500).json({ error: "Unexpected Reddit API response structure" });
    }

    const posts = data.data.children.map((child: any) => child.data);

    res.json(posts);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to fetch Reddit data' });
  }
}