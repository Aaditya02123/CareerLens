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
    <section className="rounded-2xl border border-[var(--cl-border)] bg-[var(--cl-surface)] p-5 shadow-[var(--shadow-soft)] sm:p-7">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl leading-tight text-[var(--cl-text)]">
            {title}
          </h2>
          <p className="mt-1 text-sm text-[var(--cl-muted)]">
            {description}
          </p>
        </div>
        <span className="rounded-full border border-[var(--cl-border)] bg-[var(--cl-surface-soft)] px-3 py-1 text-xs font-medium text-[var(--cl-text-soft)]">
          PDF · DOCX · ≤ 10 MB
        </span>
      </div>

      <div className="mt-5">
        <label
          htmlFor={inputId}
          className="cv6-cyan-field group block cursor-pointer rounded-2xl border border-dashed border-[var(--cl-border-strong)] p-5 transition hover:border-[var(--cl-accent)]"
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

            <span className="cv6-btn cv6-btn--light px-3.5 py-1.5 text-xs">
              Browse
            </span>
          </div>

          <input
            id={inputId}
            type="file"
            accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            className="mt-4 block w-full cursor-pointer text-xs text-[var(--cl-muted)] file:mr-3 file:rounded-full file:border-0 file:bg-[#0B0B0B] file:px-3.5 file:py-1.5 file:text-xs file:font-medium file:text-white"
            onChange={(event) => onFileChange(event.target.files?.[0])}
            disabled={isUploading}
          />
        </label>
      </div>

      {selectedFile ? (
        <div className="mt-4 rounded-xl border border-[var(--cl-border)] bg-[var(--cl-surface-soft)] p-3.5">
          <div className="flex items-center gap-3">
            <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#0B0B0B] text-xs font-semibold text-[#8AE9FF]">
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

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={onUpload}
          disabled={!selectedFile || isUploading}
          className="cv6-btn cv6-btn--dark px-5 py-2.5 text-sm"
        >
          {isUploading ? 'Extracting...' : 'Upload résumé'}
        </button>

        <span className="text-xs text-[var(--cl-muted)]">
          Verified locally before role matching
        </span>
      </div>

      <div aria-live="polite" className="mt-3">
        {uploadError ? (
          <p className="rounded-xl border border-[var(--cl-danger)]/35 bg-[var(--cl-danger-soft)] px-4 py-2.5 text-sm text-[var(--cl-danger)]">
            {uploadError}
          </p>
        ) : null}

        {uploadMessage ? (
          <p className="rounded-xl border border-[var(--cl-success)]/35 bg-[var(--cl-success-soft)] px-4 py-2.5 text-sm text-[var(--cl-success)]">
            {uploadMessage}
          </p>
        ) : null}
      </div>
    </section>
  )
}

export default ResumeUpload
