import 'package:flutter_test/flutter_test.dart';
import 'package:solara_field/core/database/app_database.dart';
import 'package:solara_field/core/field/job_package_store.dart';
import 'package:solara_field/core/field/local_evidence.dart';
import 'package:solara_field/core/field/models/job_package.dart';
import 'package:solara_field/core/field/rules/job_view.dart';
import 'package:solara_field/core/handoff/handoff_models.dart';
import 'package:solara_field/core/sync/queue_kinds.dart';
import 'package:solara_field/features/handoff/domain/leave_summary.dart';

import '../../support/field_fixtures.dart';
import '../../support/signing_fixtures.dart';
import 'handoff_harness.dart';

JobView _view({List<Map<String, Object?>>? tasks, Map<String, Object?>? job}) {
  final at = DateTime.utc(2026, 12, 17, 1);
  return buildJobView(
    StoredPackage(
      package: JobPackage.fromJson(packageJson(tasks: tasks ?? handoffTasks(), job: job)),
      fetchedAt: at,
      checkedAt: at,
    ),
    const LocalEvidence(),
  );
}

QueueItem _item(
  String id, {
  QueueItemState state = QueueItemState.queued,
  String? job = jobId,
  String kind = QueueKinds.document,
}) {
  final at = DateTime.utc(2026, 12, 17, 1);
  return QueueItem(
    id: id,
    userId: 'user-1',
    kind: kind,
    label: id,
    jobId: job,
    method: 'POST',
    path: '/x',
    state: state,
    attempts: 0,
    progress: 0,
    priority: 100,
    createdAt: at,
    updatedAt: at,
  );
}

LeaveSummary _summary({
  JobView? view,
  Map<String, Object?>? handoff,
  LeaveQueue queue = const LeaveQueue(),
  bool online = true,
  bool stale = false,
}) =>
    LeaveSummary.of(
      view: view ?? _view(),
      handoff: handoff == null ? null : Handoff.fromJson(handoff),
      queue: queue,
      online: online,
      stale: stale,
    );

