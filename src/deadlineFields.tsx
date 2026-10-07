import { useId } from "react";

export function deadlinePayload(value: string): number {
  const timestamp = Math.floor(new Date(value).getTime() / 1000)
  if (!Number.isFinite(timestamp)) throw new Error("Choose a deadline date and time.")
  return timestamp
}

export function deadlineInputValue(timestamp: number): string {
  const date = new Date(timestamp * 1000)
  const pad = (value: number) => String(value).padStart(2, "0")
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export default function DeadlineFields({ value, onChange, disabled = false, optional = false }: {
  value: string, onChange: (value: string) => void, disabled?: boolean, optional?: boolean
}) {
  const id = useId()
  return (
    <fieldset className="taskFields deadlineFields" disabled={disabled}>
      <legend>Deadline{optional && <span className="optionalField"> · optional</span>}</legend>
      <label htmlFor={id}>Date and time</label>
      <input id={id} type="datetime-local" required={!optional} value={value}
        onChange={e => onChange(e.target.value)} />
    </fieldset>
  )
}
