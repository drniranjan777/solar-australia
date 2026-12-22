import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:material_ui/material_ui.dart';

/// Lucide icon for a key used by the API or the rules (`circle-check`).
/// Unknown keys show a plain circle, so a newer server never breaks a screen.
IconData lucideIcon(String? key) => _icons[key] ?? LucideIcons.circle;

const Map<String, IconData> _icons = {
  'alert-circle': LucideIcons.circleAlert,
  'badge-check': LucideIcons.badgeCheck,
  'battery-charging': LucideIcons.batteryCharging,
  'camera': LucideIcons.camera,
  'check': LucideIcons.check,
  'circle': LucideIcons.circle,
  'circle-alert': LucideIcons.circleAlert,
  'circle-check': LucideIcons.circleCheck,
  'circle-dashed': LucideIcons.circleDashed,
  'circle-dot': LucideIcons.circleDot,
  'circle-x': LucideIcons.circleX,
  'clipboard-check': LucideIcons.clipboardCheck,
  'clock-3': LucideIcons.clock3,
  'cloud-check': LucideIcons.cloudCheck,
  'cloud-upload': LucideIcons.cloudUpload,
  'file-text': LucideIcons.fileText,
  'loader': LucideIcons.loader,
  'lock': LucideIcons.lock,
  'lock-keyhole': LucideIcons.lockKeyhole,
  'map-pin': LucideIcons.mapPin,
  'minus': LucideIcons.minus,
  'pause-circle': LucideIcons.circlePause,
  'pen-line': LucideIcons.penLine,
  'refresh-cw': LucideIcons.refreshCw,
  'rotate-ccw': LucideIcons.rotateCcw,
  'scan-barcode': LucideIcons.scanBarcode,
  'send': LucideIcons.send,
  'shield-alert': LucideIcons.shieldAlert,
  'shield-check': LucideIcons.shieldCheck,
  'signature': LucideIcons.signature,
  'triangle-alert': LucideIcons.triangleAlert,
  'user-round': LucideIcons.userRound,
  'wifi-off': LucideIcons.wifiOff,
  'zap': LucideIcons.zap,
};
