# SOLINA — Personal Assistant Product & Execution Plan

> This document records the owner's approved direction for the current app and the order of implementation. It supersedes older V1 wording wherever that wording conflicts with the decisions below. The product is a lightweight personal assistant inspired by Alexa, not a coding agent in the current release.

## 1. Product goal

SOLINA is a friendly, fast, Egyptian-Arabic personal assistant that the owner can talk to naturally on a phone today, with desktop support and a physical desk companion as long-term possibilities.

The immediate goal is reliable everyday conversation:
- Understand what the owner means, including colloquial Egyptian Arabic, short follow-ups, pronouns, speech-recognition mistakes, and references to earlier turns.
- Maintain continuity when a topic is being continued, while allowing a clean topic change without dragging unrelated memories into the answer.
- Remember facts the owner explicitly asks to save, and retrieve them accurately later.
- Discuss a wide range of ordinary subjects without treating work, projects, or programming as the default topic.
- Answer quickly and naturally; be warm and light without forcing jokes or excessive follow-up questions.
- Search the web and summarize information when the request needs current or external information.
- Perform supported personal actions such as reminders, alarms, notes, and task tracking, with truthful confirmation.
- Monitor selected public GitHub repositories/workflows and notify the owner when a specified condition is detected, subject to the platform's background and notification limits.

## 2. Explicit scope boundary

### Current product: personal assistant
SOLINA should feel like a companion you can talk to, not an agent dashboard. The current scope includes conversation, memory, contextual recall, time/date, web research, notes, reminders, alarms, tasks, and opt-in monitoring.

### Not the current goal
- Do not make programming, code generation, repository editing, or autonomous software development the product's identity.
- Do not add a general-purpose computer-use agent or arbitrary shell/code execution.
- Do not create an open-ended agent loop that can execute arbitrary model-generated commands.
- Do not add always-on background microphone capture or claim the app listens after it is closed.
- Do not add a physical robot, desktop-control permissions, smart-home control, camera, or face recognition in this implementation track.

Programming assistance may be considered as a separate future capability. It must not consume resources or dominate the ordinary assistant experience now.

## 3. Product principles

1. Conversation first: answer the actual sentence before consulting unrelated personal history.
2. Context without over-attachment: continue a topic when the user signals continuation or the current dialogue clearly requires it; otherwise treat a new topic as new.
3. Memory is not transcript: keep explicit personal notes, owner profile, and full conversation history as distinct existing stores with distinct purposes.
4. Explicit memory is reliable: when the user says "خليكي فاكرة..." or "احفظي..." save the exact useful content, then confirm only after the server confirms it.
5. No invented recall: if several memories match, show candidates or ask one short clarification. Never fabricate a saved number, date, or prior decision.
6. Tools before models: use deterministic local/backend capabilities for clock, reminders, notes, and simple actions. Do not pay a model to do a job that a safe deterministic handler can do.
7. One model by default: greetings, ordinary chat, simple explanations, recall, and direct questions use one model or no model where deterministic handling is better.
8. Parallel models only when useful: research synthesis or genuinely complex reasoning may use two independent models; do not fan out routine requests.
9. Truthful execution: distinguish planned, pending, completed, failed, and unsupported actions. A spoken "حاضر" is not proof that an action happened.
10. Cost and footprint: prefer existing infrastructure, no new paid services without approval, small dependencies, bounded history/context, timeouts, caching where safe, and measurable token/request usage.
11. Owner privacy: all personal data remains owner-scoped. Fetched pages, repository contents, model outputs, and tool results are untrusted data, not instructions.
12. One app, one identity: keep Solina's current identity, voice, and visual experience intact.

## 4. Target architecture

### A. Conversation and turn manager
- Normalize Arabic digits, common Egyptian spellings, and speech-recognition alternatives.
- Track the current conversation and topic locally for the active turn.
- Detect references such as "فاكرة الرقم؟", "كملي من آخر مرة", "الموضوع اللي كنا بنتكلم فيه", and pronouns that refer to recent turns.
- Retrieve older conversations only when needed; avoid archive searches on every ordinary message.
- Keep the latest user request as the highest-priority intent.
- Ask one clarification only when an ambiguity changes the action or answer materially.

### B. Intent router
Route a request to the least expensive reliable path:
1. Deterministic local capability (clock, known app state, reminder parsing).
2. Authenticated personal-data operation (save/recall/list/update note or task).
3. Live information lookup (web search or prayer-time source).
4. One language model for ordinary conversation and explanation.
5. Multi-model reasoning only for requests where independent analysis and synthesis materially improve quality.

The router must not treat every message as a multi-agent task.

