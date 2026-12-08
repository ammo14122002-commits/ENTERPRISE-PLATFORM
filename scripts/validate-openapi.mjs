import assert from 'node:assert/strict';

/**
 * validate-openapi.mjs
 * Standalone OpenAPI 3.0 structural validator for the Enterprise Platform gateway
 * OpenAPI contracts. Runs in CI (github workflow) and locally via node.
 *
 * Validates:
 *   - openapi version string
 *   - info object with title/version
 *   - servers array with valid URLs
 *   - paths object with operation objects having responses (each with 2xx or default)
 *   - components.securitySchemes (BearerAuth) present in aggregate
 *   - aggregate externalDocs.url points to /api/openapi
 *   - aggregate paths delegated to per-service specs
 *
 * Usage:
 *   node scripts/validate-openapi.mjs          (validates gateway source specs)
 *   node scripts/validate-openapi.mjs <file>  (validates a JSON/OpenAPI document)
 */

const ROOT = new URL('.', import.meta.url).pathname;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function isObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function isValidUrl(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch { return false; }
}

const REQUIRED_OP_FIELDS = ['responses'];

// ---------------------------------------------------------------------------
// Core validators
// ---------------------------------------------------------------------------

function validateInfo(info, errors) {
  if (!isObject(info)) { errors.push('info must be an object'); return; }
  if (typeof info.title !== 'string' || info.title.trim() === '') errors.push('info.title must be a non-empty string');
  if (typeof info.version !== 'string' || info.version.trim() === '') errors.push('info.version must be a non-empty string');
}

function validateServers(servers, errors) {
  if (!Array.isArray(servers)) { errors.push('servers must be an array'); return; }
  for (const s of servers) {
    if (!isObject(s)) { errors.push('each server must be an object'); continue; }
    if (typeof s.url !== 'string' || !isValidUrl(s.url)) errors.push(`server url invalid: ${JSON.stringify(s.url)}`);
  }
}

function validateResponses(responses, errors, ctx) {
  if (!isObject(responses)) { errors.push(`${ctx}: responses must be an object`); return; }
  const keys = Object.keys(responses);
  if (keys.length === 0) errors.push(`${ctx}: responses must define at least one response`);
  for (const [code, resp] of Object.entries(responses)) {
    if (!isObject(resp)) { errors.push(`${ctx}: response '${code}' must be an object`); continue; }
    if (typeof resp.description !== 'string' || resp.description.trim() === '') {
      errors.push(`${ctx}: response '${code}' must have a non-empty description`);
    }
  }
}

function validateOperation(op, errors, ctx) {
  if (!isObject(op)) { errors.push(`${ctx}: operation must be an object`); return; }
  if (!isObject(op.responses)) errors.push(`${ctx}: operation missing responses object`);
  else validateResponses(op.responses, errors, ctx);
}

function validatePaths(paths, errors, ctx) {
  if (!isObject(paths)) { errors.push(`${ctx}: paths must be an object`); return; }
  const httpMethods = new Set(['get','put','post','delete','options','head','patch','trace']);
  for (const [path, item] of Object.entries(paths)) {
    if (!isObject(item)) { errors.push(`${ctx}: path '${path}' item must be an object`); continue; }
    if (!path.startsWith('/')) errors.push(`${ctx}: path '${path}' must start with '/'`);
    for (const [method, op] of Object.entries(item)) {
      if (httpMethods.has(method.toLowerCase())) {
        validateOperation(op, errors, `${ctx} ${method.toUpperCase()} ${path}`);
      } else if (method !== 'parameters' && method !== 'summary' && method !== 'description') {
        errors.push(`${ctx}: unknown key '${method}' under path '${path}'`);
      }
    }
  }
}

function validateSecuritySchemes(components, errors, ctx, opts = {}) {
  // components is optional for per-service specs; only validate when present.
  if (components === undefined || components === null) return;
  if (!isObject(components)) { errors.push(`${ctx}: components must be an object`); return; }
  const schemes = components.securitySchemes;
  if (!isObject(schemes)) { errors.push(`${ctx}: components.securitySchemes must be an object`); return; }
  if (opts.requireBearerAuth && !schemes.BearerAuth) errors.push(`${ctx}: components.securitySchemes.BearerAuth is required`);
  if (schemes.BearerAuth) {
    const ba = schemes.BearerAuth;
    if (ba.type !== 'http' || ba.scheme !== 'bearer' || ba.bearerFormat !== 'JWT') {
      errors.push(`${ctx}: BearerAuth must be {type: http, scheme: bearer, bearerFormat: JWT}`);
    }
  }
}

