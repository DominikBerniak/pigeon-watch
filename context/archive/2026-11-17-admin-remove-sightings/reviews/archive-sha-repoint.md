# Archive SHA repoint

## 2026-11-30

- **Target**: `origin/main` (github.com/DominikBerniak/pigeon-watch), snapshot `ae6d1df461543549682f550035e85d56f4804601`.
- **Integration commit**: `ae6d1df` "Admin removes sightings (S-10) (#41)". This is the squash merge of https://github.com/DominikBerniak/pigeon-watch/pull/41, merged 2026-11-27T13:08:08Z.
- **Evidence**: the PR commit list is `df5fd76`, `7110820`, `4b0f2b3`, `3882e51`, `e001958`, `34b3f23`, `93270fe`. `git diff --quiet 93270fe ae6d1df` exits 0, so the squash tree is identical to the PR head. None of the old SHAs is an ancestor of the target, and `ae6d1df` is.
- **Scope**: the whole implementation of the change, phases 1–5 plus the implementation-review fixes. Row 5.4 already pointed at `ae6d1df` and was left unchanged.
- **Decision**: the user approved "Update and archive" on 2026-11-30.

| Row ID | Old suffix (resolved OID) | New SHA |
| --- | --- | --- |
| 1.1–1.7 | `df5fd76` (df5fd76f40804e81d8c221e8d4366f0be4f582d7) | `ae6d1df` |
| 2.1–2.6 | `7110820` (71108201d072b488554e8689ba021c9a9eed7908) | `ae6d1df` |
| 3.1–3.5 | `4b0f2b3` (4b0f2b3cbae9704ce2ed6873a538af84218d86a8) | `ae6d1df` |
| 4.1–4.6 | `3882e51` (3882e5100bc76fcbf2e473a92bf986ccb12ec6ed) | `ae6d1df` |
| 5.1–5.3 | `e001958` (e00195827f0cb244fa8d9fc30945fac841a6710f) | `ae6d1df` |

Affected rows: 27.