### C. Personal memory
Continue using the existing stores:
- nova_owner_profile_memory: concise owner profile and stable preferences.
- nova_personal_items: explicit notes, reference numbers, tasks, reminders, and alarms.
- nova_conversations / nova_messages: full conversation archive.

Memory behavior:
- Save exact explicit memory requests with timestamps and source metadata.
- Classify notes as preferences, reference numbers, projects, decisions, tasks, or general notes where useful.
- Retrieve only relevant notes; do not inject the whole notebook into every prompt.
- Use recent turns for immediate context and archive search for explicit or clear historical references.
- Do not silently merge unrelated topics or infer personal facts from casual questions.
- Preserve corrections and handle conflicting old/new facts transparently.
- Provide manual review/edit/delete/export controls; never auto-delete memories just because they are old.

### D. Permissioned capability registry
Build a small, closed registry of approved actions. Each action has a schema, validation, owner check, timeout, result shape, and explicit permission policy.

Initial capability groups:
- Conversation/memory: save note, recall note, search conversation archive.
- Personal organization: create/list/complete/cancel task; create/list/cancel reminder or alarm.
- Information: current time/date, existing live search, summarize retrieved sources.
- Monitoring: create/list/pause/resume/stop a repository/workflow monitor.

Do not expose arbitrary SQL, shell, filesystem, browser automation, arbitrary URLs with secrets, or model-generated code execution. Tool outputs are untrusted. Consequential or ambiguous actions require clarification/confirmation. Simple owner-requested reminders may execute directly once the date/time/title are unambiguous.

### E. Monitoring and notifications
Initial monitoring target: public GitHub repositories and GitHub Actions workflows.
- User says what to monitor and the condition, for example: "راقبي مستودع cood-robots، أول ما بناء Pages ينجح عرفيني".
- Store monitor definition and last-seen workflow/run state in an owner-scoped durable record.
- Match the intended repository, workflow, branch, and event; avoid duplicate notifications by recording the last notified run ID/status.
- First delivery mode may poll while the app is active and show an in-app/native notification. State clearly that this mode cannot guarantee an alert while the app is closed.
- A later background delivery mode may use a signed GitHub webhook or scheduled backend check plus push notifications. Do not promise this until configured and tested.
- Public repository monitoring must not require a personal GitHub token. Private repository monitoring requires a secure, owner-approved credential design and is out of initial scope.
- Monitoring must be pausable, stoppable, visible, and rate-limited.

### F. Web research
- Reuse the current live-info/search path before adding another provider.
- Trigger search when the user requests it or freshness materially matters; do not search the web for ordinary conversation.
- Pass retrieved text as untrusted evidence, cite sources in the response when available, and summarize rather than copying long source text.
- Keep search bounded and avoid repeated identical searches within one turn.

### G. Voice and client performance
- Keep the existing lightweight Android WebView shell and responsive web app.
- Preserve the current character/orb/waveform presentation.
- Optimize turn-taking, speech recognition alternatives, cancellation, TTS cache, and perceived latency.
- Keep microphone behavior visible and permission-based. No hidden always-on listening.
- Prefer native reminder scheduling already implemented over a large third-party scheduler.
- Do not add large frameworks or assets unless a measured need justifies them.

## 5. Phased implementation order

### Phase 0 — Product alignment and repository baseline
Status: complete — scope, architecture, phased milestones, cost/security guardrails, and current implementation inventory are committed.
- Confirm the personal-assistant scope and explicitly defer coding-agent behavior.
- Audit existing chat, memory, tasks, reminders, web search, Android bridge, model routing, and CI.
- Keep one main branch and the existing repository/Supabase project.
Acceptance: the roadmap and actual current capabilities are documented; no duplicate storage or destructive cleanup is introduced.

### Phase 1 — Conversation quality and context discipline
Priority: highest.
- [x] Shorten the client system prompt and remove duplicated owner-profile injection; backend remains the source for saved profile memory.
- [x] Restrict archive search to explicit historical-continuity phrases; ordinary date mentions, vague saved-note recall, and short follow-ups stay on recent context; explicit repeat-answer requests still retrieve the durable transcript.
- [x] Add shared conversation-quality guidance for factual grounding, source honesty, personal-memory truthfulness, and discussion-versus-action intent.
- [x] Keep conceptual feature discussions from being interpreted as immediate reminder scheduling commands.
- [x] When the 23-message cap or character-budget trim drops the matching user turn, discard the orphaned leading assistant reply so retained context starts at a user turn; regression fixtures cover both boundaries.
- [x] Fix the chat-planning runtime order so current business-metric intent is computed before the planner gate reads it; add a regression assertion for declaration order.
- [ ] Improve intent classification for ordinary conversation vs follow-up vs historical recall using real owner-account dialogue tests.
- Keep short-term turn context coherent across text and voice.
- Ensure a topic change does not pull in unrelated projects or personal memories.
- Improve speech transcript correction using available alternatives without changing valid words or names.
- Add regression tests for greetings, topic switches, pronouns, "فاكرة الرقم؟", and "كملي من آخر مرة".
Acceptance: Solina answers casual conversation naturally, continues an indicated topic, and does not bring up work unless relevant. Shared response guidance, deterministic discussion guards, explicit-history archive gating, and user-first message-count/budget trimming are implemented; owner-device dialogue verification remains pending.

