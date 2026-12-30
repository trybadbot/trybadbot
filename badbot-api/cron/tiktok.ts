import schedule from 'node-schedule';
import Logger from '@ayanaware/logger';
import { checkTikTokUpdates } from '../_utils/tiktokPooling';

const logger = Logger.get('TikTokCron');

schedule.scheduleJob('*/5 * * * *', () => {
  logger.info('Running TikTok polling job...');
  checkTikTokUpdates();
});
