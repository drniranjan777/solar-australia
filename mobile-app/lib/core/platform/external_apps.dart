import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:url_launcher/url_launcher.dart';

/// Opens the phone's dialler, messages and maps app. All return false when no app can
/// handle the request; the caller then shows the number or address instead.
abstract interface class ExternalApps {
  /// Opens the dialler with the number filled in. The user places the call.
  Future<bool> dial(String e164);

  /// Opens a new text message to the number. The user writes and sends it.
  Future<bool> message(String e164);

  /// Opens the maps app at the confirmed site pin. [label] is the street address.
  Future<bool> openMap({required double lat, required double lng, required String label});
}

class UrlLauncherExternalApps implements ExternalApps {
  const UrlLauncherExternalApps();

  @override
  Future<bool> dial(String e164) => _open(Uri(scheme: 'tel', path: e164));

  @override
  Future<bool> message(String e164) => _open(Uri(scheme: 'sms', path: e164));

  @override
  Future<bool> openMap({required double lat, required double lng, required String label}) {
    final target = Uri.encodeComponent(label);
    return _open(Uri.parse(
      defaultTargetPlatform == TargetPlatform.iOS
          ? 'maps://?ll=$lat,$lng&q=$target'
          : 'geo:$lat,$lng?q=$lat,$lng($target)',
    ));
  }

  Future<bool> _open(Uri uri) async {
    try {
      return await launchUrl(uri, mode: LaunchMode.externalApplication);
    } on PlatformException {
      return false;
    }
  }
}

final externalAppsProvider = Provider<ExternalApps>((ref) => const UrlLauncherExternalApps());