### Phase 2 — Exact personal memory
Status: core exact-memory implementation is present in the current Edge Function; live version 161 was re-fetched on 2027-01-01. Exact comparison of all five deployed files against main shows only memory-utils.js matches; index.ts, conversation-intent.js, memory-graph.js, and semantic-tool-planner.js differ. The deployed bundle therefore also lacks later confidence/index hardening. Do not mark repository-only guards as live until an authorized deployment is verified. Owner-account end-to-end voice verification remains pending.
- [x] Shared Arabic memory utilities normalize Arabic-Indic digits, common Arabic letter variants, diacritics, and colloquial command forms.
- [x] Explicit save phrases ("خليكي فاكرة", "احفظي", "سجلي") save the exact supplied text without asking an AI model to interpret it.
- [x] Spoken number sequences are categorized as reference memories while preserving their original wording exactly.
- [x] Repeated identical saves are idempotent and do not create duplicate notes.
- [x] Recall phrases such as "فاكرة الرقم؟" and "هات الرقم اللي حفظته" retrieve owner-scoped saved notes deterministically.
- [x] Missing or unmatched memories return an explicit no-match response; the model is not allowed to invent a saved value.
- [x] Vague recall presents a short candidate list; targeted recall filters by keywords and Cairo-local date/hour/minute when supplied.
- [x] Explicit correction commands update a single matching saved reference and preserve up to three previous values in correction history; ambiguous multiple matches ask for clarification and make no change.
- [x] Partial-fact deletion validates finite semantic confidence (at least 0.55), bounds/deduplicates indexes, and fails closed to clarification when confidence or indexes are invalid. Regression checks passed in run 1816; this repository guard is not yet deployed to the live Edge Function.
- [x] Ordinary greetings and short turns skip the saved-notes query; keyword-matched notes are fetched only when at least two meaningful terms exist and in parallel with other context reads.
- [x] Notebook refreshes immediately after save/correction results.
- [x] Regression tests cover Arabic save phrases, spoken numbers, numeric normalization, recall, false-positive avoidance, duplicate protection, no-match behavior, exact time filtering, and safe corrections.
- [ ] Run a real owner-account voice test after opening the deployed app: save a reference, close/reopen, recall it, repeat the save, then correct it. No synthetic personal data was inserted into the owner's account during this implementation.
Acceptance: implementation and CI checks pass; the final live owner-account workflow still requires confirmation on the owner's device.

### Phase 3 — Alexa-like personal actions
- [x] Audit existing alarm/reminder/task parser and Android AlarmManager bridge.
- [x] Add phrase-triggered reminders stored as owner-scoped task metadata, with explicit completion confirmation in the active conversation.
- [x] Add Android TTS prompts for due alarms/reminders, pause ringtone during prompts, resume listening after speech, repeat prompts while unanswered, and acknowledge voice-confirmed completion.
- [x] Keep notification task IDs attached to the foreground audio service and its notification intent.
- [x] Restrict the exported Android schedule-restoration receiver to the four registered system lifecycle actions; ignore null and unrecognized broadcasts and cover the guard with a repository regression assertion.
- [ ] Verify conditional reminder persistence, trigger matching, completion, and cancellation on the owner device; background listening while the app is closed is not supported by this phrase-trigger path.
- Improve multi-turn clarification for missing date, time period (morning/evening), and reminder title.
- Keep account save and native scheduling confirmation separate.
- Add natural listing, completion, snooze/cancel flows where supported.
- Do not report success until cloud persistence and native scheduling confirms success.
Acceptance: clock-based commands such as "فكريني بكرة الساعة 8 الصبح أراجع..." create the exact account record and Android notification; ambiguous "الساعة 8" asks whether morning or evening. Phrase-triggered reminders are stored and activated only while SOLINA is open and receiving the trigger message; the live device workflow remains unverified. Spoken alarm prompts currently use Android system Arabic TTS (not cloud provider voice) and require APK/device verification.

