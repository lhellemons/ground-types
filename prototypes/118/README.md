# PROTOTYPE #118 — accumulating fan-ins against the shipped `collect`

Throwaway probe for
[#118](https://github.com/lhellemons/ground-types/issues/118). Nothing here
is part of the library: `src/` never imports it.

    prototypes/118/run.sh

The script typechecks the files against the checked-out `src/`, then runs the
type probes (`probe.test-d.ts`) and the runtime probes (`probe.runtime.ts`).

| File            | What                                                                                                                  |
| --------------- | --------------------------------------------------------------------------------------------------------------------- |
| `example.ts`    | What the owner was shown, corrected in review: `collect` today, `collectAll`, the same by hand, and keeping the valid |
| `accumulate.ts` | The candidates: `collectAll` nested, `collectAll` flat with paths, and `collectValid`                                 |
| `domain.ts`     | An invented booking domain the example is built on                                                                    |

Outcome: neither `collectAll` nor `collectValid` ships for now. The decision and the
measurements are in ADR 0001's 2026-12-13 amendment (#118).
