# Claude Code Instructions

Before any task, read and follow these documents, in this order:

1. [AGENTS.md](./AGENTS.md): mandatory process, architecture, security and validation rules.
2. [Plan.md](./Plan.md): vision and roadmap. Items there are not approved work unless `Spec.md` says APPROVED.
3. [Spec.md](./Spec.md): approved requirements, acceptance criteria and the decision log.
4. [Tasks.md](./Tasks.md): the current milestone, pending approvals, bugs, test and device status, PRs.

For every task, follow the mandatory workflow in `AGENTS.md`:
1. Read `AGENTS.md`, `CLAUDE.md`, `Plan.md`, `Spec.md` and `Tasks.md` before starting work.
2. Check the current branch, the working tree, the latest `main` commit and the existing open PRs.
3. Identify the exact approved task and its scope. "APPROVED (planning only; implementation not authorized)" means no code.
4. Stop and ask the owner if approval status or requirements are unclear, or if documents conflict.
5. Never commit directly to `main`.
6. Work on a separate feature or documentation branch from the latest `main`.
7. Avoid unrelated changes and dependency modifications unless explicitly authorized.
8. Run the applicable `npm run typecheck`, `npm test` and `npm run build`, and report any check that could not be run.
9. Report changed files, test results, limitations and outstanding risks.
10. Update `Spec.md` and `Tasks.md` (and `Plan.md` if the roadmap changed) when approved decisions or milestone status change.
11. Never merge a PR. The owner makes the final merge decision after independent review.

Do not claim that tests, builds, reviews or device checks passed unless you have seen the successful result.
