import { Pool } from 'pg';
const pool = new Pool({ host: 'localhost', port: 5432, database: 'enterprise_test', user: 'enterprise', password: 'enterprise' });
const res = await pool.query('SELECT id, project_id, tenant_id FROM documents WHERE id = $1', ['00000000-3333-0000-0000-000000000001']);
console.log('Document 001:', res.rows);
const res2 = await pool.query('SELECT id, project_id, tenant_id FROM documents WHERE id = $1', ['00000000-3333-0000-0000-000000000003']);
console.log('Document 003:', res2.rows);
await pool.end();