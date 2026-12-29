import {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react'
import { useAuth } from '../../context/AuthContext'
import {
  careerEvidence,
  fetchResumeAnalysis,
  fetchUserResumes,
  uploadResume,
} from '../../services/api/resumes'
import { replaceDocument } from '../../services/api/personal'
import ResumeEmptyState from './ResumeEmptyState'
import ResumeSection from './ResumeSection'
import ResumeSummary from './ResumeSummary'
import ResumeUpload from './ResumeUpload'
import SkillGroup from './SkillGroup'

function sortResumesNewestFirst(resumes) {
  return resumes.toSorted((first, second) => {
    const firstTime = new Date(
      first.created_at || 0,
    ).getTime()

    const secondTime = new Date(
      second.created_at || 0,
    ).getTime()

    if (secondTime !== firstTime) {
      return secondTime - firstTime
    }

    return second.id - first.id
  })
}

function groupCategorizedSkills(categorizedSkills) {
  const skills = Array.isArray(
    categorizedSkills?.skills,
  )
    ? categorizedSkills.skills
    : []

  return skills.reduce((groups, skill) => {
    const category = skill.category || 'Other'

    if (!groups[category]) {
      groups[category] = []
    }

    if (
      skill.name &&
      !groups[category].includes(skill.name)
    ) {
      groups[category].push(skill.name)
    }

    return groups
  }, {})
}

function isSupportedResumeFile(file) {
  if (!file) {
    return false
  }

  const filename = file.name.toLowerCase()

  return (
    filename.endsWith('.pdf') ||
    filename.endsWith('.docx')
  )
}

function createLegacySection(
  canonicalType,
  title,
  items,
) {
  if (!Array.isArray(items) || items.length === 0) {
    return null
  }

  return {
    canonical_type: canonicalType,
    title,
    entries: items.map((item) => ({
      title: null,
      content: [item],
      raw_text: item,
    })),
    raw_content: items,
  }
}

function buildSectionViews(structuredResume) {
  if (!structuredResume) {
    return []
  }

  const typedEntries = {
    education:
      structuredResume.education_entries || [],
    experience:
      structuredResume.experience_entries || [],
    projects:
      structuredResume.project_entries || [],
    certifications:
      structuredResume.credential_entries || [],
  }

  const sections = Array.isArray(
    structuredResume.sections,
  )
    ? structuredResume.sections
    : []

  if (sections.length > 0) {
    return sections
      .map((section) => {
        const canonicalType =
          section.canonical_type || 'custom'

        const specializedItems =
          typedEntries[canonicalType]

        if (
          Array.isArray(specializedItems) &&
          specializedItems.length > 0
        ) {
          return {
            section,
            items: specializedItems,
          }
        }

        if (
          Array.isArray(section.entries) &&
          section.entries.length > 0
        ) {
          return {
            section,
            items: section.entries,
          }
        }

        if (
          Array.isArray(section.raw_content) &&
          section.raw_content.length > 0
        ) {
          return {
            section,
            items: section.raw_content,
          }
        }

        return null
      })
      .filter(Boolean)
  }

  const fallbackSections = [
    createLegacySection(
      'summary',
      'Summary',
      structuredResume.summary
        ? [structuredResume.summary]
        : [],
    ),
    createLegacySection(
      'skills',
      'Skills',
      structuredResume.skills,
    ),
    createLegacySection(
      'experience',
      'Experience',
      structuredResume.experience,
    ),
    createLegacySection(
      'education',
      'Education',
      structuredResume.education,
    ),
    createLegacySection(
      'projects',
      'Projects',
      structuredResume.projects,
    ),
    createLegacySection(
      'certifications',
      'Certifications',
      structuredResume.certifications,
    ),
  ]

  return fallbackSections
    .filter(Boolean)
    .map((section) => ({
      section,
      items: section.entries,
    }))
}

function getVisibleSectionViews(sectionViews) {
  return sectionViews.filter(
    ({ section }) =>
      section?.canonical_type !== 'skills',
  )
}

function ResumeWorkspace({ onNavigateToRoles }) {
  const [resumes, setResumes] = useState([])
  const [analysis, setAnalysis] = useState(null)
  const [selectedFile, setSelectedFile] = useState(null)

  const [isLoading, setIsLoading] = useState(true)
  const [isUploading, setIsUploading] = useState(false)

  const [loadError, setLoadError] = useState('')
  const [analysisError, setAnalysisError] = useState('')
  const [uploadError, setUploadError] = useState('')
  const [uploadMessage, setUploadMessage] = useState('')

  const [confirmedSkillSet, setConfirmedSkillSet] = useState({})
  const [profile,setProfile] = useState(null)
  const [notes,setNotes] = useState({})
  const [saving,setSaving] = useState(false)
  const [reviewMessage,setReviewMessage] = useState('')
  const [customSkills, setCustomSkills] = useState([])
  const [newSkillDraft, setNewSkillDraft] = useState('')
  const [newVersion,setNewVersion] = useState(false)
  const [showReplaceUpload, setShowReplaceUpload] = useState(false)

  const currentResume = useMemo(() => {
    return resumes.find(r=>r.id===profile?.resume_id) || resumes[0] || null
  }, [resumes,profile])

  const structuredResume =
    analysis?.structured_resume || null

  const skillGroups = useMemo(() => {
    const categorizedGroups =
      groupCategorizedSkills(
        analysis?.categorized_skills,
      )

    if (
      Object.keys(categorizedGroups).length > 0
    ) {
      return categorizedGroups
    }

    const flatSkills =
      structuredResume?.skills || []

    if (flatSkills.length === 0) {
      return {}
    }

    return {
      'Detected skills': flatSkills,
    }
  }, [analysis, structuredResume])

  const sectionViews = useMemo(() => {
    return buildSectionViews(structuredResume)
  }, [structuredResume])

  const visibleSectionViews = useMemo(() => {
    return getVisibleSectionViews(
      sectionViews,
    )
  }, [sectionViews])

  /*
   * Skills are rendered as their own visual section,
   * while the backend's skills section is excluded from
   * ResumeSection rendering. Count it once here so the
   * summary and detailed profile use the same number.
   */
  const displayedSectionCount = useMemo(() => {
    const contentSectionCount =
      visibleSectionViews.length

    const hasSkills =
      Object.keys(skillGroups).length > 0

    return (
      contentSectionCount +
      (hasSkills ? 1 : 0)
    )
  }, [
    visibleSectionViews,
    skillGroups,
  ])

  const extractedSkillsList = useMemo(
    () => Array.from(new Set([...Object.values(skillGroups).flat(), ...customSkills])),
    [skillGroups, customSkills],
  )

  const evidenceRows = useMemo(() => {
    return visibleSectionViews
      .slice(0, 3)
      .map(({ section, items }) => {
        const firstEntry = items?.[0]
        const rawPassage =
          firstEntry?.raw_text ||
          firstEntry?.content?.join(' ') ||
          section.raw_content?.join(' ') ||
          ''
        return {
          title: section.title || section.canonical_type,
          passage: rawPassage.slice(0, 220),
          factCount: Array.isArray(items) ? items.length : 0,
        }
      })
      .filter((row) => row.passage)
  }, [visibleSectionViews])

  const isExtractionUncertain =
    Boolean(analysisError) ||
    !structuredResume ||
    (extractedSkillsList.length === 0 && visibleSectionViews.length === 0)

  const handleAddCustomSkill = (event) => {
    event.preventDefault()
    const trimmed = newSkillDraft.trim()
    if (!trimmed) return
    if (!extractedSkillsList.some((item) => item.toLowerCase() === trimmed.toLowerCase())) {
      setCustomSkills((prev) => [...prev, trimmed])
      setConfirmedSkillSet((prev) => ({ ...prev, [trimmed]: true }))
    }
    setNewSkillDraft('')
  }

  const toggleConfirmSkill = (skillName) => {
    setConfirmedSkillSet((prev) => ({
      ...prev,
      [skillName]: prev[skillName] === false ? true : !prev[skillName],
    }))
  }

  const { user } = useAuth()
  const activeUserId = user?.id

  const loadResumeWorkspace =
    useCallback(async (chosen) => {
      setIsLoading(true)
      setLoadError('')
      setAnalysisError('')
      setNewVersion(false)
      setProfile(null)
      setCustomSkills([])
      setNotes({})

      try {
        const userResumes =
          await fetchUserResumes(
            activeUserId,
          )

        const orderedResumes =
          sortResumesNewestFirst(
            Array.isArray(userResumes)
              ? userResumes
              : [],
          )

        setResumes(orderedResumes)

        const latestResume = orderedResumes.find(r=>chosen ? r.id===chosen : r.profile) || orderedResumes[0]

        if (!latestResume) {
          setAnalysis(null)
          return
        }

        try {
          let current=latestResume.profile
          if (!current) {
            try {
              current=await careerEvidence({resume_id:latestResume.id})
            } catch (err) {
              if (err.status!==404) throw err
              await fetchResumeAnalysis(latestResume.stored_filename)
              current=await careerEvidence({resume_id:latestResume.id})
            }
          }
          setProfile(current)
          setAnalysis(current.analysis)
          setConfirmedSkillSet(Object.fromEntries(current.skills.map(s=>[s,true])))
          setNotes(current.notes)
          setCustomSkills([])
          setReviewMessage('')
          setNewSkillDraft('')
        } catch (error) {
          setAnalysis(null)
          setResumes([latestResume,...orderedResumes.filter(r=>r.id!==latestResume.id)])
          setAnalysisError(
            error.message ||
              'CareerLens could not load the resume analysis yet.',
          )
          return false
        }
        return true
      } catch (error) {
        setResumes([])
        setAnalysis(null)

        setLoadError(
          error.message ||
            'CareerLens could not reach the resume workspace.',
        )
      } finally {
        setIsLoading(false)
      }
    }, [activeUserId])

  useEffect(() => {
    loadResumeWorkspace()
  }, [loadResumeWorkspace])

  function handleFileChange(file) {
    setUploadError('')
    setUploadMessage('')

    if (!file) {
      setSelectedFile(null)
      return
    }

    if (!isSupportedResumeFile(file)) {
      setSelectedFile(null)
      setUploadError(
        'Please choose a PDF or DOCX resume.',
      )
      return
    }

    setSelectedFile(file)
  }

  async function handleUpload() {
    if (!selectedFile) {
      setUploadError(
        'Choose a resume file before uploading.',
      )
      return
    }

    setIsUploading(true)
    setUploadError('')
    setUploadMessage(
      'Uploading resume for analysis...',
    )

    try {
      const uploaded = currentResume && newVersion ? await replaceDocument(currentResume.id, selectedFile) : await uploadResume(
        selectedFile,
        activeUserId,
      )

      setSelectedFile(null)
      setUploadMessage(
        'Resume uploaded. Refreshing intelligence...',
      )

      if (!await loadResumeWorkspace(uploaded.id)) {
        setUploadMessage('Uploaded. Analysis needs attention.')
        return
      }

      setUploadMessage(
        'Resume intelligence is ready.',
      )
    } catch (error) {
      setUploadError(
        error.message ||
          'The resume could not be uploaded.',
      )
      setUploadMessage('')
    } finally {
      setIsUploading(false)
    }
  }

  if (isLoading) {
    return (
      <section className="rounded-[var(--radius-lg)] border border-[var(--cl-border)] bg-[var(--cl-surface)] p-8 shadow-[var(--shadow-soft)]">
        <div className="flex items-center gap-3">
          <span className="h-2 w-2 animate-pulse rounded-full bg-[var(--cl-accent)]" />

          <p className="text-xs font-semibold uppercase tracking-[0.22em] text-[var(--cl-accent)]">
            Resume Intelligence
          </p>
        </div>

        <h2 className="mt-4 text-3xl font-semibold tracking-tight text-[var(--cl-text)]">
          Reading your resume workspace.
        </h2>

        <p className="mt-3 max-w-2xl text-sm leading-6 text-[var(--cl-muted)]">
          CareerLens is checking your uploaded resume and
          loading its structured analysis.
        </p>

        <div className="mt-8 grid gap-3 md:grid-cols-3">
          {[1, 2, 3].map((item) => (
            <div
              key={item}
              className="h-24 animate-pulse rounded-[var(--radius-md)] border border-[var(--cl-border)] bg-[var(--cl-surface-muted)]"
            />
          ))}
        </div>
      </section>
    )
  }

  if (loadError) {
    return (
      <section className="rounded-[var(--radius-lg)] border border-[var(--cl-border)] bg-[var(--cl-surface)] p-8 shadow-[var(--shadow-soft)]">
        <p className="text-xs font-semibold uppercase tracking-[0.22em] text-[var(--cl-danger)]">
          Resume unavailable
        </p>

        <h2 className="mt-4 text-3xl font-semibold tracking-tight text-[var(--cl-text)]">
          CareerLens could not load your resume workspace.
        </h2>

        <p className="mt-3 max-w-2xl text-sm leading-6 text-[var(--cl-muted)]">
          {loadError}
        </p>

        <button
          type="button"
          onClick={()=>loadResumeWorkspace()}
          className="mt-6 rounded-[var(--radius-md)] border border-[var(--cl-border-strong)] bg-[var(--cl-surface-muted)] px-4 py-2.5 text-sm font-medium text-[var(--cl-text)] transition hover:border-[var(--cl-accent)]"
        >
          Try again
        </button>
      </section>
    )
  }

  if (!currentResume) {
    return (
      <ResumeEmptyState
        selectedFile={selectedFile}
        isUploading={isUploading}
        uploadError={uploadError}
        uploadMessage={uploadMessage}
        onFileChange={handleFileChange}
        onUpload={handleUpload}
      />
    )
  }

  return (
    <div className="space-y-6">
      <section className="account-panel space-y-4">
        <div className="flex flex-wrap justify-between items-center gap-3">
          <h2 className="font-display text-2xl">Career evidence</h2>
          <a href="/account?tab=privacy" className="account-link">Manage documents</a>
        </div>
        <label>Active document<select value={currentResume.id} onChange={e=>loadResumeWorkspace(Number(e.target.value))}>
          {resumes.map(r=><option key={r.id} value={r.id}>{r.original_filename} / v{r.version || 1} / #{r.id}</option>)}
        </select></label>
        {profile && <>
          <div className="grid gap-4 sm:grid-cols-2">
            <div><strong>{profile.title || 'Choose a target in Jobs'}</strong>
              <p>{profile.title && (profile.gaps.length ? 'Required gaps: '+profile.gaps.join(', ') : 'No unmatched requirements recorded.')}</p></div>
            <div><strong>Learning completed</strong><p>{profile.completed.join(', ') || 'No completed activities yet.'}</p></div>
          </div>
          <div className="flex flex-wrap gap-2">{Object.entries(profile.interviews).map(([skill,score])=>
            <span key={skill} className="rounded-xl bg-[var(--cl-accent-soft)] p-2">{skill} / latest answer {score}/100</span>)}
            {profile.assessments.map((a,i)=><span key={i} className="rounded-xl bg-[var(--cl-surface-soft)] p-2">{a.company} practice {a.score}%</span>)}
          </div>
          {profile.recommendations.length>0 && <ul className="list-disc space-y-1 ps-5">{profile.recommendations.map((s,i)=><li key={i}>{s}</li>)}</ul>}
        </>}
      </section>
      {/* Compact active resume summary & primary action */}
      <section className="grid gap-5 xl:grid-cols-[1.2fr_0.8fr]">
        <div className="rounded-[var(--radius-lg)] border border-[var(--cl-border-strong)] bg-[var(--cl-surface)] p-5 shadow-[var(--shadow-soft)] sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-[var(--cl-accent)]">
                Active résumé
              </p>
              <h2 className="mt-1 text-xl font-semibold tracking-tight text-[var(--cl-text)] sm:text-2xl">
                {currentResume.original_filename || `Resume #${currentResume.id}`}
              </h2>
              <p className="mt-1 text-sm text-[var(--cl-muted)]">
                {extractedSkillsList.length} skills · {displayedSectionCount} structured sections extracted
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setShowReplaceUpload((prev) => !prev)}
                className="rounded-[var(--radius-md)] border border-[var(--cl-border-strong)] bg-[var(--cl-surface-soft)] px-3.5 py-2 text-sm font-medium text-[var(--cl-text)] transition hover:border-[var(--cl-accent)]"
              >
                {showReplaceUpload ? 'Hide upload' : 'Upload new file'}
              </button>
              {onNavigateToRoles ? (
                <button
                  type="button"
                  onClick={onNavigateToRoles}
                  className="cv6-btn cv6-btn--dark bg-[var(--cl-accent)] px-4 py-2 text-sm font-semibold text-[var(--cl-accent-contrast)] transition hover:bg-[var(--cl-accent-hover)]"
                >
                  Use this résumé for a role
                </button>
              ) : null}
            </div>
          </div>

          {isExtractionUncertain ? (
            <div
              className="mt-4 rounded-[var(--radius-md)] border border-[var(--cl-warning)]/40 bg-[var(--cl-warning-soft)] p-4 text-sm text-[var(--cl-text)]"
              role="status"
            >
              <p className="font-semibold text-[var(--cl-warning)]">
                Limited or uncertain extraction detected
              </p>
              <p className="mt-1 text-xs text-[var(--cl-text-soft)]">
                {analysisError ||
                  'Some sections could not be parsed cleanly from this PDF/DOCX. Add missing skills and supporting notes below.'}
              </p>
            </div>
          ) : null}
        </div>

        <ResumeSummary
          resume={currentResume}
          hasAnalysis={Boolean(analysis)}
          structuredResume={structuredResume}
        />
      </section>

      {showReplaceUpload ? (
        <div className="space-y-3">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" disabled={isUploading} checked={newVersion} onChange={e=>setNewVersion(e.target.checked)}/>
            Add a version of the active document and keep its history
          </label>
        <ResumeUpload
          inputId="resume-file-replace"
          selectedFile={selectedFile}
          isUploading={isUploading}
          uploadError={uploadError}
          uploadMessage={uploadMessage}
          onFileChange={handleFileChange}
          onUpload={handleUpload}
          title={newVersion?"Upload next version":"Upload separate document"}
          description="Accepted formats: PDF or DOCX · Max size: 10 MB."
        />
        </div>
      ) : null}

      {/* Passage -> Extracted fact -> Confirm or edit */}
      <section className="rounded-[var(--radius-lg)] border border-[var(--cl-border)] bg-[var(--cl-surface)] p-5 shadow-[var(--shadow-soft)] sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--cl-border)] pb-4">
          <div>
            <h2 className="text-lg font-semibold text-[var(--cl-text)]">
              Verify or edit extracted facts
            </h2>
            <p className="mt-0.5 text-sm text-[var(--cl-muted)]">
              Review included skills and save your changes before matching roles.
            </p>
          </div>
          <span className="text-xs font-medium text-[var(--cl-muted)]">
            {extractedSkillsList.length} skills listed
          </span>
        </div>

        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <div className="rounded-[var(--radius-md)] border border-[var(--cl-border)] bg-[var(--cl-surface-soft)] p-4">
            <p className="text-xs font-semibold text-[var(--cl-muted)]">
              Source passages detected
            </p>
            {evidenceRows.length > 0 ? (
              <ul className="mt-3 space-y-2.5">
                {evidenceRows.map((row) => (
                  <li
                    key={row.title}
                    className="rounded-[var(--radius-sm)] border border-[var(--cl-border)] bg-[var(--cl-surface)] p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[var(--cl-accent)]">
                        {row.title}
                      </span>
                      <span className="text-xs text-[var(--cl-muted)]">
                        {row.factCount} {row.factCount === 1 ? 'entry' : 'entries'}
                      </span>
                    </div>
                    <p className="mt-1.5 line-clamp-3 text-xs leading-5 text-[var(--cl-text-soft)]">
                      “{row.passage}”
                    </p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-xs text-[var(--cl-muted)]">
                No text passages detected yet. Use the paste fallback above or upload a selectable PDF/DOCX.
              </p>
            )}
          </div>

          <div className="rounded-[var(--radius-md)] border border-[var(--cl-border)] bg-[var(--cl-surface-soft)] p-4">
            <p className="text-xs font-semibold text-[var(--cl-muted)]">
              Included in matching (click to exclude or restore)
            </p>

            <div className="mt-3 flex flex-wrap gap-2">
              {extractedSkillsList.map((skill) => {
                const isConfirmed = Boolean(confirmedSkillSet[skill])
                return (
                  <button
                    key={skill}
                    type="button"
                    onClick={() => toggleConfirmSkill(skill)}
                    aria-pressed={isConfirmed}
                    className={[
                      'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition',
                      isConfirmed
                        ? 'border-[var(--cl-success)]/40 bg-[var(--cl-success-soft)] text-[var(--cl-success)]'
                        : 'border-[var(--cl-border-strong)] bg-[var(--cl-surface)] text-[var(--cl-text)] hover:border-[var(--cl-accent)]',
                    ].join(' ')}
                  >
                    <span>{isConfirmed ? '✓' : '+'}</span>
                    <span>{skill}</span>
                  </button>
                )
              })}
            </div>

            <form onSubmit={handleAddCustomSkill} className="mt-4 flex gap-2">
              <label htmlFor="add-resume-skill" className="sr-only">
                Add missing skill
              </label>
              <input
                id="add-resume-skill"
                type="text"
                value={newSkillDraft}
                onChange={(event) => setNewSkillDraft(event.target.value)}
                placeholder="Add a missing skill..."
                className="flex-1 rounded-[var(--radius-sm)] border border-[var(--cl-input-border)] bg-[var(--cl-input-bg)] px-3 py-1.5 text-sm text-[var(--cl-text)] placeholder-[var(--cl-faint)]"
              />
              <button
                type="submit"
                className="rounded-[var(--radius-sm)] border border-[var(--cl-border-strong)] bg-[var(--cl-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--cl-text)] transition hover:border-[var(--cl-accent)]"
              >
                Add
              </button>
            </form>
            {profile && <fieldset disabled={saving} className="mt-4 space-y-4">
              <details>
                <summary className="cursor-pointer text-sm font-semibold">Supporting notes and original extraction</summary>
                <p className="my-3 text-sm">Originally detected: {profile.original.join(', ') || 'None'}. Personal notes stay separate from uploaded text.</p>
                {extractedSkillsList.filter(s=>confirmedSkillSet[s]).map(s=><label key={s} className="block text-sm mt-2">{s}{!profile.original.includes(s) && ' (self-reported)'}
                  <input maxLength={500} className="block w-full p-2 rounded-xl border border-[var(--cl-border)] bg-[var(--cl-bg)]" placeholder="Project, responsibility or measurable result" value={notes[s] || ''} onChange={e=>setNotes({...notes,[s]:e.target.value})}/>
                </label>)}
              </details>
              <button className="account-action" onClick={async()=>{
                const skills=extractedSkillsList.filter(s=>confirmedSkillSet[s])
                setSaving(true)
                try {
                  const updated=await careerEvidence({resume_id:currentResume.id,revision:profile.revision,skills,
                    notes:Object.fromEntries(skills.filter(s=>notes[s]?.trim()).map(s=>[s,notes[s].trim()]))})
                  setProfile(updated)
                  setAnalysis(updated.analysis)
                  setCustomSkills([])
                  setReviewMessage('Saved for matching, learning and practice.')
                } catch(err) {setReviewMessage(err.message)}
                finally {setSaving(false)}
              }}>{saving?'Saving...':'Save reviewed skills'}</button>
              <p role="status">{reviewMessage}</p>
            </fieldset>}
          </div>
        </div>
      </section>

      {Object.keys(skillGroups).length > 0 ? (
        <section className="rounded-[var(--radius-lg)] border border-[var(--cl-border)] bg-[var(--cl-surface)] p-5 shadow-[var(--shadow-soft)] sm:p-6">
          <div className="flex items-center justify-between gap-2 border-b border-[var(--cl-border)] pb-4">
            <h2 className="text-lg font-semibold text-[var(--cl-text)]">
              Skills by category
            </h2>
            <span className="text-xs text-[var(--cl-muted)]">
              {Object.values(skillGroups).flat().length} skills
            </span>
          </div>

          <div className="mt-4 grid gap-4 lg:grid-cols-2">
            {Object.entries(skillGroups).map(([category, skills]) => (
              <SkillGroup key={category} category={category} skills={skills} />
            ))}
          </div>
        </section>
      ) : null}

      {structuredResume ? (
        <section className="space-y-4">
          <div className="flex items-center justify-between gap-4">
            <h2 className="text-lg font-semibold text-[var(--cl-text)]">
              Parsed sections
            </h2>
            <span className="text-xs text-[var(--cl-muted)]">
              {displayedSectionCount} {displayedSectionCount === 1 ? 'section' : 'sections'}
            </span>
          </div>

          <div className="space-y-4">
            {visibleSectionViews.map(({ section, items }) => (
              <ResumeSection
                key={`${section.title}-${section.canonical_type}`}
                section={section}
                items={items}
              />
            ))}
          </div>
        </section>
      ) : null}

      {onNavigateToRoles ? (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-[var(--radius-lg)] border border-[var(--cl-border-strong)] bg-[var(--cl-surface-soft)] p-5">
          <div>
            <p className="text-sm font-semibold text-[var(--cl-text)]">
              Ready to match roles?
            </p>
            <p className="text-xs text-[var(--cl-muted)]">
              Compare your verified résumé against active positions and prepare for targeted questions.
            </p>
          </div>
          <button
            type="button"
            onClick={onNavigateToRoles}
            className="cv6-btn cv6-btn--dark bg-[var(--cl-accent)] px-5 py-2.5 text-sm font-semibold text-[var(--cl-accent-contrast)] transition hover:bg-[var(--cl-accent-hover)]"
          >
            Use this résumé for a role
          </button>
        </div>
      ) : null}
    </div>
  )
}

export default ResumeWorkspace