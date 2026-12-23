// Request and reply helpers shared by the api/ functions.
'use strict';

function respond(res, status, payload) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  return res.end(JSON.stringify(payload));
}

async function readBytes(req, maxBytes) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    const part = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += part.length;
    if (size > maxBytes) throw new Error('Request body too large.');
    chunks.push(part);
  }
  return Buffer.concat(chunks);
}

// Vercel may already have parsed the body.
async function readJson(req, maxBytes) {
  if (req.body && typeof req.body === 'object') return req.body;
  const raw = typeof req.body === 'string' ? req.body : (await readBytes(req, maxBytes)).toString('utf8');
  return JSON.parse(raw || '{}');
}

module.exports = { respond, readBytes, readJson };
