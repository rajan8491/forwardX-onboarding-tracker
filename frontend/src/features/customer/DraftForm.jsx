import { useState } from 'react'
import { FIELD_LABELS } from '../../shared/workflow'

export default function DraftForm({ initial, disabled, onSave, onAnalyze, hasDocument, editing = false }) {
  const [fields, setFields] = useState(initial)
  const clean = Object.fromEntries(Object.entries(fields).map(([field, value]) => [field, value.trim()]))
  const changes = Object.entries(clean).filter(([field, value]) => initial[field] !== value)
  const ready = Object.values(clean).every(Boolean) && hasDocument && changes.length === 0

  function submit(event) {
    event.preventDefault()
    const draft = editing
      ? Object.fromEntries(changes)
      : Object.fromEntries(Object.entries(clean).filter(([, value]) => value))
    void onSave(draft)
  }

  return (
    <form className="stack" onSubmit={submit} aria-label="Application details">
      <fieldset className="stack form-fields" disabled={disabled}>
        {Object.entries(FIELD_LABELS).map(([field, label]) => {
          const props = {
            id: 'draft-' + field,
            name: field,
            value: fields[field],
            onChange: (event) => setFields({ ...fields, [field]: event.target.value }),
          }

          return (
            <div className="field" key={field}>
              <label htmlFor={props.id}>{label}</label>
              {field === 'address'
                ? <textarea {...props} rows={3} />
                : <input {...props} type={field === 'dateOfBirth' ? 'date' : 'text'}
                  required={field === 'dateOfBirth' && editing && Boolean(initial.dateOfBirth)} />}
            </div>
          )
        })}
        <div className="button-row">
          <button className="button button-primary" type="submit" disabled={editing && changes.length === 0}>Save draft</button>
          {onAnalyze && <button className="button button-secondary" type="button" disabled={!ready} onClick={() => void onAnalyze()}>Run analysis</button>}
        </div>
      </fieldset>
      {onAnalyze && !ready && <p className="muted">Save all three details and attach a TXT document to run analysis.</p>}
    </form>
  )
}
