import schedule from "node-schedule";
import fetch from 'node-fetch';
import { Logger } from '../base/logger';

const logger = Logger.get('RedditCron');
let lastPostId = '';

const subreddit = 'probotapi_dev';

const webhookUrl = 'https://api.probot.io/webhooks/reddit';

schedule.scheduleJob('*/1 * * * *', async () => {
  try {
    logger.info(`Checking new posts on r/${subreddit}...`);
    const res = await fetch(`https://www.reddit.com/r/${subreddit}/new.json?limit=5`);
    const json = await res.json();

    if (!json.data || !json.data.children) {
      logger.info('Invalid response from Reddit');
      return;
    }

    const newPosts = json.data.children.map((child: any) => child.data);

    let postsToSend = [];

    if (!lastPostId) {
      lastPostId = newPosts[0]?.name;
      logger.info(`First fetch, setting lastPostId: ${lastPostId}`);
      return;
    }

    for (const post of newPosts) {
      if (post.name === lastPostId) break;
      postsToSend.push(post);
    }

    if (postsToSend.length === 0) {
      logger.info('No new posts found');
      return;
    }

    postsToSend = postsToSend.reverse();

    lastPostId = newPosts[0].name;

    for (const post of postsToSend) {
      const response = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'reddit_post',
          subreddit,
          post,
        }),
      });
      if (response.ok) {
        logger.info(`Sent post ${post.id} to webhook`);
      } else {
        logger.error(`Failed to send post ${post.id} to webhook`);
      }
    }

  } catch (error) {
    logger.error(`Error polling Reddit: ${error}`);
  }
});
