import 'package:flutter/foundation.dart';

/// Device capabilities the field app asks for (M02). Background location is
/// never requested.
enum DevicePermission { camera, location, notifications }

/// What the user has allowed, as shown on M02.
enum PermissionAccess {
  /// Granted (notifications: also provisional).
  allowed,

  /// Never asked on this device.
  notRequested,

  /// Denied, but the OS still lets the app ask again (Android).
  denied,

  /// Denied permanently or restricted by policy; only Settings can change it.
  blocked,

  /// Location granted without precise accuracy.
  approximate,
}

extension PermissionAccessWire on PermissionAccess {
  /// Value reported in `PUT /auth/device` → `permissions`.
  String get wireValue => switch (this) {
        PermissionAccess.allowed => 'granted',
        PermissionAccess.approximate => 'granted',
        PermissionAccess.notRequested => 'not_requested',
        PermissionAccess.denied => 'denied',
        PermissionAccess.blocked => 'blocked',
      };

  bool get isGranted => this == PermissionAccess.allowed || this == PermissionAccess.approximate;
}

/// Statuses of all [DevicePermission]s at one moment.
@immutable
class PermissionSnapshot {
  const PermissionSnapshot(this.access);

  final Map<DevicePermission, PermissionAccess> access;

  PermissionAccess operator [](DevicePermission permission) => access[permission] ?? PermissionAccess.notRequested;

  /// Camera and location are needed for evidence capture.
  static const List<DevicePermission> required = [DevicePermission.camera, DevicePermission.location];

  bool get hasUndecidedRequired => required.any((p) => this[p] == PermissionAccess.notRequested);

  /// `permissions` object of `PUT /auth/device`.
  Map<String, Object?> toWire() => {
        'camera': this[DevicePermission.camera].wireValue,
        'location': this[DevicePermission.location].wireValue,
        'preciseLocation': switch (this[DevicePermission.location]) {
          PermissionAccess.allowed => 'granted',
          PermissionAccess.approximate => 'denied',
          PermissionAccess.notRequested => 'not_requested',
          PermissionAccess.denied || PermissionAccess.blocked => 'denied',
        },
        'notifications': this[DevicePermission.notifications].wireValue,
      };
}
