# SOLINA — Execution Checklist

Legend: [x] implemented or deployed; [ ] not yet implemented or not yet verified in a live browser/device.

## Core meeting experience
- [x] Character-first meeting screen; removed camera, face-recognition, guest and command-dashboard demos.
- [x] Voice-first controls with optional text entry and conversation transcript.
- [x] Solina only; legacy dual-persona identity removed.
- [x] Animated Solina audio orb and live speech-reactive waveform are the active character presentation.

## Supabase connection and authentication
- [x] Configure the public Supabase project URL and publishable key in the client; no service-role key is exposed.
- [x] Replace anonymous auto-login with a persistent email/password login for the one existing owner account.
- [x] Add a full-screen owner login gate and a sign-out control in settings.
- [x] Reject every non-owner Auth identity in the UI and again in the backend; no invite codes are active.
- [x] Enforce the exact owner Auth user ID inside the Edge Function.
- [ ] Disable new user sign-ups in Supabase Auth settings (dashboard toggle still required).
- [x] Create NOVA-owned provider/model/preference tables with RLS enabled.
- [x] Add owner-only RLS policies for provider keys, models, preferences and the memory table.
- [x] Keep one unified owner-scoped personal-items table for explicit notes, reminders, alarms and tasks.
- [x] Add Vault-backed secret storage/retrieval SQL functions callable only by service_role.
- [x] Deploy `nova-ai` Edge Function; latest inspected live deployment is ACTIVE version 161 (confirmed 2026-12-27) and validates the bearer session with Supabase Auth. The live `index.ts` and `memory-graph.js` still differ from `main`; current repository memory-hardening changes are not live until an authorized deployment and parity verification.
- [x] Commit the deployed Edge Function source and the applied SQL migration history under `supabase/`.
- [x] Add multiple provider-key records, server-side model discovery, per-model enable/disable, and automatic fallback across enabled models.
- [x] Add provider dropdown presets for Gemini, OpenRouter, OpenAI, Claude/Anthropic and custom OpenAI-compatible endpoints.
- [x] Add native Gemini and Anthropic model-list and chat adapters.
- [x] Auto-discover models immediately after saving a new provider key.
- [x] Connect voice/text chat requests to the authenticated `nova-ai` endpoint.
- [ ] Test owner login and persistent session restoration in the deployed app.
- [ ] Disable Supabase sign-ups and verify a different email cannot create an account.
- [ ] Test the complete add Gemini key → auto-discover models → chat flow with a real key.
- [ ] Test real Gemini, OpenRouter, OpenAI and Anthropic keys where available; confirm model fallback with intentionally invalid/disabled models.
- [x] Enforce a single owner account at the Edge Function even if someone creates a separate Auth identity.
- [x] Create the owner-only persistent memory table with RLS.
- [x] Add a server-side per-action rate limiter for chat, provider creation, model sync, model toggles and provider listing.
- [x] Connect explicit note capture and recall to `nova_personal_items`, including timestamps, provenance and categories for projects, decisions, open tasks and reference numbers.
- [x] Inject relevant saved notes and owner profile facts into chat context without loading the entire archive.
- [x] Persist user/assistant messages and conversations under the owner account; list, reopen and search historical conversations.
- [x] Add archive recall by relative Cairo date, explicit date and requested hour.
- [ ] Upgrade archive search from bounded keyword matching to semantic/vector retrieval after a cost/latency review.
- [ ] Add safe provider-key deletion/rotation and Vault secret cleanup.
- [ ] Add manual preferred-model selection and model-specific capability filters.
- [ ] Enable Supabase leaked-password protection in Auth settings.
- [ ] Disable anonymous sign-ins as well as public sign-ups.
- [ ] Enroll owner TOTP MFA and consider AAL2 enforcement for sensitive actions.


## Supabase cleanup and preservation
- [x] Inventory current public tables, row counts, RLS policies, Edge Functions, Storage bucket/object count, Auth user, migrations and Vault extension.
- [x] Preserve the existing Supabase project, owner Auth user and migration history.
- [x] Preserve potentially reusable AI router, model sync, memory and conversation infrastructure pending dependency review.
- [ ] Complete dependency mapping of all legacy SULY tables and 11 pre-existing Edge Functions.
- [ ] Remove only confirmed-unused legacy resources after a final itemized review.
- [ ] Remove the old `suly-media` bucket and its one object using the supported Storage API only after verifying the object is no longer needed.
- [ ] Review the three pre-existing RLS-enabled tables with no policies and decide their intended server-only access model.

