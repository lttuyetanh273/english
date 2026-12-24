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
      const deletedIds = req.body?.deletedIds || [];
      if (!testId || !Array.isArray(records) || records.length > 200) {
        return sendJson(res, 400, { error: 'A test and up to 200 content records are required.' });
      }
      if (!Array.isArray(deletedIds) || deletedIds.some(id => !UUID.test(id || ''))) {
        return sendJson(res, 400, { error: 'Deleted record ids are invalid.' });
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

      await sql`
        WITH incoming AS (
          SELECT id, part, question_range, payload, sort_order
          FROM jsonb_to_recordset(${JSON.stringify(normalized)}::jsonb)
            AS row_data(id uuid, part smallint, question_range text, payload jsonb, sort_order integer)
        ), deleted AS (
          DELETE FROM content_records
          WHERE test_id = ${testId}::uuid
            AND id IN (SELECT value::uuid FROM jsonb_array_elements_text(${JSON.stringify(deletedIds)}::jsonb))
          RETURNING id
        ), updated AS (
          UPDATE content_records AS existing
          SET part = incoming.part,
              question_range = incoming.question_range,
              payload = incoming.payload,
              sort_order = incoming.sort_order
          FROM incoming
          WHERE incoming.id = existing.id AND existing.test_id = ${testId}::uuid
          RETURNING existing.id
        ), inserted AS (
          INSERT INTO content_records (test_id, part, question_range, payload, sort_order)
          SELECT ${testId}::uuid, part, question_range, payload, sort_order
          FROM incoming
          WHERE id IS NULL
          RETURNING id
        )
        SELECT (SELECT count(*) FROM updated)::int AS updated,
          (SELECT count(*) FROM inserted)::int AS inserted,
          (SELECT count(*) FROM deleted)::int AS deleted
      `;

      return sendJson(res, 200, { saved: normalized.length });
    }

    res.setHeader('Allow', 'GET, POST');
    return sendJson(res, 405, { error: 'Method not allowed.' });
  } catch (error) {
    return handleError(res, error);
  }
};
