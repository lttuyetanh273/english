function sendJson(res, status, data) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(data));
}

function requireMethod(req, res, method) {
  if (req.method === method) return true;
  res.setHeader('Allow', method);
  sendJson(res, 405, { error: 'Method not allowed.' });
  return false;
}

function requireAdmin(req, res) {
  const expected = process.env.ADMIN_API_KEY;
  if (!expected) {
    sendJson(res, 503, { error: 'ADMIN_API_KEY is not configured on the server.' });
    return false;
  }

  const provided = req.headers['x-admin-key'];
  if (typeof provided !== 'string' || provided !== expected) {
    sendJson(res, 401, { error: 'Admin key is missing or invalid.' });
    return false;
  }

  return true;
}

function handleError(res, error) {
  console.error('API error:', error);
  sendJson(res, error.statusCode || 500, {
    error: error.statusCode ? error.message : 'Something went wrong. Please try again.',
  });
}

module.exports = { sendJson, requireMethod, requireAdmin, handleError };
