import fetch from 'node-fetch';

export default async function KickSearch(req: any, res: any) {
  try {
    const query = req.query.q;
    if (!query) {
      return res.status(400).json({ error: 'Query is required' });
    }

    const headers = {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/108.0.0.0 Safari/537.36'
    };

    const request = await fetch(
      `https://kick.com/api/search?searched_word=${encodeURIComponent(query)}`,
      { headers: headers }
    );

    if (!request.ok) {
      console.error(`Kick API failed with status: ${request.status}`);
      return res.status(502).json({ error: 'Failed to fetch from Kick API' });
    }

    const data = await request.json();

    const channelsData = data.channels || [];

    const channels = channelsData.map((ch: any) => {
      const name = ch.user?.username || 'Unknown Channel';
      const thumbnail = ch.user?.profilePic;

      return {
        id: ch.id,
        name: name,
        thumbnail_url: thumbnail,
      };
    });

    return res.json(channels);
  } catch (err) {
    console.error('KickSearch API Error:', err);
    return res.status(500).json({ error: 'Internal server error' });
  }
}