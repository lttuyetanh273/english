const { getSql } = require('../lib/db');
const { sendJson, requireAdmin, handleError } = require('../lib/http');

module.exports = async function handler(req, res) {
  try {
    const sql = getSql();

    if (req.method === 'GET') {
      const setId = req.query?.setId;
      if (!setId) return sendJson(res, 400, { error: 'setId is required.' });
      const rows = await sql`
        SELECT id, exam_set_id AS "setId", name, position,
          created_at AS "createdAt"
        FROM tests
        WHERE exam_set_id = ${setId}::uuid
        ORDER BY position, created_at
      `;
      return sendJson(res, 200, rows);
    }

    if (req.method === 'POST') {
      if (!requireAdmin(req, res)) return;
      const setId = req.body?.setId;
      const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
      if (!setId || !name || name.length > 100) {
        return sendJson(res, 400, { error: 'A set and a test name (1–100 characters) are required.' });
      }
      const rows = await sql`
        INSERT INTO tests (exam_set_id, name, position)
        VALUES (
          ${setId}::uuid,
          ${name},
          COALESCE((SELECT MAX(position) + 1 FROM tests WHERE exam_set_id = ${setId}::uuid), 1)
        )
        RETURNING id, exam_set_id AS "setId", name, position, created_at AS "createdAt"
      `;
      return sendJson(res, 201, rows[0]);
    }

    res.setHeader('Allow', 'GET, POST');
    return sendJson(res, 405, { error: 'Method not allowed.' });
  } catch (error) {
    if (error.code === '23505') return sendJson(res, 409, { error: 'This test already exists in the selected set.' });
    return handleError(res, error);
  }
};