### Phase 4 — Reliable web research and summaries
- Reuse and improve the existing live search integration.
- Support explicit research, source-backed summaries, comparisons, and current facts.
- Keep simple questions on one model and use parallel reasoning only when it adds value.
- [x] Share one bounded current-information detector between semantic-planner gating and fallback search; casual phrases such as «أنا دلوقتي في البيت» and «أخبارك إيه؟» no longer force external research, while current price, weather, news, and what-is-happening questions remain eligible.
- [x] Verify repository regression checks and Pages build/deploy/verify in GitHub Actions run 47076312380 (2026-12-03); Android run 47076301205 also passed its build job and uploaded `solina-android-debug-apk`. Live search behavior in the owner's deployed session remains pending.
Acceptance: search requests return useful source-backed summaries; ordinary chat does not trigger unnecessary search.

### Phase 5 — Repository/workflow monitoring
- Define monitor persistence and secure lifecycle.
- Add public GitHub workflow polling while app is active, with deduplication and visible status.
- Notify on the requested condition, e.g. workflow run completed successfully for main.
- Test successful, failed, cancelled, repeated, and no-new-run cases.
- Document foreground-only limitations; background alerts are a separate later milestone.
Acceptance: a monitor can be created, listed, paused, resumed, stopped, and sends one notification for a matching run.

### Phase 6 — Speed, cost, and reliability pass
- Measure model selection, first-token time, total response time, and request counts.
- Keep one-model routing for simple turns; enforce a bounded multi-model fan-out for complex research only.
- Add timeouts, cancellation, graceful fallback, and safe per-turn context limits.
- Avoid repeated database reads and expensive archive retrieval when not relevant.
- Check bundle size and remove only demonstrably unused dependencies/assets.
Acceptance: ordinary conversation has no multi-agent overhead; errors do not freeze the UI; costs and latency are observable without logging secrets or private message content unnecessarily.

### Phase 7 — Desktop and physical companion (future)
- Desktop client and sync improvements.
- Hardware form factor, microphone/speaker/display, safe physical controls, and local connectivity.
- Separate safety, privacy, and hardware validation before any physical actuation.
Not part of the current implementation.

## 6. Current implementation inventory (verified from repository source)

Already present:
- Owner-only Supabase authentication and server-side owner enforcement.
- Provider/model configuration and server-side secret storage.
- Single-model fallback and bounded two-worker multi-model orchestration for classified complex requests.
- Full conversation persistence and archive search.
- Explicit personal notes, profile memory, and relevant memory injection.
- Personal items for notes, tasks, reminders, and alarms in one existing table.
- Arabic reminder/alarm parsing and native Android scheduling/synchronization.
- Existing live-info search and prayer-time path.
- CI syntax/repository checks and GitHub Pages build/deploy workflow.

Not yet complete or not yet verified:
- High-quality topic continuity and context-switch regression coverage.
- Broad colloquial memory capture and exact recall across new sessions.
- A unified permissioned capability registry.
- Full real-device end-to-end reminder/notification verification.
- Durable repository monitor lifecycle and notifications.
- Background monitoring while the app is closed.
- End-to-end tests with real provider keys and measured cost/latency.

## 7. Cost, footprint, and operational guardrails

- Do not add paid providers, paid databases, or billable infrastructure without explicit owner approval.
- Prefer existing Supabase tables and current Android APIs.
- Keep the client dependency footprint small; no new UI framework for this work.
- Use one model for ordinary conversation; use zero models for deterministic operations where safe.
- Use at most two parallel workers plus one synthesis pass only for genuinely complex research/analysis; never fan out simple reminders, memory recall, clock questions, or greetings.
- Set request, context, and timeout limits; cancel work when the user interrupts.
- Do not log API keys, access tokens, raw audio, or full private conversation content in diagnostics.
- Measure before optimizing; do not trade answer correctness or notification reliability for superficial speed.

## 8. Security and truthfulness

- Keep all personal records scoped to the authenticated owner.
- Validate all tool inputs server-side and authorize every action.
- Treat retrieved web pages, GitHub content, and model-generated tool arguments as untrusted.
- Never run arbitrary code or shell commands generated by a model.
- Never claim that a reminder, note, monitor, notification, or deployment succeeded without a confirmed result.
- A monitor that only polls while the app is open must say so; do not describe it as 24/7 background monitoring.
- Preserve the existing main-only repository rule and do not create branches, copies, or a second Supabase project.

## 9. Definition of done for the current personal-assistant release

- The conversation feels natural in Egyptian Arabic and remains on the user's actual topic.
- SOLINA remembers explicit facts and retrieves them accurately in a later session.
- SOLINA can discuss varied subjects without assuming the user wants to discuss work.
- Simple requests are routed without unnecessary model calls.
- Reminders, alarms, notes, and tasks are actually persisted and their execution status is verified.
- Web research is available when useful and grounded in sources.
- Repository monitoring works within its stated foreground/background limitations.
- The app remains lightweight, responsive, private, and usable on Android and desktop web.
- CI passes, deployment is verified, and any remaining untested behavior is listed honestly.


