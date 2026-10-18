import { createContext, ReactNode, useCallback, useContext, useLayoutEffect, useRef } from "react";

type SetEditorActivity = (token: symbol, busy: boolean) => void;

const TaskEditorActivityContext = createContext<SetEditorActivity | null>(null);

/** Keep navigation in the surrounding view locked until every editor save settles. */
export function TaskEditorActivityProvider({ children, onBusyChange }: {
  children: ReactNode, onBusyChange: (busy: boolean) => void
}) {
  const activeTokens = useRef(new Set<symbol>());
  const reportedBusy = useRef(false);
  const notify = useRef(onBusyChange);

  useLayoutEffect(() => { notify.current = onBusyChange; }, [onBusyChange]);

  const setActivity = useCallback<SetEditorActivity>((token, busy) => {
    if (busy) activeTokens.current.add(token);
    else activeTokens.current.delete(token);
    const nextBusy = activeTokens.current.size > 0;
    if (reportedBusy.current === nextBusy) return;
    reportedBusy.current = nextBusy;
    notify.current(nextBusy);
  }, []);

  useLayoutEffect(() => () => {
    activeTokens.current.clear();
    if (reportedBusy.current) {
      reportedBusy.current = false;
      notify.current(false);
    }
  }, []);

  return <TaskEditorActivityContext.Provider value={setActivity}>
    {children}
  </TaskEditorActivityContext.Provider>;
}

/** Outside a provider (for example in the sidebar), saves keep their usual behavior. */
export function useTaskEditorActivity(busy: boolean) {
  const setActivity = useContext(TaskEditorActivityContext);
  const token = useRef(Symbol("task-editor"));
  useLayoutEffect(() => {
    if (!busy || !setActivity) return;
    setActivity(token.current, true);
    return () => setActivity(token.current, false);
  }, [busy, setActivity]);
}
