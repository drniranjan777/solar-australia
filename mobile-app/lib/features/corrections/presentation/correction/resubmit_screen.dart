import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/field/rules/job_view.dart';
import '../../../../core/issues/issue_models.dart';
import '../../../../core/issues/issue_providers.dart';
import '../../../../core/network/api_error.dart';
import '../../../../core/routing/routes.dart';
import '../../../../core/sync/field_actions.dart';
import '../../../../core/theme/solara_tokens.dart';
import '../../../../core/time/server_clock.dart';
import '../../../../core/time/site_time.dart';
import '../../../../core/widgets/widgets.dart';
import '../../../jobs/application/jobs_providers.dart';
import '../../../jobs/presentation/shared/help_button.dart';
import '../../application/corrections_providers.dart';
import '../../domain/correction_answers.dart';
import '../../domain/correction_copy.dart';
import '../../domain/correction_path.dart';
import '../shared/issue_gate.dart';
import '../shared/set_aside_sheet.dart';
import '../shared/task_history_sheet.dart';
import 'answer_panel.dart';

/// M16 — checks the answers to a correction and sends the returned task back
/// to its reviewer. Needs a connection; a repeat after a lost answer is safe.
class ResubmitScreen extends ConsumerStatefulWidget {
  const ResubmitScreen({super.key, required this.jobId, required this.issueId});

  final String jobId;
  final String issueId;

  @override
  ConsumerState<ResubmitScreen> createState() => _ResubmitScreenState();
}

class _ResubmitScreenState extends ConsumerState<ResubmitScreen> {
  final TextEditingController _note = TextEditingController();
  late final IssueKey _key = (jobId: widget.jobId, issueId: widget.issueId);
  bool _checked = false;
  bool _sending = false;
  String? _serverNoteError;
  ({String title, String message})? _problem;

  @override
  void dispose() {
    _note.dispose();
    super.dispose();
  }