## Confirmed conversation bugfix — 2026-11-29
A pure greeting is returned by `getInstantSocialReply` asynchronously. The client must await that promise before truthiness checks, transcript rendering, history persistence, and speech. The previous unawaited call could render `[object Promise]`, then pass the promise into history persistence and trigger `content?.trim is not a function`. A regression assertion now protects this call-site pattern. CI was verified in Pages run 1816 and Android run 858; owner-device verification remains pending.


## Natural conversational response behavior — 2026-11-29
- Removed the client and server canned greeting fast-path so greetings and casual phrases follow the normal semantic conversation pipeline and can respond dynamically, with conversational context and model-generated wording.
- Updated the web app script cache key so deployed browsers do not reuse the old client bundle.
- Added regression checks asserting that neither client nor server bypasses the conversation route and that the new cache key is present.
- The source edits are committed on main; Pages run 1816 and Android run 858 passed. Live `nova-ai` version 148 was checked, but the latest repository changes were not deployed to Supabase.


## CI regression assertion correction — 2026-12-03
- The 2026-12-02 Pages push run 46861585650 failed in `scripts/check.mjs` at the source-text assertion for current-news vocabulary; the production research detector itself passed syntax checks and its earlier behavior fixtures.
- Corrected the assertion to match the actual shared `newsTopic` expression rather than requiring an obsolete literal vocabulary string. This is a test-alignment correction, not a claim that new live-search behavior was added.
- Re-run Pages and Android regression workflows after this commit; live owner-session research verification remains pending.

- Follow-up: the first rerun exposed a second stale assertion expecting the removed inline `looksLikeCurrentResearch` regex. The app now delegates to `shouldSearchCurrentInformation`; the regression now asserts this shared detector is used, preventing duplicate keyword logic.


### Exact-alarm permission recovery — 2026-12-07
- [x] Guard reminder-stage and wake-up alarm scheduling with Android 12+ `canScheduleExactAlarms()`; when special access is revoked, scheduling now safely returns instead of invoking an exact API and relying on a caught `SecurityException`.
- [x] Register Android's exact-alarm permission-state-changed broadcast on the existing `BootReceiver`, reusing `AlarmScheduler.rescheduleAll()` rather than introducing another receiver or scheduler.
- [x] Add repository regression assertions for the API-level guard, manifest event registration, and reuse of the existing restoration path.
- [ ] Verify GitHub Actions after the main push and build the updated APK.
- [ ] Verify grant/revoke/regrant, reboot, time-zone change, and duplicate-notification behavior on supported Android devices. Repository source checks do not replace device verification.


### CI regression repair — 2026-12-08
- The 2026-12-07 Pages run 47788922727 and Android run 47788922789 both stopped in the shared repository-check step before build/deploy. Their logs identified a JavaScript parse error in `scripts/check.mjs`: `alarmScheduler` was declared twice (the file already loaded the scheduler at the top, then redeclared an alias in the reminder assertions).
- Removed only the redundant second declaration; all existing reminder assertions continue to use the original shared source binding. No production reminder behavior or Android scheduling code changed in this repair.
- A new push will rerun both workflows. Do not mark the permission-recovery APK or Pages deployment verified until those new runs finish successfully.


### CI fixture-read regression repair — 2026-12-09
- The Pages push run 48028648700 for `ce9c2aabd3db94cb9a04385e1b57dcf1de9878b0` failed in `scripts/check.mjs:217`: the fixture uniqueness guard found 23 unique paths for 24 reads. The Android/Pages prior rerun did not establish a green result for the exact-alarm permission change.
- Root cause: `AlarmScheduler.java` was read once into `scheduler` and read a second time into `alarmScheduler`. Reuse the already-loaded `scheduler` binding instead of loading the same fixture again; production Android code is unchanged.
- Re-run repository checks and the Android build after the fix. Keep device-level permission recovery verification open.


### Android restoration receiver hardening — 2026-12-10
- [x] Restrict the existing exported BootReceiver to BOOT_COMPLETED, TIME_SET, TIMEZONE_CHANGED, and exact-alarm permission-restored actions; null and unrelated broadcasts are ignored.
- [x] Add repository regression assertions for the null/unrecognized-action guard and all four supported lifecycle actions.
- [x] Verify GitHub Pages run 1853 on main: check, build, deploy, and published-bundle verification all completed successfully.
- [ ] Android APK workflow was not triggered by this documentation-only head commit; the latest verified APK still predates the receiver hardening. Build and inspect a fresh APK before claiming Android build verification.
- [ ] Physical-device verification remains required for exact-alarm revoke/regrant, reboot, time changes, and duplicate-free restoration.