void main() {
  group('what may be submitted', () {
    test('everything on the server and confirmed', () {
      final s = _summary(handoff: readyHandoff());
      expect((s.canSubmit, s.block, s.notice), (true, null, LeaveNotice.ready));
    });

    test('never against the word of the server, even when nothing looks wrong here', () {
      final s = _summary(handoff: blockedHandoff(['SOMETHING_NEW']));
      expect((s.canSubmit, s.block, s.notice), (false, SubmitBlock.office, LeaveNotice.unconfirmed));
    });

    test('not offline, and not before the office answered', () {
      expect(_summary(handoff: readyHandoff(), online: false).block, SubmitBlock.offline);
      expect(_summary().block, SubmitBlock.loading);
      expect(_summary().fromDevice, isTrue);
    });

    test('waiting and refused records are different things', () {
      final waiting = _summary(handoff: readyHandoff(), queue: const LeaveQueue(waiting: 2));
      expect((waiting.block, waiting.notice), (SubmitBlock.waiting, LeaveNotice.waiting));
      final refused = _summary(handoff: readyHandoff(), queue: const LeaveQueue(attention: 1));
      expect((refused.block, refused.notice), (null, LeaveNotice.refused));
    });

    test('missing items come before waiting ones', () {
      final s = _summary(
        view: _view(tasks: handoffTasks(panels: false)),
        handoff: blockedHandoff(['FIELD_WORK_INCOMPLETE'], {
          'rows': [handoffRowJson('panel_serials', 'Panel serials', captured: 0, required: 2)],
          'otherIncomplete': [
            {'taskId': taskId('PV-04'), 'label': 'Panel serials', 'captured': 0, 'required': 2, 'assigneeName': 'Leo Chen'},
          ],
        }),
        queue: const LeaveQueue(waiting: 1),
      );
      expect((s.block, s.notice, s.missingCount), (SubmitBlock.missing, LeaveNotice.missing, 2));
      expect(s.lines, hasLength(1), reason: 'the open task belongs to a row that is already shown');
    });

    test('an open correction blocks; a hold does not', () {
      final correction = _summary(
        handoff: blockedHandoff(['OPEN_CORRECTION'], {
          'openCorrections': [
            {'issueId': 'issue-1', 'reference': 'COR-0007', 'status': 'open', 'taskLabel': 'Property photo', 'dueAt': null},
          ],
        }),
      );
      expect((correction.block, correction.notice), (SubmitBlock.correction, LeaveNotice.correction));
      final hold = _summary(
        handoff: readyHandoff({
          'holds': [
            {'issueId': 'hold-1', 'reference': 'CMP-0001', 'status': 'open', 'taskLabel': null, 'dueAt': null},
          ],
        }),
      );
      expect((hold.canSubmit, hold.notice), (true, LeaveNotice.holds));
      expect(hold.holdReferences, ['CMP-0001']);
    });

    test('only the field lead', () {
      final s = _summary(handoff: blockedHandoff(['NOT_FIELD_LEAD'], {'isLead': false}));
      expect(s.block, SubmitBlock.notLead);
      expect(s.block!.text(s.leadName), 'Only the field lead (Leo Chen) can submit field work.');
      expect(SubmitBlock.notLead.text(null), 'Only the field lead can submit field work.');
    });

    test('the check-in comes first', () {
      final tasks = handoffTasks();
      tasks[0] = taskJson('CHK-01', label: 'Site check-in', evidenceType: 'location', cameraDefault: null);
      final s = _summary(
        view: _view(tasks: tasks, job: jobJson(status: 'assigned')),
        handoff: blockedHandoff(['JOB_NOT_ACTIVE', 'NOT_CHECKED_IN'], {'checkedIn': false}),
      );
      expect((s.block, s.notice), (SubmitBlock.notCheckedIn, LeaveNotice.notCheckedIn));
    });
  });

  group('after a submission', () {
    test('it is with the office', () {
      final s = _summary(
        handoff: blockedHandoff(['ALREADY_SUBMITTED'], {
          'submittedAt': '2026-12-17T01:30:00.000Z',
          'review': {'status': 'waiting', 'reviewerName': null},
        }),
      );
      expect((s.submitted, s.canSubmit, s.notice), (true, false, LeaveNotice.submitted));
    });

    test('a correction opens it again', () {
      final s = _summary(
        view: _view(job: jobJson(status: 'correction')),
        handoff: readyHandoff({
          'submittedAt': '2026-12-17T01:30:00.000Z',
          'review': {'status': 'changes_requested', 'reviewerName': null},
        }),
      );
      expect((s.submitted, s.canSubmit), (false, true));
    });

    test('offline the saved job says so', () {
      final s = _summary(view: _view(job: jobJson(status: 'field_submitted')), online: false);
      expect((s.submitted, reviewLabel(s.reviewStatus)), (true, 'Pending'));
    });

    test('a job on hold takes no submission', () {
      final s = _summary(view: _view(job: jobJson(status: 'on_hold')), handoff: blockedHandoff(['JOB_NOT_ACTIVE']));
      expect((s.block, s.notice), (SubmitBlock.jobClosed, LeaveNotice.jobClosed));
    });
  });

  test('without the server the rows are counted here, with the names of team mates', () {
    final s = _summary(view: _view(tasks: handoffTasks(selfie: false, mine: false)), online: false);
    expect([for (final l in s.lines) l.line.row.label], ['Installation stages', 'Panel serials']);
    expect(s.lines.first.line.missing, 1);
    expect(s.lines.first.assignees, ['Ravi Shah']);
    expect(s.lines.last.line.isReady, isTrue);
  });

  test('a saved answer is topped up with what this device knows was received', () {
    final old = blockedHandoff(['FIELD_WORK_INCOMPLETE'], {
      'rows': [handoffRowJson('panel_serials', 'Panel serials', captured: 1, required: 2)],
    });
    expect(_summary(handoff: old, stale: true).missingCount, 0);
    expect(_summary(handoff: old).missingCount, 1, reason: 'a fresh answer wins');
    expect(_summary(handoff: old, stale: true).canSubmit, isFalse);
  });

  test('the outbox counts this job only; items behind a refused one need attention', () {
    final queue = LeaveQueue.of(
      [
        _item('a'),
        _item('b', state: QueueItemState.failed),
        _item('c', state: QueueItemState.held),
        _item('d'),
        _item('e', state: QueueItemState.synced),
        _item('f', job: 'another-job'),
        _item('g', kind: QueueKinds.notificationRead),
      ],
      jobId: jobId,
      blocked: {'d'},
    );
    expect((queue.waiting, queue.failed, queue.attention, queue.total), (2, 1, 2, 4));
    expect(queue.refusedLabels, ['c', 'd']);
  });
}
