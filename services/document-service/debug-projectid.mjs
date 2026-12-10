function projectIdFromPath(pathname) {
  // /api/v1/document/files/<id>/url  -> project id placeholder until documents carry projectId
  const m = pathname.match(/^\/api\/v1\/document\/files\/([^\/]+)/);
  return m ? m[1] : null;
}

// Test the patterns
const testCases = [
  '/api/v1/document/files/00000000-3333-0000-0000-000000000001/url',
  '/api/v1/document/files/00000000-3333-0000-0000-000000000003/url',
];

for (const path of testCases) {
  console.log(`Path: ${path} => projectId: ${projectIdFromPath(path)}`);
}