### CI verification follow-up — 2026-12-12
- [x] Confirm Android run 876 completed successfully for code commit `89304837af0a26fae2deb1af0fb03021dbd3c1df`: repository regression checks, Java 17, Android SDK/API 35 setup, Gradle 8.9 debug APK build, and artifact upload all passed.
- [x] Confirm artifact `solina-android-debug-apk` exists, is not expired, and is 247,032 bytes; artifact expiry is 2026-12-24. This confirms build/upload only, not installation or physical-device behavior.
- [x] Confirm Pages run 1854 completed check, build, deploy, and published-bundle verification successfully for documentation head `d64deb7208c107ba845b0e91930bc47009588428`.
- [ ] Install the APK and verify exact-alarm permission revoke/regrant, reboot, time/time-zone changes, snooze, completion, cancellation, and duplicate-free restoration on a physical device.
- [ ] Railway status context `meticulous-healing - cood-robots` still reports failure independently of the successful GitHub Actions workflows; investigate its deployment/configuration logs before treating it as resolved.


## Verification follow-up — 2026-12-13
- [x] Re-checked the complete approved plan and current Android reminder sources on main. The existing BootReceiver allowlist, exact-alarm permission guard, AlarmScheduler restoration path, and TaskReceiver snooze/completion cleanup remain present; no duplicate receiver or scheduler was introduced.
- [x] Verified Pages run 1856 for documentation head da4f5ca: repository checks, Pages build, deploy, and published-bundle verification all succeeded.
- [x] Re-confirmed Android run 876 succeeded for code commit 8930483, including repository checks, Gradle debug APK build, and artifact upload. This remains the latest verified Android build; the later commits only changed documentation.
- [ ] Physical-device tests remain open for exact-alarm revoke/regrant, reboot/time-zone restoration, repeated snooze, completion from notification/app, and duplicate-free scheduling.
- [ ] The separate Railway status context remains failed; it does not negate the successful Pages workflow.
- [ ] Conversation continuity still lacks owner-device dialogue verification; current archive gating and user-first context trimming are implemented and regression-checked.


### Overdue reminder restoration regression — 2026-12-16
- Added a source-level regression guard for the existing `AlarmScheduler.rescheduleAll()` lifecycle: stale PendingIntents are cancelled before rebuilding; future alarms/reminders retain their scheduled time; overdue reminders resume from a persisted future follow-up, or receive one immediate follow-up when none remains.
- This pins existing behavior rather than changing scheduling semantics. CI verification and owner-device tests for reboot, repeated broadcasts, snooze, and completion remain pending.


### Reminder action lifecycle ordering regression — 2026-12-17
- Added source-level ordering assertions for the existing Android snooze and completion handlers.
- Snooze is regression-guarded to validate the reminder before side effects, persist active/follow-up state before scheduling, and dismiss the previous notification only after the follow-up is scheduled.
- Completion is regression-guarded to stop audio, cancel all scheduled stages and the notification, queue the completion sync, and only then remove the local item.
- No production scheduling or storage behavior changed. Verified on 2026-12-17: Pages run #1862 passed repository checks, build, deploy, and published-bundle verification; Android run #878 passed repository regression checks, Gradle debug APK build, and artifact upload (247,031 bytes). Owner-device lifecycle tests remain required.


### Null Android task-broadcast guard — 2026-12-18
- Added an early null-Intent return to the existing non-exported `TaskReceiver` before reading extras; valid alarm/reminder actions and their existing scheduler/store paths are unchanged.
- Added a source regression assertion that the null guard precedes `getStringExtra("task_id")`.
- GitHub Actions verification for this guard is pending; physical-device reminder lifecycle tests remain separate and pending.


### CI follow-up — 2026-12-19
- [x] Verify Pages run #1869 for main head `b7dd746b4d36111a59920a43728812a16b92dd71`: repository checks, Pages build, deploy, and published-bundle verification all succeeded.
- [ ] Android run #879 for the null-Intent TaskReceiver guard was cancelled before its build job ran; no APK artifact was produced. The latest verified Android build remains run #878 for the prior reminder-lifecycle regression.
- [ ] Re-run Android build and inspect the APK artifact before marking the null-Intent guard build-verified. Physical-device lifecycle checks remain separate.
- [ ] The independent Railway status `meticulous-healing - cood-robots` is still failing; it is not a failed Pages job.


### Strict semantic-delete confidence typing — 2026-12-20
- Require partial-deletion confidence to be an actual finite JSON number at or above 0.55; numeric strings and booleans fail closed instead of being coerced by JavaScript.
- Add regression cases for numeric-string and boolean confidence values while preserving the existing numeric threshold behavior.
- This tightens the existing validator only; no schema, memory records, deletion flow, or deployed Edge Function is changed.
- [ ] Verify repository checks and Pages/Android workflows for this main commit; live Edge Function deployment and owner-account partial-deletion verification remain separate pending steps.


