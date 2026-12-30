import { createClient } from '@clickhouse/client';
import config from './config';

const clickhouse = createClient({
    url: `http://${config.clickhouse.host}:${config.clickhouse.port}`,
    username: config.clickhouse.user,
    password: config.clickhouse.password,
    database: config.clickhouse.database,
});

export {
    clickhouse
};
