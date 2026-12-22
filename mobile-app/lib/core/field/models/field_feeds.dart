import 'package:flutter/foundation.dart';

import '../../network/json_reader.dart';
import 'field_job.dart';

/// `GET /field/home` (M03).
@immutable
class FieldHome {
  const FieldHome({
    required this.date,
    required this.timezone,
    required this.firstName,
    required this.jobsToday,
    required this.openCorrections,
    required this.unreadNotifications,
    required this.upNext,
    this.priority,
  });

  factory FieldHome.fromJson(Map<String, Object?> json) {
    final counts = json.requireObject('counts');
    final priority = json.optObject('priority');
    return FieldHome(
      date: json.requireString('date'),
      timezone: json.requireString('timezone'),
      firstName: json.optObject('user')?.optString('firstName') ?? '',
      jobsToday: counts.optInt('jobsToday') ?? 0,
      openCorrections: counts.optInt('openCorrections') ?? 0,
      unreadNotifications: counts.optInt('unreadNotifications') ?? 0,
      priority: priority == null ? null : PriorityJob.fromJson(priority),
      upNext: json.objectList('upNext').map(UpNextVisit.fromJson).toList(),
    );
  }

  /// `YYYY-MM-DD` in the company time zone.
  final String date;
  final String timezone;
  final String firstName;
  final int jobsToday;
  final int openCorrections;
  final int unreadNotifications;
  final PriorityJob? priority;
  final List<UpNextVisit> upNext;
}

@immutable
class PriorityJob {
  const PriorityJob({
    required this.jobId,
    required this.jobNumber,
    required this.address,
    required this.status,
    required this.progress,
    required this.nextAction,
    this.name,
    this.visit,
  });

  factory PriorityJob.fromJson(Map<String, Object?> json) => PriorityJob(
        jobId: json.requireString('jobId'),
        jobNumber: json.requireString('jobNumber'),
        name: json.optString('name'),
        address: SiteAddress.fromJson(json.optObject('address')),
        status: StatusChip.fromJson(json.requireObject('status')),
        progress: EvidenceProgress.fromJson(json.optObject('progress')),
        nextAction: NextAction.fromJson(json.optObject('nextAction')),
        visit: Visit.parse(json.optObject('visit')),
      );

  final String jobId;
  final String jobNumber;
  final String? name;
  final SiteAddress address;
  final StatusChip status;
  final EvidenceProgress progress;
  final NextAction nextAction;
  final Visit? visit;

  String get title => name ?? jobNumber;
}

@immutable
class UpNextVisit {
  const UpNextVisit({
    required this.jobId,
    required this.jobNumber,
    this.street,
    this.suburb,
    this.startsAt,
    this.startLocal,
    this.visitLabel,
  });

  factory UpNextVisit.fromJson(Map<String, Object?> json) => UpNextVisit(
        jobId: json.requireString('jobId'),
        jobNumber: json.requireString('jobNumber'),
        street: json.optString('street'),
        suburb: json.optString('suburb'),
        startsAt: json.optDateTime('startsAt'),
        startLocal: json.optString('startLocal'),
        visitLabel: json.optString('visitLabel'),
      );

  final String jobId;
  final String jobNumber;
  final String? street;
  final String? suburb;
  final DateTime? startsAt;

  /// `17 Dec • 08:00 AEDT`
  final String? startLocal;
  final String? visitLabel;
}

enum JobScope { today, upcoming, completed }

/// `GET /field/jobs?scope=` row (M22, M42, M43).
@immutable
class JobListItem {
  const JobListItem({
    required this.jobId,
    required this.jobNumber,
    required this.address,
    required this.jobTypeLabel,
    required this.status,
    required this.fieldStatus,
    required this.progress,
    required this.packageVersion,
    required this.materialVersion,
    this.name,
    this.visit,
    this.installationDate,
    this.customerName,
    this.submittedAt,
  });

  factory JobListItem.fromJson(Map<String, Object?> json) => JobListItem(
        jobId: json.requireString('jobId'),
        jobNumber: json.requireString('jobNumber'),
        name: json.optString('name'),
        visit: Visit.parse(json.optObject('visit')),
        installationDate: json.optString('installationDate'),
        address: SiteAddress.fromJson(json.optObject('address')),
        jobTypeLabel: json.optString('jobTypeLabel') ?? '',
        customerName: json.optString('customerName'),
        status: json.optString('status') ?? '',
        fieldStatus: StatusChip.fromJson(json.requireObject('fieldStatus')),
        progress: EvidenceProgress.fromJson(json.optObject('progress')),
        packageVersion: json.optInt('packageVersion') ?? 0,
        materialVersion: json.optInt('materialVersion') ?? 0,
        submittedAt: json.optDateTime('submittedAt'),
      );

