const exercises = {
  technical_correctness: 'Walk through one input and its expected output. Check what happens with invalid input.',
  project_consistency: 'Name the file or function behind your claim. Separate what you built from what you would add.',
  technical_depth: 'Trace the steps in your solution and identify the first step that could fail.',
  project_ownership: 'Describe one change you made yourself and the test you used to verify it.',
  tradeoffs: 'Compare your choice with one alternative and name a cost you accepted.',
  communication_clarity: 'Lead with your decision, then give one reason and one concrete result.',
}

export function feedbackText(value) {
  if (typeof value !== 'string') return ''
  const text = value.trim().replace(/\s+/g, ' ')
  if (!/\p{L}{2,}/u.test(text) || /^(?:[{}[\]]|\d\s*[-–]|none\b|n\/a\b)/i.test(text)) return ''
  if (/(\S+)(?:\s+\1){3,}/i.test(text) || text.split(' ').length < 3) return ''
  return text
}

export function practiceTasks(evaluations = []) {
  const tasks = []
  const used = new Set()
  const candidates = (evaluations ?? []).flatMap((answer) =>
    (answer.criteria ?? [])
      .filter(({ score }) => Number.isFinite(score) && score >= 0 && score < 4)
      .map((criterion) => ({ criterion, answer })),
  ).sort((a, b) => a.criterion.score - b.criterion.score)

  for (const { criterion, answer } of candidates) {
    const { criterion_id: id, improvement_suggestion: suggestion } = criterion
    const task = exercises[id] || feedbackText(suggestion)
    if (!task || !id || used.has(id) || tasks.some((item) => item.task === task)) continue
    used.add(id)
    tasks.push({
      criterion, task, question: answer.question,
      order: answer.conversation_order ?? answer.question_order,
    })
    if (tasks.length === 3) break
  }
  return tasks
}
