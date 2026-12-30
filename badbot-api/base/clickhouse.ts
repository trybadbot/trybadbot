import { createClient } from '@clickhouse/client';
import configs from '../configs';

export const clickhouse = createClient({
  url: `http://${configs.database.clickhouse.host}:${configs.database.clickhouse.port}`,
  username: configs.database.clickhouse.username,
  password: configs.database.clickhouse.password,
  database: configs.database.clickhouse.database,
});