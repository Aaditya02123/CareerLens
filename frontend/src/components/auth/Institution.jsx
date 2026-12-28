import { useState } from 'react'
import { organizationRequest } from '../../services/api/organizations'

import { roles } from './organizationRoles'

function Panel({ title, children, open }) {
  return <details className="account-panel min-w-0" open={open}>
    <summary className="cursor-pointer text-lg font-medium">{title}</summary>
    <div className="mt-4 space-y-4">{children}</div>
  </details>
}

function Form({ label, children, submit }) {
  return <form className="grid gap-3 items-end sm:grid-cols-2" onSubmit={e => {
    e.preventDefault()
    const data = Object.fromEntries(new FormData(e.currentTarget))
    for (const key of Object.keys(data)) if (key.endsWith('_id')) data[key] = Number(data[key]) || null
    submit(data)
  }}>
    {children}
    <button className="account-action">{label}</button>
  </form>
}

function Pick({ name, label, items, optional, value }) {
  return <label>{label}<select name={name} required={!optional} defaultValue={value || ''}>
    <option value="">{optional ? 'Unassigned' : 'Select…'}</option>
    {items.map(i => <option key={i.id} value={i.id}>{i.name} · #{i.id}</option>)}
  </select></label>
}

function Enrollment({ admin, cohorts, member }) {
  const [role, setRole] = useState(member?.role || 'candidate')
  return <>
    <label>Role<select name="role" value={role} onChange={e => setRole(e.target.value)}>
      {Object.entries(roles).filter(([r]) => admin || r === 'candidate').map(([r, label]) =>
        <option key={r} value={r}>{label}</option>)}
    </select></label>
    {role === 'candidate' && <Pick label="Cohort" name="cohort_id" items={cohorts} optional value={member?.cohort_id}/>}
  </>
}

function History({ base }) {
  const [events, setEvents] = useState([])
  const [error, setError] = useState('')
  const [more, setMore] = useState(true)
  async function load() {
    setError('')
    try {
      const rows = await organizationRequest(base+'/audit'+(events.length ? '?before='+events.at(-1).id : ''))
      setEvents([...events, ...rows])
      setMore(rows.length === 100)
    } catch (err) { setError(err.message) }
  }
  return <Panel title="Administrative history" open>
    {events.map(item => <p key={item.id} className="border-b border-[var(--cl-border)] pb-2">
      <strong>{item.event.replaceAll(/[._]/g, ' ')}</strong> · #{item.target}
      <span className="block text-[var(--cl-muted)]">{new Date(item.at*1000).toLocaleString()} · {item.actor ? 'Account #'+item.actor : 'Deleted account'}</span>
    </p>)}
    {error && <p role="alert">{error}</p>}
    {more && <button className="account-link" onClick={load}>{events.length ? 'Earlier events' : 'View history'}</button>}
  </Panel>
}

export default function Institution({ space, run, view }) {
  const { organization, role, membership_id, departments, members = [], assignments = [], reviews = [] } = space
  const show = key => !view || key === view
  const admin = role === 'organization_admin'
  const staff = admin || role === 'placement_officer'
  const cohorts = space.cohorts.map(c => ({ ...c, name: departments.find(d => d.id === c.department_id)?.name+' / '+c.name }))
  const cohort = id => cohorts.find(c => c.id === id)?.name || 'Unassigned'
  const person = id => members.find(m => m.id === id)?.name
  const base = '/'+organization.id
  const save = (path, data, message = 'Changes saved.', method = 'POST') =>
    run(organization.id, base+path, method, data, message)
  function remove(path, warning) {
    if (window.confirm(warning)) save(path, undefined, 'Removed.', 'DELETE')
  }
  const leave = id => remove('/members/'+id, 'End this membership and delete its assigned work and pending invitations? Personal files stay private.')
  const field = (label, name = 'name') => <label>{label}<input name={name} maxLength={120} required/></label>
  return <div className="space-y-4 break-words">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h3 className="font-display text-2xl">{organization.name}</h3>
        <p className="text-sm text-[var(--cl-muted)]">{roles[role]} · Member #{membership_id}
          {role === 'candidate' && ' · '+cohort(space.cohort_id)}</p></div>
      <button className="account-link text-sm" onClick={() => leave(membership_id)}>Leave organization</button>
    </div>
    {admin && show('structure') && <Panel title="Departments and cohorts" open={!!view}>
      <Form label="Add department" submit={data => save('/departments', data)}>{field('Department name')}</Form>
      {departments.length > 0 && <Form label="Add cohort" submit={data => save('/cohorts', data)}>
        <Pick label="Department" name="department_id" items={departments}/>{field('Cohort name')}
        {['batch','branch','semester'].map(key => <label key={key} className="capitalize">{key}
          <input name={key} maxLength={80} list={'academic-'+key}/>
          <datalist id={'academic-'+key}>{[...new Set(cohorts.map(c => c[key]).filter(Boolean))].map(v => <option key={v} value={v}/>)}</datalist>
        </label>)}
      </Form>}
      {cohorts.map(c => <p key={c.id}>{[c.name,c.batch,c.branch,c.semester && 'Semester '+c.semester].filter(Boolean).join(' · ')} · #{c.id}</p>)}
    </Panel>}
    {staff && <>
      {show('invite') && <Panel title="Invitations" open>
        <Form label="Send invitation" submit={data => save('/invitations', data, 'Invitation created.')}>
          <label>Email address<input required type="email" name="email"/></label>
          <Enrollment admin={admin} cohorts={cohorts}/>
        </Form>
        {space.invitations.map(i => <p key={i.id}>{i.email} · {roles[i.role]} · <button className="account-link"
          onClick={() => remove('/invitations/'+i.id, 'Revoke this invitation?')}>Revoke</button></p>)}
      </Panel>}
      {show('members') && <Panel open={!!view} title={'Members · '+members.length}>
        {members.map(m => <details key={m.id} className="rounded-2xl bg-[var(--cl-surface-soft)] p-4">
          <summary className="cursor-pointer">{m.name} · #{m.id} · {roles[m.role]} {m.role === 'candidate' && ' · '+cohort(m.cohort_id)}</summary>
          {(admin || m.role === 'candidate') && <Form label="Update membership" submit={data => {
            if (data.role === m.role || window.confirm('Change role and revoke invitations sent by this member?'))
              save('/members/'+m.id, data, 'Membership updated.', 'PATCH')
          }}><Enrollment admin={admin} cohorts={cohorts} member={m}/></Form>}
          {admin && <button className="account-link mt-3" onClick={() => leave(m.id)}>Remove member</button>}
        </details>)}
      </Panel>}
      {show('reviews') && <Panel open={!!view} title="Assign a review">
        <Form label="Assign" submit={data => save('/reviews', data)}>
          <Pick label="Candidate" name="candidate_id" items={members.filter(m => m.role === 'candidate')}/>
          <Pick label="Mentor" name="mentor_id" items={members.filter(m => m.role === 'mentor')}/>
          <label className="sm:col-span-2">Assessment prompt<textarea name="prompt" required maxLength={4000}/></label>
        </Form>
        {assignments.map(r => <article key={r.id}>
          <strong>{person(r.candidate_id)} · {person(r.mentor_id)}</strong> · {r.reviewed ? 'Reviewed' : r.submitted ? 'Submitted' : 'Assigned'}
          <p>{r.prompt}</p><button className="account-link" onClick={() => remove('/reviews/'+r.id, 'Delete this assignment, response and feedback?')}>Delete assignment</button>
        </article>)}
      </Panel>}
    </>}
    {show('drives') && role !== 'mentor' && <Panel title="Placement drives" open={!!view || !staff}>
      {staff && <Form label="Publish drive" submit={data => save('/drives', data)}>
        {field('Drive name')}<Pick label="Cohort" name="cohort_id" items={cohorts}/>
        <label className="sm:col-span-2">Schedule and instructions<textarea required maxLength={4000} name="details"/></label>
      </Form>}
      {!space.drives.length && <p>No drives scheduled.</p>}
      {space.drives.map(d => <article key={d.id}><strong>{d.name}</strong> · {cohort(d.cohort_id)}
        <p className="whitespace-pre-wrap">{d.details}</p>
        {staff && <button className="account-link" onClick={() => remove('/drives/'+d.id, 'Remove this drive?')}>Remove drive</button>}
      </article>)}
    </Panel>}
    {show('reviews') && !staff && <Panel title="Assigned reviews" open>
      {!reviews.length && <p>No assigned reviews.</p>}
      {reviews.map(r => <article key={r.id} className="space-y-3 border-t border-[var(--cl-border)] pt-4 whitespace-pre-wrap">
        {role === 'mentor' && <strong>{person(r.candidate_id)}</strong>}
        <h4 className="text-lg font-medium">{r.prompt}</h4>
        {r.submission && <p><strong>Submission</strong><br/>{r.submission}</p>}
        {r.feedback && <p><strong>Mentor feedback</strong><br/>{r.feedback}</p>}
        {!r.submission && role === 'candidate' && <Form label="Submit to mentor" submit={data => save('/reviews/'+r.id+'/submit', data)}>
          <label className="sm:col-span-2">Answer shared with your assigned mentor only. Final once submitted.<textarea name="text" required maxLength={12000}/></label>
        </Form>}
        {r.submission && !r.feedback && role === 'mentor' && <Form label="Send feedback" submit={data => save('/reviews/'+r.id+'/feedback', data)}>
          <label className="sm:col-span-2">Feedback for this candidate<textarea name="text" required maxLength={12000}/></label>
        </Form>}
      </article>)}
    </Panel>}
    {admin && show('history') && <History base={base}/>}
  </div>
}
