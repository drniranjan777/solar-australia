import 'package:flutter/foundation.dart';

import '../../network/json_reader.dart';
import '../../theme/solara_tokens.dart';

/// Maps the API tone letters (y, r, g, b, n, v) or severities to a [Tone].
Tone toneFromWire(String? value) => switch (value) {
      'y' || 'yellow' || 'warning' => Tone.yellow,
      'r' || 'red' || 'critical' || 'danger' || 'error' => Tone.red,
      'g' || 'green' || 'success' => Tone.green,
      'b' || 'blue' || 'info' => Tone.blue,
      'v' || 'violet' => Tone.violet,
      _ => Tone.neutral,
    };

@immutable
class StatusChip {
  const StatusChip({required this.code, required this.label, required this.tone, required this.icon});

  factory StatusChip.fromJson(Map<String, Object?> json) => StatusChip(
        code: json.optString('code') ?? '',
        label: json.requireString('label'),
        tone: toneFromWire(json.optString('tone')),
        icon: json.optString('icon') ?? '',
      );

  final String code;
  final String label;
  final Tone tone;

  /// Lucide icon key; resolve with `lucideIcon`.
  final String icon;
}

@immutable
class EvidenceProgress {
  const EvidenceProgress({required this.complete, required this.applicable, required this.percent});

  factory EvidenceProgress.fromJson(Map<String, Object?>? json) => EvidenceProgress(
        complete: json?.optInt('complete') ?? 0,
        applicable: json?.optInt('applicable') ?? 0,
        percent: json?.optInt('percent') ?? 0,
      );

  final int complete;
  final int applicable;
  final int percent;
}

enum NextActionType {
  checkIn('check_in'),
  resubmit('resubmit'),
  capture('capture'),
  handoff('handoff'),
  none('none');

  const NextActionType(this.wire);

  final String wire;

  static NextActionType parse(String? value) => values.firstWhere((v) => v.wire == value, orElse: () => none);
}

@immutable
class NextAction {
  const NextAction({required this.type, required this.label, this.taskId, this.issueId});

  factory NextAction.fromJson(Map<String, Object?>? json) => NextAction(
        type: NextActionType.parse(json?.optString('type')),
        label: json?.optString('label') ?? '',
        taskId: json?.optString('taskId'),
        issueId: json?.optString('issueId'),
      );

  static const NextAction nothing = NextAction(type: NextActionType.none, label: 'Nothing to do right now');

  final NextActionType type;
  final String label;
  final String? taskId;
  final String? issueId;
}

@immutable
class Visit {
  const Visit({
    required this.visitId,
    required this.visitType,
    required this.label,
    required this.startsAt,
    required this.endsAt,
    required this.startLocal,
    required this.status,
  });

  factory Visit.fromJson(Map<String, Object?> json) => Visit(
        visitId: json.requireString('visitId'),
        visitType: json.optString('visitType') ?? '',
        label: json.optString('label') ?? '',
        startsAt: json.requireDateTime('startsAt'),
        endsAt: json.requireDateTime('endsAt'),
        startLocal: json.optString('startLocal') ?? '',
        status: json.optString('status') ?? '',
      );

  static Visit? parse(Map<String, Object?>? json) => json == null ? null : Visit.fromJson(json);

  final String visitId;
  final String visitType;
  final String label;
  final DateTime startsAt;
  final DateTime endsAt;

  /// `08:00 AEDT`
  final String startLocal;
  final String status;
}

@immutable
class SiteAddress {
  const SiteAddress({this.line, this.full, this.street, this.suburb, this.state, this.postcode});

  factory SiteAddress.fromJson(Map<String, Object?>? json) => SiteAddress(
        line: json?.optString('line'),
        full: json?.optString('full'),
        street: json?.optString('street'),
        suburb: json?.optString('suburb'),
        state: json?.optString('state'),
        postcode: json?.optString('postcode'),
      );

