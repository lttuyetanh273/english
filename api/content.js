const { getSql } = require('../lib/db');
const { sendJson, requireAdmin, handleError } = require('../lib/http');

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
        if (!Number.isInteger(part) || part < 1 || part > 7) throw Object.assign(new Error(`Record ${index + 1}: invalid part.`), { statusCode: 400 });
        if (!/^\d{1,3}(?:\s*[-–]\s*\d{1,3})?$/.test(questionRange)) throw Object.assign(new Error(`Record ${index + 1}: question range is invalid.`), { statusCode: 400 });
        return {
          part,
          question_range: questionRange,
          payload: record.payload && typeof record.payload === 'object' ? record.payload : {},
          sort_order: index,
        };
      });

      // Replace this test's records in one statement so an invalid request cannot leave half a save.
      await sql`
        WITH cleared AS (
          DELETE FROM content_records WHERE test_id = ${testId}::uuid
        ), incoming AS (
          SELECT part, question_range, payload, sort_order
          FROM jsonb_to_recordset(${JSON.stringify(normalized)}::jsonb)
            AS row_data(part smallint, question_range text, payload jsonb, sort_order integer)
        )
        INSERT INTO content_records (test_id, part, question_range, payload, sort_order)
        SELECT ${testId}::uuid, part, question_range, payload, sort_order FROM incoming
      `;

      return sendJson(res, 200, { saved: normalized.length });
    }

    res.setHeader('Allow', 'GET, POST');
    return sendJson(res, 405, { error: 'Method not allowed.' });
  } catch (error) {
    return handleError(res, error);
  }
};
