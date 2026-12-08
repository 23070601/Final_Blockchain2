'use strict';
const { bad } = require('./errors');

const DIR_ID = /^DIR-\d{4}$/;
const SCAN_ID = /^SCAN-DIR-\d{4}-\d{14}$/;
const INC_ID = /^INC-SCAN-DIR-\d{4}-\d{14}$/;
const CRON = /^(\S+\s+){4}\S+$/;
const USERNAME = /^[a-z0-9._-]{3,50}$/;

function dirId(v) {
  if (!DIR_ID.test(String(v))) throw bad('Invalid directory id (expected DIR-0001 format)');
  return v;
}
function scanId(v) {
  if (!SCAN_ID.test(String(v))) throw bad('Invalid scan id');
  return v;
}
function incidentId(v) {
  if (!INC_ID.test(String(v))) throw bad('Invalid incident id');
  return v;
}
function version(v) {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1) throw bad('Version must be a positive integer');
  return n;
}
function str(v, name, { min = 1, max = 255, optional = false } = {}) {
  if (v === undefined || v === null || v === '') {
    if (optional) return undefined;
    throw bad(`${name} is required`);
  }
  if (typeof v !== 'string') throw bad(`${name} must be a string`);
  const t = v.trim();
  if (t.length < min || t.length > max) throw bad(`${name} must be between ${min} and ${max} characters`);
  if (/[\u0000-\u001f]/.test(t)) throw bad(`${name} contains control characters`);
  return t;
}
function cron(v) {
  const t = str(v, 'scanCron', { max: 64 });
  if (!CRON.test(t)) throw bad('scanCron must be a 5-field cron expression, e.g. */5 * * * *');
  return t;
}
function absolutePath(v, allowedRoots = []) {
  const t = str(v, 'path', { max: 1024 });
  const abs = t.startsWith('/') || /^[A-Za-z]:[\\/]/.test(t);
  if (!abs) throw bad('path must be an absolute path on the scanner host');
  if (t.split(/[\\/]/).includes('..')) throw bad('path must not contain ".." segments');
  if (allowedRoots.length && !allowedRoots.some((r) => t === r || t.startsWith(r.replace(/\/$/, '') + '/'))) {
    throw bad(`path must be inside one of the allowed roots: ${allowedRoots.join(', ')}`);
  }
  return t;
}
function excludePatterns(v) {
  if (v === undefined) return undefined;
  if (!Array.isArray(v) || v.length > 50 || v.some((x) => typeof x !== 'string' || !x.trim() || x.length > 200)) {
    throw bad('excludePatterns must be an array of up to 50 non-empty strings');
  }
  return v.map((x) => x.trim());
}
function int(v, name, { min = 0, max = 1e9, def } = {}) {
  if (v === undefined || v === '') return def;
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw bad(`${name} must be an integer between ${min} and ${max}`);
  return n;
}
function enumOf(v, name, allowed, optional = true) {
  if (v === undefined || v === '') {
    if (optional) return undefined;
    throw bad(`${name} is required`);
  }
  if (!allowed.includes(v)) throw bad(`${name} must be one of ${allowed.join(', ')}`);
  return v;
}
function isoDate(v, name) {
  if (v === undefined || v === '') return undefined;
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) throw bad(`${name} must be a valid date`);
  return d.toISOString();
}

module.exports = { dirId, scanId, incidentId, version, str, cron, absolutePath, excludePatterns, int, enumOf, isoDate, USERNAME };