  final String jobId;
  final String jobNumber;
  final String? name;
  final Visit? visit;
  final String? installationDate;
  final SiteAddress address;
  final String jobTypeLabel;
  final String? customerName;
  final String status;
  final StatusChip fieldStatus;
  final EvidenceProgress progress;
  final int packageVersion;
  final int materialVersion;
  final DateTime? submittedAt;
}

@immutable
class JobListPage {
  const JobListPage({required this.items, required this.today, this.nextCursor});

  factory JobListPage.fromJson(Map<String, Object?> json) => JobListPage(
        items: json.objectList('items').map(JobListItem.fromJson).toList(),
        today: json.optString('today') ?? '',
        nextCursor: json.optString('nextCursor'),
      );

  final List<JobListItem> items;

  /// `YYYY-MM-DD` in the company time zone.
  final String today;
  final String? nextCursor;
}

@immutable
class ContactPhone {
  const ContactPhone({required this.e164, required this.display});

  static ContactPhone? parse(Map<String, Object?>? json) => json == null
      ? null
      : ContactPhone(e164: json.requireString('e164'), display: json.optString('display') ?? json.requireString('e164'));

  final String e164;
  final String display;
}

@immutable
class ContactPerson {
  const ContactPerson({
    required this.userId,
    required this.name,
    required this.initials,
    required this.roleLabel,
    this.phone,
    this.isLead = false,
    this.assignmentSummary = const [],
    this.dueAt,
  });

  factory ContactPerson.fromJson(Map<String, Object?> json) => ContactPerson(
        userId: json.requireString('userId'),
        name: json.requireString('name'),
        initials: json.optString('initials') ?? '',
        roleLabel: json.optString('roleLabel') ?? '',
        phone: ContactPhone.parse(json.optObject('phone')),
        isLead: json.optBool('isLead'),
        assignmentSummary: json.stringList('assignmentSummary'),
        dueAt: json.optDateTime('dueAt'),
      );

  final String userId;
  final String name;
  final String initials;
  final String roleLabel;
  final ContactPhone? phone;
  final bool isLead;
  final List<String> assignmentSummary;
  final DateTime? dueAt;
}

/// `GET /field/jobs/{id}/contacts` (M33).
@immutable
class JobContacts {
  const JobContacts({
    required this.jobNumber,
    required this.team,
    this.jobName,
    this.suburb,
    this.state,
    this.customerName,
    this.customerPhone,
    this.customerCallable = false,
    this.companyContact,
  });

  factory JobContacts.fromJson(Map<String, Object?> json) {
    final job = json.requireObject('job');
    final customer = json.optObject('customer');
    final company = json.optObject('companyContact');
    return JobContacts(
      jobNumber: job.requireString('jobNumber'),
      jobName: job.optString('name'),
      suburb: job.optString('suburb'),
      state: job.optString('state'),
      customerName: customer?.optString('name'),
      customerPhone: ContactPhone.parse(customer?.optObject('phone')),
      customerCallable: customer?.optBool('callable') ?? false,
      companyContact: company == null ? null : ContactPerson.fromJson(company),
      team: json.objectList('team').map(ContactPerson.fromJson).toList(),
    );
  }

  final String jobNumber;
  final String? jobName;
  final String? suburb;
  final String? state;
  final String? customerName;
  final ContactPhone? customerPhone;
  final bool customerCallable;
  final ContactPerson? companyContact;
  final List<ContactPerson> team;
}

/// `GET /field/notifications` row (M23).
@immutable
class FieldNotification {
  const FieldNotification({
    required this.id,
    required this.type,
    required this.category,
    required this.title,
    required this.createdAt,
    this.body,
    this.severity = 'neutral',
    this.reference,
    this.link,
    this.entityType,
    this.entityId,
    this.jobId,
    this.requiresAction = false,
    this.actionState = 'none',
    this.readAt,
  });

  factory FieldNotification.fromJson(Map<String, Object?> json, {DateTime? readAt}) => FieldNotification(
        id: json.requireString('id'),
        type: json.optString('type') ?? '',
        category: json.optString('category') ?? '',
        title: json.requireString('title'),
        body: json.optString('body'),
        severity: json.optString('severity') ?? 'neutral',
        reference: json.optString('reference'),
        link: json.optString('link'),
        entityType: json.optString('entityType'),
        entityId: json.optString('entityId'),
        jobId: json.optString('jobId'),
        requiresAction: json.optBool('requiresAction'),
        actionState: json.optString('actionState') ?? 'none',
        readAt: readAt ?? json.optDateTime('readAt'),
        createdAt: json.requireDateTime('createdAt'),
      );

