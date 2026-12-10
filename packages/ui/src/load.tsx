import { Refusal } from '@cedarloom/core';
import { Alert, Loader } from '@mantine/core';
import { type ReactNode, useEffect, useState } from 'react';
import { text } from './message.ts';

export type Answer<T> = { response: Response } & ({ data: T; error?: never } | { data?: never; error: Refusal });

/**
 * The answer of `request`, sent when it mounts and, with `every`, again every that many milliseconds: a loader until
 * the first arrives, then the latest answer's data or its refusal, or an alert when the server cannot be reached or
 * answers with neither; with `focus`, the alert takes the focus.
 */
export const Load = <T,>({
  request,
  children,
  focus = false,
  every,
}: {
  request: () => Promise<Answer<T>>;
  children: (data: T) => ReactNode;
  focus?: boolean;
  every?: number;
}): ReactNode => {
  const [answer, setAnswer] = useState<Answer<T> | 'unreachable' | null>(null);
  // Sent once, or on its interval: a parent remounts it with a key to ask again.
  useEffect(() => {
    let mounted = true;
    const ask = (): void =>
      void request().then(
        (received) => {
          if (mounted) setAnswer(received);
        },
        (error: unknown) => {
          if (mounted) setAnswer('unreachable');
          throw error;
        },
      );
    ask();
    const timer = every === undefined ? undefined : setInterval(ask, every);
    return () => {
      mounted = false;
      clearInterval(timer);
    };
  }, []);
  if (answer === null) return <Loader role="status" aria-label={text('ui.loading')} />;
  if (answer === 'unreachable') return <Failed message={text('ui.unreachable')} focus={focus} />;
  if (answer.response.ok && answer.data !== undefined) return children(answer.data);
  // Another answer than the server's own, such as a 503 while it closes or an empty body, is no refusal.
  const refusal = Refusal.safeParse(answer.error);
  const message = refusal.success ? text(refusal.data.code, refusal.data.params) : text('ui.unreachable');
  return <Failed message={message} focus={focus} />;
};

/** A ref that focuses its element when it mounts, as where the element that had the focus is gone. */
export const focused = (node: HTMLElement | null): void => node?.focus();

/** An alert; with `focus`, it takes the focus when it shows, as where the element that had it is gone. */
export const Failed = ({ message, focus }: { message: string; focus: boolean }): ReactNode => (
  <Alert color="red" role="alert" tabIndex={-1} ref={focus ? focused : undefined}>
    {message}
  </Alert>
);
