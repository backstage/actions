import * as core from '@actions/core';
import * as github from '@actions/github';
import { Repository } from '@octokit/graphql-schema';

type PullRequest = NonNullable<
  NonNullable<Repository['pullRequests']['nodes']>[number]
>;

const AUTOMERGE_AUTHORS = ['dependabot', 'renovate'];

export type MergeMethod = 'merge' | 'squash' | 'rebase';

export interface MergeDependencyPRsOptions {
  mergeMethod?: MergeMethod;
  extraAuthors?: string[];
}

export async function mergeDependencyPRs(
  client: ReturnType<typeof github.getOctokit>,
  repoInfo: { owner: string; repo: string },
  log = core.info,
  waitTimeMs = 2000,
  mergeClient = client,
  options: MergeDependencyPRsOptions = {},
) {
  const { owner, repo } = repoInfo;
  const { mergeMethod, extraAuthors = [] } = options;
  const automergeAuthors = new Set([...AUTOMERGE_AUTHORS, ...extraAuthors]);

  const date = new Date();
  if (date.getUTCDay() === 2) {
    log('Skipping auto merge because Tuesday is release day');
    return;
  }

  const pullRequests = [];
  let after: string | null | undefined;

  do {
    const data = await client.graphql<{ repository?: Repository }>(
      `query ($owner: String!, $repo: String!, $after: String) {
      repository(owner: $owner, name: $repo) {
        pullRequests(labels: ["dependencies"], first: 100, after: $after, states: [OPEN]) {
          pageInfo {
            hasNextPage
            endCursor
          }
          nodes {
            title
            author {
              login
            }
            number
            mergeable
            files(first: 100) {
              nodes {
                path
              }
            }
            changedFiles
            commits(last: 1) {
              nodes {
                commit {
                  statusCheckRollup {
                    state
                  }
                }
              }
            }
            reviewDecision
            reviews(first: 10) {
              nodes {
                author {
                  login
                }
              }
            }
          }
        }
      }
    }`,
      { owner, repo, after },
    );
    if (!data.repository) {
      throw new Error(`No such repository ${owner}/${repo}`);
    }

    pullRequests.push(...(data.repository.pullRequests.nodes ?? []));
    after = data.repository.pullRequests.pageInfo?.hasNextPage
      ? data.repository.pullRequests.pageInfo.endCursor
      : undefined;
  } while (after);

  const mergeable = pullRequests.filter(
    (pr): pr is PullRequest =>
      Boolean(
        pr &&
          pr.author?.login &&
          automergeAuthors.has(pr.author.login) &&
          pr.mergeable === 'MERGEABLE' &&
          pr.changedFiles > 0 &&
          pr.files?.nodes?.length === pr.changedFiles &&
          pr.files.nodes.every(
            file => file?.path.split('/').slice(-1)[0] === 'yarn.lock',
          ) &&
          pr.commits?.nodes?.[0]?.commit?.statusCheckRollup?.state ===
            'SUCCESS' &&
          pr.reviewDecision === 'APPROVED',
      ),
  );
  if (!mergeable?.length) {
    log('No mergeable PRs');
    return;
  }

  for (const pr of mergeable) {
    if (!pr) {
      continue;
    }
    log(`Merging #${pr.number} - ${pr.title}`);
    try {
      await mergeClient.rest.pulls.merge({
        owner,
        repo,
        pull_number: pr.number,
        ...(mergeMethod && { merge_method: mergeMethod }),
      });
    } catch (error) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'status' in error &&
        error.status === 405
      ) {
        const message = error instanceof Error ? error.message : String(error);
        log(
          `Skipping #${pr.number} because it is no longer mergeable: ${message}`,
        );
        continue;
      }
      throw error;
    }

    if (waitTimeMs) {
      await new Promise(r => setTimeout(r, waitTimeMs));
    }
  }
}
