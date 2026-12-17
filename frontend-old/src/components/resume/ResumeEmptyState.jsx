import ResumeUpload from './ResumeUpload'

function ResumeEmptyState({
  selectedFile,
  isUploading,
  uploadError,
  uploadMessage,
  onFileChange,
  onUpload,
}) {
  const checkedItems = [
    { label: '01', title: 'Profile & contact details' },
    { label: '02', title: 'Technical skills & tools' },
    { label: '03', title: 'Experience & project bullets' },
    { label: '04', title: 'Education & credentials' },
  ]

  return (
    <section className="grid gap-6 xl:grid-cols-[1.1fr_0.9fr]">
      {/* File picker comes first on all screen sizes */}
      <ResumeUpload
        inputId="resume-file-empty"
        selectedFile={selectedFile}
        isUploading={isUploading}
        uploadError={uploadError}
        uploadMessage={uploadMessage}
        onFileChange={onFileChange}
        onUpload={onUpload}
      />

      <div className="rounded-[var(--radius-lg)] border border-[var(--cl-border)] bg-[var(--cl-surface)] p-5 shadow-[var(--shadow-soft)] sm:p-6">
        <h2 className="text-base font-semibold text-[var(--cl-text)]">
          What gets extracted for verification
        </h2>
        <p className="mt-1 text-sm text-[var(--cl-muted)]">
          After upload, inspect each extracted passage, confirm or edit skills, and apply
          your résumé directly to a role.
        </p>

        <ul className="mt-4 divide-y divide-[var(--cl-border)] rounded-[var(--radius-md)] border border-[var(--cl-border)] bg-[var(--cl-surface-soft)]">
          {checkedItems.map((item) => (
            <li key={item.label} className="flex items-center gap-3 px-4 py-2.5">
              <span className="font-mono text-xs font-semibold text-[var(--cl-accent)]">
                {item.label}
              </span>
              <span className="text-sm text-[var(--cl-text)]">{item.title}</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}

export default ResumeEmptyState
