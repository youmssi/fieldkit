/** Empties the journeys' database before fieldkit-server starts and creates its tables. */
import process from 'node:process';

import pg from 'pg';

const client = new pg.Client({ connectionString: process.env.FIELDKIT_DATABASE_URL });
await client.connect();
await client.query('drop schema public cascade; create schema public;');
await client.end();
