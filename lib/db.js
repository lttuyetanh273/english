const { neon } = require('@neondatabase/serverless');

function getSql() {
  const connectionString =
    process.env.DATABASE_URL ||
    process.env.POSTGRES_URL ||
    process.env.POSTGRES_PRISMA_URL;

  if (!connectionString) {
    const error = new Error('Database connection is not configured.');
    error.statusCode = 503;
    throw error;
  }

  return neon(connectionString);
}

module.exports = { getSql };