  /// `18 Linden Road, Brighton`
  final String? line;

  /// `18 Linden Road, Brighton VIC 3186`
  final String? full;
  final String? street;
  final String? suburb;
  final String? state;
  final String? postcode;

  /// `Brighton, VIC`
  String get suburbState => [suburb, state].nonNulls.join(', ');
}

@immutable
class SitePin {
  const SitePin({required this.pinVersionId, required this.versionNo, required this.lat, required this.lng});

  factory SitePin.fromJson(Map<String, Object?> json) => SitePin(
        pinVersionId: json.requireString('pinVersionId'),
        versionNo: json.requireInt('versionNo'),
        lat: json.requireDouble('lat'),
        lng: json.requireDouble('lng'),
      );

  final String pinVersionId;
  final int versionNo;
  final double lat;
  final double lng;
}

@immutable
class JobSite {
  const JobSite({required this.siteId, required this.address, required this.timezone, this.pin, this.accessNote});

  factory JobSite.fromJson(Map<String, Object?> json) {
    final pin = json.optObject('pin');
    return JobSite(
      siteId: json.requireString('siteId'),
      address: SiteAddress.fromJson(json.optObject('address')),
      timezone: json.requireString('timezone'),
      pin: pin == null ? null : SitePin.fromJson(pin),
      accessNote: json.optString('accessNote'),
    );
  }

  final String siteId;
  final SiteAddress address;
  final String timezone;

  /// Null until the office confirms a pin; check-in is then not possible.
  final SitePin? pin;
  final String? accessNote;
}

@immutable
class SystemSize {
  const SystemSize({
    this.dcKw,
    this.acKw,
    this.batteryUsableKwh,
    this.batteryNominalKwh,
    this.panelCount = 0,
    this.inverterCount = 0,
    this.batteryModuleCount = 0,
  });

  factory SystemSize.fromJson(Map<String, Object?>? json) => SystemSize(
        dcKw: json?.optDouble('dcKw'),
        acKw: json?.optDouble('acKw'),
        batteryUsableKwh: json?.optDouble('batteryUsableKwh'),
        batteryNominalKwh: json?.optDouble('batteryNominalKwh'),
        panelCount: json?.optInt('panelCount') ?? 0,
        inverterCount: json?.optInt('inverterCount') ?? 0,
        batteryModuleCount: json?.optInt('batteryModuleCount') ?? 0,
      );

  final double? dcKw;
  final double? acKw;
  final double? batteryUsableKwh;
  final double? batteryNominalKwh;
  final int panelCount;
  final int inverterCount;
  final int batteryModuleCount;
}

@immutable
class TeamMember {
  const TeamMember({
    required this.userId,
    required this.memberId,
    required this.name,
    required this.initials,
    required this.jobRoles,
    required this.roleLabel,
    required this.isLead,
  });

  factory TeamMember.fromJson(Map<String, Object?> json) => TeamMember(
        userId: json.requireString('userId'),
        memberId: json.requireString('memberId'),
        name: json.requireString('name'),
        initials: json.optString('initials') ?? '',
        jobRoles: json.stringList('jobRoles'),
        roleLabel: json.optString('roleLabel') ?? '',
        isLead: json.optBool('isLead'),
      );

  final String userId;
  final String memberId;
  final String name;
  final String initials;
  final List<String> jobRoles;
  final String roleLabel;
  final bool isLead;
}

@immutable
class JobPermissions {
  const JobPermissions({
    this.canCheckIn = false,
    this.canCapture = false,
    this.canRaiseIssue = false,
    this.canSign = false,
    this.canSubmit = false,
    this.canSeeContacts = false,
  });

  factory JobPermissions.fromJson(Map<String, Object?>? json) => JobPermissions(
        canCheckIn: json?.optBool('canCheckIn') ?? false,
        canCapture: json?.optBool('canCapture') ?? false,
        canRaiseIssue: json?.optBool('canRaiseIssue') ?? false,
        canSign: json?.optBool('canSign') ?? false,
        canSubmit: json?.optBool('canSubmit') ?? false,
        canSeeContacts: json?.optBool('canSeeContacts') ?? false,
      );

