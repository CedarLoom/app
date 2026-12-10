import { SimpleGrid, Stack, Text } from '@mantine/core';
import type { ReactNode } from 'react';
import { Listing } from './listing.tsx';
import { text } from './message.ts';
import { Section } from './section.tsx';
import { numberText, percentText, tokensText } from './task-format.ts';
import type { Week } from './task-measures.ts';

type Trend = 'score' | 'green' | 'tokens';

// Each trend's text and its axis' top: a score reaches 100 and a rate 1; tokens reach the largest week.
const TRENDS: Record<Trend, { format: (value: number | null) => string; top: (weeks: Week[]) => number }> = {
  score: { format: numberText, top: () => 100 },
  green: { format: percentText, top: () => 1 },
  tokens: { format: tokensText, top: (weeks) => Math.max(1, ...weeks.map(({ tokens }) => tokens ?? 0)) },
};

const WIDTH = 320;
const BASE = 136;
const TOP = 20;
const BAR = 20;

// A bar from the baseline to its value, its top corners rounded.
const bar = (x: number, height: number): string => {
  const r = Math.min(4, height);
  const y = BASE - height;
  return `M${x},${BASE}V${y + r}Q${x},${y} ${x + r},${y}H${x + BAR - r}Q${x + BAR},${y} ${x + BAR},${y + r}V${BASE}Z`;
};

// A column chart of one trend per week; the table beside it holds every value, so the chart is named only.
const Chart = ({ trend, weeks }: { trend: Trend; weeks: Week[] }): ReactNode => {
  const { format, top } = TRENDS[trend];
  const max = top(weeks);
  const step = (WIDTH - 16) / Math.max(weeks.length, 1);
  const last = weeks.findLastIndex((week) => week[trend] !== null);
  return (
    <Stack gap={4}>
      <Text fw={600}>{text('ui.tasks.trend', { trend })}</Text>
      <svg viewBox={`0 0 ${String(WIDTH)} 160`} role="img" aria-label={text('ui.tasks.trend', { trend })}>
        <text x={0} y={12} fontSize={11} fill="var(--mantine-color-dimmed)">
          {format(max)}
        </text>
        <line x1={0} x2={WIDTH} y1={TOP} y2={TOP} stroke="var(--mantine-color-default-border)" strokeDasharray="2 4" />
        <line x1={0} x2={WIDTH} y1={BASE} y2={BASE} stroke="var(--mantine-color-default-border)" />
        {weeks.map((week, index) => {
          const value = week[trend];
          const x = 8 + index * step + (step - BAR) / 2;
          return (
            <g key={week.week}>
              {value !== null && (
                <path d={bar(x, Math.max(1, (value / max) * (BASE - TOP)))} fill="var(--mantine-primary-color-filled)">
                  <title>{`${week.week}: ${format(value)}`}</title>
                </path>
              )}
              {index === last && value !== null && (
                <text
                  x={x + BAR / 2}
                  y={BASE - (value / max) * (BASE - TOP) - 6}
                  fontSize={11}
                  textAnchor="middle"
                  fill="var(--mantine-color-text)"
                >
                  {format(value)}
                </text>
              )}
              <text x={x + BAR / 2} y={152} fontSize={11} textAnchor="middle" fill="var(--mantine-color-dimmed)">
                {week.week.slice(5)}
              </text>
            </g>
          );
        })}
      </svg>
    </Stack>
  );
};

/** The weekly score, first-time green rate and tokens per merged change of the shown tasks, as charts and a table. */
export const Trends = ({ weeks }: { weeks: Week[] }): ReactNode => (
  <Section title={text('ui.tasks.section', { section: 'trends' })}>
    {weeks.length > 0 && (
      <SimpleGrid cols={{ base: 1, sm: 3 }}>
        {(['score', 'green', 'tokens'] as const).map((trend) => (
          <Chart key={trend} trend={trend} weeks={weeks} />
        ))}
      </SimpleGrid>
    )}
    <Listing
      columns={['week', 'score', 'green', 'per_merged']}
      empty={text('ui.empty')}
      rows={weeks.map(({ week, score, green, tokens }) => [
        week,
        week,
        numberText(score),
        percentText(green),
        tokensText(tokens),
      ])}
    />
  </Section>
);