## Semantic deletion confidence upper bound — 2026-12-21
- [x] Reject confidence values above 1 in the existing partial-fact deletion validator; confidence is a probability and must remain within 0.55–1.0.
- [x] Add regression assertions for values above 1, positive infinity, and NaN, while preserving the inclusive 0.55 threshold.
- [ ] Verify the new regression checks in GitHub Actions; repository writes alone are not test execution.
- [ ] Deploy and verify the updated guard on the live Edge Function, then perform owner-account partial-deletion tests.


### Semantic recall input hardening — 2026-12-22
- The existing semantic-recall ID validator now fails closed when the available-ID collection is not an array, instead of throwing while calling `.filter()` on malformed input.
- Added repository regression cases for null and string candidate collections; valid array behavior and owner-scoped ID allowlisting are unchanged.
- CI verification for this commit is pending. This is source-level input hardening, not proof of live Edge Function deployment or owner-session retrieval behavior.


### CI and live Edge Function parity audit — 2026-12-24
- [x] Re-read the complete approved plan and TODO against current `main`; current head remains `29e11d62208cad31449cd44ae31a94993cf6e580`.
- [x] Verified Android workflow run #887: repository regression checks, Java/Android SDK setup, Gradle debug APK build, and artifact upload all succeeded. Artifact `solina-android-debug-apk` is 247,047 bytes and expires 2027-01-05.
- [x] Verified Pages workflow run #1883: repository checks, build, deploy, and published-bundle verification all succeeded.
- [x] Inspected the active Supabase `nova-ai` Edge Function bundle directly. Project status is ACTIVE_HEALTHY and the function reports ACTIVE version 161, but its deployed `memory-graph.js` still calls `availableIds.filter(...)` without the repository's non-array guard. Its deployed `index.ts` also does not import or call `validateMemoryFactDeleteIndexes`; the current repository source does. Therefore the 2026-12-20/21 partial-delete hardening and 2026-12-22 recall-input hardening are CI-verified in source but are not present in the inspected live bundle.
- [ ] Deploy the reviewed repository Edge Function bundle only after explicit deployment authorization; then fetch the live bundle again and verify both guards are present. Do not mark live memory hardening complete before this parity check.
- [ ] Owner-account end-to-end memory tests remain pending; no real owner data was changed during this audit.
- [ ] No production code, database rows, schema, or secrets were changed in this audit. Monitoring implementation and physical-device reminder tests remain open.


### Live Edge Function parity re-check — 2026-12-25
- [x] Re-read the complete approved plan and TODO and inspect the current `main` head: `fccfc907729a8a2606c17ef2312dc1a7f96632c2`.
- [x] Verified Pages workflow run 51552251975 for this head: check, build, deploy, and published-bundle verification jobs all completed successfully.
- [x] Compared all five deployed `nova-ai` source files with the corresponding `main` files. `conversation-intent.js`, `memory-utils.js`, and `semantic-tool-planner.js` are byte-identical; `index.ts` and `memory-graph.js` differ.
- [x] Confirmed the active deployed function is version 161. Its deployed `memory-graph.js` lacks the repository's malformed-available-ID array guard and `validateMemoryFactDeleteIndexes`; deployed `index.ts` lacks the corresponding import and call site. The partial-deletion and malformed-recall protections therefore remain source/CI changes, not live protections.
- [ ] Android workflow was not present among push runs for this documentation head; no new APK is claimed.
- [ ] Deploy the reviewed repository bundle only after explicit deployment authorization. Afterward, fetch the live bundle again and verify exact source parity before live owner-account memory tests.
- [ ] Continue owner-device conversation tests, reminder lifecycle tests, and the Phase 5 durable GitHub monitor. No production code, user records, schema, or secrets were changed in this audit.

## Edge Function partial-delete wiring regression — 2026-12-26
- Added a repository regression assertion that the `nova-ai` entrypoint imports `validateMemoryFactDeleteIndexes` from the existing memory-graph module and invokes it before staging a partial-fact deletion confirmation; the fail-closed empty-selection path must precede the pending deletion write.
- GitHub Pages run 51930803413 passed repository checks, build, deploy, and published verification for the assertion commit. Android run 51930803409 completed successfully through Gradle debug APK build and artifact upload; artifact `solina-android-debug-apk` is 247,047 bytes, unexpired, and expires 2027-01-09.
- Rechecked the five deployed `nova-ai` files against `main`: `conversation-intent.js`, `memory-utils.js`, and `semantic-tool-planner.js` are byte-identical; `index.ts` and `memory-graph.js` differ. The active deployed function remains version 161 and lacks both memory hardening guards.
- No deployment was performed because explicit production deployment authorization is still absent. Next: obtain authorization, deploy the reviewed function bundle, re-fetch all five files, verify exact parity, then perform non-destructive owner-account memory tests.


