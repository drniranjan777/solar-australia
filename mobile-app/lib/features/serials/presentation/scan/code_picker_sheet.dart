import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../../core/capture/barcode_gateway.dart';
import '../../../../core/capture/serial_rules.dart';
import '../../../../core/widgets/widgets.dart';

/// "Choose the serial": a label often carries several codes. Null when the
/// sheet was closed without a choice.
Future<DecodedCode?> chooseCode(BuildContext context, List<DecodedCode> codes, {String? pattern}) =>
    showModalBottomSheet<DecodedCode>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (context) => SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(18, 18, 18, 24),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          mainAxisSize: MainAxisSize.min,
          children: [
            const ScreenTitle(
              title: 'Choose the serial',
              subtitle: 'This label has more than one code. Pick the one marked as the serial number.',
            ),
            const SizedBox(height: 12),
            for (final code in codes)
              ListItemRow(
                title: normaliseSerial(code.value),
                subtitle: switch (serialFormatCheck(normaliseSerial(code.value), pattern)) {
                  SerialFormatCheck.matched => 'Matches the expected format',
                  SerialFormatCheck.mismatch => 'Different from the expected format',
                  SerialFormatCheck.noPattern => null,
                },
                leading: const Icon(LucideIcons.scanBarcode, size: 20),
                onTap: () => Navigator.of(context).pop(code),
              ),
            LinkButton(label: 'Scan again', icon: LucideIcons.scanLine, onPressed: () => Navigator.of(context).pop()),
          ],
        ),
      ),
    );
