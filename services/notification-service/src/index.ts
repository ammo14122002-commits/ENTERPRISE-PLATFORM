import http from 'node:http';

const PORT = process.env.PORT ? Number(process.env.PORT) : 4005;
const SERVICE = 'notification-service';
const server = http.createServer((req, res) => {
  if (req.url === '/health' || req.url === '/healthz') { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ status: 'ok', service: SERVICE, timestamp: new Date().toISOString() })); return; }
  res.writeHead(404, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: 'Not found' }));
});
server.listen(PORT, () => console.log(`${SERVICE} listening on ${PORT}`));
