const pg = require('pg');
const pool = new pg.Pool({
  host: 'localhost',
  port: 5432,
  database: 'enterprise',
  user: 'enterprise',
  password: 'enterprise',
  max: 2
});

async function test() {
  const client1 = await pool.connect();
  const client2 = await pool.connect();
  try {
    // Both try to insert same email+tenant
    await client1.query('BEGIN');
    await client2.query('BEGIN');

    // Client 1 inserts
    const result1 = await client1.query(
      'INSERT INTO users (id, tenant_id, email, name, role, status, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, $6, to_timestamp($7), to_timestamp($7)) RETURNING id',
      ['user_test1', '00000000-0000-0000-0000-000000000001', 'test_unique@example.com', 'user1', 'Customer', 'pending', Math.floor(Date.now() / 1000)]
    );
    console.log('Client 1 insert succeeded:', result1.rows[0].id);

    // Client 2 tries to insert same email+tenant
    try {
      const result2 = await client2.query(
        'INSERT INTO users (id, tenant_id, email, name, role, status, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, $6, to_timestamp($7), to_timestamp($7)) RETURNING id',
        ['user_test2', '00000000-0000-0000-0000-000000000001', 'test_unique@example.com', 'user2', 'Customer', 'pending', Math.floor(Date.now() / 1000)]
      );
      console.log('Client 2 insert succeeded:', result2.rows[0].id);
    } catch (e) {
      console.log('Client 2 insert failed:', e.code, e.message);
    }

    // Now commit both
    try {
      await client1.query('COMMIT');
      console.log('Client 1 commit succeeded');
    } catch (e) {
      console.log('Client 1 commit failed:', e.code, e.message);
    }

    try {
      await client2.query('COMMIT');
      console.log('Client 2 commit succeeded');
    } catch (e) {
      console.log('Client 2 commit failed:', e.code, e.message);
    }
  } finally {
    client1.release();
    client2.release();
    await pool.end();
  }
}
test();