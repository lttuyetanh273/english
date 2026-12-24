const { getSql } = require('../lib/db');
const { sendJson, requireMethod, requireAdmin, handleError } = require('../lib/http');

module.exports = async function handler(req, res) {
  try {
    const sql = getSql();

    if (req.method === 'GET') {
      const rows = await sql`
        SELECT s.id, s.name, s.created_at AS "createdAt",
          COUNT(t.id)::int AS "testCount"
        FROM exam_sets s
        LEFT JOIN tests t ON t.exam_set_id = s.id
        GROUP BY s.id
        ORDER BY s.position, s.created_at DESC
      `;
      return sendJson(res, 200, rows);
    }

    if (req.method === 'POST') {
      if (!requireAdmin(req, res)) return;
      const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
      if (!name || name.length > 100) return sendJson(res, 400, { error: 'Set name must be 1–100 characters.' });
      const rows = await sql`
        INSERT INTO exam_sets (name, position)
        VALUES (
          ${name},
          COALESCE((SELECT MAX(position) + 1 FROM exam_sets), 0)
        )
        RETURNING id, name, created_at AS "createdAt"
      `;
      return sendJson(res, 201, rows[0]);
    }

    res.setHeader('Allow', 'GET, POST');
    return sendJson(res, 405, { error: 'Method not allowed.' });
  } catch (error) {
    if (error.code === '23505') return sendJson(res, 409, { error: 'A set with this name already exists.' });
    return handleError(res, error);
  }
};
