import '../../../core/field/models/job_package.dart';
import '../../../core/field/rules/job_view.dart';
import '../../../core/utils/field_formatters.dart';

/// Names of the physical units serials belong to (`Battery module 05 of 06`).
/// Numbers and counts come from the slots of the job package.

/// A serial can be recorded on this task: a scan task, or a label photo whose
/// code may be read (INV-01).
bool takesSerial(PackageTask task) =>
    task.isSerialScan || (task.evidenceType == EvidenceTypes.labelPhoto && task.acceptsBarcode);

EquipmentLine? lineOf(JobPackage package, PackageTask task, TaskSlot slot) =>
    package.line(slot.equipmentLineId ?? task.equipmentLineId);

/// `Battery module`, `Battery`, `Panel`, `Inverter`.
String unitName(EquipmentLine? line, [TaskSlot? slot]) => switch (line?.category) {
      EquipmentCategory.panel => 'Panel',
      EquipmentCategory.inverter => 'Inverter',
      EquipmentCategory.battery => _countsModules(line!, slot) ? 'Battery module' : 'Battery',
      _ => 'Unit',
    };

/// `Module 06`: the unit as the slot list names it.
String unitShortLabel(EquipmentLine? line, TaskView task, TaskSlot slot) {
  final name = unitName(line, slot);
  final number = FieldFormatters.slotNumber(slot.slotNo, task.task.slots.length);
  return '${name == 'Battery module' ? 'Module' : name} $number';
}

/// `Battery module 05`
String unitLabel(EquipmentLine? line, TaskView task, TaskSlot slot) =>
    '${unitName(line, slot)} ${FieldFormatters.slotNumber(slot.slotNo, task.task.slots.length)}';

/// `Battery module 05 of 06`
String unitPosition(EquipmentLine? line, TaskView task, TaskSlot slot) {
  final total = task.task.slots.length;
  return '${unitLabel(line, task, slot)} of ${FieldFormatters.slotNumber(total, total)}';
}

bool _countsModules(EquipmentLine line, TaskSlot? slot) => line.serialUnit == 'module' || slot?.moduleNo != null;

String _plural(int count, String one, [String? many]) => '$count ${count == 1 ? one : many ?? '${one}s'}';

/// `6 modules / 30 kWh usable`. A rating the catalogue does not give is left out.
String lineSummary(EquipmentLine line) {
  final quantity = line.quantity;
  switch (line.category) {
    case EquipmentCategory.battery:
      final modules = line.moduleCount;
      final units = _countsModules(line, null) && modules != null
          ? _plural(quantity * modules, 'module')
          : _plural(quantity, 'battery', 'batteries');
      final usable = line.usableKwh;
      return usable == null ? units : '$units / ${FieldFormatters.kwh(usable * quantity)} usable';
    case EquipmentCategory.inverter:
      final ac = line.acKw;
      return '${_plural(quantity, 'inverter')}${ac == null ? '' : ' / ${FieldFormatters.kw(ac * quantity)} AC'}';
    case EquipmentCategory.panel:
      final dc = panelDcKw(line);
      return '${_plural(quantity, 'panel')}${dc == null ? '' : ' / $dc'}';
    case EquipmentCategory.other:
      return _plural(quantity, 'unit');
  }
}

/// `11 kW DC`, or null without a panel rating.
String? panelDcKw(EquipmentLine line) =>
    line.panelW == null ? null : '${FieldFormatters.kw(line.panelW! * line.quantity / 1000)} DC';
