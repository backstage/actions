import * as core from '@actions/core';
import * as github from '@actions/github';
import { verifyDCO } from './verifyDCO';
import { MergeMethod, mergeDependencyPRs } from './mergeDependencyPRs';
import { mkLog } from '../lib/mkLog';
import { createAppClient } from '../lib/createAppClient';

const MERGE_METHODS: MergeMethod[] = ['merge', 'squash', 'rebase'];

function getMergeMethod(): MergeMethod {
  const value = core.getInput('merge-method') || 'merge';
  if (!MERGE_METHODS.includes(value as MergeMethod)) {
    throw new Error(
      `Invalid merge-method '${value}', must be one of ${MERGE_METHODS.join(
        ', ',
      )}`,
    );
  }
  return value as MergeMethod;
}

function getDependencyPRAuthors(): string[] {
  return core
    .getInput('dependency-pr-authors')
    .split(/[,\n]/)
    .map(author => author.trim())
    .filter(Boolean);
}

async function main() {
  core.info(`Running cron!`);

  const client = createAppClient();
  const mergeToken = core.getInput('merge-token');
  const mergeClient = mergeToken ? github.getOctokit(mergeToken) : client;
  const mergeMethod = getMergeMethod();
  const extraAuthors = getDependencyPRAuthors();

  const repoInfo = github.context.repo;

  await Promise.all([
    verifyDCO(client, repoInfo, mkLog('verify-dco')),
    mergeDependencyPRs(
      client,
      repoInfo,
      mkLog('merge-dependency-prs'),
      undefined,
      mergeClient,
      { mergeMethod, extraAuthors },
    ),
  ]);
}

main().catch(error => {
  core.error(error.stack);
  core.setFailed(String(error));
  process.exit(1);
});
