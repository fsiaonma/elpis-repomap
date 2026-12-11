#!/usr/bin/env node
/**
 * Point a reviewer at the parts of a pull request that deserve a slow read.
 *
 *   node ./scripts/pr-notes.js <base> <head> [--outside]
 *
 * Lists the files changed between two commits and, for those in the groups
 * below, prints a warning per file (GitHub shows it on the pull request) and
 * a summary (written to $GITHUB_STEP_SUMMARY when set).
 *
 * `--outside` says the change comes from a fork. Reports in the gallery must
 * be what the tool wrote, and nothing here can check that, so such a change
 * to docs/gallery/ fails. Everything else only warns: the tests decide
 * whether a change is right, this decides what a person should look at.
 *
 * Only the names of the changed files are read. The workflow runs the copy
 * of this script on the base branch, so a pull request cannot quieten it by
 * editing it (it can still edit the workflow: that is the "checks" group).
 */

const { spawnSync } = require('child_process');
const fs = require('fs');

/** First match wins. `blocksOutside`: fails when the change comes from a fork. */
const GROUPS = [
  {
    key: 'gallery',
    title: 'Gallery',
    why: 'Reports in docs/gallery/ are published as the real output of the tool. They are written by `npm run export -- --gallery` and never edited.',
    match: (file) => file.startsWith('docs/gallery/'),
    blocksOutside: true,
  },
  {
    key: 'ci',
    title: 'The checks themselves',
    why: 'These files decide what runs on a pull request and what it reports. Read them before approving a run.',
    match: (file) => file.startsWith('.github/') || file === 'scripts/pr-notes.js' || file === 'scripts/check-gallery.js',
  },
  {
    key: 'expected',
    title: 'Expected analysis output',
    why: 'The tests compare the static analysis with these files byte for byte. A change here changes what the tests accept: read the diff and decide whether the new output is right.',
    match: (file) => file.startsWith('fixtures/expected/'),
  },
  {
    key: 'commands',
    title: 'Setup commands',
    why: 'Setup steps are put together from a fixed list of words; text from the analysed repository must never become part of a command.',
    match: (file) => /^app\/analyzers\/setup[^/]*\.ts$/.test(file) || file === 'app/eval/checks.ts',
  },
  {
    key: 'snapshot',
    title: 'Repository snapshot and sensitive files',
    why: 'This code keeps paths inside the snapshot, refuses symlinks that leave it, leaves out key and credential files, and is the only place an external program (git) is started.',
    match: (file) => file.startsWith('app/repo/'),
  },
  {
    key: 'validator',
    title: 'Evidence validation',
    why: 'The validator decides which claims reach a report. Loosening it lets unchecked statements through.',
    match: (file) => file.startsWith('app/evidence/'),
  },
  {
    key: 'skills',
    title: 'What the model can read and submit',
    why: 'Skills are the only way the model reads the repository and hands in claims.',
    match: (file) => file.startsWith('app/skills/') || file.startsWith('app/inference/'),
  },
  {
    key: 'config',
    title: 'Configuration, dependencies and scripts',
    why: 'These change what is installed, what runs on a developer machine, and which address the server listens on.',
    match: (file) =>
      file === 'package.json' ||
      file === 'package-lock.json' ||
      file === 'server.js' ||
      file === 'build.js' ||
      file === '.gitignore' ||
      file.startsWith('config/') ||
      file.startsWith('scripts/'),
  },
];

function classify(files) {
  const found = new Map();

  for (const file of files) {
    const group = GROUPS.find((candidate) => candidate.match(file));

    if (group !== undefined) {
      found.set(group.key, [...(found.get(group.key) ?? []), file]);
    }
  }

  return GROUPS.filter((group) => found.has(group.key)).map((group) => ({ group, files: found.get(group.key) }));
}

/** Values in a workflow command are escaped so a file name cannot end the command or start another. */
function escapeProperty(value) {
  return value.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A').replace(/:/g, '%3A').replace(/,/g, '%2C');
}

function escapeMessage(value) {
  return value.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
}

/** A file name inside Markdown code: backticks and line breaks cannot close the code span. */
function inCode(file) {
  return `\`${file.replace(/[`\r\n]/g, '?')}\``;
}

function main() {
  const args = process.argv.slice(2);
  const outside = args.includes('--outside');
  const [base, head] = args.filter((arg) => !arg.startsWith('--'));

  if (base === undefined || head === undefined) {
    console.error('Usage: node ./scripts/pr-notes.js <base> <head> [--outside]');
    process.exit(2);
  }

  // -z: names are separated by NUL and never quoted, whatever characters they contain.
  const diff = spawnSync('git', ['diff', '--name-only', '-z', '--no-renames', base, head, '--'], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });

  if (diff.status !== 0) {
    console.error(`git diff failed:\n${diff.stderr}`);
    process.exit(2);
  }

  const files = diff.stdout.split('\0').filter((name) => name !== '');
  const sections = classify(files);
  const blocked = outside ? sections.filter(({ group }) => group.blocksOutside === true) : [];
  const summary = [];

  if (sections.length === 0) {
    summary.push(`### Nothing that needs a slow read`, '', `${files.length} files changed, none of them in a guarded part of the repository.`);
  } else {
    summary.push('### Read these with care', '', `${files.length} files changed. The ones below are in guarded parts of the repository.`);

    for (const { group, files: changed } of sections) {
      const stops = blocked.some((entry) => entry.group.key === group.key);

      summary.push('', `#### ${group.title}${stops ? ' (this check fails)' : ''}`, '', group.why, '');

      for (const file of changed.slice(0, 50)) {
        summary.push(`- ${inCode(file)}`);
      }

      if (changed.length > 50) {
        summary.push(`- and ${changed.length - 50} more`);
      }

      // One warning per group on the pull request; ten at most, GitHub shows no more per step.
      const level = stops ? 'error' : 'warning';

      console.log(
        `::${level} file=${escapeProperty(changed[0])},title=${escapeProperty(group.title)}::${escapeMessage(
          `${changed.length} file${changed.length === 1 ? '' : 's'} changed. ${group.why}`,
        )}`,
      );
    }
  }

  if (blocked.length > 0) {
    summary.push(
      '',
      '> This pull request comes from a fork and changes the gallery. Gallery reports are produced by the maintainer from a real analysis; please leave docs/gallery/ out of the pull request.',
    );
  }

  const text = `${summary.join('\n')}\n`;

  if (process.env.GITHUB_STEP_SUMMARY) {
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
  }

  console.log(`\n${text}`);
  process.exit(blocked.length > 0 ? 1 : 0);
}

main();