## Security and verification
- [x] API provider secrets are never written to browser storage, source code, or GitHub.
- [x] Provider secrets are stored in Supabase Vault; secret read/write RPCs are restricted to service_role.
- [x] Edge Function verifies the signed-in owner and scopes provider/model operations to that owner.
- [x] Enforce bounded request bodies and strict chat message validation.
- [x] Restrict built-in provider presets to official API hostnames; custom endpoints are explicitly trust-based.
- [x] Restrict CORS to the production GitHub Pages origin.
- [x] Add a Content Security Policy to the frontend.
- [x] Add Node syntax and repository smoke checks to CI; Pages deploy waits for checks.
- [ ] Run live integration tests for authentication, CORS, Vault writes/reads, provider model discovery and chat.
- [x] Verify NOVA RLS policies and grants; no public-schema tables were found with RLS disabled.
- [x] Verify Vault RPC execute grants are limited to service_role/postgres.
- [ ] Perform browser E2E tests and real provider-key tests.
- [x] Verify the latest GitHub Actions syntax/smoke-check, build and Pages deployment jobs.
- [ ] Verify the live browser console and microphone/WebGL behavior on Android Chrome.
- [x] Re-run Supabase security and performance advisors after NOVA hardening.
- [ ] Enable leaked-password protection if available and disable public sign-ups.

## Repository operating rules
- Work only on the existing `main` branch and one existing repository copy.
- Never create branches, forks, clones, mirrors, worktrees, or duplicate repositories without Islam's prior explicit permission.
- Never delegate work to another agent on another branch/copy.
- Do not claim a test, build, deployment, or live integration succeeded unless it was actually verified.
- Do not destructively delete existing Supabase resources without an itemized dependency review and explicit owner approval.

- [x] Add adaptive multi-agent orchestration: simple chat stays single-model; complex tasks use two concurrent independent workers and a synthesis pass with safe fallback.
- [ ] Add a permissioned tool registry so the agent can plan and call search, memory, task, calendar and device capabilities instead of relying only on frontend pre-processing.
- [ ] Add user-configurable model roles, concurrency/cost limits and per-task execution traces.
- [ ] Add end-to-end owner-session tests using two real enabled providers, including one-provider failure and synthesis fallback.


## SOLINA personal-assistant roadmap (2026-11-28)

The approved product direction and complete phased plan are documented in [SOLINA_PERSONAL_ASSISTANT_PLAN.md](SOLINA_PERSONAL_ASSISTANT_PLAN.md).

- [x] Record the current product boundary: lightweight Alexa-like personal assistant; coding-agent behavior is deferred.
- [x] Audit existing conversation archive, owner memory, personal items, reminder/alarm parser, Android scheduling bridge, live search, model routing, and CI.
- [x] Phase 1 initial pass: compact the client prompt and avoid unnecessary archive-search round trips for ordinary date mentions and saved-note recall.
- [x] Phase 1 automated coverage: topic changes, follow-ups, past-conversation recall vs saved-memory recall, current-topic priority, explicit archive-search gating, and message-count/budget trim integrity are covered by regression checks.
- [ ] Phase 1 remaining: live conversation and speech-transcript tests on the owner's device.
- [x] Phase 2 implementation: exact Arabic memory capture/recall, spoken-number references, deduplication, no-guess fallback, date/time filtering, safe correction history, and selective retrieval. [Owner-device end-to-end confirmation remains pending.]
- [x] Phase 3 code pass: named weekdays and next-week dates, Arabic title cleanup, AM/PM clarification, safe cancellation confirmation, account persistence checks, and native scheduling guards.
- [ ] Phase 3 remaining: owner-device tests for notifications, exact alarms, permission recovery, reboot/time-zone restore, snooze, completion and cancellation.
- [x] Phase 4 baseline: server-side live search, source URLs/snippets, prayer-time lookup, and request routing are present and regression-checked.
- [ ] Phase 4 remaining: live source-quality checks and research-summary verification across current topics.
- [ ] Phase 5: implement durable public GitHub workflow monitoring with deduplicated notifications; foreground-only first.
- [x] Phase 6 baseline: provider-call timing is logged without recording prompts or credentials; single-model vs bounded multi-agent routing is enforced.
- [ ] Phase 6 remaining: end-to-end first-response latency, token/request counts, bundle-size budget, and reliability dashboard.
- [ ] Future: desktop companion and physical desk device; not part of current release.


