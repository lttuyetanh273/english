const { getSql } = require('../lib/db');
const { sendJson, requireAdmin, handleError } = require('../lib/http');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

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
      if (!name || name.length > 100) return sendJson(res, 400, { error: 'Set name must be 1 to 100 characters.' });
      const rows = await sql`
        INSERT INTO exam_sets (name, position)
        VALUES (${name}, COALESCE((SELECT MAX(position) + 1 FROM exam_sets), 0))
        RETURNING id, name, created_at AS "createdAt"
      `;
      return sendJson(res, 201, rows[0]);
    }

    if (req.method === 'PATCH') {
      if (!requireAdmin(req, res)) return;
      const id = req.body?.id;
      const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
      if (!UUID.test(id || '') || !name || name.length > 100) {
        return sendJson(res, 400, { error: 'A valid set id and name are required.' });
      }
      const rows = await sql`
        UPDATE exam_sets SET name = ${name}
        WHERE id = ${id}::uuid
        RETURNING id, name, created_at AS "createdAt"
      `;
      if (!rows.length) return sendJson(res, 404, { error: 'Set not found.' });
      return sendJson(res, 200, rows[0]);
    }

    if (req.method === 'DELETE') {
      if (!requireAdmin(req, res)) return;
      const id = req.query?.id || req.body?.id;
      if (!UUID.test(id || '')) return sendJson(res, 400, { error: 'A valid set id is required.' });
      const rows = await sql`DELETE FROM exam_sets WHERE id = ${id}::uuid RETURNING id, name`;
      if (!rows.length) return sendJson(res, 404, { error: 'Set not found.' });
      return sendJson(res, 200, { deleted: rows[0] });
    }

    res.setHeader('Allow', 'GET, POST, PATCH, DELETE');
    return sendJson(res, 405, { error: 'Method not allowed.' });
  } catch (error) {
    if (error.code === '23505') return sendJson(res, 409, { error: 'A set with this name already exists.' });
    return handleError(res, error);
  }
};
