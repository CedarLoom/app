import { Anchor } from '@mantine/core';
import type { ReactNode } from 'react';

/** A link to an https page the cedarloom command named; any other address shows as text, never as a link it could run. */
export const ExternalLink = ({ href, children }: { href: string; children: ReactNode }): ReactNode =>
  href.startsWith('https://') ? <Anchor href={href}>{children}</Anchor> : children;
