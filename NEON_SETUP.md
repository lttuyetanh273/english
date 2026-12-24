# Neon setup for TOEIC Practice

## 1. Create the tables

Open the Neon SQL Editor for the database connected to the `english` Vercel project. Paste and run `db/schema.sql` once. It creates the exam set, test, and content record tables, then seeds ETS 2026, ETS 2025, and ETS 2024 with Test 01 through Test 10.

## 2. Add the admin write key in Vercel

Create a random secret and add it as `ADMIN_API_KEY` in the Vercel project's Environment Variables. Apply it to Preview and Production, then redeploy. This key protects create and save endpoints; the management UI requests it and keeps it for that browser session only.

The Neon integration should provide `DATABASE_URL` or `POSTGRES_URL` to the project. The API accepts either name. Do not paste database credentials into the browser or commit them to this repository.

## 3. API routes

- `GET /api/health` checks the database connection.
- `GET /api/sets` lists exam sets.
- `POST /api/sets` creates an exam set (admin key required).
- `PATCH /api/sets` renames an exam set (admin key required).
- `DELETE /api/sets` deletes an exam set and its tests/content (admin key required).
- `GET /api/tests?setId=<uuid>` lists tests in one set.
- `POST /api/tests` creates a test (admin key required).
- `PATCH /api/tests` edits a test name or moves it to another set (admin key required).
- `DELETE /api/tests` deletes a test and its content records (admin key required).
- `GET /api/content?testId=<uuid>` lists records for one test (admin key required; includes answer keys).
- `POST /api/content` replaces the selected test's content records (admin key required).

Content rows store the question range and part as columns. The passage, question input, answer key, explanation, and media metadata are stored in `payload` JSONB so the manual and JSON entry modes can both be preserved.