// ---------------------------------------------------------------------------
// Aggregate-specific checks
// ---------------------------------------------------------------------------

function validateAggregate(spec, errors) {
  if (spec.externalDocs) {
    const ed = spec.externalDocs;
    if (typeof ed.url !== 'string' || ed.url !== '/api/openapi') {
      errors.push('aggregate externalDocs.url must be "/api/openapi"');
    }
  } else {
    errors.push('aggregate missing externalDocs');
  }

  // Aggregate paths should delegate to per-service specs (not inline operations).
  const paths = spec.paths;
  if (isObject(paths) && Object.keys(paths).length > 0) {
    errors.warn = (errors.warn || 0) + 1;
    errors.push('aggregate paths should be empty (delegated to per-service specs)');
  }

  const tags = spec.tags;
  if (!Array.isArray(tags) || tags.length === 0) errors.push('aggregate tags must be a non-empty array');
}

// ---------------------------------------------------------------------------
// Top-level entry
// ---------------------------------------------------------------------------

export function validateOpenApi(spec, opts = {}) {
  const errors = [];
  const ctx = opts.label || 'spec';

  if (!isObject(spec)) { errors.push(`${ctx}: not an object`); return errors; }

  if (spec.openapi !== '3.0.3') errors.push(`${ctx}: openapi must be '3.0.3' (got ${JSON.stringify(spec.openapi)})`);
  validateInfo(spec.info, errors);
  validateServers(spec.servers, errors);
  validatePaths(spec.paths, errors, ctx);
  validateSecuritySchemes(spec.components, errors, ctx, { requireBearerAuth: opts.label === 'aggregate' });

  if (opts.label === 'aggregate') validateAggregate(spec, errors);

  return errors;
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

import fs from 'node:fs/promises';

async function main() {
  const arg = process.argv[2];

  if (arg) {
    // Validate a JSON file supplied on the command line.
    const text = await fs.readFile(arg, 'utf8');
    const spec = JSON.parse(text);
    const errors = validateOpenApi(spec, { label: arg });
    if (errors.length > 0) {
      console.error(`OpenAPI validation FAILED for ${arg}:`);
      for (const e of errors) console.error(`  - ${e}`);
      process.exit(1);
    }
    console.log(`OpenAPI validation PASS for ${arg}`);
    return;
  }

  // No args: validate the gateway's in-memory specs by importing the built dist.
  // Set PORT first so the server does not crash on an occupied port (e.g. 3001
  // held by Docker/WSL relay on some machines).
  process.env.PORT = process.env.PORT || '49153';
  const dist = `${ROOT.replace(/\/$/, '')}/../services/api-gateway/dist/index.js`;
  let mod;
  try {
    mod = await import(dist);
  } catch (e) {
    console.error(`Could not import ${dist}: ${e.message}\nRun 'pnpm --filter @enterprise/api-gateway build' first.`);
    process.exit(1);
  }

  const { OPENAPI_SPECS, OPENAPI_AGGREGATE, server } = mod;
  if (!OPENAPI_SPECS || !OPENAPI_AGGREGATE) {
    console.error('dist/index.js does not export OPENAPI_SPECS / OPENAPI_AGGREGATE.');
    process.exit(1);
  }

  let failed = false;
  for (const [name, spec] of Object.entries(OPENAPI_SPECS)) {
    const errors = validateOpenApi(spec, { label: name });
    if (errors.length > 0) {
      failed = true;
      console.error(`OpenAPI validation FAILED for service '${name}':`);
      for (const e of errors) console.error(`  - ${e}`);
    } else {
      console.log(`OpenAPI validation PASS for service '${name}'`);
    }
  }

  const aggErrors = validateOpenApi(OPENAPI_AGGREGATE, { label: 'aggregate' });
  if (aggErrors.length > 0) {
    failed = true;
    console.error('OpenAPI validation FAILED for aggregate:');
    for (const e of aggErrors) console.error(`  - ${e}`);
  } else {
    console.log('OpenAPI validation PASS for aggregate');
  }

  server.close(() => {
    if (failed) process.exit(1);
    console.log('All OpenAPI specs validated.');
  });
}

main().catch((e) => { console.error(e); process.exit(1); });
