<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/CedarLoom/cedarloom/main/brand/cedarloom-dark.svg">
    <img src="https://raw.githubusercontent.com/CedarLoom/cedarloom/main/brand/cedarloom-light.svg" alt="CedarLoom" width="400">
  </picture>
</p>

# CedarLoom app

[![Sponsor](https://img.shields.io/badge/Sponsor-eikelandin-db61a2?logo=githubsponsors&logoColor=white)](https://github.com/sponsors/eikelandin)
[![Checks](https://github.com/CedarLoom/app/actions/workflows/checks.yml/badge.svg?branch=main)](https://github.com/CedarLoom/app/actions/workflows/checks.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](REUSE.toml)

The CedarLoom app lets you see and change the workflows of the [cl-workflow plugin](https://cedarloom.github.io/cedarloom/) in your project: the steps [Claude Code](https://code.claude.com/docs/en/overview) (Anthropic's coding assistant) takes for a task, such as plan, build, test and review. It is for people who use that plugin and want a workflow of their own, for example one without the security review step.

## Install

With Git and Node.js 22 (22.18 or later) or 24.3 or later, run in your terminal:

```bash
npm install --global @cedarloom/cli @cedarloom/app
```

That gives you the commands `cedarloom` (short name `cloom`) and `cedarloom-app`.

If Claude Code does not have the cl-workflow plugin yet, type these lines into the Claude Code prompt, not into your terminal:

```text
/plugin marketplace add CedarLoom/cedarloom#stable
/plugin install cl-workflow@cedarloom
```

## First run

In your terminal, go to the folder of your project (a Git repository) and check that everything is in place:

```bash
cedarloom doctor
```

Each line says `pass` or `fail`. A failed line tells you what to fix. When all lines pass, you are ready.

## What happens next

A command that changes files never changes them at once. It first prints a plan: the files it would create or replace. You run the same command again with `--yes` to apply it. Each applied plan is saved as a run, which you can undo.

| Goal                                               | Command                                       |
| -------------------------------------------------- | --------------------------------------------- |
| See the workflows the plugin comes with            | `cedarloom workflows list`                    |
| Copy the `full` workflow under a name you pick     | `cedarloom workflows new careful --from full` |
| See the checks, runs and workflows in your browser | `cedarloom-app`                               |
| See the runs, each with its id                     | `cedarloom runs list`                         |
| Undo a run                                         | `cedarloom undo <run id>`                     |

Your copy becomes a skill of the project: you start it in Claude Code with `/careful`. `cedarloom-app` opens a page on your computer and runs until you press Ctrl+C.

The [Getting started guide](https://cedarloom.github.io/app/getting-started) walks through each step with its output.

## More

- Docs: [cedarloom.github.io/app](https://cedarloom.github.io/app/)
- Development: [AGENTS.md](AGENTS.md) lists the commands and rules
- Licenses: [REUSE.toml](REUSE.toml)
