import { describe, it, expect, jest } from '@jest/globals';
import { getOctokit } from '@actions/github';
import { mergeDependencyPRs } from './mergeDependencyPRs';

type Octokit = ReturnType<typeof getOctokit>;

const mockClient = {
  rest: {
    pulls: {
      merge: jest.fn<Octokit['rest']['pulls']['merge']>(),
    },
  },
  graphql: jest.fn<Octokit['graphql']>(),
};
const client = mockClient as unknown as Octokit;
const log = jest.fn();
const repoInfo = {
  owner: 'le-owner',
  repo: 'le-repo',
};

function mockPullRequest(overrides: object = {}) {
  return {
    title: 'test-pr',
    number: 1,
    author: { login: 'renovate' },
    mergeable: 'MERGEABLE',
    reviewDecision: 'APPROVED',
    changedFiles: 1,
    files: {
      nodes: [{ path: 'yarn.lock' }],
    },
    commits: {
      nodes: [{ commit: { statusCheckRollup: { state: 'SUCCESS' } } }],
    },
    ...overrides,
  };
}

describe('mergeDependencyPRs', () => {
  afterEach(() => {
    jest.useRealTimers();
    jest.clearAllMocks();
  });

  it('should merge green renovate PRs', async () => {
    jest.useFakeTimers({ now: new Date('2022-06-27T00:00:00.000Z') });

    mockClient.graphql.mockResolvedValueOnce({
      repository: {
        pullRequests: {
          nodes: [
            {
              title: 'test-pr',
              number: 1,
              author: { login: 'renovate' },
              mergeable: 'MERGEABLE',
              reviewDecision: 'APPROVED',
              changedFiles: 1,
              files: {
                nodes: [{ path: 'yarn.lock' }],
              },
              commits: {
                nodes: [
                  { commit: { statusCheckRollup: { state: 'SUCCESS' } } },
                ],
              },
            },
          ],
        },
      },
    });

    await mergeDependencyPRs(client, repoInfo, log, 0);
    expect(mockClient.rest.pulls.merge).toHaveBeenCalledWith({
      owner: 'le-owner',
      repo: 'le-repo',
      pull_number: 1,
    });
    expect(log).toBeCalledWith('Merging #1 - test-pr');
  });

  it('should merge green dependabot PRs', async () => {
    jest.useFakeTimers({ now: new Date('2022-06-27T00:00:00.000Z') });

    mockClient.graphql.mockResolvedValueOnce({
      repository: {
        pullRequests: {
          nodes: [
            {
              title: 'test-pr',
              number: 1,
              author: { login: 'dependabot' },
              mergeable: 'MERGEABLE',
              reviewDecision: 'APPROVED',
              changedFiles: 1,
              files: {
                nodes: [{ path: 'yarn.lock' }],
              },
              commits: {
                nodes: [
                  { commit: { statusCheckRollup: { state: 'SUCCESS' } } },
                ],
              },
            },
          ],
        },
      },
    });

    await mergeDependencyPRs(client, repoInfo, log, 0);
    expect(mockClient.rest.pulls.merge).toHaveBeenCalledWith({
      owner: 'le-owner',
      repo: 'le-repo',
      pull_number: 1,
    });
    expect(log).toBeCalledWith('Merging #1 - test-pr');
  });

  it('should continue merging after a pull request develops merge conflicts', async () => {
    jest.useFakeTimers({ now: new Date('2022-06-27T00:00:00.000Z') });

    mockClient.graphql.mockResolvedValueOnce({
      repository: {
        pullRequests: {
          nodes: [
            {
              title: 'conflicting-pr',
              number: 1,
              author: { login: 'dependabot' },
              mergeable: 'MERGEABLE',
              reviewDecision: 'APPROVED',
              changedFiles: 1,
              files: {
                nodes: [{ path: 'yarn.lock' }],
              },
              commits: {
                nodes: [
                  { commit: { statusCheckRollup: { state: 'SUCCESS' } } },
                ],
              },
            },
            {
              title: 'mergeable-pr',
              number: 2,
              author: { login: 'dependabot' },
              mergeable: 'MERGEABLE',
              reviewDecision: 'APPROVED',
              changedFiles: 1,
              files: {
                nodes: [{ path: 'yarn.lock' }],
              },
              commits: {
                nodes: [
                  { commit: { statusCheckRollup: { state: 'SUCCESS' } } },
                ],
              },
            },
          ],
        },
      },
    });
    mockClient.rest.pulls.merge
      .mockRejectedValueOnce(
        Object.assign(new Error('Pull Request has merge conflicts'), {
          status: 405,
        }),
      )
      .mockResolvedValueOnce({} as never);

    await mergeDependencyPRs(client, repoInfo, log, 0);

    expect(mockClient.rest.pulls.merge).toHaveBeenCalledTimes(2);
    expect(mockClient.rest.pulls.merge).toHaveBeenLastCalledWith({
      owner: 'le-owner',
      repo: 'le-repo',
      pull_number: 2,
    });
    expect(log).toHaveBeenCalledWith(
      'Skipping #1 because it is no longer mergeable: Pull Request has merge conflicts',
    );
  });

  it('should use a separate merge client when provided', async () => {
    jest.useFakeTimers({ now: new Date('2022-06-27T00:00:00.000Z') });

    const mergeClient = {
      rest: {
        pulls: {
          merge: jest.fn<Octokit['rest']['pulls']['merge']>(),
        },
      },
    } as unknown as Octokit;

    mockClient.graphql.mockResolvedValueOnce({
      repository: {
        pullRequests: {
          nodes: [
            {
              title: 'test-pr',
              number: 1,
              author: { login: 'dependabot' },
              mergeable: 'MERGEABLE',
              reviewDecision: 'APPROVED',
              changedFiles: 1,
              files: {
                nodes: [{ path: 'yarn.lock' }],
              },
              commits: {
                nodes: [
                  { commit: { statusCheckRollup: { state: 'SUCCESS' } } },
                ],
              },
            },
          ],
        },
      },
    });

    await mergeDependencyPRs(client, repoInfo, log, 0, mergeClient);

    expect(mockClient.rest.pulls.merge).not.toHaveBeenCalled();
    expect(mergeClient.rest.pulls.merge).toHaveBeenCalledWith({
      owner: 'le-owner',
      repo: 'le-repo',
      pull_number: 1,
    });
  });

  it('should merge PRs from later pages', async () => {
    jest.useFakeTimers({ now: new Date('2022-06-27T00:00:00.000Z') });

    mockClient.graphql
      .mockResolvedValueOnce({
        repository: {
          pullRequests: {
            pageInfo: {
              hasNextPage: true,
              endCursor: 'first-page',
            },
            nodes: [],
          },
        },
      })
      .mockResolvedValueOnce({
        repository: {
          pullRequests: {
            pageInfo: {
              hasNextPage: false,
              endCursor: null,
            },
            nodes: [
              {
                title: 'test-pr',
                number: 1,
                author: { login: 'renovate' },
                mergeable: 'MERGEABLE',
                reviewDecision: 'APPROVED',
                changedFiles: 1,
                files: {
                  nodes: [{ path: 'yarn.lock' }],
                },
                commits: {
                  nodes: [
                    { commit: { statusCheckRollup: { state: 'SUCCESS' } } },
                  ],
                },
              },
            ],
          },
        },
      });

    await mergeDependencyPRs(client, repoInfo, log, 0);
    expect(mockClient.graphql).toHaveBeenLastCalledWith(expect.any(String), {
      owner: 'le-owner',
      repo: 'le-repo',
      after: 'first-page',
    });
    expect(mockClient.rest.pulls.merge).toHaveBeenCalledWith({
      owner: 'le-owner',
      repo: 'le-repo',
      pull_number: 1,
    });
  });

  it('should pass the merge method when provided', async () => {
    jest.useFakeTimers({ now: new Date('2022-06-27T00:00:00.000Z') });

    mockClient.graphql.mockResolvedValueOnce({
      repository: {
        pullRequests: {
          nodes: [mockPullRequest({ author: { login: 'renovate' } })],
        },
      },
    });

    await mergeDependencyPRs(client, repoInfo, log, 0, client, {
      mergeMethod: 'squash',
    });
    expect(mockClient.rest.pulls.merge).toHaveBeenCalledWith({
      owner: 'le-owner',
      repo: 'le-repo',
      pull_number: 1,
      merge_method: 'squash',
    });
  });

  it('should not set a merge method by default', async () => {
    jest.useFakeTimers({ now: new Date('2022-06-27T00:00:00.000Z') });

    mockClient.graphql.mockResolvedValueOnce({
      repository: {
        pullRequests: {
          nodes: [mockPullRequest({ author: { login: 'renovate' } })],
        },
      },
    });

    await mergeDependencyPRs(client, repoInfo, log, 0);
    expect(mockClient.rest.pulls.merge).toHaveBeenCalledWith({
      owner: 'le-owner',
      repo: 'le-repo',
      pull_number: 1,
    });
  });

  it('should merge PRs from extra dependency authors', async () => {
    jest.useFakeTimers({ now: new Date('2022-06-27T00:00:00.000Z') });

    mockClient.graphql.mockResolvedValueOnce({
      repository: {
        pullRequests: {
          nodes: [
            mockPullRequest({ author: { login: 'backstage-goalie' } }),
            mockPullRequest({ number: 2, author: { login: 'renovate' } }),
          ],
        },
      },
    });

    await mergeDependencyPRs(client, repoInfo, log, 0, client, {
      extraAuthors: ['backstage-goalie'],
    });
    expect(mockClient.rest.pulls.merge).toHaveBeenCalledTimes(2);
    expect(mockClient.rest.pulls.merge).toHaveBeenCalledWith({
      owner: 'le-owner',
      repo: 'le-repo',
      pull_number: 1,
    });
    expect(mockClient.rest.pulls.merge).toHaveBeenCalledWith({
      owner: 'le-owner',
      repo: 'le-repo',
      pull_number: 2,
    });
  });

  it('should not merge PRs from authors that are not listed', async () => {
    jest.useFakeTimers({ now: new Date('2022-06-27T00:00:00.000Z') });

    mockClient.graphql.mockResolvedValueOnce({
      repository: {
        pullRequests: {
          nodes: [mockPullRequest({ author: { login: 'backstage-goalie' } })],
        },
      },
    });

    await mergeDependencyPRs(client, repoInfo, log, 0, client, {
      extraAuthors: ['some-other-bot'],
    });
    expect(mockClient.rest.pulls.merge).not.toHaveBeenCalled();
    expect(log).toBeCalledWith('No mergeable PRs');
  });

  it('should not merge PRs from unknown authors', async () => {
    jest.useFakeTimers({ now: new Date('2022-06-27T00:00:00.000Z') });

    mockClient.graphql.mockResolvedValueOnce({
      repository: {
        pullRequests: {
          nodes: [
            {
              title: 'test-pr',
              number: 1,
              author: { login: 'notovate' },
              mergeable: 'MERGEABLE',
              reviewDecision: 'APPROVED',
              changedFiles: 1,
              files: {
                nodes: [{ path: 'yarn.lock' }],
              },
              commits: {
                nodes: [
                  { commit: { statusCheckRollup: { state: 'SUCCESS' } } },
                ],
              },
            },
          ],
        },
      },
    });

    await mergeDependencyPRs(client, repoInfo, log, 0);
    expect(mockClient.rest.pulls.merge).not.toHaveBeenCalledWith();
    expect(log).toBeCalledWith('No mergeable PRs');
  });

  it('should not merge on Tuesdays', async () => {
    jest.useFakeTimers({ now: new Date('2022-06-28T00:00:00.000Z') });

    await mergeDependencyPRs(client, repoInfo, log, 0);
    expect(mockClient.rest.pulls.merge).not.toHaveBeenCalled();
    expect(log).toBeCalledWith(
      'Skipping auto merge because Tuesday is release day',
    );
  });

  it('should merge if multiple yarn.lock files are changed', async () => {
    jest.useFakeTimers({ now: new Date('2022-06-27T00:00:00.000Z') });

    mockClient.graphql.mockResolvedValueOnce({
      repository: {
        pullRequests: {
          nodes: [
            {
              title: 'test-pr',
              number: 1,
              author: { login: 'renovate' },
              mergeable: 'MERGEABLE',
              reviewDecision: 'APPROVED',
              changedFiles: 2,
              files: {
                nodes: [
                  { path: 'yarn.lock' },
                  { path: 'docs-ui/yarn.lock' },
                ],
              },
              commits: {
                nodes: [
                  { commit: { statusCheckRollup: { state: 'SUCCESS' } } },
                ],
              },
            },
          ],
        },
      },
    });

    await mergeDependencyPRs(client, repoInfo, log, 0);
    expect(mockClient.rest.pulls.merge).toHaveBeenCalledWith({
      owner: 'le-owner',
      repo: 'le-repo',
      pull_number: 1,
    });
    expect(mockClient.graphql).toHaveBeenCalledWith(
      expect.stringContaining('files(first: 100)'),
      expect.any(Object),
    );
  });

  it('should not merge if any changed file is not a yarn.lock', async () => {
    jest.useFakeTimers({ now: new Date('2022-06-27T00:00:00.000Z') });

    mockClient.graphql.mockResolvedValueOnce({
      repository: {
        pullRequests: {
          nodes: [
            {
              title: 'test-pr',
              number: 1,
              author: { login: 'renovate' },
              mergeable: 'MERGEABLE',
              reviewDecision: 'APPROVED',
              changedFiles: 2,
              files: {
                nodes: [
                  { path: 'yarn.lock' },
                  { path: 'package.json' },
                ],
              },
              commits: {
                nodes: [
                  { commit: { statusCheckRollup: { state: 'SUCCESS' } } },
                ],
              },
            },
          ],
        },
      },
    });

    await mergeDependencyPRs(client, repoInfo, log, 0);

    expect(mockClient.rest.pulls.merge).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith('No mergeable PRs');
  });

  it('should not merge if the changed file list is incomplete', async () => {
    jest.useFakeTimers({ now: new Date('2022-06-27T00:00:00.000Z') });

    mockClient.graphql.mockResolvedValueOnce({
      repository: {
        pullRequests: {
          nodes: [
            {
              title: 'test-pr',
              number: 1,
              author: { login: 'renovate' },
              mergeable: 'MERGEABLE',
              reviewDecision: 'APPROVED',
              changedFiles: 2,
              files: {
                nodes: [{ path: 'yarn.lock' }],
              },
              commits: {
                nodes: [
                  { commit: { statusCheckRollup: { state: 'SUCCESS' } } },
                ],
              },
            },
          ],
        },
      },
    });

    await mergeDependencyPRs(client, repoInfo, log, 0);

    expect(mockClient.rest.pulls.merge).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith('No mergeable PRs');
  });

  it('should not merge if not mergable', async () => {
    jest.useFakeTimers({ now: new Date('2022-06-27T00:00:00.000Z') });

    mockClient.graphql.mockResolvedValueOnce({
      repository: {
        pullRequests: {
          nodes: [
            {
              title: 'test-pr',
              number: 1,
              author: { login: 'renovate' },
              mergeable: 'UNMERGEABLE',
              reviewDecision: 'APPROVED',
              changedFiles: 1,
              files: {
                nodes: [{ path: 'yarn.lock' }],
              },
              commits: {
                nodes: [
                  { commit: { statusCheckRollup: { state: 'SUCCESS' } } },
                ],
              },
            },
          ],
        },
      },
    });

    await mergeDependencyPRs(client, repoInfo, log, 0);
    expect(mockClient.rest.pulls.merge).not.toHaveBeenCalled();
    expect(log).toBeCalledWith('No mergeable PRs');
  });

  it('should not merge if not approved', async () => {
    jest.useFakeTimers({ now: new Date('2022-06-27T00:00:00.000Z') });

    mockClient.graphql.mockResolvedValueOnce({
      repository: {
        pullRequests: {
          nodes: [
            {
              title: 'test-pr',
              number: 1,
              author: { login: 'renovate' },
              mergeable: 'MERGEABLE',
              reviewDecision: 'UNACCEPTABLE',
              changedFiles: 1,
              files: {
                nodes: [{ path: 'yarn.lock' }],
              },
              commits: {
                nodes: [
                  { commit: { statusCheckRollup: { state: 'SUCCESS' } } },
                ],
              },
            },
          ],
        },
      },
    });

    await mergeDependencyPRs(client, repoInfo, log, 0);
    expect(mockClient.rest.pulls.merge).not.toHaveBeenCalled();
    expect(log).toBeCalledWith('No mergeable PRs');
  });

  it('should not merge if not yarn.lock change', async () => {
    jest.useFakeTimers({ now: new Date('2022-06-27T00:00:00.000Z') });

    mockClient.graphql.mockResolvedValueOnce({
      repository: {
        pullRequests: {
          nodes: [
            {
              title: 'test-pr',
              number: 1,
              author: { login: 'renovate' },
              mergeable: 'MERGEABLE',
              reviewDecision: 'APPROVED',
              changedFiles: 1,
              files: {
                nodes: [{ path: 'darn.lock' }],
              },
              commits: {
                nodes: [
                  { commit: { statusCheckRollup: { state: 'SUCCESS' } } },
                ],
              },
            },
          ],
        },
      },
    });

    await mergeDependencyPRs(client, repoInfo, log, 0);
    expect(mockClient.rest.pulls.merge).not.toHaveBeenCalled();
    expect(log).toBeCalledWith('No mergeable PRs');
  });

  it('should not merge unless all checks are green', async () => {
    jest.useFakeTimers({ now: new Date('2022-06-27T00:00:00.000Z') });

    mockClient.graphql.mockResolvedValueOnce({
      repository: {
        pullRequests: {
          nodes: [
            {
              title: 'test-pr',
              number: 1,
              author: { login: 'renovate' },
              mergeable: 'MERGEABLE',
              reviewDecision: 'APPROVED',
              changedFiles: 1,
              files: {
                nodes: [{ path: 'yarn.lock' }],
              },
              commits: {
                nodes: [
                  { commit: { statusCheckRollup: { state: 'PROCESSING' } } },
                ],
              },
            },
          ],
        },
      },
    });

    await mergeDependencyPRs(client, repoInfo, log, 0);
    expect(mockClient.rest.pulls.merge).not.toHaveBeenCalled();
    expect(log).toBeCalledWith('No mergeable PRs');
  });
});
