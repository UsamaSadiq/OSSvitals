"""The GraphQL the collector sends. One repository query carries everything but tags and commit authors,
which page on their own."""
from __future__ import annotations

TREE = "... on Tree { entries { name type } }"
TEXT = "... on Blob { text }"

REPOSITORY = f"""
query ($owner: String!, $name: String!) {{
  repository (owner: $owner, name: $name) {{
    nameWithOwner description homepageUrl createdAt pushedAt isArchived isFork
    licenseInfo {{ name nickname spdxId }}
    repositoryTopics (first: 20) {{ nodes {{ topic {{ name }} }} }}
    defaultBranchRef {{ name target {{ ... on Commit {{ statusCheckRollup {{ state }} }} }} }}
    root: object (expression: "HEAD:") {{ {TREE} }}
    dotGithub: object (expression: "HEAD:.github") {{ {TREE} }}
    docs: object (expression: "HEAD:docs") {{ {TREE} }}
    workflows: object (expression: "HEAD:.github/workflows") {{ {TREE} }}
    dependabotYml: object (expression: "HEAD:.github/dependabot.yml") {{ {TEXT} }}
    dependabotYaml: object (expression: "HEAD:.github/dependabot.yaml") {{ {TEXT} }}
    packageJson: object (expression: "HEAD:package.json") {{ {TEXT} }}
    openIssues: issues (states: OPEN) {{ totalCount }}
    openPullRequests: pullRequests (states: OPEN) {{ totalCount }}
    oldestOpenPullRequest: pullRequests (states: OPEN, first: 1, orderBy: {{field: CREATED_AT, direction: ASC}}) {{
      nodes {{ createdAt }}
    }}
    goodFirstIssue: label (name: "good first issue") {{ issues (states: OPEN) {{ totalCount }} }}
    issues (first: 100, orderBy: {{field: CREATED_AT, direction: DESC}}) {{
      nodes {{
        createdAt closedAt state authorAssociation
        author {{ __typename login }}
        comments (first: 10) {{ nodes {{ createdAt author {{ __typename login }} }} }}
      }}
    }}
    pullRequests (first: 100, orderBy: {{field: CREATED_AT, direction: DESC}}) {{
      nodes {{
        createdAt mergedAt state authorAssociation
        author {{ __typename login }}
        comments (first: 20) {{ nodes {{ createdAt author {{ __typename login }} }} }}
        reviews (first: 10) {{ nodes {{ createdAt author {{ __typename login }} }} }}
      }}
    }}
  }}
}}
"""

BLOB_TEXT = f"""
query ($owner: String!, $name: String!, $expression: String!) {{
  repository (owner: $owner, name: $name) {{ object (expression: $expression) {{ {TEXT} }} }}
}}
"""

TREE_ENTRIES = f"""
query ($owner: String!, $name: String!, $expression: String!) {{
  repository (owner: $owner, name: $name) {{ object (expression: $expression) {{ {TREE} }} }}
}}
"""

TAGS = """
query ($owner: String!, $name: String!, $after: String) {
  repository (owner: $owner, name: $name) {
    refs (refPrefix: "refs/tags/", first: 100, after: $after, orderBy: {field: TAG_COMMIT_DATE, direction: DESC}) {
      pageInfo { hasNextPage endCursor }
      nodes { target { __typename ... on Commit { committedDate } ... on Tag { tagger { date } } } }
    }
  }
}
"""

COMMIT_AUTHORS = """
query ($owner: String!, $name: String!, $since: GitTimestamp!, $after: String) {
  repository (owner: $owner, name: $name) {
    defaultBranchRef { target { ... on Commit {
      history (first: 100, since: $since, after: $after) {
        pageInfo { hasNextPage endCursor }
        nodes { author { email } }
      }
    } } }
  }
}
"""

ORGANIZATION = """
query ($login: String!) { repositoryOwner (login: $login) { __typename login } }
"""
