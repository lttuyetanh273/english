const { getSql } = require('../lib/db');
const { sendJson, requireAdmin, handleError } = require('../lib/http');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

module.exports = async function handler(req, res) {
  try {
    const sql = getSql();

    if (req.method === 'GET') {
      const setId = req.query?.setId;
      if (!UUID.test(setId || '')) return sendJson(res, 400, { error: 'A valid setId is required.' });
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
      if (!UUID.test(setId || '') || !name || name.length > 100) {
        return sendJson(res, 400, { error: 'A valid set and test name are required.' });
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

    if (req.method === 'PATCH') {
      if (!requireAdmin(req, res)) return;
      const id = req.body?.id;
      const setId = req.body?.setId;
      const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
      if (!UUID.test(id || '') || !UUID.test(setId || '') || !name || name.length > 100) {
        return sendJson(res, 400, { error: 'A valid test id, set, and name are required.' });
      }
      const rows = await sql`
        UPDATE tests SET exam_set_id = ${setId}::uuid, name = ${name}
        WHERE id = ${id}::uuid
        RETURNING id, exam_set_id AS "setId", name, position, created_at AS "createdAt"
      `;
      if (!rows.length) return sendJson(res, 404, { error: 'Test not found.' });
      return sendJson(res, 200, rows[0]);
    }

    if (req.method === 'DELETE') {
      if (!requireAdmin(req, res)) return;
      const id = req.query?.id || req.body?.id;
      if (!UUID.test(id || '')) return sendJson(res, 400, { error: 'A valid test id is required.' });
      const rows = await sql`DELETE FROM tests WHERE id = ${id}::uuid RETURNING id, name`;
      if (!rows.length) return sendJson(res, 404, { error: 'Test not found.' });
      return sendJson(res, 200, { deleted: rows[0] });
    }

    res.setHeader('Allow', 'GET, POST, PATCH, DELETE');
    return sendJson(res, 405, { error: 'Method not allowed.' });
  } catch (error) {
    if (error.code === '23505') return sendJson(res, 409, { error: 'This test name already exists in the selected set.' });
    return handleError(res, error);
  }
};
