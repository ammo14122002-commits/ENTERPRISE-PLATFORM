# Controlled Project Execution Governance — Documentation Alignment

Act as a Principal Software Architect, Senior Software Engineer, and Engineering Governance Specialist with more than 20 years of experience designing and maintaining complex enterprise software platforms.

Your task is to carefully align the project's execution-governance documentation so that Claude Code follows the approved project roadmap while executing only one explicitly authorized task at a time.

This is a **documentation-only governance task**. Do not implement application features or modify source code.

## 1. Mandatory Initial Inspection — No Editing Yet

Before changing anything:

1. Inspect the current Git branch and working tree.
2. Run and review:
   - `git status`
   - `git diff`
   - `git diff --cached`
3. Identify the current local HEAD commit.
4. Inspect the configured Git remotes and determine whether the local branch is behind, ahead of, or diverged from its remote tracking branch.
5. Read the actual local versions of:
   - `CLAUDE.md`
   - `CURRENT_STATUS.md`
   - `NEXT_ACTION.md`
6. Inspect the authoritative roadmap and relevant documents under `docs/`.
7. Compare the local versions with the corresponding GitHub versions when remote access is available.

The GitHub repository is:

`ammo14122002-commits/ENTERPRISE-PLATFORM`

Do not assume local files match GitHub.

If remote access is unavailable, explicitly report this limitation. Never claim that remote files were reviewed when they were not.

## 2. Establish the Documentation Responsibilities

The documentation must have clearly separated responsibilities:

### A. `docs/` — Authoritative Project Requirements and Plans

This directory is the reference for:

- Business requirements and approved specifications.
- Architecture and technical decisions.
- Project constraints and boundaries.
- Phase objectives and approved scope.
- Acceptance criteria.
- Dependencies and documented implementation plans.

Claude must inspect the relevant documents before starting a task.

Do not treat numbered analysis documents as an execution sequence unless the project explicitly defines them as such.

Do not invent a master roadmap or execution order that does not exist.

### B. `CURRENT_STATUS.md` — Actual Project State

This file must accurately record:

- What has actually been implemented.
- What has been verified.
- Exact test and build results, including execution context where relevant.
- Partially completed work.
- Outstanding gaps.
- Blockers and unresolved decisions.

Never convert an implementation claim into a verified result without evidence.

Preserve relevant historical information where appropriate. Do not silently erase or rewrite historical records.

### C. `NEXT_ACTION.md` — One Authorized Execution Task

This file must clearly identify:

- The single task currently authorized for execution.
- Its source in the approved project documentation.
- Priority and dependencies.
- Exact scope.
- Acceptance criteria.
- Required targeted verification.
- Current blockers, if any.

It may document subsequent approved roadmap tasks for planning purposes, but these must be clearly distinguished from the currently authorized task.

A listed future task is NOT automatically authorized for execution.

### D. `CLAUDE.md` — Permanent Operating Rules

This file defines Claude's execution boundaries, engineering standards, verification requirements, documentation responsibilities, and communication rules.

It must not conflict with the other project documents.

## 3. Mandatory Controlled Execution Model

Replace the current unrestricted autonomous continuation model with the following execution lifecycle:

**READ → INSPECT → PLAN → IMPLEMENT ONE AUTHORIZED TASK → REVIEW → TEST → VERIFY → UPDATE DOCUMENTATION → STOP**

The rules must be explicit:

1. At the beginning of every session, read `CLAUDE.md`, `CURRENT_STATUS.md`, and `NEXT_ACTION.md`.
2. Inspect the relevant roadmap, specifications, architecture documents, and source code for the selected task.
3. Verify the actual repository state before relying on previous reports.
4. Execute only the single task explicitly authorized by the project owner.
5. Do not automatically begin another task after completing the current task.
6. Do not interpret a roadmap, phase list, or future-task list as permission to execute every listed task.
7. After completing the authorized task, update the required tracking documentation accurately.
8. Review the final changes and verification evidence.
9. Produce a concise completion report in Arabic.
10. STOP and wait for the project owner's explicit authorization before beginning another task.

