import LearningResourceGrid from '../roadmap/LearningResourceGrid'

export default function JobPhases({ phases }) {
  return <div className="space-y-4 rounded-2xl border border-[var(--cl-border)] bg-[var(--cl-surface)] p-5 text-sm leading-6 text-[var(--cl-text)]">
    <h3 className="text-lg font-semibold">1 · Core skills</h3>
    {!phases.blockers.length && <p>No required skills are outstanding.</p>}
    {phases.blockers.map(b => <div key={b.skill}>
      <strong>{b.skill}</strong> · {b.priority} priority {b.minimum && ' · ' + b.minimum + '–' + b.maximum + ' h'}
      <p>{b.topic}</p>
      {b.resources.length > 0 && (
        <div className="mt-3">
          <LearningResourceGrid resources={b.resources} />
        </div>
      )}
    </div>)}
    <h3 className="text-lg font-semibold">2 · Portfolio project</h3>
    <p>{phases.project}</p>
    <h3 className="text-lg font-semibold">3 · Interview practice</h3>
    <ul className="list-disc pl-5">{phases.questions.map(q => <li key={q}>{q}</li>)}</ul>
  </div>
}
