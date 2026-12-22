import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/signing/signing_models.dart';
import '../../../../core/theme/solara_tokens.dart';
import '../../../../core/utils/formatters.dart';
import '../../../../core/widgets/widgets.dart';
import '../../domain/signature_text.dart';

/// Whether the customer may sign now, as decided by the server (M17).
class CustomerSigningAlert extends StatelessWidget {
  const CustomerSigningAlert({super.key, required this.signatures, required this.canRequest});

  final JobSignatures signatures;

  /// The signed-in user may hand over the device or send a link.
  final bool canRequest;

  String get _next => canRequest
      ? 'Hand over the device or request a secure link.'
      : 'Your role cannot start customer signing. Ask the field lead or the office.';

  String get _professionals => switch (signatures.professionals.length) {
        0 => 'No professional declaration is required.',
        1 => 'The professional declaration is complete.',
        2 => 'The two professional declarations are complete.',
        3 => 'The three professional declarations are complete.',
        final count => 'The $count professional declarations are complete.',
      };

  @override
  Widget build(BuildContext context) {
    final customer = signatures.customer;
    if (signatures.isComplete) {
      return const AlertBox(
        key: Key('customer.complete'),
        tone: Tone.green,
        icon: LucideIcons.circleCheck,
        title: 'All signatures received',
      );
    }
    if (signatures.customerSigned || signatures.signers.isEmpty) return const SizedBox.shrink();
    if (!customer.unlocked) {
      return AlertBox(
        key: const Key('customer.locked'),
        tone: Tone.neutral,
        icon: LucideIcons.lock,
        title: 'Customer signing locked',
        message: customer.lockReason ?? signatures.waitingText ?? 'Contact the office.',
      );
    }
    if (customer.requestId == null) {
      return const AlertBox(
        key: Key('customer.unavailable'),
        tone: Tone.neutral,
        icon: LucideIcons.lock,
        title: 'Customer signing is not available',
        message: 'There is no customer declaration to sign. Contact the office.',
      );
    }
    final status = signatures.signers.where((s) => s.role == SignerRole.customer).firstOrNull?.status;
    if (status == SignatureStatus.declined) {
      return const AlertBox(
        key: Key('customer.declined'),
        tone: Tone.red,
        icon: LucideIcons.circleAlert,
        title: 'The customer asked for a change',
        message: 'Check with the office what needs to be corrected before you ask for a signature again.',
      );
    }
    if (customer.exception case final exception? when !signatures.professionalsComplete) {
      final by = exception.by;
      return AlertBox(
        key: const Key('customer.exception'),
        tone: Tone.blue,
        icon: LucideIcons.info,
        title: 'Customer may sign first',
        message: '${by == null ? 'Approved' : 'Approved by $by'}: ${asSentence(exception.reason)}${canRequest ? '' : ' $_next'}',
      );
    }
    return AlertBox(
      key: const Key('customer.unlocked'),
      tone: Tone.green,
      icon: LucideIcons.circleCheck,
      title: 'Customer signing unlocked',
      message: '$_professionals $_next',
    );
  }
}