If the currently authorized task is unclear, contradictory, already completed, or blocked by an unresolved owner decision, do not guess. Report the issue and wait for clarification.

## 4. Engineering Execution and Verification Rules

The permanent instructions must preserve these requirements:

- Investigate the root cause before implementing a fix.
- Keep changes strictly within the authorized task's scope.
- Do not introduce unrelated refactoring or additional features.
- Complete all required implementation changes before running the final targeted verification.
- Do not run tests after every small edit.
- Run the relevant tests once after implementation is complete, unless a specific diagnostic command is necessary to investigate a genuine blocker.
- Do not run the full monorepo test suite unless technically necessary and explicitly authorized.
- Fix relevant failures rather than suppressing them.
- Preserve production-grade security, maintainability, and scalability.
- Never fabricate test results or claim unverified behavior is verified.

## 5. Conflict Resolution and Safety

If `CLAUDE.md`, `CURRENT_STATUS.md`, `NEXT_ACTION.md`, the roadmap, or other authoritative documents disagree:

1. Identify the exact conflicting statements.
2. Inspect the actual repository and available evidence.
3. Determine whether the conflict is caused by outdated documentation, incomplete implementation, or an unresolved owner decision.
4. Do not silently choose whichever instruction permits more work.
5. Do not invent owner approval.
6. Preserve the conflict and its implications in the report if it cannot be safely resolved.

The project owner's explicit authorization takes precedence over automatic task progression.

## 6. Documentation Changes — Strict Scope

The intended files are:

- `CLAUDE.md`
- `CURRENT_STATUS.md`
- `NEXT_ACTION.md`

You may inspect other files under `docs/` to establish authoritative requirements and task order.

Do not modify source code, package files, migrations, tests, application configuration, or unrelated documentation.

Do not create a new roadmap, task tracker, or duplicate governance document.

Do not rewrite entire tracking files merely for stylistic consistency.

Make the smallest coherent documentation changes necessary to establish the controlled execution model.

Preserve existing approved project requirements, architecture decisions, historical evidence, phase definitions, and legitimate outstanding tasks.

Do not arbitrarily mark tasks completed, verified, approved, or authorized.

If an existing inconsistency cannot be resolved from repository evidence, record it as unresolved instead of inventing a correction.

## 7. Acceptance Criteria

The task is complete only when all of the following are satisfied:

1. `CLAUDE.md` no longer authorizes automatic progression to another task.
2. `CLAUDE.md` clearly enforces one explicitly authorized task at a time.
3. `docs/` remains the authoritative reference for requirements, architecture, and approved plans.
4. `CURRENT_STATUS.md` records actual implementation and verification evidence without unsupported claims.
5. `NEXT_ACTION.md` clearly distinguishes the current authorized task from future planned tasks.
6. A completed task results in an explicit STOP and owner-review requirement.
7. Conflicting instructions and historical inconsistencies are not silently concealed.
8. No unrelated project files are modified.
9. Existing local user changes are preserved.
10. No commit, push, release, or deployment is performed.

## 8. Final Review and Reporting

After completing the documentation changes:

- Review the complete diff of all modified files.
- Run `git status`.
- Run `git diff` and `git diff --check`.
- Perform a final consistency review across all three files.
- Run only documentation-specific validation if the repository provides an applicable check.
- Do not run application builds or the full test suite for this documentation-only task.

Report in Arabic:

1. The root cause of the governance conflict.
2. Every modified file and the reason for each modification.
3. How the new execution lifecycle works.
4. Any unresolved contradictions or missing authoritative information.
5. Verification results, classified as:
   - VERIFIED
   - NOT VERIFIED
   - BLOCKED
6. The exact Git status and whether local changes were preserved.

Do not commit or push.

**FINAL AND ABSOLUTE STOP CONDITION:**

This task concerns documentation governance only.

After completing and reviewing the documentation changes, STOP IMMEDIATELY.

Do not begin any application security task, Phase 2 task, roadmap task, or any other implementation task.

Wait for the project owner's review and explicit authorization.