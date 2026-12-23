// Authenticated image upload API backed by a public Vercel Blob store.
'use strict';

const { put } = require('@vercel/blob');
const { isCmsAdmin } = require('../lib/cms-auth');
const { respond, readBytes } = require('../lib/http');

const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const MIME_EXT = {
  'image/avif': 'avif',
  'image/gif': 'gif',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

function safeSlug(value) {
  const slug = String(value || '').toLowerCase();
  return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) ? slug : '';
}

module.exports = async (req, res) => {
  if (!await isCmsAdmin(req)) return respond(res, 401, { error: 'Your CMS session expired. Sign in again.' });
  const token = process.env.BLOB_READ_WRITE_TOKEN;
  if (!token) return respond(res, 503, { error: 'Vercel Blob is not configured. Add a Blob store to this Vercel project.' });

  if (req.method === 'POST') {
    const slug = safeSlug(new URL(req.url, 'https://portfolio.invalid').searchParams.get('slug'));
    const contentType = String(req.headers['content-type'] || '').split(';')[0].toLowerCase();
    const extension = MIME_EXT[contentType];
    if (!slug) return respond(res, 400, { error: 'A valid content slug is required.' });
    if (!extension) return respond(res, 415, { error: 'Use a JPG, PNG, WebP, GIF, or AVIF image.' });
    try {
      const data = await readBytes(req, MAX_IMAGE_BYTES);
      if (!data.length) return respond(res, 400, { error: 'Choose an image to upload.' });
      const blob = await put(`portfolio/${slug}/${crypto.randomUUID()}.${extension}`, data, {
        access: 'public',
        addRandomSuffix: false,
        contentType,
        token,
      });
      return respond(res, 201, { url: blob.url, pathname: blob.pathname, contentType, size: data.length });
    } catch (error) {
      console.error('[media] upload failed:', error.message);
      const tooLarge = error.message.includes('too large');
      return respond(res, tooLarge ? 413 : 503, {
        error: tooLarge ? 'Images must be 4 MB or smaller.' : 'Image upload failed. Check the Vercel Blob store configuration.',
      });
    }
  }
  res.setHeader('Allow', 'POST');
  return respond(res, 405, { error: 'Method not allowed.' });
};
module.exports.config = { api: { bodyParser: false } };
