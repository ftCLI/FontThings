import { useState } from "react";
import { PauseIcon, PlayIcon, SquareCircleIcon } from "@primer/octicons-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogMessage,
  DialogTitle,
} from "@/components/ui/dialog";

const plural = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`;

/** The progress of a job that goes font by font, and its Pause and Stop: the same in every tool. */
export type JobProgress = {
  done: number;
  total: number;
  running: boolean;
  paused: boolean;
  /** The file of the font being worked on, and what the work on it is doing now. */
  current?: string;
  step?: string;
};

/**
 * The strip under the toolbar while a job runs: what it does, the bar, "n of N fonts", Pause or
 * Resume (after the font being worked on) and Stop, which asks first and says what stays.
 */
export function JobBar(props: {
  /** "Converting", "Fixing", "Checking". */
  doing: string;
  job: JobProgress;
  /**
   * The question of Stop: what stays done, what happens to the font being worked on (not said
   * while paused), and what is left ("{n}" = the fonts left).
   */
  stop: {
    title: string;
    kept: string;
    current: string;
    left: string;
    button: string;
  };
  onPause: (paused: boolean) => void;
  onStop: () => void;
}) {
  const { job } = props;
  const [asking, setAsking] = useState(false);
  const left = job.total - job.done;
  return (
    <div className="flex h-9 shrink-0 items-center gap-3 border-b px-4">
      {job.paused || !job.current ? (
        <span className="shrink-0">
          {job.paused ? "Paused" : `${props.doing}…`}
        </span>
      ) : (
        <span
          className="min-w-0 max-w-1/2 truncate"
          title={[`${props.doing} ${job.current}`, job.step]
            .filter(Boolean)
            .join(" · ")}
        >
          {props.doing} <span className="font-semibold">{job.current}</span>
          {job.step && (
            <span className="text-muted-foreground"> · {job.step}</span>
          )}
        </span>
      )}
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
        <div
          className={
            job.paused
              ? "h-full bg-attention-emphasis"
              : "h-full bg-primary transition-[width]"
          }
          style={{ width: `${(100 * job.done) / Math.max(1, job.total)}%` }}
        />
      </div>
      <span className="shrink-0 text-muted-foreground tabular-nums">
        {job.done} of {plural(job.total, "font")}
      </span>
      <Button
        size="sm"
        className="w-24"
        onClick={() => props.onPause(!job.paused)}
        title={
          job.paused
            ? "Go on with the next font"
            : "Pause after the font being worked on"
        }
      >
        {job.paused ? <PlayIcon /> : <PauseIcon />}
        {job.paused ? "Resume" : "Pause"}
      </Button>
      <Button
        size="sm"
        onClick={() => setAsking(true)}
        title="Stop after the font being worked on"
      >
        <SquareCircleIcon /> Stop
      </Button>
      <Dialog open={asking} onOpenChange={setAsking}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{props.stop.title}</DialogTitle>
          </DialogHeader>
          <DialogBody>
            <DialogMessage>
              {[
                props.stop.kept,
                job.paused ? "" : props.stop.current,
                left > 0
                  ? props.stop.left.replace("{n}", plural(left, "font"))
                  : "",
              ]
                .filter(Boolean)
                .join(" ")}
            </DialogMessage>
          </DialogBody>
          <DialogFooter>
            <DialogClose asChild>
              <Button>Go on</Button>
            </DialogClose>
            <Button
              variant="danger"
              onClick={() => {
                setAsking(false);
                props.onStop();
              }}
            >
              {props.stop.button}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
