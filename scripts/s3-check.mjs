import crypto from 'node:crypto';

const ENDPOINT = process.env.S3_ENDPOINT || 'http://localhost:9000';
const ACCESS_KEY = process.env.S3_ACCESS_KEY || 'minioadmin';
const SECRET_KEY = process.env.S3_SECRET_KEY || 'minioadmin';
const BUCKET = process.env.S3_BUCKET || 'test-bucket';
const REGION = process.env.S3_REGION || 'us-east-1';
const KEY = `verify-${Date.now()}-${crypto.randomUUID()}.txt`;
const CONTENT = `enterprise-platform-verification-${Date.now()}`;

function sha256Hex(s){ return crypto.createHash('sha256').update(s).digest('hex'); }
function hmac(key, data){ return crypto.createHmac('sha256', key).update(data).digest(); }

function sign(method, path, headers, payloadHash, amzDate, dateStamp) {
  const canonicalHeaders = Object.keys(headers).sort().map(k => `${k.toLowerCase()}:${headers[k].trim()}\n`).join('');
  const signedHeaders = Object.keys(headers).sort().map(k => k.toLowerCase()).join(';');
  const canonicalRequest = [method, path, '', canonicalHeaders, signedHeaders, payloadHash].join('\n');
  const credentialScope = `${dateStamp}/${REGION}/s3/aws4_request`;
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, credentialScope, sha256Hex(canonicalRequest)].join('\n');
  const kDate = hmac(`AWS4${SECRET_KEY}`, dateStamp);
  const kRegion = hmac(kDate, REGION);
  const kService = hmac(kRegion, 's3');
  const kSigning = hmac(kService, 'aws4_request');
  const signature = crypto.createHmac('sha256', kSigning).update(stringToSign).digest('hex');
  return { signature, signedHeaders, credentialScope };
}

async function s3Request(method, path, body = null) {
  const url = `${ENDPOINT}${path}`;
  const amzDate = new Date().toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0,8);
  const payloadHash = body ? sha256Hex(body) : sha256Hex('');
  const headers = {
    'host': new URL(ENDPOINT).host,
    'x-amz-date': amzDate,
    'x-amz-content-sha256': payloadHash,
  };
  if (body) headers['content-length'] = String(Buffer.byteLength(body));
  const { signature, signedHeaders, credentialScope } = sign(method, path, headers, payloadHash, amzDate, dateStamp);
  headers['authorization'] = `AWS4-HMAC-SHA256 Credential=${ACCESS_KEY}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
  const res = await fetch(url, { method, headers, body });
  const text = await res.text();
  return { status: res.status, body: text };
}

async function main() {
  // Ensure bucket exists (create if missing; ignore 409 BucketAlreadyOwnedByYou)
  const create = await s3Request('PUT', `/${BUCKET}`);
  if (![200,409,204].includes(create.status)) {
    throw new Error(`bucket create failed: ${create.status} ${create.body}`);
  }
  // PUT object
  const put = await s3Request('PUT', `/${BUCKET}/${KEY}`, CONTENT);
  if (put.status < 200 || put.status >= 300) throw new Error(`PUT failed: ${put.status} ${put.body}`);
  // GET object
  const get = await s3Request('GET', `/${BUCKET}/${KEY}`);
  if (get.status < 200 || get.status >= 300) throw new Error(`GET failed: ${get.status} ${get.body}`);
  if (get.body !== CONTENT) throw new Error(`content mismatch: ${JSON.stringify(get.body)} !== ${JSON.stringify(CONTENT)}`);
  // DELETE object
  const del = await s3Request('DELETE', `/${BUCKET}/${KEY}`);
  if (del.status < 200 || del.status >= 300) throw new Error(`DELETE failed: ${del.status} ${del.body}`);
  // Confirm deletion
  const get2 = await s3Request('GET', `/${BUCKET}/${KEY}`);
  if (get2.status !== 404) throw new Error(`expected 404 after delete, got ${get2.status} ${get2.body}`);
  console.log(JSON.stringify({ bucket: BUCKET, key: KEY, put: put.status, get: get.status, contentMatch: true, delete: del.status, confirmDelete: get2.status }, null, 2));
}

main().catch(e => { console.error(e.message); process.exit(1); });
