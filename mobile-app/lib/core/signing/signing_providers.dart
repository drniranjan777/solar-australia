import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../field/feed_repository.dart';
import '../field/field_providers.dart';
import '../providers.dart';
import '../sync/field_actions.dart';
import 'signing_models.dart';
import 'signing_repository.dart';

final signingRepositoryProvider = Provider<SigningRepository>(
  (ref) => SigningRepository(
    client: ref.watch(apiClientProvider),
    feeds: ref.watch(feedRepositoryProvider),
    actions: ref.watch(pendingActionStoreProvider),
    scope: requireUserScope(ref),
  ),
);

/// M17, by job id. Invalidate to refresh.
final jobSignaturesProvider = StreamProvider.autoDispose.family<Feed<JobSignatures>, String>(
  (ref, jobId) => ref.watch(signingRepositoryProvider).signatures(jobId),
);

/// One signature request, by request id. Invalidate to refresh.
final signatureRequestProvider = StreamProvider.autoDispose.family<Feed<SignatureRequest>, String>(
  (ref, requestId) => ref.watch(signingRepositoryProvider).request(requestId),
);

/// M25, by job id. Invalidate to refresh.
final designReviewProvider = StreamProvider.autoDispose.family<Feed<DesignReview>, String>(
  (ref, jobId) => ref.watch(signingRepositoryProvider).designReview(jobId),
);

/// M37, by job id. Needs a connection.
final linkOptionsProvider = FutureProvider.autoDispose.family<LinkOptions, String>(
  (ref, jobId) => ref.watch(signingRepositoryProvider).linkOptions(jobId),
);

/// True while a signature was sent and never answered: it may have arrived.
final signatureUnconfirmedProvider = StreamProvider.autoDispose.family<bool, String>(
  (ref, requestId) => ref
      .watch(pendingActionStoreProvider)
      .watchUnconfirmed(requireUserScope(ref), FieldAction.professionalSignature, requestId),
);