  Future<void> _send(CorrectionAnswers answers) async {
    final note = _note.text.trim();
    final noteProblem = resubmitNoteError(note, required: answers.needsNote);
    setState(() {
      _checked = true;
      _serverNoteError = null;
      _problem = null;
      _sending = noteProblem == null;
    });
    if (noteProblem != null) return announce(context, noteProblem);
    try {
      await ref.read(resubmissionSettlementProvider(widget.issueId).future);
      final receipt = await ref
          .read(issueRepositoryProvider)
          .resubmit(widget.issueId, items: answers.items, note: note.isEmpty ? null : note);
      if (!mounted) return;
      unawaited(refreshIssue(ref, _key));
      context.pushReplacement(Routes.correctionSent(widget.jobId, widget.issueId), extra: receipt);
    } on ApiError catch (error) {
      if (mounted) _failed(error);
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _sending = false;
        _problem = (title: 'Not sent', message: 'Something went wrong. Try again; the task is never sent twice.');
      });
    }
  }

  void _failed(ApiError error) {
    final note = error.fieldError('note');
    setState(() {
      _sending = false;
      _serverNoteError = note;
      if (note == null) _problem = resubmitProblem(error);
    });
    announce(context, note ?? '${_problem!.title}. ${_problem!.message}');
    // The server knows better than this copy.
    if (note == null && error.refusedByApi) unawaited(refreshIssue(ref, _key));
  }

  @override
  Widget build(BuildContext context) => IssueGate(
        issueKey: _key,
        title: 'Resubmit task',
        onBack: () => goBack(context, fallback: Routes.correction(widget.jobId, widget.issueId)),
        builder: (context, ref, issue, state) {
          final answers = ref.watch(correctionAnswersProvider(_key));
          final task = issue.taskId == null ? null : state.view?.task(issue.taskId!);
          final open = issue.canAct &&
              issue.status == IssueStatus.open &&
              answers != null && task != null && answers.slots.isNotEmpty;
          final online = ref.watch(isOnlineProvider) && !(state.error?.isNetworkProblem ?? false);
          final parts = open ? _form(issue, task, answers, online: online) : _notOpen(issue);
          return (
            content: parts.content,
            bottom: [
              ...parts.bottom,
              if (issue.taskId != null)
                LinkButton(
                  key: const Key('resubmit.history'),
                  label: 'View task history',
                  icon: LucideIcons.history,
                  onPressed: () => unawaited(showTaskHistory(context, jobId: widget.jobId, taskId: issue.taskId!)),
                ),
            ],
          );
        },
      );

  Widget? get _problemAlert => _problem == null
      ? null
      : AlertBox(
          key: const Key('resubmit.problem'),
          tone: Tone.red,
          icon: LucideIcons.circleAlert,
          title: _problem!.title,
          message: _problem!.message,
          liveRegion: true,
        );

  ScreenParts _notOpen(FieldIssue issue) {
    final sent = issue.status == IssueStatus.resubmitted;
    return (
      content: [
        ?_problemAlert,
        ScreenTitle(title: issue.targetLabel, subtitle: issue.reference),
        AlertBox(
          key: const Key('resubmit.unavailable'),
          tone: Tone.neutral,
          icon: LucideIcons.lock,
          title: sent ? 'This task was resubmitted' : 'Nothing to resubmit here',
          message: issue.canAct
              ? 'The saved checklist is older than this request. Open the request to download it.'
              : 'This request no longer waits for you.',
        ),
      ],
      bottom: [
        PrimaryButton(
          key: const Key('resubmit.openRequest'),
          label: sent ? 'View submission receipt' : 'Open correction request',
          icon: sent ? LucideIcons.receipt : LucideIcons.fileText,
          onPressed: () => context.pushReplacement(
            sent ? Routes.correctionSent(widget.jobId, widget.issueId) : Routes.correction(widget.jobId, widget.issueId),
          ),
        ),
      ],
    );
  }

  ScreenParts _form(FieldIssue issue, TaskView task, CorrectionAnswers answers, {required bool online}) {
    final now = ref.watch(clockProvider)();
    final time = ref.watch(jobTimeProvider(widget.jobId));
    final serials = task.task.isSerialScan;
    final required = answers.needsNote;
    final next = answers.missing.where((s) => s.state == AnswerState.missing && canRecapture(issue, task, s)).firstOrNull;
    final reviewer = issue.reviewerFirstName;
    return (
      content: [
        ScreenTitle(title: issue.targetLabel, subtitle: _subtitle(answers, time, serials: serials)),
        ?_problemAlert,
        for (final answer in answers.open)
          AnswerPanel(
            jobId: widget.jobId,
            answer: answer,
            time: time,
            now: now,
            online: online,
            scans: serials,
            recapture: canRecapture(issue, task, answer) ? recaptureLocation(widget.jobId, task, answer) : null,
          ),
        if (answers.isComplete)
          FieldInput(
            label: 'Note for reviewer',
            fieldKey: const Key('resubmit.note'),
            controller: _note,
            minLines: 1,
            maxLines: 5,
            maxLength: NoteRules.max,
            keyboardType: TextInputType.multiline,
            autocorrect: true,
            textCapitalization: TextCapitalization.sentences,
            enabled: !_sending,
            helperText: required ? 'Explain the change. It differs from what was sent back.' : null,
            errorText: _serverNoteError ?? (_checked ? resubmitNoteError(_note.text, required: required) : null),
            onChanged: (_) => setState(() => _serverNoteError = null),
          ),
        _readiness(answers, task, serials: serials),
        for (final option in ref.watch(setAsideOptionsProvider(widget.jobId)))
          if (option.taskId == issue.taskId)
            LinkButton(
              key: Key('resubmit.setAside.${option.id}'),
              label: 'Set aside refused item',
              icon: LucideIcons.archive,
              onPressed: () => unawaited(showSetAsideSheet(context, jobId: widget.jobId, option: option)),
            ),
      ],
      bottom: [
        if (next != null)
          PrimaryButton(
            key: const Key('resubmit.capture'),
            label: '${serials ? 'Scan' : 'Capture'} ${inSentence(next.label)}',
            icon: serials ? LucideIcons.scanBarcode : LucideIcons.camera,
            onPressed: () => context.pushReplacement(recaptureLocation(widget.jobId, task, next)),
          )
        else
          PrimaryButton(
            key: const Key('resubmit.send'),
            label: !online
                ? FieldAction.resubmission.connectLabel!
                : reviewer == null
                    ? 'Resubmit for review'
                    : 'Resubmit to $reviewer',
            icon: online ? LucideIcons.send : LucideIcons.wifiOff,
            loading: _sending,
            onPressed: online && answers.canResubmit ? () => unawaited(_send(answers)) : null,
          ),
        if (!answers.isComplete)
          LinkButton(
            key: const Key('resubmit.noOriginal'),
            label: 'No original available',
            icon: LucideIcons.flag,
            onPressed: () => unawaited(context.push(escalationLocation(issue))),
          ),
      ],
    );
  }

  static String? _subtitle(CorrectionAnswers answers, SiteTime time, {required bool serials}) {
    final recorded = answers.open.where((s) => s.capturedAt != null).toList();
    if (recorded.isEmpty) return null;
    final fresh = recorded.any((s) => s.takenAfterRequest);
    final kind = '${fresh ? 'New' : 'Original'} ${serials ? 'scan' : 'photo'}${recorded.length == 1 ? '' : 's'}';
    final days = {for (final s in recorded) time.date(s.capturedAt!)};
    return days.length == 1 ? '$kind / ${days.single}' : kind;
  }

  static Widget _readiness(CorrectionAnswers answers, TaskView task, {required bool serials}) {
    if (!answers.isComplete) {
      return AlertBox(
        key: const Key('resubmit.missing'),
        tone: Tone.red,
        icon: LucideIcons.circleAlert,
        title: missingTitle(answers.missing.length, serials: serials),
        message: 'The task goes back to review once the office has every returned item.',
      );
    }
    if (answers.waiting.isNotEmpty) {
      return AlertBox(
        key: const Key('resubmit.waiting'),
        tone: Tone.yellow,
        icon: LucideIcons.clock3,
        title: 'Waiting for upload',
        message: 'You can resubmit once the '
            '${answers.waiting.any((s) => s.takenAfterRequest) ? 'new evidence' : 'original'} has synced.',
      );
    }
    return AlertBox(
      key: const Key('resubmit.ready'),
      tone: Tone.green,
      icon: LucideIcons.circleCheck,
      title: answers.received >= task.required
          ? allReceivedTitle(task.required, serials: serials)
          : 'Returned items received',
      message: 'Only the returned task will go back to review. Other accepted work stays complete.',
    );
  }
}
