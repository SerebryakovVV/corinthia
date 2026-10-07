import { useId } from "react";
import { RepeatingTaskDraft, weekdays } from "./repeatingTaskDates";
export { newRepeatingTaskDraft, repeatingTaskPayload } from "./repeatingTaskDates";

export default function RepeatingTaskFields({ draft, onChange, disabled = false }: {
  draft: RepeatingTaskDraft,
  onChange: (draft: RepeatingTaskDraft) => void,
  disabled?: boolean
}) {
  const id = useId()
  return (
    <fieldset className="taskFields repeatingFields" disabled={disabled}>
      <legend>Repeating schedule</legend>
      <label htmlFor={`${id}-name`}>Schedule name</label>
      <input id={`${id}-name`} type="text" required value={draft.name}
        onChange={e => onChange({ ...draft, name: e.target.value })} />
      <span id={`${id}-days`}>Repeat on</span>
      <WeekdayPicker days={draft.days} onChange={days => onChange({ ...draft, days })}
        labelledBy={`${id}-days`} disabled={disabled} />
    </fieldset>
  )
}

export function WeekdayPicker({ days, onChange, labelledBy, disabled = false }: {
  days: number[], onChange: (days: number[]) => void, labelledBy: string, disabled?: boolean
}) {
  return (
      <div className="repeatingWeekdayPicker" role="group" aria-labelledby={labelledBy}>
        {weekdays.map((day, index) => {
          const number = index + 1
          const selected = days.includes(number)
          return (
            <button key={number} type="button" aria-label={day.name} title={day.name}
              disabled={disabled} aria-pressed={selected} onClick={() => onChange(selected
                ? days.filter(value => value !== number)
                : [...days, number])}>
              {day.short}
            </button>
          )
        })}
      </div>
  )
}
