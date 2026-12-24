const { sendJson, requireMethod, handleError } = require('../lib/http');
const { getSql } = require('../lib/db');

module.exports = async function handler(req, res) {
  if (!requireMethod(req, res, 'GET')) return;
  try {
    const sql = getSql();
    const rows = await sql`SELECT 1 AS connected`;
    sendJson(res, 200, { ok: true, database: rows[0]?.connected === 1 });
  } catch (error) {
    handleError(res, error);
  }
};
