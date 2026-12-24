const { getSql } = require('../lib/db');
const { sendJson, requireAdmin, handleError } = require('../lib/http');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

module.exports = async function handler(req, res) {
  try {
    const sql = getSql();

    if (req.method === 'GET') {
      if (!requireAdmin(req, res)) return;
      const testId = req.query?.testId;
      if (!testId) return sendJson(res, 400, { error: 'testId is required.' });
      const rows = await sql`
        SELECT id, test_id AS "testId", part, question_range AS "questionRange",
          payload, sort_order AS "sortOrder", created_at AS "createdAt"
        FROM content_records
        WHERE test_id = ${testId}::uuid
        ORDER BY sort_order, created_at DESC
      `;
      return sendJson(res, 200, rows);
    }

    if (req.method === 'POST') {
      if (!requireAdmin(req, res)) return;
      const testId = req.body?.testId;
      const records = req.body?.records;
      if (!testId || !Array.isArray(records) || records.length > 200) {
        return sendJson(res, 400, { error: 'A test and up to 200 content records are required.' });
      }

      const normalized = records.map((record, index) => {
        const part = Number(record.part);
        const questionRange = String(record.questionRange || '').trim();
        if (record.id && !UUID.test(record.id)) throw Object.assign(new Error(`Record ${index + 1}: invalid record id.`), { statusCode: 400 });
        if (!Number.isInteger(part) || part < 1 || part > 7) throw Object.assign(new Error(`Record ${index + 1}: invalid part.`), { statusCode: 400 });
        if (!/^\d{1,3}(?:\s*[-–]\s*\d{1,3})?$/.test(questionRange)) throw Object.assign(new Error(`Record ${index + 1}: question range is invalid.`), { statusCode: 400 });
        return {
          id: record.id || null,
          part,
          question_range: questionRange,
          payload: record.payload && typeof record.payload === 'object' ? record.payload : {},
          sort_order: index,
        };
      });

      // Saving content must only insert new rows or update rows whose IDs are
      // explicitly present. Deletion is intentionally not part of this path.
      const existing = normalized.filter(record => record.id);
      const additions = normalized.filter(record => !record.id);
      for (const record of existing) {
        await sql`UPDATE content_records SET part=${record.part}, question_range=${record.question_range},
          payload=${JSON.stringify(record.payload)}::jsonb, sort_order=${record.sort_order}
          WHERE id=${record.id}::uuid AND test_id=${testId}::uuid`;
      }
      for (const record of additions) {
        await sql`INSERT INTO content_records (test_id, part, question_range, payload, sort_order)
          VALUES (${testId}::uuid, ${record.part}, ${record.question_range},
            ${JSON.stringify(record.payload)}::jsonb, ${record.sort_order})`;
      }

      return sendJson(res, 200, { saved: normalized.length });
    }

    res.setHeader('Allow', 'GET, POST');
    return sendJson(res, 405, { error: 'Method not allowed.' });
  } catch (error) {
    return handleError(res, error);
  }
};
