import { Stack, Text, Title } from '@mantine/core';
import type { ReactNode } from 'react';
import type { Api } from './api.ts';
import { ExternalLink } from './external-link.tsx';
import { Listing } from './listing.tsx';
import { Load } from './load.tsx';
import { text } from './message.ts';
import type { components } from './openapi.d.ts';
import { itemOf, START_COLUMNS, startCells, workText } from './starts.tsx';
import { Warnings } from './warnings.tsx';

type Watched = components['schemas']['CedarloomOverview'];

// cedarloom overview reads GitHub once per run, so a minute keeps it current without spending the API quota.
const REFRESH_MS = 60_000;

const Section = ({ title, children }: { title: string; children: ReactNode }): ReactNode => (
  <Stack gap="xs">
    <Title order={2} size="h4">
      {title}
    </Title>
    {children}
  </Stack>
);

const Health = ({ health }: { health: Watched['health'] }): ReactNode => (
  <>
    <Text>
      {text('ui.overview.health', {
        running: health.running ? 'yes' : 'no',
        pid: health.pid ?? '',
        polled: health.polled ?? 'none',
        runtime: health.runtime,
        maxWorkers: String(health.maxWorkers),
      })}
    </Text>
    {health.ended !== null && <Text>{text('ui.overview.ended', { ended: health.ended })}</Text>}
  </>
);

const InProgress = ({ jobs }: { jobs: Watched['inProgress'] }): ReactNode => (
  <Section title={text('ui.overview.section', { section: 'progress' })}>
    <Listing
      columns={['kind', 'what', 'title', 'status', 'started']}
      empty={text('ui.empty')}
      rows={jobs.map((job) => [
        `${job.repo} ${job.numbers.join(' ')} ${job.started}`,
        workText(job.kind),
        `${job.repo}${job.numbers.map((number) => ` #${String(number)}`).join('')}`,
        job.titles.join('; '),
        text('ui.job.status', { key: job.status.replaceAll('-', '_'), status: job.status }),
        job.started,
      ])}
    />
  </Section>
);

// A pull request's row key, its link and its title.
const pullCells = (pull: { repo: string; number: number; url: string; title: string }): [string, ReactNode, string] => [
  itemOf(pull),
  <ExternalLink href={pull.url}>{itemOf(pull)}</ExternalLink>,
  pull.title,
];

const PullRequests = ({ pulls }: { pulls: Watched['pullRequests'] }): ReactNode => (
  <Section title={text('ui.overview.section', { section: 'pulls' })}>
    <Listing
      columns={['what', 'title', 'checks', 'merge', 'note']}
      empty={text('ui.empty')}
      rows={pulls.map((pull) => [
        ...pullCells(pull),
        text('ui.checks', { checks: pull.checks }),
        text('ui.merge-state', { state: pull.mergeState }),
        pull.needsOwner ?? pull.watcher ?? '',
      ])}
    />
  </Section>
);

const Merged = ({ since, pulls }: { since: string; pulls: Watched['merged'] }): ReactNode => (
  <Section title={text('ui.overview.merged', { since })}>
    <Listing
      columns={['what', 'title', 'merged']}
      empty={text('ui.empty')}
      rows={pulls.map((pull) => [...pullCells(pull), pull.mergedAt])}
    />
  </Section>
);

/** The watcher's health, its work in progress, the owner's open and merged pull requests, held and next starts. */
export const Overview = ({ client }: { client: Api }): ReactNode => (
  <Load request={() => client.GET('/api/cedarloom/overview')} every={REFRESH_MS}>
    {({ since, health, inProgress, pullRequests, merged, held, next, warnings }) => (
      <Stack>
        <Warnings warnings={warnings} />
        <Health health={health} />
        <InProgress jobs={inProgress} />
        <PullRequests pulls={pullRequests} />
        <Merged since={since} pulls={merged} />
        <Section title={text('ui.overview.section', { section: 'held' })}>
          <Listing
            columns={['what', 'reason', 'time']}
            empty={text('ui.empty')}
            rows={held.map(({ at, reason, time }) => [`${at} ${time}`, at, reason, time])}
          />
        </Section>
        <Section title={text('ui.overview.section', { section: 'next' })}>
          <Listing
            columns={START_COLUMNS}
            empty={text('ui.empty')}
            rows={next.map((start, index) => [String(index), ...startCells(start, index)])}
          />
        </Section>
      </Stack>
    )}
  </Load>
);
