const { getSql } = require('../lib/db');
const { issueSignedToken, presignUrl } = require('@vercel/blob');
const { sendJson, handleError } = require('../lib/http');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const LETTERS = ['A', 'B', 'C', 'D'];

function choiceList(value) {
  if (Array.isArray(value)) return value.map(String).slice(0, 4);
  if (value && typeof value === 'object') {
    const choices = LETTERS.map(letter => String(value[letter] ?? value[letter.toLowerCase()] ?? ''));
    while (choices.length && !choices[choices.length - 1]) choices.pop();
    return choices;
  }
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
    const option = line.match(/^\(?([A-D])\)?[.)]?(?:\s+(.*))?$/i);
    if (numbered) {
      finish();
      current = { number: Number(numbered[1]), question: numbered[2], choices: {} };
    } else if (option) {
      if (!current) current = { number: startNumber, question: '', choices: {} };
      current.choices[option[1].toUpperCase()] = option[2] || '';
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
  let payload = record.payload || {};
  if (typeof payload === 'string') {
    try { payload = JSON.parse(payload); } catch { payload = {}; }
  }
  const rangeStart = Number(String(record.questionRange || '').match(/^\d+/)?.[0]) || 1;
  const rawQuestions = Array.isArray(payload.questions) ? payload.questions : [];
  const audioAsset = Array.isArray(payload.audioAssets) ? payload.audioAssets.find(asset => asset?.pathname) : null;
  const documentAssets = Array.isArray(payload.documentAssets) ? payload.documentAssets.filter(asset => asset?.pathname) : [];
  const items = rawQuestions.length
    ? rawQuestions.map((item, index) => ({
      number: Number(item.number ?? item.n) || rangeStart + index,
      question: String(item.question ?? item.q ?? item.prompt ?? ''),
      choices: choiceList(item.choices),
      answer: item.correctAnswer ?? item.answer ?? (rawQuestions.length === 1 ? payload.answerKey : null),
      explanation: String(item.explanation ?? payload.explanation ?? ''),
    }))
    : parseManual(payload.manualContent, rangeStart).map(item => {
      let explanation = String(payload.explanation || '');
      if (!item.choices.some(Boolean) && explanation) {
        const explanationChoices = {};
        for (const line of explanation.split(/\r?\n/)) {
          const trimmed = line.trim();
          const match = trimmed.match(/^\(([A-D])\)\s*(.*)$/i) || trimmed.match(/^([A-D])[.)]\s*(.*)$/i);
          if (match && match[2]) explanationChoices[match[1].toUpperCase()] = match[2].trim();
        }
        if (Object.keys(explanationChoices).length) {
          item.choices = LETTERS.map(letter => explanationChoices[letter] || '');
          explanation = '';
        }
      }
      return { ...item, answer: payload.answerKey, explanation };
    });

  return items.map(item => ({
    part: Number(record.part),
    number: item.number,
    question: item.question,
    choices: item.choices,
    passage: String(payload.passage || ''),
    audioUrl: payload.audioUrl || '',
    imageUrl: payload.imageUrl || '',
    audioPath: audioAsset?.pathname || '',
    documents: documentAssets.map(asset => ({ pathname: asset.pathname, contentType: asset.contentType || '', name: asset.name || '' })),
    correctIndex: letterIndex(item.answer),
    explanation: item.explanation,
  })).filter(item => Number.isInteger(item.number) && item.question.trim());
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

async function signedMediaUrl(pathname) {
  if (!pathname) return '';
  if (/^https?:\/\//i.test(pathname)) return pathname;
  const validUntil = Date.now() + 3 * 60 * 60 * 1000;
  const token = await issueSignedToken({ pathname, operations: ['get'], validUntil });
  const { presignedUrl } = await presignUrl(token, { operation: 'get', pathname, access: 'private', validUntil });
  return presignedUrl;
}

module.exports = async function handler(req, res) {
  try {
    const sql = getSql();
    const testId = req.method === 'GET' ? req.query?.testId : req.body?.testId;
    if (!UUID.test(testId || '')) return sendJson(res, 400, { error: 'A valid testId is required.' });

    if (req.method === 'GET') {
      const questions = await readQuestions(sql, testId);
      const output = await Promise.all(questions.map(async question => ({
        ...question,
        audioUrl: question.audioUrl || await signedMediaUrl(question.audioPath),
        documents: await Promise.all(question.documents.map(async asset => ({
          ...asset,
          url: await signedMediaUrl(asset.pathname),
        }))),
      })));
      return sendJson(res, 200, output.map(({ correctIndex, explanation, audioPath, ...question }) => question));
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
