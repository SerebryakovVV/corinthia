import { useId } from "react";
import { dateInputValue, weekdays } from "./repeatingTaskDates";

export type RepeatingTaskDraft = { name: string, startDate: string, days: number[] }

export function newRepeatingTaskDraft(name = ""): RepeatingTaskDraft {
  return { name, startDate: dateInputValue(Date.now() / 1000), days: [] }
}

export function repeatingTaskPayload(draft: RepeatingTaskDraft) {
  const startDate = new Date(`${draft.startDate}T00:00:00`).getTime() / 1000
  if (!draft.name.trim()) throw new Error("Enter a repeating task name.")
  if (!Number.isFinite(startDate)) throw new Error("Choose a start date.")
  if (draft.days.length === 0) throw new Error("Choose at least one weekday.")
  return {
    name: draft.name.trim(),
    startDate: Math.floor(startDate),
    days: Number([...draft.days].sort((a, b) => a - b).join(""))
  }
}

export default function RepeatingTaskFields({ draft, onChange, disabled = false }: {
  draft: RepeatingTaskDraft,
  onChange: (draft: RepeatingTaskDraft) => void,
  disabled?: boolean
}) {
  const id = useId()
  return (
    <fieldset className="repeatingFields" disabled={disabled}>
      <legend>Repeating schedule</legend>
      <label htmlFor={`${id}-name`}>Schedule name</label>
      <input id={`${id}-name`} type="text" required value={draft.name}
        onChange={e => onChange({ ...draft, name: e.target.value })} />
      <label htmlFor={`${id}-start`}>Start date</label>
      <input id={`${id}-start`} type="date" required value={draft.startDate}
        onChange={e => onChange({ ...draft, startDate: e.target.value })} />
      <span id={`${id}-days`}>Repeat on</span>
      <div className="repeatingWeekdayPicker" role="group" aria-labelledby={`${id}-days`}>
        {weekdays.map((day, index) => {
          const number = index + 1
          const selected = draft.days.includes(number)
          return (
            <button key={number} type="button" aria-label={day.name} title={day.name}
              aria-pressed={selected} onClick={() => onChange({ ...draft, days: selected
                ? draft.days.filter(value => value !== number)
                : [...draft.days, number] })}>
              {day.short}
            </button>
          )
        })}
      </div>
    </fieldset>
  )
}
