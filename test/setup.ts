import { config } from 'dotenv';
import { expand } from 'dotenv-expand';
import { getTestDatabaseUrl } from './test-database.js';

expand(config());
process.env.DATABASE_URL = getTestDatabaseUrl();
process.env.PROCESSING_ENABLED = 'false';
