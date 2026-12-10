import { Alert, List } from '@mantine/core';
import type { ReactNode } from 'react';
import { text } from './message.ts';

/** The warnings and notes the cedarloom command printed with its answer: the parts it could not read show as empty. */
export const Warnings = ({ warnings }: { warnings: readonly string[] }): ReactNode =>
  warnings.length > 0 && (
    <Alert role="note" title={text('ui.warnings')}>
      <List>
        {warnings.map((warning, index) => (
          // The command may print the same line twice.
          <List.Item key={index}>{warning}</List.Item>
        ))}
      </List>
    </Alert>
  );
