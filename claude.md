# My World — Project Development Rules

## Project Preservation

This is an existing, working Three.js portfolio project.

NEVER rebuild the project from scratch.

NEVER replace the entire project architecture for a small revision.

Always modify the existing source files in place.

## Targeted Editing Rules

1. Inspect only the files relevant to the requested task.
2. Identify the exact functions or sections that need changes.
3. Modify only those functions or sections.
4. Preserve unrelated code and existing working features.
5. Do not create new files unless absolutely necessary.
6. Do not duplicate existing functionality.
7. Do not rewrite existing tests unless the requested behavior requires it.
8. Do not regenerate package.json or package-lock.json unless dependencies actually need changing.
9. Never delete existing project files without explicit approval.

## Before Editing

For small changes:
- Briefly identify the files that need modification.
- Explain the intended minimal changes.
- Then proceed without unnecessary architectural exploration.

For large changes:
- Present a plan first.
- Wait for approval before modifying files.

## Testing

1. Run relevant targeted tests first.
2. Run the full unit suite after meaningful changes.
3. Run relevant E2E tests.
4. Run the production build.
5. Never weaken assertions simply to make tests pass.

## Efficiency

- Avoid unnecessary file reads.
- Avoid repeating completed investigations.
- Do not create temporary test projects.
- Do not perform unrelated refactoring.
- Do not reformat entire files for small changes.
- Keep responses and command output concise.

## Project Integrity

Preserve:
- Three.js architecture.
- Infinite corridor system.
- YAML-driven project configuration.
- Existing camera and interaction systems.
- Existing Auto/Manual behavior.
- Existing visual design decisions.

The existing project is the source of truth. Extend it; do not replace it.