## Conversation async safety regression (2026-11-29)
- [x] Await the asynchronous instant social/greeting reply before displaying, saving, or speaking it; prevents Promise objects from leaking into conversation text and `.trim()` persistence.
- [x] Add source regression assertions for awaited greeting handling and the former unawaited pattern.
- [ ] Verify the complete regression workflow after this fix; repository CI has not yet confirmed this commit.


## Natural conversation and stale client cache — 2026-11-29
- [x] Remove canned greeting shortcuts on client and server; greetings and casual conversation now use the normal AI chat route.
- [x] Bump web app script cache key to force refresh of previously cached app.js.
- [x] Add regressions for natural routing and cache-key refresh.
- [x] GitHub Actions run 1816 verified repository syntax/regression checks and Pages build/deploy/published bundle. Live Edge Function version 148 was checked; deployment of newer repository changes and spoken device tests remain pending.


## Conversation-quality and conditional-reminder batch
- [x] Add one shared response-quality policy for intent distinction, factual uncertainty, source-grounded web research, finance terminology, personal-memory honesty, and truthful task confirmations.
- [x] Inject the policy into normal chat turns and add regression assertions.
- [x] Add a semantic-planner rule that distinguishes product brainstorming from immediate actions.
- [x] Add phrase-triggered reminder parsing and persistence in existing owner-scoped personal-item metadata, without a new table or paid service.
- [x] Trigger a saved phrase reminder in a later conversation turn and ask for explicit completion confirmation.
- [x] Add regression fixtures for the original reminder-discussion misclassification and the conditional-reminder phrase.
- [x] GitHub Actions run 1816 passed repository checks and Pages build/deploy/verify. The separate Railway status context still reports failure and is not part of the Pages workflow.
- [ ] Build the Android APK and verify the spoken alarm lifecycle on a real device, including Arabic TTS availability, speech recognition handoff, repeated prompts, stop/acknowledgement, and ringtone fallback. This uses the Android system voice, not the selected cloud TTS provider.
- [ ] Verify the phrase-triggered reminder on the owner's Android device, including trigger matching, completion after saying "لسه", unrelated conversation between trigger and completion, and cancellation. It requires SOLINA to be open and receiving speech/text; it is not an always-on background listener.


## Android reminders and memory reliability — 2026-11-29
- [x] Separate Android reminders from wake-up alarms: due reminders post standard native notifications and no longer start alarm audio or force a full-screen alarm activity.
- [x] Keep explicit wake-up alarms on the dedicated AlarmManager alarm-clock and playback path.
- [x] Cancel all pending reminder stages, including hourly follow-ups, when a reminder is completed from its Android notification.
- [x] Add regression assertions for notification-only reminders, exact scheduling, snooze, completion cleanup, and exact-alarm permission checks.
- [x] Add a deterministic, exact-word/number memory recall fallback when semantic ranking fails or returns no valid candidate IDs; it returns no result rather than guessing when nothing matches.
- [x] Add regression fixtures for distinctive-word recall, Arabic spoken-digit recall, no-match behavior, and vague recall without identifying terms.
- [x] Deploy the updated `nova-ai` Edge Function; verified active version 148 includes the memory fallback.
- [x] GitHub Actions Pages run 1816 and Android run 858 both execute the repository regression/syntax checks successfully; Pages run 1816 also verified deployment. This is workflow verification, not a separate local `npm test` run.
- [ ] Build and install the updated Android APK; verify reminder notification behavior with the app closed, notification permission denied/granted, exact-alarm permission, snooze, completion, cancellation, reboot, and time-zone changes.
- [ ] Verify memory save/recall/correction/deletion with the owner's real session and existing saved data; automated regression assertions have been added but not yet executed in this environment.


- [x] Add a user-requested pinned Android home-screen shortcut; tapping it dispatches a start-listening event after SOLINA finishes loading.
- [x] Make due reminders open the native full-screen SOLINA voice activity, play the alarm sound, and speak the reminder title.
- [x] Add Arabic spoken completion and snooze commands; snoozing preserves the reminder and schedules a 10-minute follow-up.
- [x] Keep early reminder notices as ordinary notifications; only due/follow-up reminders use the voice alarm experience.
- [ ] Build and install the new APK, approve the pinned shortcut, and verify speech recognition/TTS/full-screen behavior on a real Android device.


