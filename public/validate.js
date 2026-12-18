// Question-set schema check. Shared by the browser (JSON import) and scripts/validate-bank.mjs (CI).
export function validateSet(o) {
  const e = [];
  if (!o || typeof o !== "object" || Array.isArray(o)) return ['The top level must be an object with "title" and "questions".'];
  if (typeof o.title !== "string" || !o.title.trim()) e.push('"title" must be a non-empty string.');
  if (!Array.isArray(o.questions) || !o.questions.length) { e.push('"questions" must be a non-empty array.'); return e; }
  const ids = new Set();
  o.questions.forEach((q, n) => {
    const w = `Question ${n + 1}${q && q.id ? ` (${q.id})` : ""}`;
    if (!q || typeof q !== "object") { e.push(`${w}: must be an object.`); return; }
    if (typeof q.id !== "string" || !/^[A-Za-z0-9_.-]{1,64}$/.test(q.id)) e.push(`${w}: "id" must be 1–64 letters, digits, dot, dash or underscore.`);
    else if (ids.has(q.id)) e.push(`${w}: duplicate id "${q.id}".`);
    else ids.add(q.id);
    if (![1, 2, 3, 4, 5, 6].includes(q.domain)) e.push(`${w}: "domain" must be a number from 1 to 6.`);
    if (typeof q.topic !== "string" || !q.topic.trim()) e.push(`${w}: "topic" must be a non-empty string.`);
    if (typeof q.question !== "string" || !q.question.trim()) e.push(`${w}: "question" must be a non-empty string.`);
    const ok = q.options && typeof q.options === "object" && !Array.isArray(q.options);
    const ks = ok ? Object.keys(q.options) : [];
    if (!ok) e.push(`${w}: "options" must be an object such as {"A":"...","B":"..."}.`);
    else {
      if (ks.length < 2 || ks.length > 5) e.push(`${w}: "options" needs 2 to 5 entries.`);
      ks.forEach(k => {
        if (!/^[A-E]$/.test(k)) e.push(`${w}: option key "${k}" must be a letter from A to E.`);
        else if (typeof q.options[k] !== "string" || !q.options[k].trim()) e.push(`${w}: option ${k} must be non-empty text.`);
      });
    }
    if (!Array.isArray(q.correct) || !q.correct.length) e.push(`${w}: "correct" must be a non-empty array, e.g. ["B"].`);
    else {
      q.correct.forEach(k => { if (!ks.includes(k)) e.push(`${w}: correct answer "${k}" is not one of the options.`); });
      if (new Set(q.correct).size !== q.correct.length) e.push(`${w}: "correct" has duplicates.`);
    }
    if (!Number.isInteger(q.choose) || q.choose < 1) e.push(`${w}: "choose" must be a whole number of 1 or more.`);
    else if (Array.isArray(q.correct) && q.choose !== q.correct.length) e.push(`${w}: "choose" is ${q.choose} but "correct" lists ${q.correct.length} answer(s).`);
    if (typeof q.explanation !== "string" || !q.explanation.trim()) e.push(`${w}: "explanation" must be a non-empty string.`);
    if (q.whyWrong !== undefined && (typeof q.whyWrong !== "object" || Array.isArray(q.whyWrong) || q.whyWrong === null)) e.push(`${w}: "whyWrong" must be an object keyed by option letter.`);
    else if (q.whyWrong) Object.keys(q.whyWrong).forEach(k => {
      if (!ks.includes(k)) e.push(`${w}: whyWrong key "${k}" is not one of the options.`);
      else if (typeof q.whyWrong[k] !== "string") e.push(`${w}: whyWrong ${k} must be text.`);
    });
  });
  return e;
}