  final String id;
  final String type;
  final String category;
  final String title;
  final String? body;

  /// `info`, `success`, `warning`, `critical` or `neutral`; see `toneFromWire`.
  final String severity;
  final String? reference;
  final String? link;
  final String? entityType;
  final String? entityId;
  final String? jobId;
  final bool requiresAction;
  final String actionState;
  final DateTime? readAt;
  final DateTime createdAt;

  bool get isRead => readAt != null;
}

/// `GET /field/tasks/{id}/history` row.
@immutable
class AttemptHistoryItem {
  const AttemptHistoryItem({
    required this.attemptId,
    required this.attemptNo,
    required this.kind,
    required this.label,
    required this.status,
    required this.receivedAt,
    this.submittedAt,
    this.byName,
    this.receivedCount,
    this.requiredCount,
    this.issueReference,
    this.issueReasonCode,
  });

  factory AttemptHistoryItem.fromJson(Map<String, Object?> json) => AttemptHistoryItem(
        attemptId: json.requireString('attemptId'),
        attemptNo: json.requireInt('attemptNo'),
        kind: json.optString('kind') ?? '',
        label: json.optString('label') ?? '',
        status: json.optString('status') ?? '',
        receivedAt: json.requireDateTime('receivedAt'),
        submittedAt: json.optDateTime('submittedAt'),
        byName: json.optString('byName'),
        receivedCount: json.optInt('receivedCount'),
        requiredCount: json.optInt('requiredCount'),
        issueReference: json.optString('issueReference'),
        issueReasonCode: json.optString('issueReasonCode'),
      );

  final String attemptId;
  final int attemptNo;

  /// `original` or `resubmission`.
  final String kind;

  /// `01 / original`
  final String label;
  final String status;
  final DateTime receivedAt;
  final DateTime? submittedAt;
  final String? byName;
  final int? receivedCount;
  final int? requiredCount;
  final String? issueReference;
  final String? issueReasonCode;
}

/// Record that already holds a serial, as far as the server discloses it.
@immutable
class DuplicateRecord {
  const DuplicateRecord({this.jobNumber, this.slotLabel, this.capturedAtLocal, this.recordedByName, this.status});

  factory DuplicateRecord.fromJson(Map<String, Object?> json) => DuplicateRecord(
        jobNumber: json.optString('jobNumber'),
        slotLabel: json.optString('slotLabel'),
        capturedAtLocal: json.optString('capturedAtLocal'),
        recordedByName: json.optString('recordedByName'),
        status: json.optString('status'),
      );

  final String? jobNumber;
  final String? slotLabel;
  final String? capturedAtLocal;
  final String? recordedByName;
  final String? status;
}

/// `GET /field/serials/duplicate-check`.
@immutable
class DuplicateCheck {
  const DuplicateCheck({required this.duplicate, this.scope, this.existing});

  factory DuplicateCheck.fromJson(Map<String, Object?> json) {
    final existing = json.optObject('existing');
    return DuplicateCheck(
      duplicate: json.optBool('duplicate'),
      scope: json.optString('scope'),
      existing: existing == null ? null : DuplicateRecord.fromJson(existing),
    );
  }

  final bool duplicate;

  /// `job`, `tenant` or `platform`; null when not a duplicate.
  final String? scope;
  final DuplicateRecord? existing;
}

/// `FieldCheckInResponse`.
@immutable
class CheckInResult {
  const CheckInResult({
    required this.checkInId,
    required this.status,
    required this.accepted,
    required this.flags,
    required this.receivedLocal,
    this.distanceMServer,
  });

  factory CheckInResult.fromJson(Map<String, Object?> json) => CheckInResult(
        checkInId: json.requireString('checkInId'),
        status: json.requireString('status'),
        accepted: json.optBool('accepted'),
        flags: json.stringList('flags'),
        receivedLocal: json.optString('receivedLocal') ?? '',
        distanceMServer: json.optDouble('distanceMServer'),
      );

  final String checkInId;

  /// `in_range`, `out_of_range`, `low_accuracy`, `stale_fix`, `no_fix`,
  /// `mock_location` or `review_requested`.
  final String status;
  final bool accepted;
  final List<String> flags;

  /// `08:36 AEDT`
  final String receivedLocal;
  final double? distanceMServer;
}