## Partial memory deletion fail-closed confidence — 2026-11-30
- [x] Added a shared validator for partial fact deletion: semantic confidence must be finite and at least 0.55; selected indexes are integer-checked, deduplicated, and bounded by graph size. Invalid or missing confidence returns no selection and requires clarification.
- [x] Added regression cases for valid/deduplicated indexes, threshold behavior, low/missing/malformed confidence, and empty graphs.
- [x] GitHub Actions Pages run 1816 and Android run 858 verified the repository checks; Pages build/deploy/published-bundle verification also passed.
- [ ] The new confidence guard is not deployed to the live Edge Function. Real owner-account partial-deletion verification remains pending.


## Context-window trim integrity — 2026-12-01
- [x] Budget-based conversation trimming now removes a leading assistant reply if its user turn was trimmed, preserving a user-first retained window.
- [x] Added regression fixture with an oversized dialogue and assertions that the leading role is `user` and the latest user turn survives.
- [ ] Verify GitHub Actions after the main-branch push; this connector can read commit/status contexts but does not expose push workflow-run listing, and local repository `npm test` was not run.


## Conversation continuity and archive-cost guard — 2026-12-02
- [x] Extracted explicit historical-reference detection; short follow-ups stay on recent turns; explicit requests to repeat an earlier answer continue to retrieve the durable transcript.
- [x] Separated capability-planning triggers from conversation continuation; explicit saved-memory recall and action/search requests still use the planner, while ordinary continuation and archive-only recall do not.
- [x] Preserve a user-first dialogue window after both the 23-message cap and character-budget trimming; regression fixtures cover both boundaries.
- [x] Refresh web and Android WebView cache keys for the updated context routing.
- [x] CI verified on code commit `bae7114e1391f9ae12598481990e3fc1e4111569`: [Pages run 46858105606](https://github.com/eslammohamedk123450-netizen/cood-robots/actions/runs/46858105606) passed check/build/deploy/verify; [Android run 46858105661](https://github.com/eslammohamedk123450-netizen/cood-robots/actions/runs/46858105661) passed regression checks, debug APK build, and artifact upload (`solina-android-debug-apk`).
- [ ] Owner-device dialogue and speech tests remain pending.
- [ ] Investigate the separate Railway status check `meticulous-healing - cood-robots`, which is currently failing; this is not a GitHub Pages or Android Actions failure.


## Conversation planner runtime and research-gating correction — 2026-12-02
- [x] Move current business-metric detection before the semantic-planner gate; the previous order read a `const` before initialization and could abort a normal chat turn.
- [x] Add one shared current-information detector for planner gating and fallback search. Casual mentions of `دلوقتي`, `النهارده`, and `أخبارك` no longer trigger research by themselves; current prices, weather, news, and explicit what-is-happening questions remain searchable.
- [x] Add regression cases for casual statements, assistant small talk, current-events questions, exchange rates, and weather forecasts.
- [x] Add a static regression assertion for declaration order and refresh the web/Android cache keys.
- [ ] Verify the resulting code commit in GitHub Actions; no local repository `npm test` has been run in this environment.
- [ ] Verify ordinary chat and live research in the owner's deployed session; do not infer successful Supabase deployment from GitHub Pages/Android builds.


## CI assertion repair — 2026-12-03
- [x] Identify Pages run 46861585650 failure from the downloaded job log: `scripts/check.mjs:1217` expected an obsolete literal vocabulary string; the failure was in a source-text assertion, not a runtime stack trace.
- [x] Align the regression assertion with the existing `newsTopic` implementation; no production search behavior changed in this repair.
- [ ] Verify fresh Pages check/build/deploy/verify and Android regression/APK runs for the repair commit; do not mark either successful until workflow results are inspected.

- [x] Second CI failure traced to a stale assertion expecting the removed inline research regex; updated it to enforce use of the shared detector.
- [ ] Recheck fresh Pages and Android runs after the latest test commit.


## Verified CI follow-up — 2026-12-04
- [x] Confirm Pages run 47076312380 completed successfully: check, build, deploy, and verify jobs all passed for commit `0a48ad2d3a0cfdeee14960e85618435a16e0995b`.
- [x] Confirm Android run 47076301205 completed successfully: Gradle build job passed and non-expired `solina-android-debug-apk` artifact was uploaded (246,721 bytes).
- [x] The earlier failing Pages run 46861585650 remains historical; its two stale source assertions were corrected, and the subsequent Pages run is green.
- [ ] Install and exercise the APK on the owner's Android device; CI artifact creation does not prove runtime notification, reboot, permission, or voice behavior.
- [ ] Verify live search in the deployed owner session and deploy/verify the partial-memory-deletion guard on the Edge Function before claiming live protection.


## Exact-alarm permission recovery — 2026-12-07
- [x] Guard all existing exact reminder/alarm scheduling entry points on Android 12+ with `canScheduleExactAlarms()`; revoked access no longer reaches exact scheduling calls.
- [x] Register `android.app.action.SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED` on the existing BootReceiver so Android can trigger the existing full reschedule path after permission is granted again.
- [x] Add source-level regression checks for the permission guard, manifest registration, and receiver reuse.
- [ ] Verify Pages repository checks and Android Gradle/APK workflow for this commit.
- [ ] Verify actual permission revoke/regrant, reboot, time-zone changes, and duplicate-free notification recovery on a physical Android device.


## Exact-alarm permission recovery CI follow-up — 2026-12-08
- [x] Inspect the 2026-12-07 Pages #1843 and Android #872 job logs; both failed before build because `scripts/check.mjs` declared the top-level `alarmScheduler` binding twice.
- [x] Remove the redundant alias declaration only; retain all existing reminder-stage, follow-up, snooze, completion, and permission-recovery assertions.
- [ ] Verify the new Pages and Android runs after this main push; build/deploy/APK status remains unverified until completion.
- [ ] Verify permission revoke/regrant, reboot, time-zone change, and duplicate-notification behavior on physical Android devices.


## Duplicate Android fixture-read CI repair — 2026-12-09
- [x] Trace Pages run 48028648700: `npm test` failed because the fixture uniqueness assertion counted 24 reads but only 23 unique paths.
- [x] Reuse the existing `scheduler` fixture as `alarmScheduler`; no production scheduling code changed and no duplicate fixture load remains.
- [ ] Verify fresh Pages checks/build/deploy/verify and Android regression/Gradle/APK workflows on the repair commit.
- [ ] Keep real-device exact-alarm revoke/regrant, reboot, time-zone, and duplicate-notification checks pending.


## Android schedule-restoration receiver hardening — 2026-12-10
- [x] Restrict the existing exported BootReceiver to BOOT_COMPLETED, TIME_SET, TIMEZONE_CHANGED, and exact-alarm permission-restored actions; null and unrelated broadcasts are ignored.
- [x] Add repository regression assertions for the null/unrecognized-action guard and all four supported lifecycle actions.
- [ ] Verify the new regression assertions in Pages and Android CI, then confirm Gradle/APK completion.
- [ ] Physical-device verification remains required for exact-alarm revoke/regrant, reboot, time changes, and duplicate-free restoration.


## CI verification follow-up — 2026-12-12
- [x] Android run 876 passed repository regression checks, Java 17/Android SDK setup, Gradle 8.9 debug APK build, and artifact upload for code commit `89304837af0a26fae2deb1af0fb03021dbd3c1df`.
- [x] Confirmed `solina-android-debug-apk` artifact is available (247,032 bytes; expires 2026-12-24).
- [x] Pages run 1854 passed check, build, deploy, and published-bundle verification for main head `d64deb7208c107ba845b0e91930bc47009588428`.
- [ ] Install and exercise the APK on a physical Android device; CI does not prove permission recovery, reboot/time-zone restoration, or notification lifecycle behavior.
- [ ] Investigate the separate failing Railway status context; it is not a failure of Pages #1854 or Android #876.


## SOLINA verification audit — 2026-12-13
- [x] Verified Pages run 1856 for head da4f5ca: checks, build, deploy, and published verification passed.
- [x] Re-confirmed Android run 876 for code commit 8930483: repository checks, Gradle debug APK build, and artifact upload passed. No newer Android build is claimed; subsequent commits were documentation-only.
- [x] Re-audited BootReceiver, AlarmScheduler, TaskReceiver, TaskStore, and AndroidManifest: exact-alarm recovery and allowlisted system actions remain wired through the existing scheduler; snooze uses the existing follow-up PendingIntent identity, and completion cancels scheduled stages before removing the local task.
- [ ] Physical-device verification remains open for revoke/regrant, reboot/time-zone changes, repeated snooze, notification/app completion, cancellation, and duplicate notifications.
- [ ] Conversation follow-up/pronoun/topic-switch quality still needs owner-device dialogue tests; archive gating and user-first context-window guards remain in source.
- [ ] Railway status context `meticulous-healing - cood-robots` still reports failure independently of successful GitHub Actions.


## Overdue Android reminder restoration — 2026-12-16
- [x] Add a regression assertion that restoration cancels stale stages before rebuilding schedules.
- [x] Protect future alarm/reminder scheduling and overdue reminder recovery via the persisted next follow-up, falling back to one immediate follow-up when no future follow-up exists.
- [ ] Verify the updated regression assertion in GitHub Actions; no local test execution is claimed.
- [ ] Verify on the owner device after reboot, repeated time/permission broadcasts, snooze, and completion; ensure no duplicate or orphaned notifications.


## Android reminder action lifecycle regression — 2026-12-17
- [x] Add regression assertions for snooze validation, audio stop, persisted follow-up state, native scheduling, and old-notification dismissal order.
- [x] Add regression assertions that completion stops audio, cancels scheduled stages and notification, queues cloud synchronization, and removes the local item last.
- [x] Verify the new assertions in Pages run #1862 (check/build/deploy/published verification) and Android run #878 (repository checks/Gradle debug APK/artifact upload) for commit `3421040b4a9435f99c28e89b9eaf60f13d8a31ad`; APK artifact: 247,031 bytes.
- [ ] Verify repeated snooze, offline completion/sync, notification dismissal, and absence of orphaned follow-ups on a physical Android device.


## Null Android task-broadcast guard — 2026-12-18
- [x] Return safely when the existing non-exported `TaskReceiver` receives a null Intent, before accessing extras; no valid reminder/alarm behavior changed.
- [x] Add a source regression assertion for the null-Intent guard.
- [ ] Verify the new assertion in Pages and Android GitHub Actions; no local test execution is claimed.
- [ ] Continue physical-device checks for repeated snooze, offline completion/sync, cancellation, reboot/permission recovery, and duplicate-free follow-ups.


## CI follow-up — 2026-12-19
- [x] Verify Pages run #1869 for main head `b7dd746b4d36111a59920a43728812a16b92dd71`: repository checks, build, deploy, and published verification passed.
- [ ] Android run #879 for the TaskReceiver null-Intent guard was cancelled before the build job executed; no APK artifact exists for that run. Latest verified Android APK remains run #878 for the preceding reminder lifecycle assertions.
- [ ] Re-run Android build and verify the resulting artifact before marking the null-Intent change build-verified; owner-device lifecycle testing remains pending.
- [ ] Investigate the separate failing Railway status independently of GitHub Pages and Android Actions.


## Strict semantic-delete confidence typing — 2026-12-20
- [x] Tighten the existing partial-memory deletion validator to accept only an actual finite numeric confidence (>= 0.55), rejecting numeric strings and booleans rather than relying on JavaScript coercion.
- [x] Add targeted regression assertions for string and boolean confidence while retaining the exact numeric threshold test.
- [ ] Verify GitHub Actions repository checks, Pages, and Android build for this commit; no local npm test or live Edge Function deployment is claimed.
- [ ] Deploy and verify the guard on the live Edge Function, then complete owner-account partial-deletion tests.


## Semantic deletion confidence upper bound — 2026-12-21
- [x] Reject confidence values above 1 in the existing partial-fact deletion validator; confidence is a probability and must remain within 0.55–1.0.
- [x] Add regression assertions for values above 1, positive infinity, and NaN, while preserving the inclusive 0.55 threshold.
- [ ] Verify the new regression checks in GitHub Actions; repository writes alone are not test execution.
- [ ] Deploy and verify the updated guard on the live Edge Function, then perform owner-account partial-deletion tests.


### Semantic recall malformed-input guard — 2026-12-22
- [x] Reject malformed available-ID collections before constructing the semantic recall allowlist; preserve valid-array filtering, unknown-ID rejection, and deduplication.
- [x] Add regression assertions for null and string available-ID inputs.
- [ ] Verify the new checks in GitHub Actions and deploy/verify the updated `nova-ai` Edge Function before marking live semantic retrieval verified.


## CI and live Edge Function parity audit — 2026-12-24
- [x] Verify Android run #887 end-to-end: repository regression checks, Gradle debug APK build, and artifact upload succeeded (247,047 bytes; expires 2027-01-05).
- [x] Verify Pages run #1883 end-to-end: checks, build, deploy, and published-bundle verification succeeded.
- [x] Inspect the active Supabase project and deployed `nova-ai` bundle directly. Project is ACTIVE_HEALTHY; function reports ACTIVE version 161.
- [ ] Deploy repository memory hardening to `nova-ai`: inspected live bundle does not yet include the repository's semantic-recall non-array guard or partial-fact deletion index validator. Deployment intentionally not performed in this run.
- [ ] Re-fetch the deployed bundle after authorized deployment and verify both guards, then perform owner-account save/recall/correction/partial-delete tests without synthetic or destructive data.
- [ ] Physical-device reminder lifecycle tests and Phase 5 GitHub monitor implementation remain open.


## Live Edge Function parity re-check — 2026-12-25
- [x] Inspect current main head `fccfc907729a8a2606c17ef2312dc1a7f96632c2` and the complete approved plan/TODO.
- [x] Verify Pages run 51552251975: repository check, build, deploy, and published verification all passed for the audited head.
- [x] Compare all five deployed `nova-ai` files: three are identical to main; `index.ts` and `memory-graph.js` are not.
- [x] Confirm the live version 161 bundle lacks both the malformed semantic-recall candidate-list guard and the partial-fact deletion validator/import/call. Do not mark either protection live.
- [ ] No Android run was returned for this documentation head; produce and verify a fresh APK after a code change or eligible workflow run.
- [ ] Obtain explicit authorization before replacing the live `nova-ai` function; then re-fetch its bundle and verify parity before non-destructive owner-account memory tests.
- [ ] Keep physical-device reminder tests and Phase 5 GitHub monitoring open. No production data or secrets were changed.

## Partial-fact deletion entrypoint regression — 2026-12-26
- [x] Add a source-level regression that the existing `nova-ai` entrypoint imports the partial-deletion validator, checks the returned indexes, fails closed on an empty selection, and only then stages the confirmation record.
- [x] Verify GitHub Pages run 51930803413: repository checks, build, deploy, and published-bundle verification passed for code commit `aeb73a2010909fbf7904de11af0dc1adaccb22aa`.
- [x] Verify Android run 51930803409 completed repository checks, Gradle debug APK build, and artifact upload. Artifact `solina-android-debug-apk` is 247,047 bytes, unexpired, and expires 2027-01-09.
- [x] Re-fetch all five deployed `nova-ai` files and compare exact text with `main`: three match; `index.ts` and `memory-graph.js` do not. Live version 161 lacks the partial-deletion validator and malformed-recall array guard.
- [ ] Obtain explicit authorization before deploying the reviewed `nova-ai` bundle. After deployment, re-fetch all files and verify parity before owner-account memory testing.
- [ ] Continue physical-device reminder tests and Phase 5 GitHub monitor implementation. No user data, schema, or secrets were changed.

## SOLINA scheduled verification — 2026-12-27
- [x] Re-read the complete approved product plan and TODO against current `main`; confirmed the latest repository head before this audit was `914da543bec09dfff19aaddae5908f9062748b14` (documentation-only follow-up after the verified code commit).
- [x] Verify code commit `aeb73a2010909fbf7904de11af0dc1adaccb22aa`: Pages run 51930803413 passed repository checks, build, deploy, and published-bundle verification; Android run 51930803409 passed repository regression checks, Gradle debug APK build, and artifact upload.
- [x] Verify documentation-head Pages run 51930972739 passed repository checks, build, deploy, and published-bundle verification.
- [x] Re-fetch live `nova-ai`: ACTIVE version 161, updated 2026-11-29; all five deployed source files are available for comparison. `memory-graph.js` and `index.ts` differ from `main`; the live files do not contain the semantic-recall array guard or partial-fact deletion validator/import/call. The three other files previously audited remain matching.
- [x] Correct Phase 2 plan status: version 161 is the live baseline, not version 148; the newer two memory-hardening changes remain repository-only until deployment is authorized and verified.
- [ ] Obtain explicit authorization before replacing live `nova-ai`; then re-fetch the deployed bundle and compare every file with `main` before owner-account save/recall/correction/partial-delete verification.
- [ ] Continue owner-device reminder lifecycle and conversation-continuity tests. Phase 5 durable GitHub monitor and Phase 6 latency/cost measurements remain unimplemented.
- [ ] No production code, user data, schema, secrets, or hosted function were changed in this run. No new code commit was made; this run corrected stale plan metadata and recorded verified CI/live parity evidence.


## Strict model-confidence typing — 2026-12-28
- [x] Harden conversation-intent and semantic-tool-plan validators to reject confidence values that are strings or booleans; only finite numeric JSON values in 0–1 are accepted.
- [x] Add regression cases for numeric-string and boolean confidence on memory/archive action proposals and semantic web-search plans.
- [ ] Verify repository regression checks, Pages build/deploy, and Android APK build/artifact upload for this commit. Source edits alone are not test execution.
- [ ] Keep live `nova-ai` parity pending: version 161 remains active and its `index.ts` and `memory-graph.js` differ from `main`. Deployment requires explicit authorization, then full five-file parity verification.


## Memory correction confidence type guard — 2026-12-29
- [x] Remove `Number(...)` coercion from the semantic correction confidence gate; only actual finite numeric confidence >= 0.55 can proceed, while exact-target and evidence-grounding checks remain unchanged.
- [x] Add regression assertions for raw confidence type preservation and the numeric-only correction gate.
- [ ] Verify GitHub Actions repository checks, Pages build/deploy/published verification, and Android regression/Gradle/APK artifact for the final code head.
- [ ] Do not claim this guard is live: Supabase `nova-ai` version 161 remains behind `main`; deployment still requires explicit authorization and post-deploy five-file parity verification.


## Semantic graph confidence type hardening — 2026-12-30
- [x] Stop coercing model-provided semantic fact confidence from strings/booleans into numbers; accept finite numeric JSON values only and retain the existing 0.5 fallback for malformed metadata.
- [x] Add regression assertions for string, boolean, and valid numeric confidence.
- [x] Verified on main commit `92bd2b701eb0f18c7b974c63fe3749bc157dfaca`: Android run #893 and Pages run #1901 completed successfully. Newly added Infinity/NaN/range edge cases remain pending a separate CI result.
- [ ] Live Supabase nova-ai parity remains separate and pending: metadata reports ACTIVE version 161, but the five deployed source files do not all exactly match main; no production deployment was performed.


## Semantic graph confidence edge cases — 2026-12-31
- [x] Add regression coverage for `Infinity` and `NaN` fallback to 0.5, and for finite out-of-range values clamping to 0–1.
- [ ] Verify the new cases through GitHub Actions on the final main head; source assertions alone are not a passing test run.


## Ambiguous memory-correction index type hardening — 2027-01-01
- [x] Stop coercing model-proposed `fact_index` strings/booleans into numbers; ambiguous corrections now require an actual integer index or a unique subject/predicate/old-value match.
- [x] Add regression assertions for numeric-string, boolean, and valid numeric indexes against two facts sharing the same subject and predicate.
- [ ] Verify repository regression checks, Pages build/deploy/published verification, and Android regression/APK build for the final test commit `35d119e8dfb85b8f6732fffb1864a442be9c7cf6`.
- [ ] Live `nova-ai` remains ACTIVE version 161; exact comparison of all five deployed files against `main` shows only `memory-utils.js` matches. Do not deploy without explicit authorization; after authorization, verify all five files before owner-account memory tests.


## Colloquial historical-recall routing — 2027-01-02
- [x] Add Egyptian-Arabic archive-recognition coverage for «فاكرة لما اتكلمنا...» and «تفتكري إننا ناقشنا...». 
- [x] Prevent archive-reference phrases from also triggering the saved-memory/tool-planning gate; keep «فاكرة الرقم؟» on the saved-memory route and topic changes out of archive retrieval.
- [x] Add four targeted regression assertions. CI verification for this main-head change is pending.
- [x] Recheck Supabase nova-ai: ACTIVE version 161; exact comparison shows memory-utils.js is the only one of five deployed files matching main. No deployment was performed.
- [ ] Verify Pages and Android workflows for the new code/test head, then update this status only from completed workflow results.
- [ ] Live Edge Function parity and owner-account memory verification remain blocked pending explicit deployment authorization. Physical-device reminder checks, Phase 5 monitoring, and Phase 6 speed/cost tests remain open.
