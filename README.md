# Blindspot

**What does your team know that you don't?** Blindspot is a Jira decision room for cross-functional teams. Contributors record independent assessments, reveal which evidence each person cited, revise choices that breach confirmed constraints, and publish the approver's decision to Confluence.

Use the [installation and judge walkthrough](docs/judges.md) to try the European launch, the archive scenario or a room of your own. See the [release verification](docs/verification.md) for installed tests, evaluation results, usage measurements and limitations.

## Architecture

| Component | Responsibility |
| --- | --- |
| React Custom UI in a Jira project page | Room creation, independent review, evidence inspection, round-by-round Map, comparison and publication preview |
| Forge resolver and service | Trusted caller and project context, DACI roles, source access, authorized reads and writes, idempotent operations |
| Deterministic domain module | Criteria with metric, scope, period and unit, typed comparisons, decimal sums, immutable alternative versions, submissions and approval |
| Forge hosted storage | Per-installation records, revision-checked transactions, room directory, short-lived discovery receipts and monthly counters |
| Atlassian adapters | Curated Teamwork Graph project discovery, Jira native relationships and linked pages, current Confluence content, Jira work creation and Confluence publication |
| Blindspot Review Companion | Read-only Rovo action using the signed-in participant's room projection and evaluation |

The Map counts explicit references. A blank cell means no recorded reference. Review text stays sealed on the server until the driver reveals the round. The driver can reveal an incomplete round explicitly. Only the designated approver can approve a choice and authorize publication. A changed source invalidates the current check. A blocked or unresolved choice requires an explicit exception.

## Install and operate

An administrator can install the distributed production app in Jira and Confluence on the same site. Jira is the entry point. The examples and decision publication require Confluence. Users need access to the Jira project and the relevant source pages. Follow-up creation uses the caller's Jira permissions and the selected issue type's required-field metadata. Published page prose is reviewed for its destination audience.

For source development, use Node 24, npm, an authenticated Forge CLI and access to the registered app. The tested CLI was 16.0.0. Build the Custom UI before linting or deploying. The app needs no external service or model key.

```sh
npm ci
npm run check
forge lint
forge deploy --environment development
forge install --environment development --site YOUR-SITE.atlassian.net --product jira
forge install --environment development --site YOUR-SITE.atlassian.net --product confluence
```

The existing manifest identifies the shared Blindspot app. For an independently owned fork, register a separate Forge app. Production operators can pause room operations by setting `BLINDSPOT_PAUSED=1` in the affected Forge environment and redeploying. Clear the variable and redeploy to resume.

## Scope

- Each project supports 24 rooms. Each room supports 12 people including the driver, eight alternatives, 12 versions per alternative, 12 criteria, 32 passages, 16 concerns and ten review rounds. Stored room payloads are limited to 94,000 bytes.
- Structure is confirmed by people. Numeric values, compatible units, dates, flags and exact categories are supported. Missing, stale or incompatible evidence leaves a result unknown. Feasibility applies to the confirmed hard criteria. It is not a probability of success.
- Jira REST and Confluence browsing remain available when Graph returns no usable results. Discovery identifies the origin for each selection. Rovo is optional. No external model, MCP server, scheduled job or polling loop is required.
- The source inspector supports bounded paragraphs and headings from Jira descriptions and published Confluence pages. The room can preserve a historical excerpt only for a viewer who still has source access.
- Fictional participants appear only in clearly labeled examples. Real rooms use Atlassian identities. The application controls access to stored reviews and cannot control discussions outside it.

See the [privacy notice](docs/privacy.md) for stored data and access.
