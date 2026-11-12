import { useId, useState } from "react";
import { formatMinutes, RepeatingTask, scheduleForDate, timeMinutes, timeProgress } from "./repeatingTaskDates";

export function RepeatingTimeProgress({ task, date }: { task: RepeatingTask, date: number }) {
  const progress = timeProgress(task, date)
  if (!progress) return null
  const frequency = scheduleForDate(task, date)?.frequency
  const period = frequency === "weekly" ? "week" : frequency === "monthly" ? "month" : "day"
  return <div className={`repeatTimeProgress${progress.complete ? " isComplete" : ""}`}>
    <div className="repeatTimeProgressLabel">
      <span>{progress.complete ? "Goal reached" : period === "day"
        ? new Date(date * 1000).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })
        : period === "week" ? "Weekly goal" : "Monthly goal"}</span>
      <span aria-live="polite">{formatMinutes(progress.done)} <span className="repeatTimeTarget">/ {formatMinutes(progress.target)}</span></span>
    </div>
    <progress aria-label={`${task.name}: time this ${period}`} aria-valuetext={`${formatMinutes(progress.done)} of ${formatMinutes(progress.target)}`}
      value={Math.min(progress.done, progress.target)} max={progress.target} />
  </div>
}

export function RepeatingTimeEditor({ task, date, disabled, onSave }: {
  task: RepeatingTask, date: number, disabled: boolean, onSave: (date: number, minutes: number) => Promise<void>
}) {
  const id = useId()
  const logged = timeMinutes(task, date)
  const [hours, setHours] = useState(String(Math.floor(logged / 60)))
  const [minutes, setMinutes] = useState(String(logged % 60))
  const [error, setError] = useState<string | null>(null)
  const total = Number(hours) * 60 + Number(minutes)
  const scheduled = scheduleForDate(task, date)?.durationMinutes && timeProgress(task, date) !== null
  return <form className="repeatTimeEditor" onSubmit={event => {
    event.preventDefault()
    if (!Number.isInteger(total) || total < 0 || total > 1440) {
      setError("Enter a total between 0 and 24 hours.")
      return
    }
    setError(null)
    void onSave(date, total)
  }}>
    <p className="repeatTimeEditorHeading">Time logged · {new Date(date * 1000).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })}</p>
    <div className="repeatTimeInputs">
      <label htmlFor={`${id}-hours`}><span>Hours</span>
        <input id={`${id}-hours`} type="number" min={0} max={24} step={1} required value={hours} disabled={disabled}
          onChange={event => { setHours(event.target.value); setError(null) }} />
      </label>
      <label htmlFor={`${id}-minutes`}><span>Minutes</span>
        <input id={`${id}-minutes`} type="number" min={0} max={59} step={1} required value={minutes} disabled={disabled}
          onChange={event => { setMinutes(event.target.value); setError(null) }} />
      </label>
      <button className="taskButton" type="submit" disabled={disabled || total === logged || (!scheduled && total > logged)}>Save</button>
    </div>
    <p className="repeatTimeHint">Total for this day. Save 0 to clear.</p>
    {error && <div className="sidebarMessage isError" role="alert">{error}</div>}
  </form>
}
