const { issueSignedToken, presignUrl } = require('@vercel/blob');
const { sendJson, requireAdmin, handleError } = require('../lib/http');
const { randomUUID } = require('node:crypto');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_FILE_SIZE = 100 * 1024 * 1024;
const EXTENSION_TYPES = {
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.ogg': 'audio/ogg',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif',
  '.pdf': 'application/pdf',
};

module.exports = async function handler(req, res) {
  try {
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return sendJson(res, 405, { error: 'Method not allowed.' });
    }
    if (!requireAdmin(req, res)) return;

    const testId = String(req.body?.testId || '');
    const filename = String(req.body?.filename || '').split(/[\\/]/).pop();
    const size = Number(req.body?.size);
    const category = String(req.body?.category || '');
    const extension = (filename.match(/\.[^.]+$/)?.[0] || '').toLowerCase();
    const contentType = String(req.body?.contentType || EXTENSION_TYPES[extension] || '').toLowerCase();
    const allowed = contentType.startsWith('audio/') || contentType.startsWith('image/') || contentType === 'application/pdf';
    if (!UUID.test(testId)) return sendJson(res, 400, { error: 'A valid testId is required.' });
    if (!['audio', 'document'].includes(category)) return sendJson(res, 400, { error: 'A valid media category is required.' });
    if (!filename || !allowed) return sendJson(res, 400, { error: 'Choose an audio, image, or PDF file.' });
    if (category === 'audio' && !contentType.startsWith('audio/')) return sendJson(res, 400, { error: 'The audio field accepts audio files only.' });
    if (category === 'document' && contentType.startsWith('audio/')) return sendJson(res, 400, { error: 'The document field accepts images or PDF files.' });
    if (!Number.isFinite(size) || size < 1 || size > MAX_FILE_SIZE) {
      return sendJson(res, 400, { error: 'Files must be smaller than 100 MB.' });
    }

    const safeName = filename.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-120) || 'media';
    const pathname = `toeic/${testId}/${category}/${randomUUID()}-${safeName}`;
    const validUntil = Date.now() + 10 * 60 * 1000;
    const token = await issueSignedToken({
      pathname,
      operations: ['put'],
      allowedContentTypes: [contentType],
      maximumSizeInBytes: size,
      validUntil,
    });
    const { presignedUrl } = await presignUrl(token, {
      operation: 'put',
      pathname,
      access: 'private',
      allowedContentTypes: [contentType],
      maximumSizeInBytes: size,
      validUntil,
    });
    return sendJson(res, 200, { pathname, uploadUrl: presignedUrl, contentType, filename });
  } catch (error) {
    return handleError(res, error);
  }
};