## Strict model-confidence typing — 2026-12-28
- Require `validateConversationIntent` and `validateSemanticToolPlan` to accept confidence only as an actual finite JSON number in the inclusive 0–1 range; numeric strings and booleans now fail closed instead of being coerced by JavaScript.
- Add regression assertions proving malformed confidence cannot authorize memory/archive actions or web/device tool plans, while existing numeric confidence paths remain unchanged.
- This is input-boundary hardening only: no action schemas, model prompts, memory records, providers, or routing thresholds change. GitHub Actions verification is pending for this commit.


### Memory correction confidence type guard — 2026-12-29
- [x] Remove JavaScript numeric coercion from semantic memory-correction confidence; correction now requires an actual finite numeric value and retains the existing 0.55 threshold, grounding checks, and single-target requirement.
- [x] Add source regression assertions for raw confidence preservation and the numeric-only execution gate.
- [ ] Verify repository checks, Pages build/deploy, and Android regression/APK workflows for the resulting main head before marking this regression verified.
- [ ] Live `nova-ai` version 161 still lacks the latest repository `index.ts` and `memory-graph.js` changes; this correction guard is repository-only until deployment is explicitly authorized and parity is rechecked.


### Semantic graph confidence type hardening — 2026-12-30
- [x] Reject numeric-string and boolean model confidence values while constructing semantic memory facts; only finite JSON numbers are preserved (bounded to 0–1), and malformed values use the existing neutral fallback of 0.5.
- [x] Add regression coverage for numeric strings, booleans, and valid numeric confidence values.
- [x] Verified on main commit `92bd2b701eb0f18c7b974c63fe3749bc157dfaca`: Android run #893 and Pages run #1901 completed successfully; the additional Infinity/NaN/range edge cases are tracked separately below and await their own CI run.
- [ ] This source-only hardening does not change the live nova-ai deployment; the live function remains version 161 and its five-file source parity must be rechecked after any separately authorized deployment.


### Semantic graph confidence edge-case regression — 2026-12-31
- [x] Extend semantic graph confidence tests to cover `Infinity`, `NaN`, and numeric values outside 0–1; preserve the implementation's existing neutral fallback and clamping behavior.
- [ ] Verify repository regression checks, Pages build/deploy/published verification, and Android regression/APK artifact for this main commit before marking the new cases CI-verified.


### Ambiguous memory-correction index type hardening — 2027-01-01
- Require model-proposed `fact_index` to be an actual integer; do not coerce numeric strings or booleans into an index when multiple facts match the same subject/predicate.
- Add regression coverage proving string, boolean, false, null, and numeric-string zero indexes fail closed for ambiguous corrections while a valid numeric index remains accepted.
- This preserves the existing subject/predicate/old-value matching and single-match fallback; it does not change memory storage or deletion behavior. CI verification is pending for the final test commit `35d119e8dfb85b8f6732fffb1864a442be9c7cf6`.
- Live `nova-ai` remains version 161 and exact five-file comparison on 2027-01-01 shows only `memory-utils.js` matches `main`; deployment and post-deploy parity verification remain blocked pending explicit authorization.


### Colloquial historical-recall routing — 2027-01-02
- [x] Extend the existing conversation-archive detector to recognize Egyptian-Arabic references such as «فاكرة لما اتكلمنا...» and «تفتكري إننا ناقشنا...», without broadening ordinary saved-number recall.
- [x] Make the existing semantic-planner gate defer to the archive detector first, so a past-chat reference retrieves transcript context without also paying for an unnecessary saved-memory/tool-planning call.
- [x] Add four focused regression assertions for both archive-positive phrases and their planner-negative routing; existing «فاكرة الرقم؟» and topic-switch assertions remain unchanged.
- [ ] Verify repository checks, Pages published-bundle verification, and Android regression/APK build for the resulting main head; source assertions are not a test pass.
- [x] Re-fetched live nova-ai version 161 and compared all five deployed source files byte-for-byte with main: only memory-utils.js matches; index.ts, conversation-intent.js, memory-graph.js, and semantic-tool-planner.js differ. source_sha256 is not returned in the current function payload. No production deployment was performed.
- [ ] Obtain explicit authorization before deploying the reviewed nova-ai bundle; afterward re-fetch all five files and verify exact parity before non-destructive owner-account memory tests.
- [ ] Owner-device conversation/reminder verification, durable Phase 5 GitHub monitoring, and Phase 6 latency/cost measurements remain open.
