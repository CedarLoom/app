import { Anchor, Code, Group, List, Stack, Text, Title } from '@mantine/core';
import type { ReactNode } from 'react';
import { Action } from './action.tsx';
import type { Api } from './api.ts';
import { Listing } from './listing.tsx';
import { Load } from './load.tsx';
import { text } from './message.ts';

const Section = ({ title, children }: { title: string; children: ReactNode }): ReactNode => (
  <Stack gap="xs">
    <Title order={2} size="h4">
      {title}
    </Title>
    {children}
  </Stack>
);

const Printed = ({ output }: { output: string }): ReactNode => (
  <Code block style={{ whiteSpace: 'pre-wrap' }}>
    {output}
  </Code>
);

// Pause and resume per repository the machine config names; doctor reads them, which takes a while, so they load apart.
const Repos = ({ client }: { client: Api }): ReactNode => (
  <Load request={() => client.GET('/api/watcher/repos')}>
    {({ repos }) => (
      <Listing
        columns={['repo', 'action']}
        rows={repos.map((repo) => [
          repo,
          repo,
          <Group key="actions" align="flex-start">
            {(['pause', 'resume'] as const).map((command) => (
              <Action
                key={command}
                label={text('ui.shortcuts.command', { command })}
                name={text('ui.shortcuts.command-repo', { command, repo })}
                request={() => client.POST(`/api/watcher/${command}`, { body: { repo } })}
                shown={({ output }) => output}
              />
            ))}
          </Group>,
        ])}
        empty={text('ui.shortcuts.none')}
      />
    )}
  </Load>
);

/**
 * The usage report, the watcher's status, its last log lines, its workers and the open needs-owner pull requests, and
 * the buttons that poll now and pause or resume a repository.
 */
export const Shortcuts = ({ client }: { client: Api }): ReactNode => (
  <Stack>
    <Text>{text('ui.shortcuts.local')}</Text>
    <Section title={text('ui.shortcuts.report')}>
      <Action
        label={text('ui.shortcuts.open-report')}
        request={() => client.POST('/api/report')}
        shown={({ path }) => text('ui.shortcuts.opened', { path })}
      />
    </Section>
    <Load request={() => client.GET('/api/watcher')}>
      {({ status, logs, list, pullRequests }) => (
        <Stack>
          <Section title={text('ui.shortcuts.watcher')}>
            <Printed output={status} />
            <Action
              label={text('ui.shortcuts.command', { command: 'poll' })}
              request={() => client.POST('/api/watcher/poll')}
              shown={({ output }) => output}
            />
          </Section>
          <Section title={text('ui.shortcuts.logs')}>
            <Printed output={logs} />
          </Section>
          <Section title={text('ui.shortcuts.list')}>
            <Printed output={list} />
          </Section>
          <Section title={text('ui.shortcuts.needs-owner')}>
            {pullRequests.length === 0 ? (
              <Text>{text('ui.shortcuts.none')}</Text>
            ) : (
              <List>
                {pullRequests.map(({ repo, number, title, url }) => (
                  <List.Item key={url}>
                    <Anchor href={url}>{`${repo}#${number}`}</Anchor> {title}
                  </List.Item>
                ))}
              </List>
            )}
          </Section>
        </Stack>
      )}
    </Load>
    <Section title={text('ui.shortcuts.repos')}>
      <Repos client={client} />
    </Section>
  </Stack>
);
