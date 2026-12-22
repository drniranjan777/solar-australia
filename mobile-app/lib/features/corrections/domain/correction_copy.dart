import '../../../core/issues/issue_models.dart';
import '../../../core/network/api_error.dart';
import '../../../core/theme/solara_tokens.dart';
import '../../../core/time/site_time.dart';

typedef PillText = ({String label, Tone tone, String icon});

PillText correctionPill(FieldIssue issue, DateTime now) => switch (issue.status) {
      IssueStatus.open when issue.isOverdue(now) => (label: 'Overdue', tone: Tone.red, icon: 'alert-circle'),
      IssueStatus.open => (label: 'Action required', tone: Tone.red, icon: 'alert-circle'),
      IssueStatus.resubmitted => (label: 'Resubmitted', tone: Tone.yellow, icon: 'clock-3'),
      IssueStatus.underAssessment => (label: 'Under assessment', tone: Tone.yellow, icon: 'shield-alert'),
      IssueStatus.resolved => (label: 'Resolved', tone: Tone.green, icon: 'circle-check'),
      IssueStatus.cancelled => (label: 'Withdrawn', tone: Tone.neutral, icon: 'minus'),
      IssueStatus.draft || IssueStatus.unknown => (label: 'In review', tone: Tone.neutral, icon: 'circle-dot'),
    };

/// `Due today` / `14:30 AEDT`, `Due` / `18 Dec • 14:30 AEDT`.
({String label, String value}) dueText(DateTime due, DateTime now, SiteTime time) {
  final days = time.day(due).difference(time.day(now)).inDays;
  return switch (days) {
    0 => (label: 'Due today', value: time.timeWithZone(due)),
    1 => (label: 'Due tomorrow', value: time.timeWithZone(due)),
    _ => (label: 'Due', value: time.dateTime(due, year: false)),
  };
}

/// `11:14 AEDT` on the same day, else with the date.
String momentText(DateTime value, DateTime now, SiteTime time) =>
    time.isSameDay(value, now) ? time.timeWithZone(value) : time.dateTime(value, year: false);

/// `10:43` on the same day, else `16 Dec • 10:43 AEDT`.
String shortMoment(DateTime value, DateTime now, SiteTime time) =>
    time.isSameDay(value, now) ? time.time(value) : time.dateTime(value, year: false);

const List<String> _words = [
  'zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', //
];

String countWord(int count) => count < _words.length ? _words[count] : '$count';

String capitalise(String text) => '${text[0].toUpperCase()}${text.substring(1)}';

/// `Module 06` → `module 06` inside a button label; `SH10RT label` stays.
String inSentence(String label) {
  final first = label.split(' ').first;
  if (!RegExp(r'^[A-Z][a-z]+$').hasMatch(first)) return label;
  return '${first.toLowerCase()}${label.substring(first.length)}';
}

/// `All six serials received`, `Photo received`.
String allReceivedTitle(int required, {required bool serials}) {
  if (required == 1) return serials ? 'Serial received' : 'Photo received';
  return 'All ${countWord(required)} ${serials ? 'serials' : 'photos'} received';
}

/// `One serial still missing`.
String missingTitle(int count, {required bool serials}) {
  final noun = '${serials ? 'serial' : 'photo'}${count == 1 ? '' : 's'}';
  return '${capitalise(countWord(count))} $noun still missing';
}

/// The server counts serials or photos; the label says which.
bool countsSerials(FieldIssue issue) => issue.countLabel.toLowerCase().contains('serial');

/// Rules of a free text note, as checked by the API.
abstract final class NoteRules {
  static const int min = 10;
  static const int max = 500;

  static bool isShort(String text) => text.trim().length < min;
}

/// Why [text] cannot go along with a resubmission.
String? resubmitNoteError(String text, {required bool required}) {
  final note = text.trim();
  if (note.isEmpty) return required ? 'Add a note explaining the change.' : null;
  return NoteRules.isShort(note) ? 'Use at least ${NoteRules.min} characters.' : null;
}

/// Why a resubmission was not taken, and what to do.
({String title, String message}) resubmitProblem(ApiError error) {
  switch (error.code) {
    case 'REQUIREMENT_INCOMPLETE':
      final labels = [for (final s in missingSlotsOf(error.details)) if (s.label.isNotEmpty) s.label];
      return (
        title: 'Something is still missing',
        message: labels.isEmpty ? error.userMessage : 'The office does not have: ${labels.join(', ')}.',
      );
    case 'ISSUE_CLOSED':
      return (title: 'This correction changed', message: error.userMessage);
    case 'ITEM_NOT_USABLE':
      return (
        title: 'An item can no longer be used',
        message: 'It was already returned or replaced. Check the items below and record it again.',
      );
    case 'NOT_ASSIGNED_TASK':
      return (
        title: 'This request is assigned to someone else',
        message: 'Your evidence is kept. Contact the office with any questions.',
      );
  }
  // The request may have arrived; it is repeated unchanged.
  if (error.isNetworkProblem) {
    return (
      title: 'No answer from the office',
      message: 'The task may already be sent. Try again when you are connected; it is never sent twice.',
    );
  }
  return (title: 'Not sent', message: error.userMessage);
}
