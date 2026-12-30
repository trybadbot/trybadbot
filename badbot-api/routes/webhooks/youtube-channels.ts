import axios from "axios";
import configs from '../../configs';

const YOUTUBE_API_KEY = configs.youtube.apiKey;

interface ChannelDetailsResult {
  id: string;
  snippet: {
    title: string;
    description: string;
    customUrl?: string;
    publishedAt: string;
    thumbnails: {
      default: {
        url: string;
      };
    };
    country?: string;
  };
  statistics: {
    subscriberCount: string;
    videoCount: string;
    viewCount: string;
  };
}

async function getChannelDetails(channelId: string): Promise<ChannelDetailsResult | null> {
  try {
    const response = await axios.get("https://www.googleapis.com/youtube/v3/channels", {
      params: {
        key: YOUTUBE_API_KEY,
        id: channelId,
        part: "id,snippet,statistics",
      },
    });
    const channels: ChannelDetailsResult[] = response.data.items;
    if (channels.length > 0) {
      return channels[0] || null;
    }
    return null;
  } catch {
    throw new Error("Error getting channel details");
  }
}

interface ChannelInfo {
  channelId: string;
  name: string;
  customUrl?: string;
  createdAt: string;
  country?: string;
  subscribers: number;
  videos: number;
  views: number;
  description: string;
}

export async function findChannelInfo(channelId: string): Promise<ChannelInfo | null> {
  try {
    const channelDetails = await getChannelDetails(channelId);
    if (channelDetails) {
      return {
        channelId: channelDetails.id,
        name: channelDetails.snippet.title,
        customUrl: channelDetails.snippet.customUrl,
        createdAt: channelDetails.snippet.publishedAt,
        country: channelDetails.snippet.country,
        subscribers: Number.parseInt(channelDetails.statistics.subscriberCount, 10),
        videos: Number.parseInt(channelDetails.statistics.videoCount, 10),
        views: Number.parseInt(channelDetails.statistics.viewCount, 10),
        description: channelDetails.snippet.description,
      };
    }
    return null;
  } catch {
    return null;
  }
}