import { Pause, Play, Timer } from "lucide-react";
import { formatElapsed, formatMinutes, isScheduled, localDay, RepeatingTask, timerProgress } from "./repeatingTaskDates";
import { taskWithTimerTime, useRepeatingTimerStore } from "./repeatingTimerStore";
import { useMainStore } from "./store";
import "./repeatingTimer.css";

export function RepeatingTimerControl({ task, disabled, hideReadout = false }: { task: RepeatingTask, disabled: boolean, hideReadout?: boolean }) {
  const timer = useRepeatingTimerStore(state => state.timer)
  const now = useRepeatingTimerStore(state => state.now)
  const busy = useRepeatingTimerStore(state => state.busy)
  const ready = useRepeatingTimerStore(state => state.ready)
  const error = useRepeatingTimerStore(state => state.error)
  const start = useRepeatingTimerStore(state => state.start)
  const pause = useRepeatingTimerStore(state => state.pause)
  const refresh = useRepeatingTimerStore(state => state.refresh)
  const running = timer?.repeatingTaskId === task.id
  const today = localDay(now)
  const progress = timerProgress(task, today)
  const periodLabel = progress.period === "week" ? "this week" : progress.period === "month" ? "this month" : "today"
  return <div className={`repeatTimerControl${running ? " isRunning" : ""}`} aria-label={`Timer for ${task.name}`}>
    {!hideReadout && <div className="repeatTimerReadout">
      <span className="repeatTimerCaption"><Timer size={13} aria-hidden="true" />Time {periodLabel}</span>
      <span className="repeatTimerReadoutTotal"><span className="repeatTimerClock" role="timer" aria-label={`Time logged ${periodLabel}`}>{formatElapsed(progress.seconds)}</span>
        {progress.targetSeconds !== null && <span className="repeatTimerGoal"> / {formatMinutes(progress.targetSeconds / 60)}</span>}</span>
    </div>}
    <button className={`taskButton${running ? "" : " isPrimary"}`} type="button"
      disabled={disabled || busy || !ready || (!running && !isScheduled(task, today))}
      onClick={() => { void (running ? pause(task.id) : start(task.id)) }}>
      {running ? <Pause size={13} aria-hidden="true" /> : <Play size={13} aria-hidden="true" />}
      {busy ? "Saving…" : running ? "Pause" : timer ? "Switch timer" : "Start timer"}
    </button>
    {error && <div className="sidebarMessage isError" role="alert">{error} <button type="button" disabled={busy} onClick={() => { void refresh() }}>Refresh</button></div>}
  </div>
}

export default function RepeatingTimerDock() {
  const timer = useRepeatingTimerStore(state => state.timer)
  const now = useRepeatingTimerStore(state => state.now)
  const task = useRepeatingTimerStore(state => state.timer ? state.tasks[state.timer.repeatingTaskId] : undefined)
  const entries = useRepeatingTimerStore(state => state.timer ? state.entries[state.timer.repeatingTaskId] : undefined)
  const busy = useRepeatingTimerStore(state => state.busy)
  const error = useRepeatingTimerStore(state => state.error)
  const pause = useRepeatingTimerStore(state => state.pause)
  const refresh = useRepeatingTimerStore(state => state.refresh)
  const openHistory = useMainStore(state => state.openRepeatingHistory)
  if (!timer || !task) return null
  const progress = timerProgress(taskWithTimerTime(task, entries, timer, now), now)
  const complete = progress.targetSeconds !== null && progress.seconds >= progress.targetSeconds
  const periodLabel = progress.period === "week" ? "this week" : progress.period === "month" ? "this month" : "today"
  return <aside className={`repeatingTimerDock${complete ? " isComplete" : ""}`} aria-label="Running timer">
    <div className="repeatingTimerDockMain">
      <span className="repeatingTimerPulse" aria-hidden="true" />
      <button type="button" className="repeatingTimerTask" onClick={() => openHistory(timer.repeatingTaskId)} title={`Open ${timer.name}`}>{timer.name}</button>
      <span className="repeatTimerReadoutTotal"><span className="repeatTimerClock" role="timer" aria-label={`Time logged ${periodLabel}`}>{formatElapsed(progress.seconds)}</span>
        {progress.targetSeconds !== null && <span className="repeatTimerGoal"> / {formatMinutes(progress.targetSeconds / 60)}</span>}</span>
      <button className="repeatingTimerPause" type="button" disabled={busy} onClick={() => { void pause(timer.repeatingTaskId) }} aria-label={`Pause timer for ${timer.name}`} title="Pause and save time">
        <Pause size={15} aria-hidden="true" />
      </button>
    </div>
    {progress.targetSeconds !== null && <progress className="repeatingTimerDockProgress" aria-label={`${timer.name}: time ${periodLabel}`}
      aria-valuetext={`${formatElapsed(progress.seconds)} of ${formatMinutes(progress.targetSeconds / 60)}`}
      value={Math.min(progress.seconds, progress.targetSeconds)} max={progress.targetSeconds} />}
    {error && <div className="repeatingTimerError" role="alert">{error} <button type="button" disabled={busy} onClick={() => { void refresh() }}>Refresh</button></div>}
  </aside>
}
