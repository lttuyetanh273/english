const { getSql } = require('../lib/db');
const { sendJson, handleError } = require('../lib/http');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const LETTERS = ['A', 'B', 'C', 'D'];

function choiceList(value) {
  if (Array.isArray(value)) return value.map(String).slice(0, 4);
  if (value && typeof value === 'object') return LETTERS.map(letter => value[letter] ?? value[letter.toLowerCase()] ?? '').map(String);
  return [];
}

function letterIndex(value) {
  const letter = String(value ?? '').trim().replace(/[()]/g, '').toUpperCase();
  return LETTERS.indexOf(letter);
}

function parseManual(text, startNumber) {
  const items = [];
  let current = null;
  const finish = () => {
    if (!current) return;
    current.question = current.question.trim();
    current.choices = LETTERS.map(letter => current.choices[letter] || '');
    while (current.choices.length && !current.choices[current.choices.length - 1]) current.choices.pop();
    if (current.question || current.choices.some(Boolean)) items.push(current);
  };

  for (const rawLine of String(text || '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const numbered = line.match(/^(\d{1,3})\.\s*(.*)$/);
    const option = line.match(/^\(?([A-D])\)?[.)]?\s+(.+)$/i);
    if (numbered) {
      finish();
      current = { number: Number(numbered[1]), question: numbered[2], choices: {} };
    } else if (option) {
      if (!current) current = { number: startNumber, question: '', choices: {} };
      current.choices[option[1].toUpperCase()] = option[2];
    } else if (current && Object.keys(current.choices).length) {
      const last = [...LETTERS].reverse().find(letter => current.choices[letter]);
      if (last) current.choices[last] += ` ${line}`;
    } else {
      if (!current) current = { number: startNumber, question: '', choices: {} };
      current.question += `${current.question ? ' ' : ''}${line}`;
    }
  }
  finish();
  return items;
}

function normalizeRecord(record) {
  const payload = record.payload || {};
  const rangeStart = Number(String(record.questionRange || '').match(/^\d+/)?.[0]) || 1;
  const rawQuestions = Array.isArray(payload.questions) ? payload.questions : [];
  const items = rawQuestions.length
    ? rawQuestions.map((item, index) => ({
      number: Number(item.number ?? item.n) || rangeStart + index,
      question: String(item.question ?? item.q ?? item.prompt ?? ''),
      choices: choiceList(item.choices),
      answer: item.correctAnswer ?? item.answer ?? (rawQuestions.length === 1 ? payload.answerKey : null),
      explanation: String(item.explanation ?? payload.explanation ?? ''),
    }))
    : parseManual(payload.manualContent, rangeStart).map(item => ({
      ...item,
      answer: payload.answerKey,
      explanation: String(payload.explanation || ''),
    }));

  return items.map(item => ({
    part: Number(record.part),
    number: item.number,
    question: item.question,
    choices: item.choices,
    passage: String(payload.passage || ''),
    audioUrl: payload.audioUrl || '',
    imageUrl: payload.imageUrl || '',
    correctIndex: letterIndex(item.answer),
    explanation: item.explanation,
  })).filter(item => Number.isInteger(item.number) && item.choices.length > 0);
}

async function readQuestions(sql, testId) {
  const rows = await sql`
    SELECT part, question_range AS "questionRange", payload
    FROM content_records
    WHERE test_id = ${testId}::uuid
    ORDER BY part, sort_order, created_at DESC
  `;
  return rows.flatMap(normalizeRecord).sort((a, b) => a.part - b.part || a.number - b.number);
}

module.exports = async function handler(req, res) {
  try {
    const sql = getSql();
    const testId = req.method === 'GET' ? req.query?.testId : req.body?.testId;
    if (!UUID.test(testId || '')) return sendJson(res, 400, { error: 'A valid testId is required.' });

    if (req.method === 'GET') {
      const questions = await readQuestions(sql, testId);
      return sendJson(res, 200, questions.map(({ correctIndex, explanation, ...question }) => question));
    }

    if (req.method === 'POST') {
      const submitted = req.body?.answers;
      if (!submitted || typeof submitted !== 'object' || Array.isArray(submitted)) {
        return sendJson(res, 400, { error: 'An answers object is required.' });
      }
      const questions = await readQuestions(sql, testId);
      const correctQuestions = questions.filter(question => question.correctIndex >= 0);
      const wrong = correctQuestions.filter(question => {
        const selected = letterIndex(submitted[question.number]);
        return selected !== question.correctIndex;
      }).map(question => {
        const selected = letterIndex(submitted[question.number]);
        return {
          number: question.number,
          part: question.part,
          question: question.question,
          choices: question.choices,
          userAnswer: selected < 0 ? null : LETTERS[selected],
          correctAnswer: LETTERS[question.correctIndex],
          userChoice: selected < 0 ? null : question.choices[selected],
          correctChoice: question.choices[question.correctIndex],
          explanation: question.explanation,
          passage: question.passage,
        };
      });
      return sendJson(res, 200, {
        score: correctQuestions.length - wrong.length,
        total: questions.length,
        graded: correctQuestions.length,
        wrong,
      });
    }

    res.setHeader('Allow', 'GET, POST');
    return sendJson(res, 405, { error: 'Method not allowed.' });
  } catch (error) {
    return handleError(res, error);
  }
};
