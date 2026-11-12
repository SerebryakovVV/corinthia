import { useId } from "react";
import { dateInputValue, RepeatingTaskDraft, weekdays } from "./repeatingTaskDates";
import "./repeatingTaskFields.css";
export { newRepeatingTaskDraft, repeatingTaskPayload } from "./repeatingTaskDates";

export default function RepeatingTaskFields({ draft, onChange, disabled = false, hideName = false, hideStartDate = false }: {
  draft: RepeatingTaskDraft,
  onChange: (draft: RepeatingTaskDraft) => void,
  disabled?: boolean,
  hideName?: boolean,
  hideStartDate?: boolean
}) {
  const id = useId()
  const weekly = draft.frequency === "weekdays" || draft.frequency === "weekly"
  const monthly = draft.frequency === "month_dates" || draft.frequency === "monthly"
  const quota = draft.frequency === "weekly" || draft.frequency === "monthly"
  const timeGoal = draft.goalType === "time"
  const period = draft.frequency === "weekly" ? "week" : draft.frequency === "monthly" ? "month" : "day"
  const maximumMinutes = period === "week" ? 10080 : period === "month" ? 44640 : 1440
  return (
    <fieldset className={`taskFields repeatingFields${hideName && hideStartDate ? " isInline" : ""}`} disabled={disabled}>
      <legend className={hideName && hideStartDate ? "visuallyHidden" : undefined}>Repeating schedule</legend>
      {!hideName && <>
        <label htmlFor={`${id}-name`}>Schedule name</label>
        <input id={`${id}-name`} type="text" required value={draft.name}
          onChange={e => onChange({ ...draft, name: e.target.value })} />
      </>}
      <span id={`${id}-goal-type`}>Measure progress</span>
      <div className="repeatingGoalType" role="group" aria-labelledby={`${id}-goal-type`}>
        <button type="button" aria-pressed={!timeGoal}
          onClick={() => onChange({ ...draft, goalType: "check_ins" })}>Check-ins</button>
        <button type="button" aria-pressed={timeGoal}
          onClick={() => onChange({ ...draft, goalType: "time" })}>Time spent</button>
      </div>
      <label htmlFor={`${id}-frequency`}>Repeat</label>
      <select id={`${id}-frequency`} value={draft.frequency} onChange={e => onChange({
        ...draft,
        frequency: e.target.value as RepeatingTaskDraft["frequency"],
        interval: 1,
        target: e.target.value === "monthly" ? 10 : 3
      })}>
        <option value="daily">Every day</option>
        <option value="weekdays">Selected weekdays</option>
        <option value="weekly">{timeGoal ? "Per week" : "Number of days a week"}</option>
        <option value="month_dates">Selected dates each month</option>
        <option value="monthly">{timeGoal ? "Per month" : "Number of days a month"}</option>
        <option value="interval">Every X days</option>
      </select>
      {draft.frequency === "weekdays" && <>
        <span id={`${id}-days`}>On these days</span>
        <WeekdayPicker days={draft.days} onChange={days => onChange({ ...draft, days })}
          labelledBy={`${id}-days`} disabled={disabled} />
      </>}
      {draft.frequency === "month_dates" && <>
        <span id={`${id}-dates`}>On these dates</span>
        <div className="repeatingMonthPicker" role="group" aria-labelledby={`${id}-dates`}>
          {Array.from({ length: 32 }, (_, index) => index + 1).map(day => {
            const selected = draft.monthDays.includes(day)
            return <button key={day} type="button" aria-pressed={selected}
              aria-label={day === 32 ? "Last day of the month" : `Day ${day}`} onClick={() => onChange({
                ...draft,
                monthDays: selected ? draft.monthDays.filter(value => value !== day) : [...draft.monthDays, day]
              })}>{day === 32 ? "Last" : day}</button>
          })}
        </div>
        <p className="repeatingEditNote">Dates missing from a month are skipped. Last follows the end of each month.</p>
      </>}
      {quota && !timeGoal && <div className="repeatingNumberRow">
        <label htmlFor={`${id}-target`}>Days per {weekly ? "week" : "month"}</label>
        <input id={`${id}-target`} type="number" min={1} max={weekly ? 7 : 31} required
          value={draft.target || ""} onChange={e => onChange({ ...draft, target: Number(e.target.value) })} />
      </div>}
      {quota && !timeGoal && <p className="repeatingEditNote">Choose any days. A day counts after all its check-ins.</p>}
      {(weekly || monthly || draft.frequency === "interval") && <div className="repeatingNumberRow">
        <label htmlFor={`${id}-interval`}>Every</label>
        <input id={`${id}-interval`} type="number" min={1} max={365} required
          value={draft.interval || ""} onChange={e => onChange({ ...draft, interval: Number(e.target.value) })} />
        <span>{weekly ? (draft.interval === 1 ? "week" : "weeks") : monthly ? (draft.interval === 1 ? "month" : "months") : (draft.interval === 1 ? "day" : "days")}</span>
      </div>}
      {timeGoal ? <>
        <div className="repeatingNumberRow repeatingDurationRow">
          <label htmlFor={`${id}-duration`}>Time per {period}</label>
          <input id={`${id}-duration`} type="number" required
            min={draft.durationUnit === "hours" ? 1 / 60 : 1}
            max={maximumMinutes / (draft.durationUnit === "hours" ? 60 : 1)}
            step={draft.durationUnit === "hours" ? "any" : 1}
            value={draft.durationAmount || ""}
            onChange={e => onChange({ ...draft, durationAmount: Number(e.target.value) })} />
          <select aria-label="Time unit" value={draft.durationUnit}
            onChange={e => onChange({ ...draft, durationUnit: e.target.value as RepeatingTaskDraft["durationUnit"] })}>
            <option value="minutes">minutes</option>
            <option value="hours">hours</option>
          </select>
        </div>
        <p className="repeatingEditNote">{quota
          ? `Run the timer on any day of the ${period}. Time adds up toward one ${period === "week" ? "weekly" : "monthly"} goal.`
          : "The timer counts toward a separate goal on each scheduled day."}</p>
      </> : <div className="repeatingNumberRow">
        <label htmlFor={`${id}-times`}>Times per day</label>
        <input id={`${id}-times`} type="number" min={1} max={100} required
          value={draft.timesPerDay || ""} onChange={e => onChange({ ...draft, timesPerDay: Number(e.target.value) })} />
      </div>}
      {!hideStartDate && <>
        <label htmlFor={`${id}-start`}>Starts on</label>
        <input id={`${id}-start`} type="date" required value={draft.startDate || dateInputValue(Date.now() / 1000)}
          onInput={e => onChange({ ...draft, startDate: e.currentTarget.value })}
          onChange={e => onChange({ ...draft, startDate: e.target.value })} />
      </>}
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
