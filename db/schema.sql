CREATE TABLE IF NOT EXISTS exam_sets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL UNIQUE CHECK (char_length(name) BETWEEN 1 AND 100),
  position INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS tests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  exam_set_id UUID NOT NULL REFERENCES exam_sets(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 100),
  position INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (exam_set_id, name)
);

CREATE TABLE IF NOT EXISTS content_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  test_id UUID NOT NULL REFERENCES tests(id) ON DELETE CASCADE,
  part SMALLINT NOT NULL CHECK (part BETWEEN 1 AND 7),
  question_range TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS tests_exam_set_position_idx
  ON tests (exam_set_id, position);
CREATE INDEX IF NOT EXISTS content_records_test_order_idx
  ON content_records (test_id, sort_order, created_at DESC);

INSERT INTO exam_sets (name, position)
VALUES ('ETS 2026', 0), ('ETS 2025', 1), ('ETS 2024', 2)
ON CONFLICT (name) DO NOTHING;

INSERT INTO tests (exam_set_id, name, position)
SELECT sets.id, 'Test ' || lpad(numbers.number::text, 2, '0'), numbers.number
FROM exam_sets AS sets
CROSS JOIN generate_series(1, 10) AS numbers(number)
ON CONFLICT (exam_set_id, name) DO NOTHING;
