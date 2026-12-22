import 'package:connectivity_plus/connectivity_plus.dart';

/// Connectivity as the app sees it.
abstract interface class NetworkStatus {
  /// Emits when the device gains or loses a network interface.
  Stream<bool> watchOnline();

  /// True when the OS reports any network interface.
  Future<bool> isOnline();

  /// True when the API answers its health check (`GET /health`).
  Future<bool> canReachServer();
}

/// [NetworkStatus] backed by `connectivity_plus` plus an API reachability probe.
class PlatformNetworkStatus implements NetworkStatus {
  PlatformNetworkStatus({required this._probe, Connectivity? connectivity})
      : _connectivity = connectivity ?? Connectivity();

  final Future<bool> Function() _probe;
  final Connectivity _connectivity;

  static bool _hasNetwork(List<ConnectivityResult> results) =>
      results.any((result) => result != ConnectivityResult.none);

  @override
  Stream<bool> watchOnline() => _connectivity.onConnectivityChanged.map(_hasNetwork).distinct();

  @override
  Future<bool> isOnline() async => _hasNetwork(await _connectivity.checkConnectivity());

  @override
  Future<bool> canReachServer() async {
    if (!await isOnline()) return false;
    return _probe();
  }
}
