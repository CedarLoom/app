// Generated from en.po by `pnpm --filter @cedarloom/ui run messages`; do not edit.

/**
 * The message ids of namespace ui.
 * @public a catalog lists every id, whether its package reads the list or not.
 */
export const MESSAGE_IDS = [
  'ui.checks',
  'ui.column',
  'ui.diff',
  'ui.diff.withheld',
  'ui.doctor.check',
  'ui.doctor.plugin',
  'ui.doctor.status',
  'ui.empty',
  'ui.findings',
  'ui.job.status',
  'ui.loading',
  'ui.merge-state',
  'ui.operation.kind',
  'ui.operation.status',
  'ui.overview.ended',
  'ui.overview.health',
  'ui.overview.merged',
  'ui.overview.section',
  'ui.priority',
  'ui.queue.later',
  'ui.queue.move',
  'ui.queue.move-label',
  'ui.queue.moved',
  'ui.queue.unreached',
  'ui.run.empty',
  'ui.run.status',
  'ui.runs.back',
  'ui.runs.empty',
  'ui.start.started',
  'ui.steps.note',
  'ui.title',
  'ui.undo',
  'ui.undo.apply',
  'ui.undo.done',
  'ui.undo.nothing',
  'ui.undo.recorded',
  'ui.unreachable',
  'ui.view',
  'ui.warnings',
  'ui.work',
] as const;

/** The ICU arguments of each message, by id: the parameter names of its code. */
export interface MessagePlaceholders {
  'ui.checks': 'checks';
  'ui.column': 'column';
  'ui.diff': never;
  'ui.diff.withheld': 'reason';
  'ui.doctor.check': 'id';
  'ui.doctor.plugin': never;
  'ui.doctor.status': 'status';
  'ui.empty': never;
  'ui.findings': never;
  'ui.job.status': 'key' | 'status';
  'ui.loading': never;
  'ui.merge-state': 'state';
  'ui.operation.kind': 'kind';
  'ui.operation.status': 'status';
  'ui.overview.ended': 'ended';
  'ui.overview.health': 'maxWorkers' | 'pid' | 'polled' | 'running' | 'runtime';
  'ui.overview.merged': 'since';
  'ui.overview.section': 'section';
  'ui.priority': 'priority';
  'ui.queue.later': never;
  'ui.queue.move': 'to';
  'ui.queue.move-label': 'issue' | 'to';
  'ui.queue.moved': 'issue' | 'to';
  'ui.queue.unreached': never;
  'ui.run.empty': never;
  'ui.run.status': 'status';
  'ui.runs.back': never;
  'ui.runs.empty': never;
  'ui.start.started': never;
  'ui.steps.note': never;
  'ui.title': never;
  'ui.undo': never;
  'ui.undo.apply': never;
  'ui.undo.done': 'run';
  'ui.undo.nothing': never;
  'ui.undo.recorded': 'run';
  'ui.unreachable': never;
  'ui.view': 'view';
  'ui.warnings': never;
  'ui.work': 'key' | 'work';
}