  final bool canCheckIn;
  final bool canCapture;
  final bool canRaiseIssue;
  final bool canSign;
  final bool canSubmit;
  final bool canSeeContacts;
}

@immutable
class TemplateRef {
  const TemplateRef({required this.templateVersionId, required this.label, required this.versionNo, this.code});

  factory TemplateRef.fromJson(Map<String, Object?> json) => TemplateRef(
        templateVersionId: json.requireString('templateVersionId'),
        code: json.optString('code'),
        label: json.optString('label') ?? '',
        versionNo: json.optInt('versionNo') ?? 0,
      );

  final String templateVersionId;

  /// Checklist code, e.g. `PVB`.
  final String? code;
  final String label;
  final int versionNo;
}

/// `FieldJobDetail`: the `job` object of a package and `GET /field/jobs/{id}`.
@immutable
class FieldJob {
  const FieldJob({
    required this.jobId,
    required this.jobNumber,
    required this.jobType,
    required this.jobTypeLabel,
    required this.status,
    required this.fieldStatus,
    required this.readOnly,
    required this.materialVersion,
    required this.packageVersion,
    required this.system,
    required this.team,
    required this.myRoles,
    required this.isLead,
    required this.progress,
    required this.nextAction,
    required this.permissions,
    this.name,
    this.template,
    this.installationDate,
    this.visit,
    this.site,
    this.customerName,
    this.notes,
  });

  factory FieldJob.fromJson(Map<String, Object?> json) {
    final template = json.optObject('template');
    final site = json.optObject('site');
    return FieldJob(
      jobId: json.requireString('jobId'),
      jobNumber: json.requireString('jobNumber'),
      name: json.optString('name'),
      jobType: json.optString('jobType') ?? '',
      jobTypeLabel: json.optString('jobTypeLabel') ?? '',
      status: json.requireString('status'),
      fieldStatus: StatusChip.fromJson(json.requireObject('fieldStatus')),
      readOnly: json.optBool('readOnly'),
      materialVersion: json.requireInt('materialVersion'),
      packageVersion: json.requireInt('packageVersion'),
      template: template == null ? null : TemplateRef.fromJson(template),
      installationDate: json.optString('installationDate'),
      visit: Visit.parse(json.optObject('visit')),
      site: site == null ? null : JobSite.fromJson(site),
      system: SystemSize.fromJson(json.optObject('system')),
      team: json.objectList('team').map(TeamMember.fromJson).toList(),
      customerName: json.optString('customerName'),
      notes: json.optString('notes'),
      myRoles: json.stringList('myRoles'),
      isLead: json.optBool('isLead'),
      progress: EvidenceProgress.fromJson(json.optObject('progress')),
      nextAction: NextAction.fromJson(json.optObject('nextAction')),
      permissions: JobPermissions.fromJson(json.optObject('permissions')),
    );
  }

  final String jobId;
  final String jobNumber;
  final String? name;

  /// `PV` or `PVB`.
  final String jobType;
  final String jobTypeLabel;

  /// Server job status, e.g. `in_progress`.
  final String status;
  final StatusChip fieldStatus;
  final bool readOnly;

  /// Sent back as `jobVersion` with captures and check-ins.
  final int materialVersion;
  final int packageVersion;
  final TemplateRef? template;

  /// `YYYY-MM-DD`
  final String? installationDate;
  final Visit? visit;
  final JobSite? site;
  final SystemSize system;
  final List<TeamMember> team;
  final String? customerName;
  final String? notes;
  final List<String> myRoles;
  final bool isLead;
  final EvidenceProgress progress;
  final NextAction nextAction;
  final JobPermissions permissions;

  String get title => name ?? jobNumber;
}
