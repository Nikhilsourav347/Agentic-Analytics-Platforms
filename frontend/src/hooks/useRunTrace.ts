import { useCallback, useEffect, useRef, useState } from 'react';
import { API_BASE_URL } from '../services/api';
import { RunEvent, RunSummary, subscribeToRun, TraceStep } from '../services/trace';

export interface RunTraceState {
  runId?: string;
  steps: TraceStep[];
  run?: RunSummary;
  /** The final HTTP response still restores the trace if SSE disconnects. */
  streamError?: string;
}

/**
 * Live trace of one run. Call start(runId) BEFORE sending the query, then finish(trace) with the
 * steps from the HTTP response so the view is complete even if the stream dropped events.
 */
export function useRunTrace() {
  const [state, setState] = useState<RunTraceState>({ steps: [] });
  const closeRef = useRef<(() => void) | null>(null);

  const stop = useCallback(() => {
    closeRef.current?.();
    closeRef.current = null;
  }, []);

  const start = useCallback(
    (runId: string, datasetId?: string) => {
      stop();
      setState({ runId, steps: [] });
      closeRef.current = subscribeToRun(
        API_BASE_URL,
        runId,
        (event: RunEvent) => {
          setState((prev) => {
            if (prev.runId !== runId) return prev;
            const byId = new Map(prev.steps.map((s) => [s.id, s]));
            if (event.step) byId.set(event.step.id, event.step);
            return {
              runId,
              steps: [...byId.values()].sort((a, b) => a.seq - b.seq),
              run: event.run ?? prev.run,
            };
          });
        },
        () => {
          setState((prev) =>
            prev.runId === runId
              ? { ...prev, streamError: 'Live updates disconnected. The completed response will restore the final trace.' }
              : prev
          );
        },
        datasetId
      );
    },
    [stop]
  );

  const finish = useCallback(
    (runId: string, trace?: TraceStep[]) => {
      stop();
      if (!trace) return;
      setState((prev) =>
        prev.runId === runId ? { ...prev, steps: trace, streamError: undefined } : prev
      );
    },
    [stop]
  );

  useEffect(() => stop, [stop]);

  return { ...state, start, finish };
}
