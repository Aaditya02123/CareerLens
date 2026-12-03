function formatFileSize(size) {
  if (!size) {
    return 'Size unavailable'
  }

  if (size < 1024 * 1024) {
    return `${Math.max(1, Math.round(size / 1024))} KB`
  }

  return `${(size / (1024 * 1024)).toFixed(1)} MB`
}

function ResumeUpload({
  selectedFile,
  isUploading,
  uploadError,
  uploadMessage,
  onFileChange,
  onUpload,
  inputId = 'resume-file',
  title = 'Upload your résumé',
  description = 'Accepted formats: PDF or DOCX · Max size: 10 MB.',
}) {
  return (
    <section className="rounded-[var(--radius-lg)] border border-[var(--cl-border-strong)] bg-[var(--cl-surface)] p-5 shadow-[var(--shadow-soft)] sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-[var(--cl-text)]">
            {title}
          </h2>
          <p className="mt-1 text-sm text-[var(--cl-muted)]">
            {description}
          </p>
        </div>
        <span className="rounded-full border border-[var(--cl-border)] bg-[var(--cl-surface-soft)] px-2.5 py-1 text-xs font-medium text-[var(--cl-text-soft)]">
          PDF · DOCX · ≤ 10 MB
        </span>
      </div>

      <div className="mt-4">
        <label
          htmlFor={inputId}
          className="group block cursor-pointer rounded-[var(--radius-md)] border border-dashed border-[var(--cl-input-border)] bg-[var(--cl-surface-muted)] p-4 transition hover:border-[var(--cl-accent)] hover:bg-[var(--cl-surface-soft)]"
        >
          <div className="flex items-center justify-between gap-3">
            <div>
              <span className="block text-sm font-semibold text-[var(--cl-text)]">
                Select résumé file
              </span>
              <span className="mt-0.5 block text-xs text-[var(--cl-muted)]">
                Choose a .pdf or .docx document from your device
              </span>
            </div>

            <span className="rounded-full border border-[var(--cl-border-strong)] bg-[var(--cl-surface)] px-3 py-1 text-xs font-medium text-[var(--cl-accent)]">
              Browse
            </span>
          </div>

          <input
            id={inputId}
            type="file"
            accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            className="mt-3 block w-full cursor-pointer text-xs text-[var(--cl-muted)] file:mr-3 file:rounded-[var(--radius-sm)] file:border-0 file:bg-[var(--cl-accent-soft)] file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-[var(--cl-accent)]"
            onChange={(event) => onFileChange(event.target.files?.[0])}
            disabled={isUploading}
          />
        </label>
      </div>

      {selectedFile ? (
        <div className="mt-3 rounded-[var(--radius-md)] border border-[var(--cl-border)] bg-[var(--cl-surface-muted)] p-3">
          <div className="flex items-center gap-3">
            <div className="grid h-8 w-8 shrink-0 place-items-center rounded-[var(--radius-sm)] border border-[var(--cl-border)] bg-[var(--cl-surface)] text-xs font-semibold text-[var(--cl-accent)]">
              CV
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-[var(--cl-text)]">
                {selectedFile.name}
              </p>
              <p className="text-xs text-[var(--cl-muted)]">
                {selectedFile.type || 'Document'} · {formatFileSize(selectedFile.size)}
              </p>
            </div>
          </div>
        </div>
      ) : null}

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={onUpload}
          disabled={!selectedFile || isUploading}
          className="rounded-[var(--radius-md)] bg-[var(--cl-accent)] px-4 py-2 text-sm font-semibold text-[var(--cl-accent-contrast)] transition hover:bg-[var(--cl-accent-hover)] disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isUploading ? 'Extracting...' : 'Upload résumé'}
        </button>

        <span className="text-xs text-[var(--cl-muted)]">
          Verified locally before role matching
        </span>
      </div>

      <div aria-live="polite" className="mt-3">
        {uploadError ? (
          <p className="rounded-[var(--radius-md)] border border-[var(--cl-danger)]/35 bg-[var(--cl-danger-soft)] px-3.5 py-2.5 text-sm text-[var(--cl-danger)]">
            {uploadError}
          </p>
        ) : null}

        {uploadMessage ? (
          <p className="rounded-[var(--radius-md)] border border-[var(--cl-success)]/35 bg-[var(--cl-success-soft)] px-3.5 py-2.5 text-sm text-[var(--cl-success)]">
            {uploadMessage}
          </p>
        ) : null}
      </div>
    </section>
  )
}

export default ResumeUpload
