import http from 'node:http';
import crypto from 'node:crypto';

// Copy the matching functions to test
function matchPathPattern(pattern, path) {
  if (!pattern.includes('*')) return false;
  const regex = '^' + pattern.split('*').map(seg => seg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[^/]+') + '$';
  return new RegExp(regex).test(path);
}

function knownDocumentRoute(method, pathname) {
  const DOCUMENT_ROUTE_ROLES = {
    'GET /api/v1/document/health': '*',
    'GET /api/v1/document/files': ['Owner/Super Admin', 'General Manager', 'Engineering Manager', 'Engineer/Project Manager', 'Customer', 'Procurement/Authorized Buyer', 'Site Supervisor'],
    'POST /api/v1/document/files': ['Owner/Super Admin', 'General Manager', 'Engineering Manager', 'Engineer/Project Manager', 'Procurement/Authorized Buyer', 'Site Supervisor'],
    'GET /api/v1/document/files/*/url': ['Owner/Super Admin', 'General Manager', 'Engineering Manager', 'Engineer/Project Manager', 'Customer', 'Procurement/Authorized Buyer', 'Site Supervisor', 'Worker/Technician', 'Authorized Representative'],
  };
  const key = `${method} ${pathname}`;
  if (key in DOCUMENT_ROUTE_ROLES) return true;
  for (const pattern of Object.keys(DOCUMENT_ROUTE_ROLES)) {
    const [pMethod, pPath] = pattern.split(' ', 2);
    if (pMethod !== method) continue;
    if (matchPathPattern(pPath, pathname)) return true;
  }
  return false;
}

// Test the patterns
const testCases = [
  { method: 'GET', path: '/api/v1/document/files/00000000-3333-0000-0000-000000000001/url' },
  { method: 'GET', path: '/api/v1/document/files/00000000-3333-0000-0000-000000000003/url' },
];

for (const tc of testCases) {
  console.log(`${tc.method} ${tc.path} => known: ${knownDocumentRoute(tc.method, tc.path)}`);
}
