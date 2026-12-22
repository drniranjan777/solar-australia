import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

import '../../../core/theme/solara_tokens.dart';
import '../../../core/widgets/widgets.dart';
import '../domain/auth_models.dart';

/// Company picker for `select_company` (field-app-1 Q2): the user belongs to
/// more than one company with app access.
Future<CompanyChoice?> showCompanyPicker(BuildContext context, List<CompanyChoice> companies) {
  return showModalBottomSheet<CompanyChoice>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    builder: (context) => _CompanyPickerSheet(companies: companies),
  );
}

class _CompanyPickerSheet extends StatelessWidget {
  const _CompanyPickerSheet({required this.companies});

  final List<CompanyChoice> companies;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return SingleChildScrollView(
      padding: const EdgeInsets.fromLTRB(18, 0, 18, 24),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        mainAxisSize: MainAxisSize.min,
        children: [
          Semantics(header: true, child: Text('Choose a company', style: theme.textTheme.headlineSmall)),
          const SizedBox(height: 2),
          Text(
            'Your account belongs to more than one company. Choose the one you are working for.',
            style: theme.textTheme.bodyMedium?.copyWith(fontSize: 13, color: theme.colorScheme.onSurfaceVariant),
          ),
          const SizedBox(height: 15),
          Panel(
            divided: true,
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
            children: [
              for (final company in companies)
                ListItemRow(
                  key: ValueKey('company-${company.companyId}'),
                  leading: Mark(icon: LucideIcons.building2, tone: company.isActive ? Tone.green : Tone.yellow),
                  title: company.tradingName,
                  subtitle: company.roleNames.isEmpty ? company.code : company.roleNames.join(', '),
                  trailing: company.isActive
                      ? null
                      : const Pill(label: 'Restricted', tone: Tone.yellow, icon: LucideIcons.triangleAlert),
                  showChevron: true,
                  onTap: () => Navigator.of(context).pop(company),
                ),
            ],
          ),
        ],
      ),
    );
  }
}
