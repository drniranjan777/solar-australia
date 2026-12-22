// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'app_database.dart';

// ignore_for_file: type=lint
class $CachedJobsTable extends CachedJobs
    with TableInfo<$CachedJobsTable, CachedJob> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $CachedJobsTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _userIdMeta = const VerificationMeta('userId');
  @override
  late final GeneratedColumn<String> userId = GeneratedColumn<String>(
    'user_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _companyIdMeta = const VerificationMeta(
    'companyId',
  );
  @override
  late final GeneratedColumn<String> companyId = GeneratedColumn<String>(
    'company_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _idMeta = const VerificationMeta('id');
  @override
  late final GeneratedColumn<String> id = GeneratedColumn<String>(
    'id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _jobNumberMeta = const VerificationMeta(
    'jobNumber',
  );
  @override
  late final GeneratedColumn<String> jobNumber = GeneratedColumn<String>(
    'job_number',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _statusMeta = const VerificationMeta('status');
  @override
  late final GeneratedColumn<String> status = GeneratedColumn<String>(
    'status',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _packageVersionMeta = const VerificationMeta(
    'packageVersion',
  );
  @override
  late final GeneratedColumn<int> packageVersion = GeneratedColumn<int>(
    'package_version',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _materialVersionMeta = const VerificationMeta(
    'materialVersion',
  );
  @override
  late final GeneratedColumn<int> materialVersion = GeneratedColumn<int>(
    'material_version',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _etagMeta = const VerificationMeta('etag');
  @override
  late final GeneratedColumn<String> etag = GeneratedColumn<String>(
    'etag',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _payloadJsonMeta = const VerificationMeta(
    'payloadJson',
  );
  @override
  late final GeneratedColumn<String> payloadJson = GeneratedColumn<String>(
    'payload_json',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _generatedAtMeta = const VerificationMeta(
    'generatedAt',
  );
  @override
  late final GeneratedColumn<DateTime> generatedAt = GeneratedColumn<DateTime>(
    'generated_at',
    aliasedName,
    false,
    type: DriftSqlType.dateTime,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _checkedAtMeta = const VerificationMeta(
    'checkedAt',
  );
  @override
  late final GeneratedColumn<DateTime> checkedAt = GeneratedColumn<DateTime>(
    'checked_at',
    aliasedName,
    false,
    type: DriftSqlType.dateTime,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _fetchedAtMeta = const VerificationMeta(
    'fetchedAt',
  );
  @override
  late final GeneratedColumn<DateTime> fetchedAt = GeneratedColumn<DateTime>(
    'fetched_at',
    aliasedName,
    false,
    type: DriftSqlType.dateTime,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _knownServerVersionMeta =
      const VerificationMeta('knownServerVersion');
  @override
  late final GeneratedColumn<int> knownServerVersion = GeneratedColumn<int>(
    'known_server_version',
    aliasedName,
    true,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
  );
  @override
  List<GeneratedColumn> get $columns => [
    userId,
    companyId,
    id,
    jobNumber,
    status,
    packageVersion,
    materialVersion,
    etag,
    payloadJson,
    generatedAt,
    checkedAt,
    fetchedAt,
    knownServerVersion,
  ];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'cached_jobs';
  @override
  VerificationContext validateIntegrity(
    Insertable<CachedJob> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('user_id')) {
      context.handle(
        _userIdMeta,
        userId.isAcceptableOrUnknown(data['user_id']!, _userIdMeta),
      );
    } else if (isInserting) {
      context.missing(_userIdMeta);
    }
    if (data.containsKey('company_id')) {
      context.handle(
        _companyIdMeta,
        companyId.isAcceptableOrUnknown(data['company_id']!, _companyIdMeta),
      );
    } else if (isInserting) {
      context.missing(_companyIdMeta);
    }
    if (data.containsKey('id')) {
      context.handle(_idMeta, id.isAcceptableOrUnknown(data['id']!, _idMeta));
    } else if (isInserting) {
      context.missing(_idMeta);
    }
    if (data.containsKey('job_number')) {
      context.handle(
        _jobNumberMeta,
        jobNumber.isAcceptableOrUnknown(data['job_number']!, _jobNumberMeta),
      );
    } else if (isInserting) {
      context.missing(_jobNumberMeta);
    }
    if (data.containsKey('status')) {
      context.handle(
        _statusMeta,
        status.isAcceptableOrUnknown(data['status']!, _statusMeta),
      );
    } else if (isInserting) {
      context.missing(_statusMeta);
    }
    if (data.containsKey('package_version')) {
      context.handle(
        _packageVersionMeta,
        packageVersion.isAcceptableOrUnknown(
          data['package_version']!,
          _packageVersionMeta,
        ),
      );
    } else if (isInserting) {
      context.missing(_packageVersionMeta);
    }
    if (data.containsKey('material_version')) {
      context.handle(
        _materialVersionMeta,
        materialVersion.isAcceptableOrUnknown(
          data['material_version']!,
          _materialVersionMeta,
        ),
      );
    } else if (isInserting) {
      context.missing(_materialVersionMeta);
    }
    if (data.containsKey('etag')) {
      context.handle(
        _etagMeta,
        etag.isAcceptableOrUnknown(data['etag']!, _etagMeta),
      );
    }
    if (data.containsKey('payload_json')) {
      context.handle(
        _payloadJsonMeta,
        payloadJson.isAcceptableOrUnknown(
          data['payload_json']!,
          _payloadJsonMeta,
        ),
      );
    } else if (isInserting) {
      context.missing(_payloadJsonMeta);
    }
    if (data.containsKey('generated_at')) {
      context.handle(
        _generatedAtMeta,
        generatedAt.isAcceptableOrUnknown(
          data['generated_at']!,
          _generatedAtMeta,
        ),
      );
    } else if (isInserting) {
      context.missing(_generatedAtMeta);
    }
    if (data.containsKey('checked_at')) {
      context.handle(
        _checkedAtMeta,
        checkedAt.isAcceptableOrUnknown(data['checked_at']!, _checkedAtMeta),
      );
    } else if (isInserting) {
      context.missing(_checkedAtMeta);
    }
    if (data.containsKey('fetched_at')) {
      context.handle(
        _fetchedAtMeta,
        fetchedAt.isAcceptableOrUnknown(data['fetched_at']!, _fetchedAtMeta),
      );
    } else if (isInserting) {
      context.missing(_fetchedAtMeta);
    }
    if (data.containsKey('known_server_version')) {
      context.handle(
        _knownServerVersionMeta,
        knownServerVersion.isAcceptableOrUnknown(
          data['known_server_version']!,
          _knownServerVersionMeta,
        ),
      );
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {userId, companyId, id};
  @override
  CachedJob map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return CachedJob(
      userId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}user_id'],
      )!,
      companyId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}company_id'],
      )!,
      id: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}id'],
      )!,
      jobNumber: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}job_number'],
      )!,
      status: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}status'],
      )!,
      packageVersion: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}package_version'],
      )!,
      materialVersion: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}material_version'],
      )!,
      etag: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}etag'],
      ),
      payloadJson: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}payload_json'],
      )!,
      generatedAt: attachedDatabase.typeMapping.read(
        DriftSqlType.dateTime,
        data['${effectivePrefix}generated_at'],
      )!,
      checkedAt: attachedDatabase.typeMapping.read(
        DriftSqlType.dateTime,
        data['${effectivePrefix}checked_at'],
      )!,
      fetchedAt: attachedDatabase.typeMapping.read(
        DriftSqlType.dateTime,
        data['${effectivePrefix}fetched_at'],
      )!,
      knownServerVersion: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}known_server_version'],
      ),
    );
  }

  @override
  $CachedJobsTable createAlias(String alias) {
    return $CachedJobsTable(attachedDatabase, alias);
  }
}

class CachedJob extends DataClass implements Insertable<CachedJob> {
  final String userId;
  final String companyId;
  final String id;
  final String jobNumber;
  final String status;
  final int packageVersion;
  final int materialVersion;

  /// Sent back as `If-None-Match`.
  final String? etag;
  final String payloadJson;
  final DateTime generatedAt;

  /// Last time the server confirmed this copy (200 or 304).
  final DateTime checkedAt;

  /// Last time the content was downloaded.
  final DateTime fetchedAt;

  /// Newest package version the server mentioned in a list; newer than
  /// [packageVersion] means this copy is out of date.
  final int? knownServerVersion;
  const CachedJob({
    required this.userId,
    required this.companyId,
    required this.id,
    required this.jobNumber,
    required this.status,
    required this.packageVersion,
    required this.materialVersion,
    this.etag,
    required this.payloadJson,
    required this.generatedAt,
    required this.checkedAt,
    required this.fetchedAt,
    this.knownServerVersion,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['user_id'] = Variable<String>(userId);
    map['company_id'] = Variable<String>(companyId);
    map['id'] = Variable<String>(id);
    map['job_number'] = Variable<String>(jobNumber);
    map['status'] = Variable<String>(status);
    map['package_version'] = Variable<int>(packageVersion);
    map['material_version'] = Variable<int>(materialVersion);
    if (!nullToAbsent || etag != null) {
      map['etag'] = Variable<String>(etag);
    }
    map['payload_json'] = Variable<String>(payloadJson);
    map['generated_at'] = Variable<DateTime>(generatedAt);
    map['checked_at'] = Variable<DateTime>(checkedAt);
    map['fetched_at'] = Variable<DateTime>(fetchedAt);
    if (!nullToAbsent || knownServerVersion != null) {
      map['known_server_version'] = Variable<int>(knownServerVersion);
    }
    return map;
  }

  CachedJobsCompanion toCompanion(bool nullToAbsent) {
    return CachedJobsCompanion(
      userId: Value(userId),
      companyId: Value(companyId),
      id: Value(id),
      jobNumber: Value(jobNumber),
      status: Value(status),
      packageVersion: Value(packageVersion),
      materialVersion: Value(materialVersion),
      etag: etag == null && nullToAbsent ? const Value.absent() : Value(etag),
      payloadJson: Value(payloadJson),
      generatedAt: Value(generatedAt),
      checkedAt: Value(checkedAt),
      fetchedAt: Value(fetchedAt),
      knownServerVersion: knownServerVersion == null && nullToAbsent
          ? const Value.absent()
          : Value(knownServerVersion),
    );
  }

  factory CachedJob.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return CachedJob(
      userId: serializer.fromJson<String>(json['userId']),
      companyId: serializer.fromJson<String>(json['companyId']),
      id: serializer.fromJson<String>(json['id']),
      jobNumber: serializer.fromJson<String>(json['jobNumber']),
      status: serializer.fromJson<String>(json['status']),
      packageVersion: serializer.fromJson<int>(json['packageVersion']),
      materialVersion: serializer.fromJson<int>(json['materialVersion']),
      etag: serializer.fromJson<String?>(json['etag']),
      payloadJson: serializer.fromJson<String>(json['payloadJson']),
      generatedAt: serializer.fromJson<DateTime>(json['generatedAt']),
      checkedAt: serializer.fromJson<DateTime>(json['checkedAt']),
      fetchedAt: serializer.fromJson<DateTime>(json['fetchedAt']),
      knownServerVersion: serializer.fromJson<int?>(json['knownServerVersion']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'userId': serializer.toJson<String>(userId),
      'companyId': serializer.toJson<String>(companyId),
      'id': serializer.toJson<String>(id),
      'jobNumber': serializer.toJson<String>(jobNumber),
      'status': serializer.toJson<String>(status),
      'packageVersion': serializer.toJson<int>(packageVersion),
      'materialVersion': serializer.toJson<int>(materialVersion),
      'etag': serializer.toJson<String?>(etag),
      'payloadJson': serializer.toJson<String>(payloadJson),
      'generatedAt': serializer.toJson<DateTime>(generatedAt),
      'checkedAt': serializer.toJson<DateTime>(checkedAt),
      'fetchedAt': serializer.toJson<DateTime>(fetchedAt),
      'knownServerVersion': serializer.toJson<int?>(knownServerVersion),
    };
  }

  CachedJob copyWith({
    String? userId,
    String? companyId,
    String? id,
    String? jobNumber,
    String? status,
    int? packageVersion,
    int? materialVersion,
    Value<String?> etag = const Value.absent(),
    String? payloadJson,
    DateTime? generatedAt,
    DateTime? checkedAt,
    DateTime? fetchedAt,
    Value<int?> knownServerVersion = const Value.absent(),
  }) => CachedJob(
    userId: userId ?? this.userId,
    companyId: companyId ?? this.companyId,
    id: id ?? this.id,
    jobNumber: jobNumber ?? this.jobNumber,
    status: status ?? this.status,
    packageVersion: packageVersion ?? this.packageVersion,
    materialVersion: materialVersion ?? this.materialVersion,
    etag: etag.present ? etag.value : this.etag,
    payloadJson: payloadJson ?? this.payloadJson,
    generatedAt: generatedAt ?? this.generatedAt,
    checkedAt: checkedAt ?? this.checkedAt,
    fetchedAt: fetchedAt ?? this.fetchedAt,
    knownServerVersion: knownServerVersion.present
        ? knownServerVersion.value
        : this.knownServerVersion,
  );
  CachedJob copyWithCompanion(CachedJobsCompanion data) {
    return CachedJob(
      userId: data.userId.present ? data.userId.value : this.userId,
      companyId: data.companyId.present ? data.companyId.value : this.companyId,
      id: data.id.present ? data.id.value : this.id,
      jobNumber: data.jobNumber.present ? data.jobNumber.value : this.jobNumber,
      status: data.status.present ? data.status.value : this.status,
      packageVersion: data.packageVersion.present
          ? data.packageVersion.value
          : this.packageVersion,
      materialVersion: data.materialVersion.present
          ? data.materialVersion.value
          : this.materialVersion,
      etag: data.etag.present ? data.etag.value : this.etag,
      payloadJson: data.payloadJson.present
          ? data.payloadJson.value
          : this.payloadJson,
      generatedAt: data.generatedAt.present
          ? data.generatedAt.value
          : this.generatedAt,
      checkedAt: data.checkedAt.present ? data.checkedAt.value : this.checkedAt,
      fetchedAt: data.fetchedAt.present ? data.fetchedAt.value : this.fetchedAt,
      knownServerVersion: data.knownServerVersion.present
          ? data.knownServerVersion.value
          : this.knownServerVersion,
    );
  }

  @override
  String toString() {
    return (StringBuffer('CachedJob(')
          ..write('userId: $userId, ')
          ..write('companyId: $companyId, ')
          ..write('id: $id, ')
          ..write('jobNumber: $jobNumber, ')
          ..write('status: $status, ')
          ..write('packageVersion: $packageVersion, ')
          ..write('materialVersion: $materialVersion, ')
          ..write('etag: $etag, ')
          ..write('payloadJson: $payloadJson, ')
          ..write('generatedAt: $generatedAt, ')
          ..write('checkedAt: $checkedAt, ')
          ..write('fetchedAt: $fetchedAt, ')
          ..write('knownServerVersion: $knownServerVersion')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(
    userId,
    companyId,
    id,
    jobNumber,
    status,
    packageVersion,
    materialVersion,
    etag,
    payloadJson,
    generatedAt,
    checkedAt,
    fetchedAt,
    knownServerVersion,
  );
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is CachedJob &&
          other.userId == this.userId &&
          other.companyId == this.companyId &&
          other.id == this.id &&
          other.jobNumber == this.jobNumber &&
          other.status == this.status &&
          other.packageVersion == this.packageVersion &&
          other.materialVersion == this.materialVersion &&
          other.etag == this.etag &&
          other.payloadJson == this.payloadJson &&
          other.generatedAt == this.generatedAt &&
          other.checkedAt == this.checkedAt &&
          other.fetchedAt == this.fetchedAt &&
          other.knownServerVersion == this.knownServerVersion);
}

class CachedJobsCompanion extends UpdateCompanion<CachedJob> {
  final Value<String> userId;
  final Value<String> companyId;
  final Value<String> id;
  final Value<String> jobNumber;
  final Value<String> status;
  final Value<int> packageVersion;
  final Value<int> materialVersion;
  final Value<String?> etag;
  final Value<String> payloadJson;
  final Value<DateTime> generatedAt;
  final Value<DateTime> checkedAt;
  final Value<DateTime> fetchedAt;
  final Value<int?> knownServerVersion;
  final Value<int> rowid;
  const CachedJobsCompanion({
    this.userId = const Value.absent(),
    this.companyId = const Value.absent(),
    this.id = const Value.absent(),
    this.jobNumber = const Value.absent(),
    this.status = const Value.absent(),
    this.packageVersion = const Value.absent(),
    this.materialVersion = const Value.absent(),
    this.etag = const Value.absent(),
    this.payloadJson = const Value.absent(),
    this.generatedAt = const Value.absent(),
    this.checkedAt = const Value.absent(),
    this.fetchedAt = const Value.absent(),
    this.knownServerVersion = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  CachedJobsCompanion.insert({
    required String userId,
    required String companyId,
    required String id,
    required String jobNumber,
    required String status,
    required int packageVersion,
    required int materialVersion,
    this.etag = const Value.absent(),
    required String payloadJson,
    required DateTime generatedAt,
    required DateTime checkedAt,
    required DateTime fetchedAt,
    this.knownServerVersion = const Value.absent(),
    this.rowid = const Value.absent(),
  }) : userId = Value(userId),
       companyId = Value(companyId),
       id = Value(id),
       jobNumber = Value(jobNumber),
       status = Value(status),
       packageVersion = Value(packageVersion),
       materialVersion = Value(materialVersion),
       payloadJson = Value(payloadJson),
       generatedAt = Value(generatedAt),
       checkedAt = Value(checkedAt),
       fetchedAt = Value(fetchedAt);
  static Insertable<CachedJob> custom({
    Expression<String>? userId,
    Expression<String>? companyId,
    Expression<String>? id,
    Expression<String>? jobNumber,
    Expression<String>? status,
    Expression<int>? packageVersion,
    Expression<int>? materialVersion,
    Expression<String>? etag,
    Expression<String>? payloadJson,
    Expression<DateTime>? generatedAt,
    Expression<DateTime>? checkedAt,
    Expression<DateTime>? fetchedAt,
    Expression<int>? knownServerVersion,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (userId != null) 'user_id': userId,
      if (companyId != null) 'company_id': companyId,
      if (id != null) 'id': id,
      if (jobNumber != null) 'job_number': jobNumber,
      if (status != null) 'status': status,
      if (packageVersion != null) 'package_version': packageVersion,
      if (materialVersion != null) 'material_version': materialVersion,
      if (etag != null) 'etag': etag,
      if (payloadJson != null) 'payload_json': payloadJson,
      if (generatedAt != null) 'generated_at': generatedAt,
      if (checkedAt != null) 'checked_at': checkedAt,
      if (fetchedAt != null) 'fetched_at': fetchedAt,
      if (knownServerVersion != null)
        'known_server_version': knownServerVersion,
      if (rowid != null) 'rowid': rowid,
    });
  }

  CachedJobsCompanion copyWith({
    Value<String>? userId,
    Value<String>? companyId,
    Value<String>? id,
    Value<String>? jobNumber,
    Value<String>? status,
    Value<int>? packageVersion,
    Value<int>? materialVersion,
    Value<String?>? etag,
    Value<String>? payloadJson,
    Value<DateTime>? generatedAt,
    Value<DateTime>? checkedAt,
    Value<DateTime>? fetchedAt,
    Value<int?>? knownServerVersion,
    Value<int>? rowid,
  }) {
    return CachedJobsCompanion(
      userId: userId ?? this.userId,
      companyId: companyId ?? this.companyId,
      id: id ?? this.id,
      jobNumber: jobNumber ?? this.jobNumber,
      status: status ?? this.status,
      packageVersion: packageVersion ?? this.packageVersion,
      materialVersion: materialVersion ?? this.materialVersion,
      etag: etag ?? this.etag,
      payloadJson: payloadJson ?? this.payloadJson,
      generatedAt: generatedAt ?? this.generatedAt,
      checkedAt: checkedAt ?? this.checkedAt,
      fetchedAt: fetchedAt ?? this.fetchedAt,
      knownServerVersion: knownServerVersion ?? this.knownServerVersion,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (userId.present) {
      map['user_id'] = Variable<String>(userId.value);
    }
    if (companyId.present) {
      map['company_id'] = Variable<String>(companyId.value);
    }
    if (id.present) {
      map['id'] = Variable<String>(id.value);
    }
    if (jobNumber.present) {
      map['job_number'] = Variable<String>(jobNumber.value);
    }
    if (status.present) {
      map['status'] = Variable<String>(status.value);
    }
    if (packageVersion.present) {
      map['package_version'] = Variable<int>(packageVersion.value);
    }
    if (materialVersion.present) {
      map['material_version'] = Variable<int>(materialVersion.value);
    }
    if (etag.present) {
      map['etag'] = Variable<String>(etag.value);
    }
    if (payloadJson.present) {
      map['payload_json'] = Variable<String>(payloadJson.value);
    }
    if (generatedAt.present) {
      map['generated_at'] = Variable<DateTime>(generatedAt.value);
    }
    if (checkedAt.present) {
      map['checked_at'] = Variable<DateTime>(checkedAt.value);
    }
    if (fetchedAt.present) {
      map['fetched_at'] = Variable<DateTime>(fetchedAt.value);
    }
    if (knownServerVersion.present) {
      map['known_server_version'] = Variable<int>(knownServerVersion.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('CachedJobsCompanion(')
          ..write('userId: $userId, ')
          ..write('companyId: $companyId, ')
          ..write('id: $id, ')
          ..write('jobNumber: $jobNumber, ')
          ..write('status: $status, ')
          ..write('packageVersion: $packageVersion, ')
          ..write('materialVersion: $materialVersion, ')
          ..write('etag: $etag, ')
          ..write('payloadJson: $payloadJson, ')
          ..write('generatedAt: $generatedAt, ')
          ..write('checkedAt: $checkedAt, ')
          ..write('fetchedAt: $fetchedAt, ')
          ..write('knownServerVersion: $knownServerVersion, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $CachedTasksTable extends CachedTasks
    with TableInfo<$CachedTasksTable, CachedTask> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $CachedTasksTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _userIdMeta = const VerificationMeta('userId');
  @override
  late final GeneratedColumn<String> userId = GeneratedColumn<String>(
    'user_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _companyIdMeta = const VerificationMeta(
    'companyId',
  );
  @override
  late final GeneratedColumn<String> companyId = GeneratedColumn<String>(
    'company_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _jobIdMeta = const VerificationMeta('jobId');
  @override
  late final GeneratedColumn<String> jobId = GeneratedColumn<String>(
    'job_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _idMeta = const VerificationMeta('id');
  @override
  late final GeneratedColumn<String> id = GeneratedColumn<String>(
    'id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _sortOrderMeta = const VerificationMeta(
    'sortOrder',
  );
  @override
  late final GeneratedColumn<int> sortOrder = GeneratedColumn<int>(
    'sort_order',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
    defaultValue: const Constant(0),
  );
  static const VerificationMeta _payloadJsonMeta = const VerificationMeta(
    'payloadJson',
  );
  @override
  late final GeneratedColumn<String> payloadJson = GeneratedColumn<String>(
    'payload_json',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _codeMeta = const VerificationMeta('code');
  @override
  late final GeneratedColumn<String> code = GeneratedColumn<String>(
    'code',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _stateMeta = const VerificationMeta('state');
  @override
  late final GeneratedColumn<String> state = GeneratedColumn<String>(
    'state',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  @override
  List<GeneratedColumn> get $columns => [
    userId,
    companyId,
    jobId,
    id,
    sortOrder,
    payloadJson,
    code,
    state,
  ];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'cached_tasks';
  @override
  VerificationContext validateIntegrity(
    Insertable<CachedTask> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('user_id')) {
      context.handle(
        _userIdMeta,
        userId.isAcceptableOrUnknown(data['user_id']!, _userIdMeta),
      );
    } else if (isInserting) {
      context.missing(_userIdMeta);
    }
    if (data.containsKey('company_id')) {
      context.handle(
        _companyIdMeta,
        companyId.isAcceptableOrUnknown(data['company_id']!, _companyIdMeta),
      );
    } else if (isInserting) {
      context.missing(_companyIdMeta);
    }
    if (data.containsKey('job_id')) {
      context.handle(
        _jobIdMeta,
        jobId.isAcceptableOrUnknown(data['job_id']!, _jobIdMeta),
      );
    } else if (isInserting) {
      context.missing(_jobIdMeta);
    }
    if (data.containsKey('id')) {
      context.handle(_idMeta, id.isAcceptableOrUnknown(data['id']!, _idMeta));
    } else if (isInserting) {
      context.missing(_idMeta);
    }
    if (data.containsKey('sort_order')) {
      context.handle(
        _sortOrderMeta,
        sortOrder.isAcceptableOrUnknown(data['sort_order']!, _sortOrderMeta),
      );
    }
    if (data.containsKey('payload_json')) {
      context.handle(
        _payloadJsonMeta,
        payloadJson.isAcceptableOrUnknown(
          data['payload_json']!,
          _payloadJsonMeta,
        ),
      );
    } else if (isInserting) {
      context.missing(_payloadJsonMeta);
    }
    if (data.containsKey('code')) {
      context.handle(
        _codeMeta,
        code.isAcceptableOrUnknown(data['code']!, _codeMeta),
      );
    } else if (isInserting) {
      context.missing(_codeMeta);
    }
    if (data.containsKey('state')) {
      context.handle(
        _stateMeta,
        state.isAcceptableOrUnknown(data['state']!, _stateMeta),
      );
    } else if (isInserting) {
      context.missing(_stateMeta);
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {userId, companyId, jobId, id};
  @override
  CachedTask map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return CachedTask(
      userId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}user_id'],
      )!,
      companyId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}company_id'],
      )!,
      jobId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}job_id'],
      )!,
      id: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}id'],
      )!,
      sortOrder: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}sort_order'],
      )!,
      payloadJson: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}payload_json'],
      )!,
      code: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}code'],
      )!,
      state: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}state'],
      )!,
    );
  }

  @override
  $CachedTasksTable createAlias(String alias) {
    return $CachedTasksTable(attachedDatabase, alias);
  }
}

class CachedTask extends DataClass implements Insertable<CachedTask> {
  final String userId;
  final String companyId;
  final String jobId;

  /// Server id of the row, unique within the job.
  final String id;
  final int sortOrder;

  /// The package object exactly as received.
  final String payloadJson;
  final String code;
  final String state;
  const CachedTask({
    required this.userId,
    required this.companyId,
    required this.jobId,
    required this.id,
    required this.sortOrder,
    required this.payloadJson,
    required this.code,
    required this.state,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['user_id'] = Variable<String>(userId);
    map['company_id'] = Variable<String>(companyId);
    map['job_id'] = Variable<String>(jobId);
    map['id'] = Variable<String>(id);
    map['sort_order'] = Variable<int>(sortOrder);
    map['payload_json'] = Variable<String>(payloadJson);
    map['code'] = Variable<String>(code);
    map['state'] = Variable<String>(state);
    return map;
  }

  CachedTasksCompanion toCompanion(bool nullToAbsent) {
    return CachedTasksCompanion(
      userId: Value(userId),
      companyId: Value(companyId),
      jobId: Value(jobId),
      id: Value(id),
      sortOrder: Value(sortOrder),
      payloadJson: Value(payloadJson),
      code: Value(code),
      state: Value(state),
    );
  }

  factory CachedTask.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return CachedTask(
      userId: serializer.fromJson<String>(json['userId']),
      companyId: serializer.fromJson<String>(json['companyId']),
      jobId: serializer.fromJson<String>(json['jobId']),
      id: serializer.fromJson<String>(json['id']),
      sortOrder: serializer.fromJson<int>(json['sortOrder']),
      payloadJson: serializer.fromJson<String>(json['payloadJson']),
      code: serializer.fromJson<String>(json['code']),
      state: serializer.fromJson<String>(json['state']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'userId': serializer.toJson<String>(userId),
      'companyId': serializer.toJson<String>(companyId),
      'jobId': serializer.toJson<String>(jobId),
      'id': serializer.toJson<String>(id),
      'sortOrder': serializer.toJson<int>(sortOrder),
      'payloadJson': serializer.toJson<String>(payloadJson),
      'code': serializer.toJson<String>(code),
      'state': serializer.toJson<String>(state),
    };
  }

  CachedTask copyWith({
    String? userId,
    String? companyId,
    String? jobId,
    String? id,
    int? sortOrder,
    String? payloadJson,
    String? code,
    String? state,
  }) => CachedTask(
    userId: userId ?? this.userId,
    companyId: companyId ?? this.companyId,
    jobId: jobId ?? this.jobId,
    id: id ?? this.id,
    sortOrder: sortOrder ?? this.sortOrder,
    payloadJson: payloadJson ?? this.payloadJson,
    code: code ?? this.code,
    state: state ?? this.state,
  );
  CachedTask copyWithCompanion(CachedTasksCompanion data) {
    return CachedTask(
      userId: data.userId.present ? data.userId.value : this.userId,
      companyId: data.companyId.present ? data.companyId.value : this.companyId,
      jobId: data.jobId.present ? data.jobId.value : this.jobId,
      id: data.id.present ? data.id.value : this.id,
      sortOrder: data.sortOrder.present ? data.sortOrder.value : this.sortOrder,
      payloadJson: data.payloadJson.present
          ? data.payloadJson.value
          : this.payloadJson,
      code: data.code.present ? data.code.value : this.code,
      state: data.state.present ? data.state.value : this.state,
    );
  }

  @override
  String toString() {
    return (StringBuffer('CachedTask(')
          ..write('userId: $userId, ')
          ..write('companyId: $companyId, ')
          ..write('jobId: $jobId, ')
          ..write('id: $id, ')
          ..write('sortOrder: $sortOrder, ')
          ..write('payloadJson: $payloadJson, ')
          ..write('code: $code, ')
          ..write('state: $state')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(
    userId,
    companyId,
    jobId,
    id,
    sortOrder,
    payloadJson,
    code,
    state,
  );
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is CachedTask &&
          other.userId == this.userId &&
          other.companyId == this.companyId &&
          other.jobId == this.jobId &&
          other.id == this.id &&
          other.sortOrder == this.sortOrder &&
          other.payloadJson == this.payloadJson &&
          other.code == this.code &&
          other.state == this.state);
}

class CachedTasksCompanion extends UpdateCompanion<CachedTask> {
  final Value<String> userId;
  final Value<String> companyId;
  final Value<String> jobId;
  final Value<String> id;
  final Value<int> sortOrder;
  final Value<String> payloadJson;
  final Value<String> code;
  final Value<String> state;
  final Value<int> rowid;
  const CachedTasksCompanion({
    this.userId = const Value.absent(),
    this.companyId = const Value.absent(),
    this.jobId = const Value.absent(),
    this.id = const Value.absent(),
    this.sortOrder = const Value.absent(),
    this.payloadJson = const Value.absent(),
    this.code = const Value.absent(),
    this.state = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  CachedTasksCompanion.insert({
    required String userId,
    required String companyId,
    required String jobId,
    required String id,
    this.sortOrder = const Value.absent(),
    required String payloadJson,
    required String code,
    required String state,
    this.rowid = const Value.absent(),
  }) : userId = Value(userId),
       companyId = Value(companyId),
       jobId = Value(jobId),
       id = Value(id),
       payloadJson = Value(payloadJson),
       code = Value(code),
       state = Value(state);
  static Insertable<CachedTask> custom({
    Expression<String>? userId,
    Expression<String>? companyId,
    Expression<String>? jobId,
    Expression<String>? id,
    Expression<int>? sortOrder,
    Expression<String>? payloadJson,
    Expression<String>? code,
    Expression<String>? state,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (userId != null) 'user_id': userId,
      if (companyId != null) 'company_id': companyId,
      if (jobId != null) 'job_id': jobId,
      if (id != null) 'id': id,
      if (sortOrder != null) 'sort_order': sortOrder,
      if (payloadJson != null) 'payload_json': payloadJson,
      if (code != null) 'code': code,
      if (state != null) 'state': state,
      if (rowid != null) 'rowid': rowid,
    });
  }

  CachedTasksCompanion copyWith({
    Value<String>? userId,
    Value<String>? companyId,
    Value<String>? jobId,
    Value<String>? id,
    Value<int>? sortOrder,
    Value<String>? payloadJson,
    Value<String>? code,
    Value<String>? state,
    Value<int>? rowid,
  }) {
    return CachedTasksCompanion(
      userId: userId ?? this.userId,
      companyId: companyId ?? this.companyId,
      jobId: jobId ?? this.jobId,
      id: id ?? this.id,
      sortOrder: sortOrder ?? this.sortOrder,
      payloadJson: payloadJson ?? this.payloadJson,
      code: code ?? this.code,
      state: state ?? this.state,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (userId.present) {
      map['user_id'] = Variable<String>(userId.value);
    }
    if (companyId.present) {
      map['company_id'] = Variable<String>(companyId.value);
    }
    if (jobId.present) {
      map['job_id'] = Variable<String>(jobId.value);
    }
    if (id.present) {
      map['id'] = Variable<String>(id.value);
    }
    if (sortOrder.present) {
      map['sort_order'] = Variable<int>(sortOrder.value);
    }
    if (payloadJson.present) {
      map['payload_json'] = Variable<String>(payloadJson.value);
    }
    if (code.present) {
      map['code'] = Variable<String>(code.value);
    }
    if (state.present) {
      map['state'] = Variable<String>(state.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('CachedTasksCompanion(')
          ..write('userId: $userId, ')
          ..write('companyId: $companyId, ')
          ..write('jobId: $jobId, ')
          ..write('id: $id, ')
          ..write('sortOrder: $sortOrder, ')
          ..write('payloadJson: $payloadJson, ')
          ..write('code: $code, ')
          ..write('state: $state, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $CachedSlotsTable extends CachedSlots
    with TableInfo<$CachedSlotsTable, CachedSlot> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $CachedSlotsTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _userIdMeta = const VerificationMeta('userId');
  @override
  late final GeneratedColumn<String> userId = GeneratedColumn<String>(
    'user_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _companyIdMeta = const VerificationMeta(
    'companyId',
  );
  @override
  late final GeneratedColumn<String> companyId = GeneratedColumn<String>(
    'company_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _jobIdMeta = const VerificationMeta('jobId');
  @override
  late final GeneratedColumn<String> jobId = GeneratedColumn<String>(
    'job_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _idMeta = const VerificationMeta('id');
  @override
  late final GeneratedColumn<String> id = GeneratedColumn<String>(
    'id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _sortOrderMeta = const VerificationMeta(
    'sortOrder',
  );
  @override
  late final GeneratedColumn<int> sortOrder = GeneratedColumn<int>(
    'sort_order',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
    defaultValue: const Constant(0),
  );
  static const VerificationMeta _payloadJsonMeta = const VerificationMeta(
    'payloadJson',
  );
  @override
  late final GeneratedColumn<String> payloadJson = GeneratedColumn<String>(
    'payload_json',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _taskIdMeta = const VerificationMeta('taskId');
  @override
  late final GeneratedColumn<String> taskId = GeneratedColumn<String>(
    'task_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _stateMeta = const VerificationMeta('state');
  @override
  late final GeneratedColumn<String> state = GeneratedColumn<String>(
    'state',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  @override
  List<GeneratedColumn> get $columns => [
    userId,
    companyId,
    jobId,
    id,
    sortOrder,
    payloadJson,
    taskId,
    state,
  ];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'cached_slots';
  @override
  VerificationContext validateIntegrity(
    Insertable<CachedSlot> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('user_id')) {
      context.handle(
        _userIdMeta,
        userId.isAcceptableOrUnknown(data['user_id']!, _userIdMeta),
      );
    } else if (isInserting) {
      context.missing(_userIdMeta);
    }
    if (data.containsKey('company_id')) {
      context.handle(
        _companyIdMeta,
        companyId.isAcceptableOrUnknown(data['company_id']!, _companyIdMeta),
      );
    } else if (isInserting) {
      context.missing(_companyIdMeta);
    }
    if (data.containsKey('job_id')) {
      context.handle(
        _jobIdMeta,
        jobId.isAcceptableOrUnknown(data['job_id']!, _jobIdMeta),
      );
    } else if (isInserting) {
      context.missing(_jobIdMeta);
    }
    if (data.containsKey('id')) {
      context.handle(_idMeta, id.isAcceptableOrUnknown(data['id']!, _idMeta));
    } else if (isInserting) {
      context.missing(_idMeta);
    }
    if (data.containsKey('sort_order')) {
      context.handle(
        _sortOrderMeta,
        sortOrder.isAcceptableOrUnknown(data['sort_order']!, _sortOrderMeta),
      );
    }
    if (data.containsKey('payload_json')) {
      context.handle(
        _payloadJsonMeta,
        payloadJson.isAcceptableOrUnknown(
          data['payload_json']!,
          _payloadJsonMeta,
        ),
      );
    } else if (isInserting) {
      context.missing(_payloadJsonMeta);
    }
    if (data.containsKey('task_id')) {
      context.handle(
        _taskIdMeta,
        taskId.isAcceptableOrUnknown(data['task_id']!, _taskIdMeta),
      );
    } else if (isInserting) {
      context.missing(_taskIdMeta);
    }
    if (data.containsKey('state')) {
      context.handle(
        _stateMeta,
        state.isAcceptableOrUnknown(data['state']!, _stateMeta),
      );
    } else if (isInserting) {
      context.missing(_stateMeta);
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {userId, companyId, jobId, id};
  @override
  CachedSlot map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return CachedSlot(
      userId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}user_id'],
      )!,
      companyId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}company_id'],
      )!,
      jobId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}job_id'],
      )!,
      id: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}id'],
      )!,
      sortOrder: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}sort_order'],
      )!,
      payloadJson: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}payload_json'],
      )!,
      taskId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}task_id'],
      )!,
      state: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}state'],
      )!,
    );
  }

  @override
  $CachedSlotsTable createAlias(String alias) {
    return $CachedSlotsTable(attachedDatabase, alias);
  }
}

class CachedSlot extends DataClass implements Insertable<CachedSlot> {
  final String userId;
  final String companyId;
  final String jobId;

  /// Server id of the row, unique within the job.
  final String id;
  final int sortOrder;

  /// The package object exactly as received.
  final String payloadJson;
  final String taskId;
  final String state;
  const CachedSlot({
    required this.userId,
    required this.companyId,
    required this.jobId,
    required this.id,
    required this.sortOrder,
    required this.payloadJson,
    required this.taskId,
    required this.state,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['user_id'] = Variable<String>(userId);
    map['company_id'] = Variable<String>(companyId);
    map['job_id'] = Variable<String>(jobId);
    map['id'] = Variable<String>(id);
    map['sort_order'] = Variable<int>(sortOrder);
    map['payload_json'] = Variable<String>(payloadJson);
    map['task_id'] = Variable<String>(taskId);
    map['state'] = Variable<String>(state);
    return map;
  }

  CachedSlotsCompanion toCompanion(bool nullToAbsent) {
    return CachedSlotsCompanion(
      userId: Value(userId),
      companyId: Value(companyId),
      jobId: Value(jobId),
      id: Value(id),
      sortOrder: Value(sortOrder),
      payloadJson: Value(payloadJson),
      taskId: Value(taskId),
      state: Value(state),
    );
  }

  factory CachedSlot.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return CachedSlot(
      userId: serializer.fromJson<String>(json['userId']),
      companyId: serializer.fromJson<String>(json['companyId']),
      jobId: serializer.fromJson<String>(json['jobId']),
      id: serializer.fromJson<String>(json['id']),
      sortOrder: serializer.fromJson<int>(json['sortOrder']),
      payloadJson: serializer.fromJson<String>(json['payloadJson']),
      taskId: serializer.fromJson<String>(json['taskId']),
      state: serializer.fromJson<String>(json['state']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'userId': serializer.toJson<String>(userId),
      'companyId': serializer.toJson<String>(companyId),
      'jobId': serializer.toJson<String>(jobId),
      'id': serializer.toJson<String>(id),
      'sortOrder': serializer.toJson<int>(sortOrder),
      'payloadJson': serializer.toJson<String>(payloadJson),
      'taskId': serializer.toJson<String>(taskId),
      'state': serializer.toJson<String>(state),
    };
  }

  CachedSlot copyWith({
    String? userId,
    String? companyId,
    String? jobId,
    String? id,
    int? sortOrder,
    String? payloadJson,
    String? taskId,
    String? state,
  }) => CachedSlot(
    userId: userId ?? this.userId,
    companyId: companyId ?? this.companyId,
    jobId: jobId ?? this.jobId,
    id: id ?? this.id,
    sortOrder: sortOrder ?? this.sortOrder,
    payloadJson: payloadJson ?? this.payloadJson,
    taskId: taskId ?? this.taskId,
    state: state ?? this.state,
  );
  CachedSlot copyWithCompanion(CachedSlotsCompanion data) {
    return CachedSlot(
      userId: data.userId.present ? data.userId.value : this.userId,
      companyId: data.companyId.present ? data.companyId.value : this.companyId,
      jobId: data.jobId.present ? data.jobId.value : this.jobId,
      id: data.id.present ? data.id.value : this.id,
      sortOrder: data.sortOrder.present ? data.sortOrder.value : this.sortOrder,
      payloadJson: data.payloadJson.present
          ? data.payloadJson.value
          : this.payloadJson,
      taskId: data.taskId.present ? data.taskId.value : this.taskId,
      state: data.state.present ? data.state.value : this.state,
    );
  }

  @override
  String toString() {
    return (StringBuffer('CachedSlot(')
          ..write('userId: $userId, ')
          ..write('companyId: $companyId, ')
          ..write('jobId: $jobId, ')
          ..write('id: $id, ')
          ..write('sortOrder: $sortOrder, ')
          ..write('payloadJson: $payloadJson, ')
          ..write('taskId: $taskId, ')
          ..write('state: $state')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(
    userId,
    companyId,
    jobId,
    id,
    sortOrder,
    payloadJson,
    taskId,
    state,
  );
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is CachedSlot &&
          other.userId == this.userId &&
          other.companyId == this.companyId &&
          other.jobId == this.jobId &&
          other.id == this.id &&
          other.sortOrder == this.sortOrder &&
          other.payloadJson == this.payloadJson &&
          other.taskId == this.taskId &&
          other.state == this.state);
}

class CachedSlotsCompanion extends UpdateCompanion<CachedSlot> {
  final Value<String> userId;
  final Value<String> companyId;
  final Value<String> jobId;
  final Value<String> id;
  final Value<int> sortOrder;
  final Value<String> payloadJson;
  final Value<String> taskId;
  final Value<String> state;
  final Value<int> rowid;
  const CachedSlotsCompanion({
    this.userId = const Value.absent(),
    this.companyId = const Value.absent(),
    this.jobId = const Value.absent(),
    this.id = const Value.absent(),
    this.sortOrder = const Value.absent(),
    this.payloadJson = const Value.absent(),
    this.taskId = const Value.absent(),
    this.state = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  CachedSlotsCompanion.insert({
    required String userId,
    required String companyId,
    required String jobId,
    required String id,
    this.sortOrder = const Value.absent(),
    required String payloadJson,
    required String taskId,
    required String state,
    this.rowid = const Value.absent(),
  }) : userId = Value(userId),
       companyId = Value(companyId),
       jobId = Value(jobId),
       id = Value(id),
       payloadJson = Value(payloadJson),
       taskId = Value(taskId),
       state = Value(state);
  static Insertable<CachedSlot> custom({
    Expression<String>? userId,
    Expression<String>? companyId,
    Expression<String>? jobId,
    Expression<String>? id,
    Expression<int>? sortOrder,
    Expression<String>? payloadJson,
    Expression<String>? taskId,
    Expression<String>? state,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (userId != null) 'user_id': userId,
      if (companyId != null) 'company_id': companyId,
      if (jobId != null) 'job_id': jobId,
      if (id != null) 'id': id,
      if (sortOrder != null) 'sort_order': sortOrder,
      if (payloadJson != null) 'payload_json': payloadJson,
      if (taskId != null) 'task_id': taskId,
      if (state != null) 'state': state,
      if (rowid != null) 'rowid': rowid,
    });
  }

  CachedSlotsCompanion copyWith({
    Value<String>? userId,
    Value<String>? companyId,
    Value<String>? jobId,
    Value<String>? id,
    Value<int>? sortOrder,
    Value<String>? payloadJson,
    Value<String>? taskId,
    Value<String>? state,
    Value<int>? rowid,
  }) {
    return CachedSlotsCompanion(
      userId: userId ?? this.userId,
      companyId: companyId ?? this.companyId,
      jobId: jobId ?? this.jobId,
      id: id ?? this.id,
      sortOrder: sortOrder ?? this.sortOrder,
      payloadJson: payloadJson ?? this.payloadJson,
      taskId: taskId ?? this.taskId,
      state: state ?? this.state,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (userId.present) {
      map['user_id'] = Variable<String>(userId.value);
    }
    if (companyId.present) {
      map['company_id'] = Variable<String>(companyId.value);
    }
    if (jobId.present) {
      map['job_id'] = Variable<String>(jobId.value);
    }
    if (id.present) {
      map['id'] = Variable<String>(id.value);
    }
    if (sortOrder.present) {
      map['sort_order'] = Variable<int>(sortOrder.value);
    }
    if (payloadJson.present) {
      map['payload_json'] = Variable<String>(payloadJson.value);
    }
    if (taskId.present) {
      map['task_id'] = Variable<String>(taskId.value);
    }
    if (state.present) {
      map['state'] = Variable<String>(state.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('CachedSlotsCompanion(')
          ..write('userId: $userId, ')
          ..write('companyId: $companyId, ')
          ..write('jobId: $jobId, ')
          ..write('id: $id, ')
          ..write('sortOrder: $sortOrder, ')
          ..write('payloadJson: $payloadJson, ')
          ..write('taskId: $taskId, ')
          ..write('state: $state, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $CachedEquipmentLinesTable extends CachedEquipmentLines
    with TableInfo<$CachedEquipmentLinesTable, CachedEquipmentLine> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $CachedEquipmentLinesTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _userIdMeta = const VerificationMeta('userId');
  @override
  late final GeneratedColumn<String> userId = GeneratedColumn<String>(
    'user_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _companyIdMeta = const VerificationMeta(
    'companyId',
  );
  @override
  late final GeneratedColumn<String> companyId = GeneratedColumn<String>(
    'company_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _jobIdMeta = const VerificationMeta('jobId');
  @override
  late final GeneratedColumn<String> jobId = GeneratedColumn<String>(
    'job_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _idMeta = const VerificationMeta('id');
  @override
  late final GeneratedColumn<String> id = GeneratedColumn<String>(
    'id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _sortOrderMeta = const VerificationMeta(
    'sortOrder',
  );
  @override
  late final GeneratedColumn<int> sortOrder = GeneratedColumn<int>(
    'sort_order',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
    defaultValue: const Constant(0),
  );
  static const VerificationMeta _payloadJsonMeta = const VerificationMeta(
    'payloadJson',
  );
  @override
  late final GeneratedColumn<String> payloadJson = GeneratedColumn<String>(
    'payload_json',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  @override
  List<GeneratedColumn> get $columns => [
    userId,
    companyId,
    jobId,
    id,
    sortOrder,
    payloadJson,
  ];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'cached_equipment_lines';
  @override
  VerificationContext validateIntegrity(
    Insertable<CachedEquipmentLine> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('user_id')) {
      context.handle(
        _userIdMeta,
        userId.isAcceptableOrUnknown(data['user_id']!, _userIdMeta),
      );
    } else if (isInserting) {
      context.missing(_userIdMeta);
    }
    if (data.containsKey('company_id')) {
      context.handle(
        _companyIdMeta,
        companyId.isAcceptableOrUnknown(data['company_id']!, _companyIdMeta),
      );
    } else if (isInserting) {
      context.missing(_companyIdMeta);
    }
    if (data.containsKey('job_id')) {
      context.handle(
        _jobIdMeta,
        jobId.isAcceptableOrUnknown(data['job_id']!, _jobIdMeta),
      );
    } else if (isInserting) {
      context.missing(_jobIdMeta);
    }
    if (data.containsKey('id')) {
      context.handle(_idMeta, id.isAcceptableOrUnknown(data['id']!, _idMeta));
    } else if (isInserting) {
      context.missing(_idMeta);
    }
    if (data.containsKey('sort_order')) {
      context.handle(
        _sortOrderMeta,
        sortOrder.isAcceptableOrUnknown(data['sort_order']!, _sortOrderMeta),
      );
    }
    if (data.containsKey('payload_json')) {
      context.handle(
        _payloadJsonMeta,
        payloadJson.isAcceptableOrUnknown(
          data['payload_json']!,
          _payloadJsonMeta,
        ),
      );
    } else if (isInserting) {
      context.missing(_payloadJsonMeta);
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {userId, companyId, jobId, id};
  @override
  CachedEquipmentLine map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return CachedEquipmentLine(
      userId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}user_id'],
      )!,
      companyId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}company_id'],
      )!,
      jobId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}job_id'],
      )!,
      id: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}id'],
      )!,
      sortOrder: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}sort_order'],
      )!,
      payloadJson: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}payload_json'],
      )!,
    );
  }

  @override
  $CachedEquipmentLinesTable createAlias(String alias) {
    return $CachedEquipmentLinesTable(attachedDatabase, alias);
  }
}

class CachedEquipmentLine extends DataClass
    implements Insertable<CachedEquipmentLine> {
  final String userId;
  final String companyId;
  final String jobId;

  /// Server id of the row, unique within the job.
  final String id;
  final int sortOrder;

  /// The package object exactly as received.
  final String payloadJson;
  const CachedEquipmentLine({
    required this.userId,
    required this.companyId,
    required this.jobId,
    required this.id,
    required this.sortOrder,
    required this.payloadJson,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['user_id'] = Variable<String>(userId);
    map['company_id'] = Variable<String>(companyId);
    map['job_id'] = Variable<String>(jobId);
    map['id'] = Variable<String>(id);
    map['sort_order'] = Variable<int>(sortOrder);
    map['payload_json'] = Variable<String>(payloadJson);
    return map;
  }

  CachedEquipmentLinesCompanion toCompanion(bool nullToAbsent) {
    return CachedEquipmentLinesCompanion(
      userId: Value(userId),
      companyId: Value(companyId),
      jobId: Value(jobId),
      id: Value(id),
      sortOrder: Value(sortOrder),
      payloadJson: Value(payloadJson),
    );
  }

  factory CachedEquipmentLine.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return CachedEquipmentLine(
      userId: serializer.fromJson<String>(json['userId']),
      companyId: serializer.fromJson<String>(json['companyId']),
      jobId: serializer.fromJson<String>(json['jobId']),
      id: serializer.fromJson<String>(json['id']),
      sortOrder: serializer.fromJson<int>(json['sortOrder']),
      payloadJson: serializer.fromJson<String>(json['payloadJson']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'userId': serializer.toJson<String>(userId),
      'companyId': serializer.toJson<String>(companyId),
      'jobId': serializer.toJson<String>(jobId),
      'id': serializer.toJson<String>(id),
      'sortOrder': serializer.toJson<int>(sortOrder),
      'payloadJson': serializer.toJson<String>(payloadJson),
    };
  }

  CachedEquipmentLine copyWith({
    String? userId,
    String? companyId,
    String? jobId,
    String? id,
    int? sortOrder,
    String? payloadJson,
  }) => CachedEquipmentLine(
    userId: userId ?? this.userId,
    companyId: companyId ?? this.companyId,
    jobId: jobId ?? this.jobId,
    id: id ?? this.id,
    sortOrder: sortOrder ?? this.sortOrder,
    payloadJson: payloadJson ?? this.payloadJson,
  );
  CachedEquipmentLine copyWithCompanion(CachedEquipmentLinesCompanion data) {
    return CachedEquipmentLine(
      userId: data.userId.present ? data.userId.value : this.userId,
      companyId: data.companyId.present ? data.companyId.value : this.companyId,
      jobId: data.jobId.present ? data.jobId.value : this.jobId,
      id: data.id.present ? data.id.value : this.id,
      sortOrder: data.sortOrder.present ? data.sortOrder.value : this.sortOrder,
      payloadJson: data.payloadJson.present
          ? data.payloadJson.value
          : this.payloadJson,
    );
  }

  @override
  String toString() {
    return (StringBuffer('CachedEquipmentLine(')
          ..write('userId: $userId, ')
          ..write('companyId: $companyId, ')
          ..write('jobId: $jobId, ')
          ..write('id: $id, ')
          ..write('sortOrder: $sortOrder, ')
          ..write('payloadJson: $payloadJson')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode =>
      Object.hash(userId, companyId, jobId, id, sortOrder, payloadJson);
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is CachedEquipmentLine &&
          other.userId == this.userId &&
          other.companyId == this.companyId &&
          other.jobId == this.jobId &&
          other.id == this.id &&
          other.sortOrder == this.sortOrder &&
          other.payloadJson == this.payloadJson);
}

class CachedEquipmentLinesCompanion
    extends UpdateCompanion<CachedEquipmentLine> {
  final Value<String> userId;
  final Value<String> companyId;
  final Value<String> jobId;
  final Value<String> id;
  final Value<int> sortOrder;
  final Value<String> payloadJson;
  final Value<int> rowid;
  const CachedEquipmentLinesCompanion({
    this.userId = const Value.absent(),
    this.companyId = const Value.absent(),
    this.jobId = const Value.absent(),
    this.id = const Value.absent(),
    this.sortOrder = const Value.absent(),
    this.payloadJson = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  CachedEquipmentLinesCompanion.insert({
    required String userId,
    required String companyId,
    required String jobId,
    required String id,
    this.sortOrder = const Value.absent(),
    required String payloadJson,
    this.rowid = const Value.absent(),
  }) : userId = Value(userId),
       companyId = Value(companyId),
       jobId = Value(jobId),
       id = Value(id),
       payloadJson = Value(payloadJson);
  static Insertable<CachedEquipmentLine> custom({
    Expression<String>? userId,
    Expression<String>? companyId,
    Expression<String>? jobId,
    Expression<String>? id,
    Expression<int>? sortOrder,
    Expression<String>? payloadJson,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (userId != null) 'user_id': userId,
      if (companyId != null) 'company_id': companyId,
      if (jobId != null) 'job_id': jobId,
      if (id != null) 'id': id,
      if (sortOrder != null) 'sort_order': sortOrder,
      if (payloadJson != null) 'payload_json': payloadJson,
      if (rowid != null) 'rowid': rowid,
    });
  }

  CachedEquipmentLinesCompanion copyWith({
    Value<String>? userId,
    Value<String>? companyId,
    Value<String>? jobId,
    Value<String>? id,
    Value<int>? sortOrder,
    Value<String>? payloadJson,
    Value<int>? rowid,
  }) {
    return CachedEquipmentLinesCompanion(
      userId: userId ?? this.userId,
      companyId: companyId ?? this.companyId,
      jobId: jobId ?? this.jobId,
      id: id ?? this.id,
      sortOrder: sortOrder ?? this.sortOrder,
      payloadJson: payloadJson ?? this.payloadJson,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (userId.present) {
      map['user_id'] = Variable<String>(userId.value);
    }
    if (companyId.present) {
      map['company_id'] = Variable<String>(companyId.value);
    }
    if (jobId.present) {
      map['job_id'] = Variable<String>(jobId.value);
    }
    if (id.present) {
      map['id'] = Variable<String>(id.value);
    }
    if (sortOrder.present) {
      map['sort_order'] = Variable<int>(sortOrder.value);
    }
    if (payloadJson.present) {
      map['payload_json'] = Variable<String>(payloadJson.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('CachedEquipmentLinesCompanion(')
          ..write('userId: $userId, ')
          ..write('companyId: $companyId, ')
          ..write('jobId: $jobId, ')
          ..write('id: $id, ')
          ..write('sortOrder: $sortOrder, ')
          ..write('payloadJson: $payloadJson, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $CachedSerialsTable extends CachedSerials
    with TableInfo<$CachedSerialsTable, CachedSerial> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $CachedSerialsTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _userIdMeta = const VerificationMeta('userId');
  @override
  late final GeneratedColumn<String> userId = GeneratedColumn<String>(
    'user_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _companyIdMeta = const VerificationMeta(
    'companyId',
  );
  @override
  late final GeneratedColumn<String> companyId = GeneratedColumn<String>(
    'company_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _jobIdMeta = const VerificationMeta('jobId');
  @override
  late final GeneratedColumn<String> jobId = GeneratedColumn<String>(
    'job_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _idMeta = const VerificationMeta('id');
  @override
  late final GeneratedColumn<String> id = GeneratedColumn<String>(
    'id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _sortOrderMeta = const VerificationMeta(
    'sortOrder',
  );
  @override
  late final GeneratedColumn<int> sortOrder = GeneratedColumn<int>(
    'sort_order',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
    defaultValue: const Constant(0),
  );
  static const VerificationMeta _payloadJsonMeta = const VerificationMeta(
    'payloadJson',
  );
  @override
  late final GeneratedColumn<String> payloadJson = GeneratedColumn<String>(
    'payload_json',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _taskIdMeta = const VerificationMeta('taskId');
  @override
  late final GeneratedColumn<String> taskId = GeneratedColumn<String>(
    'task_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _valueMeta = const VerificationMeta('value');
  @override
  late final GeneratedColumn<String> value = GeneratedColumn<String>(
    'value',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  @override
  List<GeneratedColumn> get $columns => [
    userId,
    companyId,
    jobId,
    id,
    sortOrder,
    payloadJson,
    taskId,
    value,
  ];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'cached_serials';
  @override
  VerificationContext validateIntegrity(
    Insertable<CachedSerial> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('user_id')) {
      context.handle(
        _userIdMeta,
        userId.isAcceptableOrUnknown(data['user_id']!, _userIdMeta),
      );
    } else if (isInserting) {
      context.missing(_userIdMeta);
    }
    if (data.containsKey('company_id')) {
      context.handle(
        _companyIdMeta,
        companyId.isAcceptableOrUnknown(data['company_id']!, _companyIdMeta),
      );
    } else if (isInserting) {
      context.missing(_companyIdMeta);
    }
    if (data.containsKey('job_id')) {
      context.handle(
        _jobIdMeta,
        jobId.isAcceptableOrUnknown(data['job_id']!, _jobIdMeta),
      );
    } else if (isInserting) {
      context.missing(_jobIdMeta);
    }
    if (data.containsKey('id')) {
      context.handle(_idMeta, id.isAcceptableOrUnknown(data['id']!, _idMeta));
    } else if (isInserting) {
      context.missing(_idMeta);
    }
    if (data.containsKey('sort_order')) {
      context.handle(
        _sortOrderMeta,
        sortOrder.isAcceptableOrUnknown(data['sort_order']!, _sortOrderMeta),
      );
    }
    if (data.containsKey('payload_json')) {
      context.handle(
        _payloadJsonMeta,
        payloadJson.isAcceptableOrUnknown(
          data['payload_json']!,
          _payloadJsonMeta,
        ),
      );
    } else if (isInserting) {
      context.missing(_payloadJsonMeta);
    }
    if (data.containsKey('task_id')) {
      context.handle(
        _taskIdMeta,
        taskId.isAcceptableOrUnknown(data['task_id']!, _taskIdMeta),
      );
    } else if (isInserting) {
      context.missing(_taskIdMeta);
    }
    if (data.containsKey('value')) {
      context.handle(
        _valueMeta,
        value.isAcceptableOrUnknown(data['value']!, _valueMeta),
      );
    } else if (isInserting) {
      context.missing(_valueMeta);
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {userId, companyId, jobId, id};
  @override
  CachedSerial map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return CachedSerial(
      userId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}user_id'],
      )!,
      companyId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}company_id'],
      )!,
      jobId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}job_id'],
      )!,
      id: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}id'],
      )!,
      sortOrder: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}sort_order'],
      )!,
      payloadJson: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}payload_json'],
      )!,
      taskId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}task_id'],
      )!,
      value: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}value'],
      )!,
    );
  }

  @override
  $CachedSerialsTable createAlias(String alias) {
    return $CachedSerialsTable(attachedDatabase, alias);
  }
}

class CachedSerial extends DataClass implements Insertable<CachedSerial> {
  final String userId;
  final String companyId;
  final String jobId;

  /// Server id of the row, unique within the job.
  final String id;
  final int sortOrder;

  /// The package object exactly as received.
  final String payloadJson;
  final String taskId;
  final String value;
  const CachedSerial({
    required this.userId,
    required this.companyId,
    required this.jobId,
    required this.id,
    required this.sortOrder,
    required this.payloadJson,
    required this.taskId,
    required this.value,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['user_id'] = Variable<String>(userId);
    map['company_id'] = Variable<String>(companyId);
    map['job_id'] = Variable<String>(jobId);
    map['id'] = Variable<String>(id);
    map['sort_order'] = Variable<int>(sortOrder);
    map['payload_json'] = Variable<String>(payloadJson);
    map['task_id'] = Variable<String>(taskId);
    map['value'] = Variable<String>(value);
    return map;
  }

  CachedSerialsCompanion toCompanion(bool nullToAbsent) {
    return CachedSerialsCompanion(
      userId: Value(userId),
      companyId: Value(companyId),
      jobId: Value(jobId),
      id: Value(id),
      sortOrder: Value(sortOrder),
      payloadJson: Value(payloadJson),
      taskId: Value(taskId),
      value: Value(value),
    );
  }

  factory CachedSerial.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return CachedSerial(
      userId: serializer.fromJson<String>(json['userId']),
      companyId: serializer.fromJson<String>(json['companyId']),
      jobId: serializer.fromJson<String>(json['jobId']),
      id: serializer.fromJson<String>(json['id']),
      sortOrder: serializer.fromJson<int>(json['sortOrder']),
      payloadJson: serializer.fromJson<String>(json['payloadJson']),
      taskId: serializer.fromJson<String>(json['taskId']),
      value: serializer.fromJson<String>(json['value']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'userId': serializer.toJson<String>(userId),
      'companyId': serializer.toJson<String>(companyId),
      'jobId': serializer.toJson<String>(jobId),
      'id': serializer.toJson<String>(id),
      'sortOrder': serializer.toJson<int>(sortOrder),
      'payloadJson': serializer.toJson<String>(payloadJson),
      'taskId': serializer.toJson<String>(taskId),
      'value': serializer.toJson<String>(value),
    };
  }

  CachedSerial copyWith({
    String? userId,
    String? companyId,
    String? jobId,
    String? id,
    int? sortOrder,
    String? payloadJson,
    String? taskId,
    String? value,
  }) => CachedSerial(
    userId: userId ?? this.userId,
    companyId: companyId ?? this.companyId,
    jobId: jobId ?? this.jobId,
    id: id ?? this.id,
    sortOrder: sortOrder ?? this.sortOrder,
    payloadJson: payloadJson ?? this.payloadJson,
    taskId: taskId ?? this.taskId,
    value: value ?? this.value,
  );
  CachedSerial copyWithCompanion(CachedSerialsCompanion data) {
    return CachedSerial(
      userId: data.userId.present ? data.userId.value : this.userId,
      companyId: data.companyId.present ? data.companyId.value : this.companyId,
      jobId: data.jobId.present ? data.jobId.value : this.jobId,
      id: data.id.present ? data.id.value : this.id,
      sortOrder: data.sortOrder.present ? data.sortOrder.value : this.sortOrder,
      payloadJson: data.payloadJson.present
          ? data.payloadJson.value
          : this.payloadJson,
      taskId: data.taskId.present ? data.taskId.value : this.taskId,
      value: data.value.present ? data.value.value : this.value,
    );
  }

  @override
  String toString() {
    return (StringBuffer('CachedSerial(')
          ..write('userId: $userId, ')
          ..write('companyId: $companyId, ')
          ..write('jobId: $jobId, ')
          ..write('id: $id, ')
          ..write('sortOrder: $sortOrder, ')
          ..write('payloadJson: $payloadJson, ')
          ..write('taskId: $taskId, ')
          ..write('value: $value')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(
    userId,
    companyId,
    jobId,
    id,
    sortOrder,
    payloadJson,
    taskId,
    value,
  );
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is CachedSerial &&
          other.userId == this.userId &&
          other.companyId == this.companyId &&
          other.jobId == this.jobId &&
          other.id == this.id &&
          other.sortOrder == this.sortOrder &&
          other.payloadJson == this.payloadJson &&
          other.taskId == this.taskId &&
          other.value == this.value);
}

class CachedSerialsCompanion extends UpdateCompanion<CachedSerial> {
  final Value<String> userId;
  final Value<String> companyId;
  final Value<String> jobId;
  final Value<String> id;
  final Value<int> sortOrder;
  final Value<String> payloadJson;
  final Value<String> taskId;
  final Value<String> value;
  final Value<int> rowid;
  const CachedSerialsCompanion({
    this.userId = const Value.absent(),
    this.companyId = const Value.absent(),
    this.jobId = const Value.absent(),
    this.id = const Value.absent(),
    this.sortOrder = const Value.absent(),
    this.payloadJson = const Value.absent(),
    this.taskId = const Value.absent(),
    this.value = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  CachedSerialsCompanion.insert({
    required String userId,
    required String companyId,
    required String jobId,
    required String id,
    this.sortOrder = const Value.absent(),
    required String payloadJson,
    required String taskId,
    required String value,
    this.rowid = const Value.absent(),
  }) : userId = Value(userId),
       companyId = Value(companyId),
       jobId = Value(jobId),
       id = Value(id),
       payloadJson = Value(payloadJson),
       taskId = Value(taskId),
       value = Value(value);
  static Insertable<CachedSerial> custom({
    Expression<String>? userId,
    Expression<String>? companyId,
    Expression<String>? jobId,
    Expression<String>? id,
    Expression<int>? sortOrder,
    Expression<String>? payloadJson,
    Expression<String>? taskId,
    Expression<String>? value,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (userId != null) 'user_id': userId,
      if (companyId != null) 'company_id': companyId,
      if (jobId != null) 'job_id': jobId,
      if (id != null) 'id': id,
      if (sortOrder != null) 'sort_order': sortOrder,
      if (payloadJson != null) 'payload_json': payloadJson,
      if (taskId != null) 'task_id': taskId,
      if (value != null) 'value': value,
      if (rowid != null) 'rowid': rowid,
    });
  }

  CachedSerialsCompanion copyWith({
    Value<String>? userId,
    Value<String>? companyId,
    Value<String>? jobId,
    Value<String>? id,
    Value<int>? sortOrder,
    Value<String>? payloadJson,
    Value<String>? taskId,
    Value<String>? value,
    Value<int>? rowid,
  }) {
    return CachedSerialsCompanion(
      userId: userId ?? this.userId,
      companyId: companyId ?? this.companyId,
      jobId: jobId ?? this.jobId,
      id: id ?? this.id,
      sortOrder: sortOrder ?? this.sortOrder,
      payloadJson: payloadJson ?? this.payloadJson,
      taskId: taskId ?? this.taskId,
      value: value ?? this.value,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (userId.present) {
      map['user_id'] = Variable<String>(userId.value);
    }
    if (companyId.present) {
      map['company_id'] = Variable<String>(companyId.value);
    }
    if (jobId.present) {
      map['job_id'] = Variable<String>(jobId.value);
    }
    if (id.present) {
      map['id'] = Variable<String>(id.value);
    }
    if (sortOrder.present) {
      map['sort_order'] = Variable<int>(sortOrder.value);
    }
    if (payloadJson.present) {
      map['payload_json'] = Variable<String>(payloadJson.value);
    }
    if (taskId.present) {
      map['task_id'] = Variable<String>(taskId.value);
    }
    if (value.present) {
      map['value'] = Variable<String>(value.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('CachedSerialsCompanion(')
          ..write('userId: $userId, ')
          ..write('companyId: $companyId, ')
          ..write('jobId: $jobId, ')
          ..write('id: $id, ')
          ..write('sortOrder: $sortOrder, ')
          ..write('payloadJson: $payloadJson, ')
          ..write('taskId: $taskId, ')
          ..write('value: $value, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $CachedIssuesTable extends CachedIssues
    with TableInfo<$CachedIssuesTable, CachedIssue> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $CachedIssuesTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _userIdMeta = const VerificationMeta('userId');
  @override
  late final GeneratedColumn<String> userId = GeneratedColumn<String>(
    'user_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _companyIdMeta = const VerificationMeta(
    'companyId',
  );
  @override
  late final GeneratedColumn<String> companyId = GeneratedColumn<String>(
    'company_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _jobIdMeta = const VerificationMeta('jobId');
  @override
  late final GeneratedColumn<String> jobId = GeneratedColumn<String>(
    'job_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _idMeta = const VerificationMeta('id');
  @override
  late final GeneratedColumn<String> id = GeneratedColumn<String>(
    'id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _sortOrderMeta = const VerificationMeta(
    'sortOrder',
  );
  @override
  late final GeneratedColumn<int> sortOrder = GeneratedColumn<int>(
    'sort_order',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
    defaultValue: const Constant(0),
  );
  static const VerificationMeta _payloadJsonMeta = const VerificationMeta(
    'payloadJson',
  );
  @override
  late final GeneratedColumn<String> payloadJson = GeneratedColumn<String>(
    'payload_json',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _taskIdMeta = const VerificationMeta('taskId');
  @override
  late final GeneratedColumn<String> taskId = GeneratedColumn<String>(
    'task_id',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  @override
  List<GeneratedColumn> get $columns => [
    userId,
    companyId,
    jobId,
    id,
    sortOrder,
    payloadJson,
    taskId,
  ];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'cached_issues';
  @override
  VerificationContext validateIntegrity(
    Insertable<CachedIssue> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('user_id')) {
      context.handle(
        _userIdMeta,
        userId.isAcceptableOrUnknown(data['user_id']!, _userIdMeta),
      );
    } else if (isInserting) {
      context.missing(_userIdMeta);
    }
    if (data.containsKey('company_id')) {
      context.handle(
        _companyIdMeta,
        companyId.isAcceptableOrUnknown(data['company_id']!, _companyIdMeta),
      );
    } else if (isInserting) {
      context.missing(_companyIdMeta);
    }
    if (data.containsKey('job_id')) {
      context.handle(
        _jobIdMeta,
        jobId.isAcceptableOrUnknown(data['job_id']!, _jobIdMeta),
      );
    } else if (isInserting) {
      context.missing(_jobIdMeta);
    }
    if (data.containsKey('id')) {
      context.handle(_idMeta, id.isAcceptableOrUnknown(data['id']!, _idMeta));
    } else if (isInserting) {
      context.missing(_idMeta);
    }
    if (data.containsKey('sort_order')) {
      context.handle(
        _sortOrderMeta,
        sortOrder.isAcceptableOrUnknown(data['sort_order']!, _sortOrderMeta),
      );
    }
    if (data.containsKey('payload_json')) {
      context.handle(
        _payloadJsonMeta,
        payloadJson.isAcceptableOrUnknown(
          data['payload_json']!,
          _payloadJsonMeta,
        ),
      );
    } else if (isInserting) {
      context.missing(_payloadJsonMeta);
    }
    if (data.containsKey('task_id')) {
      context.handle(
        _taskIdMeta,
        taskId.isAcceptableOrUnknown(data['task_id']!, _taskIdMeta),
      );
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {userId, companyId, jobId, id};
  @override
  CachedIssue map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return CachedIssue(
      userId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}user_id'],
      )!,
      companyId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}company_id'],
      )!,
      jobId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}job_id'],
      )!,
      id: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}id'],
      )!,
      sortOrder: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}sort_order'],
      )!,
      payloadJson: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}payload_json'],
      )!,
      taskId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}task_id'],
      ),
    );
  }

  @override
  $CachedIssuesTable createAlias(String alias) {
    return $CachedIssuesTable(attachedDatabase, alias);
  }
}

class CachedIssue extends DataClass implements Insertable<CachedIssue> {
  final String userId;
  final String companyId;
  final String jobId;

  /// Server id of the row, unique within the job.
  final String id;
  final int sortOrder;

  /// The package object exactly as received.
  final String payloadJson;
  final String? taskId;
  const CachedIssue({
    required this.userId,
    required this.companyId,
    required this.jobId,
    required this.id,
    required this.sortOrder,
    required this.payloadJson,
    this.taskId,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['user_id'] = Variable<String>(userId);
    map['company_id'] = Variable<String>(companyId);
    map['job_id'] = Variable<String>(jobId);
    map['id'] = Variable<String>(id);
    map['sort_order'] = Variable<int>(sortOrder);
    map['payload_json'] = Variable<String>(payloadJson);
    if (!nullToAbsent || taskId != null) {
      map['task_id'] = Variable<String>(taskId);
    }
    return map;
  }

  CachedIssuesCompanion toCompanion(bool nullToAbsent) {
    return CachedIssuesCompanion(
      userId: Value(userId),
      companyId: Value(companyId),
      jobId: Value(jobId),
      id: Value(id),
      sortOrder: Value(sortOrder),
      payloadJson: Value(payloadJson),
      taskId: taskId == null && nullToAbsent
          ? const Value.absent()
          : Value(taskId),
    );
  }

  factory CachedIssue.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return CachedIssue(
      userId: serializer.fromJson<String>(json['userId']),
      companyId: serializer.fromJson<String>(json['companyId']),
      jobId: serializer.fromJson<String>(json['jobId']),
      id: serializer.fromJson<String>(json['id']),
      sortOrder: serializer.fromJson<int>(json['sortOrder']),
      payloadJson: serializer.fromJson<String>(json['payloadJson']),
      taskId: serializer.fromJson<String?>(json['taskId']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'userId': serializer.toJson<String>(userId),
      'companyId': serializer.toJson<String>(companyId),
      'jobId': serializer.toJson<String>(jobId),
      'id': serializer.toJson<String>(id),
      'sortOrder': serializer.toJson<int>(sortOrder),
      'payloadJson': serializer.toJson<String>(payloadJson),
      'taskId': serializer.toJson<String?>(taskId),
    };
  }

  CachedIssue copyWith({
    String? userId,
    String? companyId,
    String? jobId,
    String? id,
    int? sortOrder,
    String? payloadJson,
    Value<String?> taskId = const Value.absent(),
  }) => CachedIssue(
    userId: userId ?? this.userId,
    companyId: companyId ?? this.companyId,
    jobId: jobId ?? this.jobId,
    id: id ?? this.id,
    sortOrder: sortOrder ?? this.sortOrder,
    payloadJson: payloadJson ?? this.payloadJson,
    taskId: taskId.present ? taskId.value : this.taskId,
  );
  CachedIssue copyWithCompanion(CachedIssuesCompanion data) {
    return CachedIssue(
      userId: data.userId.present ? data.userId.value : this.userId,
      companyId: data.companyId.present ? data.companyId.value : this.companyId,
      jobId: data.jobId.present ? data.jobId.value : this.jobId,
      id: data.id.present ? data.id.value : this.id,
      sortOrder: data.sortOrder.present ? data.sortOrder.value : this.sortOrder,
      payloadJson: data.payloadJson.present
          ? data.payloadJson.value
          : this.payloadJson,
      taskId: data.taskId.present ? data.taskId.value : this.taskId,
    );
  }

  @override
  String toString() {
    return (StringBuffer('CachedIssue(')
          ..write('userId: $userId, ')
          ..write('companyId: $companyId, ')
          ..write('jobId: $jobId, ')
          ..write('id: $id, ')
          ..write('sortOrder: $sortOrder, ')
          ..write('payloadJson: $payloadJson, ')
          ..write('taskId: $taskId')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode =>
      Object.hash(userId, companyId, jobId, id, sortOrder, payloadJson, taskId);
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is CachedIssue &&
          other.userId == this.userId &&
          other.companyId == this.companyId &&
          other.jobId == this.jobId &&
          other.id == this.id &&
          other.sortOrder == this.sortOrder &&
          other.payloadJson == this.payloadJson &&
          other.taskId == this.taskId);
}

class CachedIssuesCompanion extends UpdateCompanion<CachedIssue> {
  final Value<String> userId;
  final Value<String> companyId;
  final Value<String> jobId;
  final Value<String> id;
  final Value<int> sortOrder;
  final Value<String> payloadJson;
  final Value<String?> taskId;
  final Value<int> rowid;
  const CachedIssuesCompanion({
    this.userId = const Value.absent(),
    this.companyId = const Value.absent(),
    this.jobId = const Value.absent(),
    this.id = const Value.absent(),
    this.sortOrder = const Value.absent(),
    this.payloadJson = const Value.absent(),
    this.taskId = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  CachedIssuesCompanion.insert({
    required String userId,
    required String companyId,
    required String jobId,
    required String id,
    this.sortOrder = const Value.absent(),
    required String payloadJson,
    this.taskId = const Value.absent(),
    this.rowid = const Value.absent(),
  }) : userId = Value(userId),
       companyId = Value(companyId),
       jobId = Value(jobId),
       id = Value(id),
       payloadJson = Value(payloadJson);
  static Insertable<CachedIssue> custom({
    Expression<String>? userId,
    Expression<String>? companyId,
    Expression<String>? jobId,
    Expression<String>? id,
    Expression<int>? sortOrder,
    Expression<String>? payloadJson,
    Expression<String>? taskId,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (userId != null) 'user_id': userId,
      if (companyId != null) 'company_id': companyId,
      if (jobId != null) 'job_id': jobId,
      if (id != null) 'id': id,
      if (sortOrder != null) 'sort_order': sortOrder,
      if (payloadJson != null) 'payload_json': payloadJson,
      if (taskId != null) 'task_id': taskId,
      if (rowid != null) 'rowid': rowid,
    });
  }

  CachedIssuesCompanion copyWith({
    Value<String>? userId,
    Value<String>? companyId,
    Value<String>? jobId,
    Value<String>? id,
    Value<int>? sortOrder,
    Value<String>? payloadJson,
    Value<String?>? taskId,
    Value<int>? rowid,
  }) {
    return CachedIssuesCompanion(
      userId: userId ?? this.userId,
      companyId: companyId ?? this.companyId,
      jobId: jobId ?? this.jobId,
      id: id ?? this.id,
      sortOrder: sortOrder ?? this.sortOrder,
      payloadJson: payloadJson ?? this.payloadJson,
      taskId: taskId ?? this.taskId,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (userId.present) {
      map['user_id'] = Variable<String>(userId.value);
    }
    if (companyId.present) {
      map['company_id'] = Variable<String>(companyId.value);
    }
    if (jobId.present) {
      map['job_id'] = Variable<String>(jobId.value);
    }
    if (id.present) {
      map['id'] = Variable<String>(id.value);
    }
    if (sortOrder.present) {
      map['sort_order'] = Variable<int>(sortOrder.value);
    }
    if (payloadJson.present) {
      map['payload_json'] = Variable<String>(payloadJson.value);
    }
    if (taskId.present) {
      map['task_id'] = Variable<String>(taskId.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('CachedIssuesCompanion(')
          ..write('userId: $userId, ')
          ..write('companyId: $companyId, ')
          ..write('jobId: $jobId, ')
          ..write('id: $id, ')
          ..write('sortOrder: $sortOrder, ')
          ..write('payloadJson: $payloadJson, ')
          ..write('taskId: $taskId, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $CachedSignaturesTable extends CachedSignatures
    with TableInfo<$CachedSignaturesTable, CachedSignature> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $CachedSignaturesTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _userIdMeta = const VerificationMeta('userId');
  @override
  late final GeneratedColumn<String> userId = GeneratedColumn<String>(
    'user_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _companyIdMeta = const VerificationMeta(
    'companyId',
  );
  @override
  late final GeneratedColumn<String> companyId = GeneratedColumn<String>(
    'company_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _jobIdMeta = const VerificationMeta('jobId');
  @override
  late final GeneratedColumn<String> jobId = GeneratedColumn<String>(
    'job_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _idMeta = const VerificationMeta('id');
  @override
  late final GeneratedColumn<String> id = GeneratedColumn<String>(
    'id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _sortOrderMeta = const VerificationMeta(
    'sortOrder',
  );
  @override
  late final GeneratedColumn<int> sortOrder = GeneratedColumn<int>(
    'sort_order',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
    defaultValue: const Constant(0),
  );
  static const VerificationMeta _payloadJsonMeta = const VerificationMeta(
    'payloadJson',
  );
  @override
  late final GeneratedColumn<String> payloadJson = GeneratedColumn<String>(
    'payload_json',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  @override
  List<GeneratedColumn> get $columns => [
    userId,
    companyId,
    jobId,
    id,
    sortOrder,
    payloadJson,
  ];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'cached_signatures';
  @override
  VerificationContext validateIntegrity(
    Insertable<CachedSignature> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('user_id')) {
      context.handle(
        _userIdMeta,
        userId.isAcceptableOrUnknown(data['user_id']!, _userIdMeta),
      );
    } else if (isInserting) {
      context.missing(_userIdMeta);
    }
    if (data.containsKey('company_id')) {
      context.handle(
        _companyIdMeta,
        companyId.isAcceptableOrUnknown(data['company_id']!, _companyIdMeta),
      );
    } else if (isInserting) {
      context.missing(_companyIdMeta);
    }
    if (data.containsKey('job_id')) {
      context.handle(
        _jobIdMeta,
        jobId.isAcceptableOrUnknown(data['job_id']!, _jobIdMeta),
      );
    } else if (isInserting) {
      context.missing(_jobIdMeta);
    }
    if (data.containsKey('id')) {
      context.handle(_idMeta, id.isAcceptableOrUnknown(data['id']!, _idMeta));
    } else if (isInserting) {
      context.missing(_idMeta);
    }
    if (data.containsKey('sort_order')) {
      context.handle(
        _sortOrderMeta,
        sortOrder.isAcceptableOrUnknown(data['sort_order']!, _sortOrderMeta),
      );
    }
    if (data.containsKey('payload_json')) {
      context.handle(
        _payloadJsonMeta,
        payloadJson.isAcceptableOrUnknown(
          data['payload_json']!,
          _payloadJsonMeta,
        ),
      );
    } else if (isInserting) {
      context.missing(_payloadJsonMeta);
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {userId, companyId, jobId, id};
  @override
  CachedSignature map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return CachedSignature(
      userId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}user_id'],
      )!,
      companyId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}company_id'],
      )!,
      jobId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}job_id'],
      )!,
      id: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}id'],
      )!,
      sortOrder: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}sort_order'],
      )!,
      payloadJson: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}payload_json'],
      )!,
    );
  }

  @override
  $CachedSignaturesTable createAlias(String alias) {
    return $CachedSignaturesTable(attachedDatabase, alias);
  }
}

class CachedSignature extends DataClass implements Insertable<CachedSignature> {
  final String userId;
  final String companyId;
  final String jobId;

  /// Server id of the row, unique within the job.
  final String id;
  final int sortOrder;

  /// The package object exactly as received.
  final String payloadJson;
  const CachedSignature({
    required this.userId,
    required this.companyId,
    required this.jobId,
    required this.id,
    required this.sortOrder,
    required this.payloadJson,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['user_id'] = Variable<String>(userId);
    map['company_id'] = Variable<String>(companyId);
    map['job_id'] = Variable<String>(jobId);
    map['id'] = Variable<String>(id);
    map['sort_order'] = Variable<int>(sortOrder);
    map['payload_json'] = Variable<String>(payloadJson);
    return map;
  }

  CachedSignaturesCompanion toCompanion(bool nullToAbsent) {
    return CachedSignaturesCompanion(
      userId: Value(userId),
      companyId: Value(companyId),
      jobId: Value(jobId),
      id: Value(id),
      sortOrder: Value(sortOrder),
      payloadJson: Value(payloadJson),
    );
  }

  factory CachedSignature.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return CachedSignature(
      userId: serializer.fromJson<String>(json['userId']),
      companyId: serializer.fromJson<String>(json['companyId']),
      jobId: serializer.fromJson<String>(json['jobId']),
      id: serializer.fromJson<String>(json['id']),
      sortOrder: serializer.fromJson<int>(json['sortOrder']),
      payloadJson: serializer.fromJson<String>(json['payloadJson']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'userId': serializer.toJson<String>(userId),
      'companyId': serializer.toJson<String>(companyId),
      'jobId': serializer.toJson<String>(jobId),
      'id': serializer.toJson<String>(id),
      'sortOrder': serializer.toJson<int>(sortOrder),
      'payloadJson': serializer.toJson<String>(payloadJson),
    };
  }

  CachedSignature copyWith({
    String? userId,
    String? companyId,
    String? jobId,
    String? id,
    int? sortOrder,
    String? payloadJson,
  }) => CachedSignature(
    userId: userId ?? this.userId,
    companyId: companyId ?? this.companyId,
    jobId: jobId ?? this.jobId,
    id: id ?? this.id,
    sortOrder: sortOrder ?? this.sortOrder,
    payloadJson: payloadJson ?? this.payloadJson,
  );
  CachedSignature copyWithCompanion(CachedSignaturesCompanion data) {
    return CachedSignature(
      userId: data.userId.present ? data.userId.value : this.userId,
      companyId: data.companyId.present ? data.companyId.value : this.companyId,
      jobId: data.jobId.present ? data.jobId.value : this.jobId,
      id: data.id.present ? data.id.value : this.id,
      sortOrder: data.sortOrder.present ? data.sortOrder.value : this.sortOrder,
      payloadJson: data.payloadJson.present
          ? data.payloadJson.value
          : this.payloadJson,
    );
  }

  @override
  String toString() {
    return (StringBuffer('CachedSignature(')
          ..write('userId: $userId, ')
          ..write('companyId: $companyId, ')
          ..write('jobId: $jobId, ')
          ..write('id: $id, ')
          ..write('sortOrder: $sortOrder, ')
          ..write('payloadJson: $payloadJson')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode =>
      Object.hash(userId, companyId, jobId, id, sortOrder, payloadJson);
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is CachedSignature &&
          other.userId == this.userId &&
          other.companyId == this.companyId &&
          other.jobId == this.jobId &&
          other.id == this.id &&
          other.sortOrder == this.sortOrder &&
          other.payloadJson == this.payloadJson);
}

class CachedSignaturesCompanion extends UpdateCompanion<CachedSignature> {
  final Value<String> userId;
  final Value<String> companyId;
  final Value<String> jobId;
  final Value<String> id;
  final Value<int> sortOrder;
  final Value<String> payloadJson;
  final Value<int> rowid;
  const CachedSignaturesCompanion({
    this.userId = const Value.absent(),
    this.companyId = const Value.absent(),
    this.jobId = const Value.absent(),
    this.id = const Value.absent(),
    this.sortOrder = const Value.absent(),
    this.payloadJson = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  CachedSignaturesCompanion.insert({
    required String userId,
    required String companyId,
    required String jobId,
    required String id,
    this.sortOrder = const Value.absent(),
    required String payloadJson,
    this.rowid = const Value.absent(),
  }) : userId = Value(userId),
       companyId = Value(companyId),
       jobId = Value(jobId),
       id = Value(id),
       payloadJson = Value(payloadJson);
  static Insertable<CachedSignature> custom({
    Expression<String>? userId,
    Expression<String>? companyId,
    Expression<String>? jobId,
    Expression<String>? id,
    Expression<int>? sortOrder,
    Expression<String>? payloadJson,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (userId != null) 'user_id': userId,
      if (companyId != null) 'company_id': companyId,
      if (jobId != null) 'job_id': jobId,
      if (id != null) 'id': id,
      if (sortOrder != null) 'sort_order': sortOrder,
      if (payloadJson != null) 'payload_json': payloadJson,
      if (rowid != null) 'rowid': rowid,
    });
  }

  CachedSignaturesCompanion copyWith({
    Value<String>? userId,
    Value<String>? companyId,
    Value<String>? jobId,
    Value<String>? id,
    Value<int>? sortOrder,
    Value<String>? payloadJson,
    Value<int>? rowid,
  }) {
    return CachedSignaturesCompanion(
      userId: userId ?? this.userId,
      companyId: companyId ?? this.companyId,
      jobId: jobId ?? this.jobId,
      id: id ?? this.id,
      sortOrder: sortOrder ?? this.sortOrder,
      payloadJson: payloadJson ?? this.payloadJson,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (userId.present) {
      map['user_id'] = Variable<String>(userId.value);
    }
    if (companyId.present) {
      map['company_id'] = Variable<String>(companyId.value);
    }
    if (jobId.present) {
      map['job_id'] = Variable<String>(jobId.value);
    }
    if (id.present) {
      map['id'] = Variable<String>(id.value);
    }
    if (sortOrder.present) {
      map['sort_order'] = Variable<int>(sortOrder.value);
    }
    if (payloadJson.present) {
      map['payload_json'] = Variable<String>(payloadJson.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('CachedSignaturesCompanion(')
          ..write('userId: $userId, ')
          ..write('companyId: $companyId, ')
          ..write('jobId: $jobId, ')
          ..write('id: $id, ')
          ..write('sortOrder: $sortOrder, ')
          ..write('payloadJson: $payloadJson, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $CachedContactSheetsTable extends CachedContactSheets
    with TableInfo<$CachedContactSheetsTable, CachedContacts> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $CachedContactSheetsTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _userIdMeta = const VerificationMeta('userId');
  @override
  late final GeneratedColumn<String> userId = GeneratedColumn<String>(
    'user_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _companyIdMeta = const VerificationMeta(
    'companyId',
  );
  @override
  late final GeneratedColumn<String> companyId = GeneratedColumn<String>(
    'company_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _jobIdMeta = const VerificationMeta('jobId');
  @override
  late final GeneratedColumn<String> jobId = GeneratedColumn<String>(
    'job_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _payloadJsonMeta = const VerificationMeta(
    'payloadJson',
  );
  @override
  late final GeneratedColumn<String> payloadJson = GeneratedColumn<String>(
    'payload_json',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _fetchedAtMeta = const VerificationMeta(
    'fetchedAt',
  );
  @override
  late final GeneratedColumn<DateTime> fetchedAt = GeneratedColumn<DateTime>(
    'fetched_at',
    aliasedName,
    false,
    type: DriftSqlType.dateTime,
    requiredDuringInsert: true,
  );
  @override
  List<GeneratedColumn> get $columns => [
    userId,
    companyId,
    jobId,
    payloadJson,
    fetchedAt,
  ];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'cached_contact_sheets';
  @override
  VerificationContext validateIntegrity(
    Insertable<CachedContacts> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('user_id')) {
      context.handle(
        _userIdMeta,
        userId.isAcceptableOrUnknown(data['user_id']!, _userIdMeta),
      );
    } else if (isInserting) {
      context.missing(_userIdMeta);
    }
    if (data.containsKey('company_id')) {
      context.handle(
        _companyIdMeta,
        companyId.isAcceptableOrUnknown(data['company_id']!, _companyIdMeta),
      );
    } else if (isInserting) {
      context.missing(_companyIdMeta);
    }
    if (data.containsKey('job_id')) {
      context.handle(
        _jobIdMeta,
        jobId.isAcceptableOrUnknown(data['job_id']!, _jobIdMeta),
      );
    } else if (isInserting) {
      context.missing(_jobIdMeta);
    }
    if (data.containsKey('payload_json')) {
      context.handle(
        _payloadJsonMeta,
        payloadJson.isAcceptableOrUnknown(
          data['payload_json']!,
          _payloadJsonMeta,
        ),
      );
    } else if (isInserting) {
      context.missing(_payloadJsonMeta);
    }
    if (data.containsKey('fetched_at')) {
      context.handle(
        _fetchedAtMeta,
        fetchedAt.isAcceptableOrUnknown(data['fetched_at']!, _fetchedAtMeta),
      );
    } else if (isInserting) {
      context.missing(_fetchedAtMeta);
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {userId, companyId, jobId};
  @override
  CachedContacts map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return CachedContacts(
      userId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}user_id'],
      )!,
      companyId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}company_id'],
      )!,
      jobId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}job_id'],
      )!,
      payloadJson: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}payload_json'],
      )!,
      fetchedAt: attachedDatabase.typeMapping.read(
        DriftSqlType.dateTime,
        data['${effectivePrefix}fetched_at'],
      )!,
    );
  }

  @override
  $CachedContactSheetsTable createAlias(String alias) {
    return $CachedContactSheetsTable(attachedDatabase, alias);
  }
}

class CachedContacts extends DataClass implements Insertable<CachedContacts> {
  final String userId;
  final String companyId;
  final String jobId;
  final String payloadJson;
  final DateTime fetchedAt;
  const CachedContacts({
    required this.userId,
    required this.companyId,
    required this.jobId,
    required this.payloadJson,
    required this.fetchedAt,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['user_id'] = Variable<String>(userId);
    map['company_id'] = Variable<String>(companyId);
    map['job_id'] = Variable<String>(jobId);
    map['payload_json'] = Variable<String>(payloadJson);
    map['fetched_at'] = Variable<DateTime>(fetchedAt);
    return map;
  }

  CachedContactSheetsCompanion toCompanion(bool nullToAbsent) {
    return CachedContactSheetsCompanion(
      userId: Value(userId),
      companyId: Value(companyId),
      jobId: Value(jobId),
      payloadJson: Value(payloadJson),
      fetchedAt: Value(fetchedAt),
    );
  }

  factory CachedContacts.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return CachedContacts(
      userId: serializer.fromJson<String>(json['userId']),
      companyId: serializer.fromJson<String>(json['companyId']),
      jobId: serializer.fromJson<String>(json['jobId']),
      payloadJson: serializer.fromJson<String>(json['payloadJson']),
      fetchedAt: serializer.fromJson<DateTime>(json['fetchedAt']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'userId': serializer.toJson<String>(userId),
      'companyId': serializer.toJson<String>(companyId),
      'jobId': serializer.toJson<String>(jobId),
      'payloadJson': serializer.toJson<String>(payloadJson),
      'fetchedAt': serializer.toJson<DateTime>(fetchedAt),
    };
  }

  CachedContacts copyWith({
    String? userId,
    String? companyId,
    String? jobId,
    String? payloadJson,
    DateTime? fetchedAt,
  }) => CachedContacts(
    userId: userId ?? this.userId,
    companyId: companyId ?? this.companyId,
    jobId: jobId ?? this.jobId,
    payloadJson: payloadJson ?? this.payloadJson,
    fetchedAt: fetchedAt ?? this.fetchedAt,
  );
  CachedContacts copyWithCompanion(CachedContactSheetsCompanion data) {
    return CachedContacts(
      userId: data.userId.present ? data.userId.value : this.userId,
      companyId: data.companyId.present ? data.companyId.value : this.companyId,
      jobId: data.jobId.present ? data.jobId.value : this.jobId,
      payloadJson: data.payloadJson.present
          ? data.payloadJson.value
          : this.payloadJson,
      fetchedAt: data.fetchedAt.present ? data.fetchedAt.value : this.fetchedAt,
    );
  }

  @override
  String toString() {
    return (StringBuffer('CachedContacts(')
          ..write('userId: $userId, ')
          ..write('companyId: $companyId, ')
          ..write('jobId: $jobId, ')
          ..write('payloadJson: $payloadJson, ')
          ..write('fetchedAt: $fetchedAt')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode =>
      Object.hash(userId, companyId, jobId, payloadJson, fetchedAt);
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is CachedContacts &&
          other.userId == this.userId &&
          other.companyId == this.companyId &&
          other.jobId == this.jobId &&
          other.payloadJson == this.payloadJson &&
          other.fetchedAt == this.fetchedAt);
}

class CachedContactSheetsCompanion extends UpdateCompanion<CachedContacts> {
  final Value<String> userId;
  final Value<String> companyId;
  final Value<String> jobId;
  final Value<String> payloadJson;
  final Value<DateTime> fetchedAt;
  final Value<int> rowid;
  const CachedContactSheetsCompanion({
    this.userId = const Value.absent(),
    this.companyId = const Value.absent(),
    this.jobId = const Value.absent(),
    this.payloadJson = const Value.absent(),
    this.fetchedAt = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  CachedContactSheetsCompanion.insert({
    required String userId,
    required String companyId,
    required String jobId,
    required String payloadJson,
    required DateTime fetchedAt,
    this.rowid = const Value.absent(),
  }) : userId = Value(userId),
       companyId = Value(companyId),
       jobId = Value(jobId),
       payloadJson = Value(payloadJson),
       fetchedAt = Value(fetchedAt);
  static Insertable<CachedContacts> custom({
    Expression<String>? userId,
    Expression<String>? companyId,
    Expression<String>? jobId,
    Expression<String>? payloadJson,
    Expression<DateTime>? fetchedAt,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (userId != null) 'user_id': userId,
      if (companyId != null) 'company_id': companyId,
      if (jobId != null) 'job_id': jobId,
      if (payloadJson != null) 'payload_json': payloadJson,
      if (fetchedAt != null) 'fetched_at': fetchedAt,
      if (rowid != null) 'rowid': rowid,
    });
  }

  CachedContactSheetsCompanion copyWith({
    Value<String>? userId,
    Value<String>? companyId,
    Value<String>? jobId,
    Value<String>? payloadJson,
    Value<DateTime>? fetchedAt,
    Value<int>? rowid,
  }) {
    return CachedContactSheetsCompanion(
      userId: userId ?? this.userId,
      companyId: companyId ?? this.companyId,
      jobId: jobId ?? this.jobId,
      payloadJson: payloadJson ?? this.payloadJson,
      fetchedAt: fetchedAt ?? this.fetchedAt,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (userId.present) {
      map['user_id'] = Variable<String>(userId.value);
    }
    if (companyId.present) {
      map['company_id'] = Variable<String>(companyId.value);
    }
    if (jobId.present) {
      map['job_id'] = Variable<String>(jobId.value);
    }
    if (payloadJson.present) {
      map['payload_json'] = Variable<String>(payloadJson.value);
    }
    if (fetchedAt.present) {
      map['fetched_at'] = Variable<DateTime>(fetchedAt.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('CachedContactSheetsCompanion(')
          ..write('userId: $userId, ')
          ..write('companyId: $companyId, ')
          ..write('jobId: $jobId, ')
          ..write('payloadJson: $payloadJson, ')
          ..write('fetchedAt: $fetchedAt, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $CachedFeedsTable extends CachedFeeds
    with TableInfo<$CachedFeedsTable, CachedFeed> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $CachedFeedsTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _userIdMeta = const VerificationMeta('userId');
  @override
  late final GeneratedColumn<String> userId = GeneratedColumn<String>(
    'user_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _companyIdMeta = const VerificationMeta(
    'companyId',
  );
  @override
  late final GeneratedColumn<String> companyId = GeneratedColumn<String>(
    'company_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _keyMeta = const VerificationMeta('key');
  @override
  late final GeneratedColumn<String> key = GeneratedColumn<String>(
    'key',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _payloadJsonMeta = const VerificationMeta(
    'payloadJson',
  );
  @override
  late final GeneratedColumn<String> payloadJson = GeneratedColumn<String>(
    'payload_json',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _fetchedAtMeta = const VerificationMeta(
    'fetchedAt',
  );
  @override
  late final GeneratedColumn<DateTime> fetchedAt = GeneratedColumn<DateTime>(
    'fetched_at',
    aliasedName,
    false,
    type: DriftSqlType.dateTime,
    requiredDuringInsert: true,
  );
  @override
  List<GeneratedColumn> get $columns => [
    userId,
    companyId,
    key,
    payloadJson,
    fetchedAt,
  ];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'cached_feeds';
  @override
  VerificationContext validateIntegrity(
    Insertable<CachedFeed> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('user_id')) {
      context.handle(
        _userIdMeta,
        userId.isAcceptableOrUnknown(data['user_id']!, _userIdMeta),
      );
    } else if (isInserting) {
      context.missing(_userIdMeta);
    }
    if (data.containsKey('company_id')) {
      context.handle(
        _companyIdMeta,
        companyId.isAcceptableOrUnknown(data['company_id']!, _companyIdMeta),
      );
    } else if (isInserting) {
      context.missing(_companyIdMeta);
    }
    if (data.containsKey('key')) {
      context.handle(
        _keyMeta,
        key.isAcceptableOrUnknown(data['key']!, _keyMeta),
      );
    } else if (isInserting) {
      context.missing(_keyMeta);
    }
    if (data.containsKey('payload_json')) {
      context.handle(
        _payloadJsonMeta,
        payloadJson.isAcceptableOrUnknown(
          data['payload_json']!,
          _payloadJsonMeta,
        ),
      );
    } else if (isInserting) {
      context.missing(_payloadJsonMeta);
    }
    if (data.containsKey('fetched_at')) {
      context.handle(
        _fetchedAtMeta,
        fetchedAt.isAcceptableOrUnknown(data['fetched_at']!, _fetchedAtMeta),
      );
    } else if (isInserting) {
      context.missing(_fetchedAtMeta);
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {userId, companyId, key};
  @override
  CachedFeed map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return CachedFeed(
      userId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}user_id'],
      )!,
      companyId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}company_id'],
      )!,
      key: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}key'],
      )!,
      payloadJson: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}payload_json'],
      )!,
      fetchedAt: attachedDatabase.typeMapping.read(
        DriftSqlType.dateTime,
        data['${effectivePrefix}fetched_at'],
      )!,
    );
  }

  @override
  $CachedFeedsTable createAlias(String alias) {
    return $CachedFeedsTable(attachedDatabase, alias);
  }
}

class CachedFeed extends DataClass implements Insertable<CachedFeed> {
  final String userId;
  final String companyId;
  final String key;
  final String payloadJson;
  final DateTime fetchedAt;
  const CachedFeed({
    required this.userId,
    required this.companyId,
    required this.key,
    required this.payloadJson,
    required this.fetchedAt,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['user_id'] = Variable<String>(userId);
    map['company_id'] = Variable<String>(companyId);
    map['key'] = Variable<String>(key);
    map['payload_json'] = Variable<String>(payloadJson);
    map['fetched_at'] = Variable<DateTime>(fetchedAt);
    return map;
  }

  CachedFeedsCompanion toCompanion(bool nullToAbsent) {
    return CachedFeedsCompanion(
      userId: Value(userId),
      companyId: Value(companyId),
      key: Value(key),
      payloadJson: Value(payloadJson),
      fetchedAt: Value(fetchedAt),
    );
  }

  factory CachedFeed.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return CachedFeed(
      userId: serializer.fromJson<String>(json['userId']),
      companyId: serializer.fromJson<String>(json['companyId']),
      key: serializer.fromJson<String>(json['key']),
      payloadJson: serializer.fromJson<String>(json['payloadJson']),
      fetchedAt: serializer.fromJson<DateTime>(json['fetchedAt']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'userId': serializer.toJson<String>(userId),
      'companyId': serializer.toJson<String>(companyId),
      'key': serializer.toJson<String>(key),
      'payloadJson': serializer.toJson<String>(payloadJson),
      'fetchedAt': serializer.toJson<DateTime>(fetchedAt),
    };
  }

  CachedFeed copyWith({
    String? userId,
    String? companyId,
    String? key,
    String? payloadJson,
    DateTime? fetchedAt,
  }) => CachedFeed(
    userId: userId ?? this.userId,
    companyId: companyId ?? this.companyId,
    key: key ?? this.key,
    payloadJson: payloadJson ?? this.payloadJson,
    fetchedAt: fetchedAt ?? this.fetchedAt,
  );
  CachedFeed copyWithCompanion(CachedFeedsCompanion data) {
    return CachedFeed(
      userId: data.userId.present ? data.userId.value : this.userId,
      companyId: data.companyId.present ? data.companyId.value : this.companyId,
      key: data.key.present ? data.key.value : this.key,
      payloadJson: data.payloadJson.present
          ? data.payloadJson.value
          : this.payloadJson,
      fetchedAt: data.fetchedAt.present ? data.fetchedAt.value : this.fetchedAt,
    );
  }

  @override
  String toString() {
    return (StringBuffer('CachedFeed(')
          ..write('userId: $userId, ')
          ..write('companyId: $companyId, ')
          ..write('key: $key, ')
          ..write('payloadJson: $payloadJson, ')
          ..write('fetchedAt: $fetchedAt')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode =>
      Object.hash(userId, companyId, key, payloadJson, fetchedAt);
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is CachedFeed &&
          other.userId == this.userId &&
          other.companyId == this.companyId &&
          other.key == this.key &&
          other.payloadJson == this.payloadJson &&
          other.fetchedAt == this.fetchedAt);
}

class CachedFeedsCompanion extends UpdateCompanion<CachedFeed> {
  final Value<String> userId;
  final Value<String> companyId;
  final Value<String> key;
  final Value<String> payloadJson;
  final Value<DateTime> fetchedAt;
  final Value<int> rowid;
  const CachedFeedsCompanion({
    this.userId = const Value.absent(),
    this.companyId = const Value.absent(),
    this.key = const Value.absent(),
    this.payloadJson = const Value.absent(),
    this.fetchedAt = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  CachedFeedsCompanion.insert({
    required String userId,
    required String companyId,
    required String key,
    required String payloadJson,
    required DateTime fetchedAt,
    this.rowid = const Value.absent(),
  }) : userId = Value(userId),
       companyId = Value(companyId),
       key = Value(key),
       payloadJson = Value(payloadJson),
       fetchedAt = Value(fetchedAt);
  static Insertable<CachedFeed> custom({
    Expression<String>? userId,
    Expression<String>? companyId,
    Expression<String>? key,
    Expression<String>? payloadJson,
    Expression<DateTime>? fetchedAt,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (userId != null) 'user_id': userId,
      if (companyId != null) 'company_id': companyId,
      if (key != null) 'key': key,
      if (payloadJson != null) 'payload_json': payloadJson,
      if (fetchedAt != null) 'fetched_at': fetchedAt,
      if (rowid != null) 'rowid': rowid,
    });
  }

  CachedFeedsCompanion copyWith({
    Value<String>? userId,
    Value<String>? companyId,
    Value<String>? key,
    Value<String>? payloadJson,
    Value<DateTime>? fetchedAt,
    Value<int>? rowid,
  }) {
    return CachedFeedsCompanion(
      userId: userId ?? this.userId,
      companyId: companyId ?? this.companyId,
      key: key ?? this.key,
      payloadJson: payloadJson ?? this.payloadJson,
      fetchedAt: fetchedAt ?? this.fetchedAt,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (userId.present) {
      map['user_id'] = Variable<String>(userId.value);
    }
    if (companyId.present) {
      map['company_id'] = Variable<String>(companyId.value);
    }
    if (key.present) {
      map['key'] = Variable<String>(key.value);
    }
    if (payloadJson.present) {
      map['payload_json'] = Variable<String>(payloadJson.value);
    }
    if (fetchedAt.present) {
      map['fetched_at'] = Variable<DateTime>(fetchedAt.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('CachedFeedsCompanion(')
          ..write('userId: $userId, ')
          ..write('companyId: $companyId, ')
          ..write('key: $key, ')
          ..write('payloadJson: $payloadJson, ')
          ..write('fetchedAt: $fetchedAt, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $CachedNotificationsTable extends CachedNotifications
    with TableInfo<$CachedNotificationsTable, CachedNotification> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $CachedNotificationsTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _userIdMeta = const VerificationMeta('userId');
  @override
  late final GeneratedColumn<String> userId = GeneratedColumn<String>(
    'user_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _companyIdMeta = const VerificationMeta(
    'companyId',
  );
  @override
  late final GeneratedColumn<String> companyId = GeneratedColumn<String>(
    'company_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _idMeta = const VerificationMeta('id');
  @override
  late final GeneratedColumn<String> id = GeneratedColumn<String>(
    'id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _categoryMeta = const VerificationMeta(
    'category',
  );
  @override
  late final GeneratedColumn<String> category = GeneratedColumn<String>(
    'category',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _payloadJsonMeta = const VerificationMeta(
    'payloadJson',
  );
  @override
  late final GeneratedColumn<String> payloadJson = GeneratedColumn<String>(
    'payload_json',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _createdAtMeta = const VerificationMeta(
    'createdAt',
  );
  @override
  late final GeneratedColumn<DateTime> createdAt = GeneratedColumn<DateTime>(
    'created_at',
    aliasedName,
    false,
    type: DriftSqlType.dateTime,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _readAtMeta = const VerificationMeta('readAt');
  @override
  late final GeneratedColumn<DateTime> readAt = GeneratedColumn<DateTime>(
    'read_at',
    aliasedName,
    true,
    type: DriftSqlType.dateTime,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _fetchedAtMeta = const VerificationMeta(
    'fetchedAt',
  );
  @override
  late final GeneratedColumn<DateTime> fetchedAt = GeneratedColumn<DateTime>(
    'fetched_at',
    aliasedName,
    false,
    type: DriftSqlType.dateTime,
    requiredDuringInsert: true,
  );
  @override
  List<GeneratedColumn> get $columns => [
    userId,
    companyId,
    id,
    category,
    payloadJson,
    createdAt,
    readAt,
    fetchedAt,
  ];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'cached_notifications';
  @override
  VerificationContext validateIntegrity(
    Insertable<CachedNotification> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('user_id')) {
      context.handle(
        _userIdMeta,
        userId.isAcceptableOrUnknown(data['user_id']!, _userIdMeta),
      );
    } else if (isInserting) {
      context.missing(_userIdMeta);
    }
    if (data.containsKey('company_id')) {
      context.handle(
        _companyIdMeta,
        companyId.isAcceptableOrUnknown(data['company_id']!, _companyIdMeta),
      );
    } else if (isInserting) {
      context.missing(_companyIdMeta);
    }
    if (data.containsKey('id')) {
      context.handle(_idMeta, id.isAcceptableOrUnknown(data['id']!, _idMeta));
    } else if (isInserting) {
      context.missing(_idMeta);
    }
    if (data.containsKey('category')) {
      context.handle(
        _categoryMeta,
        category.isAcceptableOrUnknown(data['category']!, _categoryMeta),
      );
    } else if (isInserting) {
      context.missing(_categoryMeta);
    }
    if (data.containsKey('payload_json')) {
      context.handle(
        _payloadJsonMeta,
        payloadJson.isAcceptableOrUnknown(
          data['payload_json']!,
          _payloadJsonMeta,
        ),
      );
    } else if (isInserting) {
      context.missing(_payloadJsonMeta);
    }
    if (data.containsKey('created_at')) {
      context.handle(
        _createdAtMeta,
        createdAt.isAcceptableOrUnknown(data['created_at']!, _createdAtMeta),
      );
    } else if (isInserting) {
      context.missing(_createdAtMeta);
    }
    if (data.containsKey('read_at')) {
      context.handle(
        _readAtMeta,
        readAt.isAcceptableOrUnknown(data['read_at']!, _readAtMeta),
      );
    }
    if (data.containsKey('fetched_at')) {
      context.handle(
        _fetchedAtMeta,
        fetchedAt.isAcceptableOrUnknown(data['fetched_at']!, _fetchedAtMeta),
      );
    } else if (isInserting) {
      context.missing(_fetchedAtMeta);
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {userId, companyId, id};
  @override
  CachedNotification map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return CachedNotification(
      userId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}user_id'],
      )!,
      companyId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}company_id'],
      )!,
      id: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}id'],
      )!,
      category: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}category'],
      )!,
      payloadJson: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}payload_json'],
      )!,
      createdAt: attachedDatabase.typeMapping.read(
        DriftSqlType.dateTime,
        data['${effectivePrefix}created_at'],
      )!,
      readAt: attachedDatabase.typeMapping.read(
        DriftSqlType.dateTime,
        data['${effectivePrefix}read_at'],
      ),
      fetchedAt: attachedDatabase.typeMapping.read(
        DriftSqlType.dateTime,
        data['${effectivePrefix}fetched_at'],
      )!,
    );
  }

  @override
  $CachedNotificationsTable createAlias(String alias) {
    return $CachedNotificationsTable(attachedDatabase, alias);
  }
}

class CachedNotification extends DataClass
    implements Insertable<CachedNotification> {
  final String userId;
  final String companyId;
  final String id;
  final String category;
  final String payloadJson;
  final DateTime createdAt;

  /// Read on the server or on this device (the read receipt may still be queued).
  final DateTime? readAt;
  final DateTime fetchedAt;
  const CachedNotification({
    required this.userId,
    required this.companyId,
    required this.id,
    required this.category,
    required this.payloadJson,
    required this.createdAt,
    this.readAt,
    required this.fetchedAt,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['user_id'] = Variable<String>(userId);
    map['company_id'] = Variable<String>(companyId);
    map['id'] = Variable<String>(id);
    map['category'] = Variable<String>(category);
    map['payload_json'] = Variable<String>(payloadJson);
    map['created_at'] = Variable<DateTime>(createdAt);
    if (!nullToAbsent || readAt != null) {
      map['read_at'] = Variable<DateTime>(readAt);
    }
    map['fetched_at'] = Variable<DateTime>(fetchedAt);
    return map;
  }

  CachedNotificationsCompanion toCompanion(bool nullToAbsent) {
    return CachedNotificationsCompanion(
      userId: Value(userId),
      companyId: Value(companyId),
      id: Value(id),
      category: Value(category),
      payloadJson: Value(payloadJson),
      createdAt: Value(createdAt),
      readAt: readAt == null && nullToAbsent
          ? const Value.absent()
          : Value(readAt),
      fetchedAt: Value(fetchedAt),
    );
  }

  factory CachedNotification.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return CachedNotification(
      userId: serializer.fromJson<String>(json['userId']),
      companyId: serializer.fromJson<String>(json['companyId']),
      id: serializer.fromJson<String>(json['id']),
      category: serializer.fromJson<String>(json['category']),
      payloadJson: serializer.fromJson<String>(json['payloadJson']),
      createdAt: serializer.fromJson<DateTime>(json['createdAt']),
      readAt: serializer.fromJson<DateTime?>(json['readAt']),
      fetchedAt: serializer.fromJson<DateTime>(json['fetchedAt']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'userId': serializer.toJson<String>(userId),
      'companyId': serializer.toJson<String>(companyId),
      'id': serializer.toJson<String>(id),
      'category': serializer.toJson<String>(category),
      'payloadJson': serializer.toJson<String>(payloadJson),
      'createdAt': serializer.toJson<DateTime>(createdAt),
      'readAt': serializer.toJson<DateTime?>(readAt),
      'fetchedAt': serializer.toJson<DateTime>(fetchedAt),
    };
  }

  CachedNotification copyWith({
    String? userId,
    String? companyId,
    String? id,
    String? category,
    String? payloadJson,
    DateTime? createdAt,
    Value<DateTime?> readAt = const Value.absent(),
    DateTime? fetchedAt,
  }) => CachedNotification(
    userId: userId ?? this.userId,
    companyId: companyId ?? this.companyId,
    id: id ?? this.id,
    category: category ?? this.category,
    payloadJson: payloadJson ?? this.payloadJson,
    createdAt: createdAt ?? this.createdAt,
    readAt: readAt.present ? readAt.value : this.readAt,
    fetchedAt: fetchedAt ?? this.fetchedAt,
  );
  CachedNotification copyWithCompanion(CachedNotificationsCompanion data) {
    return CachedNotification(
      userId: data.userId.present ? data.userId.value : this.userId,
      companyId: data.companyId.present ? data.companyId.value : this.companyId,
      id: data.id.present ? data.id.value : this.id,
      category: data.category.present ? data.category.value : this.category,
      payloadJson: data.payloadJson.present
          ? data.payloadJson.value
          : this.payloadJson,
      createdAt: data.createdAt.present ? data.createdAt.value : this.createdAt,
      readAt: data.readAt.present ? data.readAt.value : this.readAt,
      fetchedAt: data.fetchedAt.present ? data.fetchedAt.value : this.fetchedAt,
    );
  }

  @override
  String toString() {
    return (StringBuffer('CachedNotification(')
          ..write('userId: $userId, ')
          ..write('companyId: $companyId, ')
          ..write('id: $id, ')
          ..write('category: $category, ')
          ..write('payloadJson: $payloadJson, ')
          ..write('createdAt: $createdAt, ')
          ..write('readAt: $readAt, ')
          ..write('fetchedAt: $fetchedAt')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(
    userId,
    companyId,
    id,
    category,
    payloadJson,
    createdAt,
    readAt,
    fetchedAt,
  );
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is CachedNotification &&
          other.userId == this.userId &&
          other.companyId == this.companyId &&
          other.id == this.id &&
          other.category == this.category &&
          other.payloadJson == this.payloadJson &&
          other.createdAt == this.createdAt &&
          other.readAt == this.readAt &&
          other.fetchedAt == this.fetchedAt);
}

class CachedNotificationsCompanion extends UpdateCompanion<CachedNotification> {
  final Value<String> userId;
  final Value<String> companyId;
  final Value<String> id;
  final Value<String> category;
  final Value<String> payloadJson;
  final Value<DateTime> createdAt;
  final Value<DateTime?> readAt;
  final Value<DateTime> fetchedAt;
  final Value<int> rowid;
  const CachedNotificationsCompanion({
    this.userId = const Value.absent(),
    this.companyId = const Value.absent(),
    this.id = const Value.absent(),
    this.category = const Value.absent(),
    this.payloadJson = const Value.absent(),
    this.createdAt = const Value.absent(),
    this.readAt = const Value.absent(),
    this.fetchedAt = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  CachedNotificationsCompanion.insert({
    required String userId,
    required String companyId,
    required String id,
    required String category,
    required String payloadJson,
    required DateTime createdAt,
    this.readAt = const Value.absent(),
    required DateTime fetchedAt,
    this.rowid = const Value.absent(),
  }) : userId = Value(userId),
       companyId = Value(companyId),
       id = Value(id),
       category = Value(category),
       payloadJson = Value(payloadJson),
       createdAt = Value(createdAt),
       fetchedAt = Value(fetchedAt);
  static Insertable<CachedNotification> custom({
    Expression<String>? userId,
    Expression<String>? companyId,
    Expression<String>? id,
    Expression<String>? category,
    Expression<String>? payloadJson,
    Expression<DateTime>? createdAt,
    Expression<DateTime>? readAt,
    Expression<DateTime>? fetchedAt,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (userId != null) 'user_id': userId,
      if (companyId != null) 'company_id': companyId,
      if (id != null) 'id': id,
      if (category != null) 'category': category,
      if (payloadJson != null) 'payload_json': payloadJson,
      if (createdAt != null) 'created_at': createdAt,
      if (readAt != null) 'read_at': readAt,
      if (fetchedAt != null) 'fetched_at': fetchedAt,
      if (rowid != null) 'rowid': rowid,
    });
  }

  CachedNotificationsCompanion copyWith({
    Value<String>? userId,
    Value<String>? companyId,
    Value<String>? id,
    Value<String>? category,
    Value<String>? payloadJson,
    Value<DateTime>? createdAt,
    Value<DateTime?>? readAt,
    Value<DateTime>? fetchedAt,
    Value<int>? rowid,
  }) {
    return CachedNotificationsCompanion(
      userId: userId ?? this.userId,
      companyId: companyId ?? this.companyId,
      id: id ?? this.id,
      category: category ?? this.category,
      payloadJson: payloadJson ?? this.payloadJson,
      createdAt: createdAt ?? this.createdAt,
      readAt: readAt ?? this.readAt,
      fetchedAt: fetchedAt ?? this.fetchedAt,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (userId.present) {
      map['user_id'] = Variable<String>(userId.value);
    }
    if (companyId.present) {
      map['company_id'] = Variable<String>(companyId.value);
    }
    if (id.present) {
      map['id'] = Variable<String>(id.value);
    }
    if (category.present) {
      map['category'] = Variable<String>(category.value);
    }
    if (payloadJson.present) {
      map['payload_json'] = Variable<String>(payloadJson.value);
    }
    if (createdAt.present) {
      map['created_at'] = Variable<DateTime>(createdAt.value);
    }
    if (readAt.present) {
      map['read_at'] = Variable<DateTime>(readAt.value);
    }
    if (fetchedAt.present) {
      map['fetched_at'] = Variable<DateTime>(fetchedAt.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('CachedNotificationsCompanion(')
          ..write('userId: $userId, ')
          ..write('companyId: $companyId, ')
          ..write('id: $id, ')
          ..write('category: $category, ')
          ..write('payloadJson: $payloadJson, ')
          ..write('createdAt: $createdAt, ')
          ..write('readAt: $readAt, ')
          ..write('fetchedAt: $fetchedAt, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $LocalAttemptsTable extends LocalAttempts
    with TableInfo<$LocalAttemptsTable, LocalAttempt> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $LocalAttemptsTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _idMeta = const VerificationMeta('id');
  @override
  late final GeneratedColumn<String> id = GeneratedColumn<String>(
    'id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _userIdMeta = const VerificationMeta('userId');
  @override
  late final GeneratedColumn<String> userId = GeneratedColumn<String>(
    'user_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _companyIdMeta = const VerificationMeta(
    'companyId',
  );
  @override
  late final GeneratedColumn<String> companyId = GeneratedColumn<String>(
    'company_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _jobIdMeta = const VerificationMeta('jobId');
  @override
  late final GeneratedColumn<String> jobId = GeneratedColumn<String>(
    'job_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _taskIdMeta = const VerificationMeta('taskId');
  @override
  late final GeneratedColumn<String> taskId = GeneratedColumn<String>(
    'task_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  @override
  late final GeneratedColumnWithTypeConverter<LocalAttemptState, String> state =
      GeneratedColumn<String>(
        'state',
        aliasedName,
        false,
        type: DriftSqlType.string,
        requiredDuringInsert: true,
      ).withConverter<LocalAttemptState>($LocalAttemptsTable.$converterstate);
  static const VerificationMeta _serverAttemptIdMeta = const VerificationMeta(
    'serverAttemptId',
  );
  @override
  late final GeneratedColumn<String> serverAttemptId = GeneratedColumn<String>(
    'server_attempt_id',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _attemptNoMeta = const VerificationMeta(
    'attemptNo',
  );
  @override
  late final GeneratedColumn<int> attemptNo = GeneratedColumn<int>(
    'attempt_no',
    aliasedName,
    true,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _jobVersionMeta = const VerificationMeta(
    'jobVersion',
  );
  @override
  late final GeneratedColumn<int> jobVersion = GeneratedColumn<int>(
    'job_version',
    aliasedName,
    true,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _templateVersionIdMeta = const VerificationMeta(
    'templateVersionId',
  );
  @override
  late final GeneratedColumn<String> templateVersionId =
      GeneratedColumn<String>(
        'template_version_id',
        aliasedName,
        true,
        type: DriftSqlType.string,
        requiredDuringInsert: false,
      );
  static const VerificationMeta _issueIdMeta = const VerificationMeta(
    'issueId',
  );
  @override
  late final GeneratedColumn<String> issueId = GeneratedColumn<String>(
    'issue_id',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _reasonTextMeta = const VerificationMeta(
    'reasonText',
  );
  @override
  late final GeneratedColumn<String> reasonText = GeneratedColumn<String>(
    'reason_text',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _createdAtMeta = const VerificationMeta(
    'createdAt',
  );
  @override
  late final GeneratedColumn<DateTime> createdAt = GeneratedColumn<DateTime>(
    'created_at',
    aliasedName,
    false,
    type: DriftSqlType.dateTime,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _updatedAtMeta = const VerificationMeta(
    'updatedAt',
  );
  @override
  late final GeneratedColumn<DateTime> updatedAt = GeneratedColumn<DateTime>(
    'updated_at',
    aliasedName,
    false,
    type: DriftSqlType.dateTime,
    requiredDuringInsert: true,
  );
  @override
  List<GeneratedColumn> get $columns => [
    id,
    userId,
    companyId,
    jobId,
    taskId,
    state,
    serverAttemptId,
    attemptNo,
    jobVersion,
    templateVersionId,
    issueId,
    reasonText,
    createdAt,
    updatedAt,
  ];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'local_attempts';
  @override
  VerificationContext validateIntegrity(
    Insertable<LocalAttempt> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('id')) {
      context.handle(_idMeta, id.isAcceptableOrUnknown(data['id']!, _idMeta));
    } else if (isInserting) {
      context.missing(_idMeta);
    }
    if (data.containsKey('user_id')) {
      context.handle(
        _userIdMeta,
        userId.isAcceptableOrUnknown(data['user_id']!, _userIdMeta),
      );
    } else if (isInserting) {
      context.missing(_userIdMeta);
    }
    if (data.containsKey('company_id')) {
      context.handle(
        _companyIdMeta,
        companyId.isAcceptableOrUnknown(data['company_id']!, _companyIdMeta),
      );
    } else if (isInserting) {
      context.missing(_companyIdMeta);
    }
    if (data.containsKey('job_id')) {
      context.handle(
        _jobIdMeta,
        jobId.isAcceptableOrUnknown(data['job_id']!, _jobIdMeta),
      );
    } else if (isInserting) {
      context.missing(_jobIdMeta);
    }
    if (data.containsKey('task_id')) {
      context.handle(
        _taskIdMeta,
        taskId.isAcceptableOrUnknown(data['task_id']!, _taskIdMeta),
      );
    } else if (isInserting) {
      context.missing(_taskIdMeta);
    }
    if (data.containsKey('server_attempt_id')) {
      context.handle(
        _serverAttemptIdMeta,
        serverAttemptId.isAcceptableOrUnknown(
          data['server_attempt_id']!,
          _serverAttemptIdMeta,
        ),
      );
    }
    if (data.containsKey('attempt_no')) {
      context.handle(
        _attemptNoMeta,
        attemptNo.isAcceptableOrUnknown(data['attempt_no']!, _attemptNoMeta),
      );
    }
    if (data.containsKey('job_version')) {
      context.handle(
        _jobVersionMeta,
        jobVersion.isAcceptableOrUnknown(data['job_version']!, _jobVersionMeta),
      );
    }
    if (data.containsKey('template_version_id')) {
      context.handle(
        _templateVersionIdMeta,
        templateVersionId.isAcceptableOrUnknown(
          data['template_version_id']!,
          _templateVersionIdMeta,
        ),
      );
    }
    if (data.containsKey('issue_id')) {
      context.handle(
        _issueIdMeta,
        issueId.isAcceptableOrUnknown(data['issue_id']!, _issueIdMeta),
      );
    }
    if (data.containsKey('reason_text')) {
      context.handle(
        _reasonTextMeta,
        reasonText.isAcceptableOrUnknown(data['reason_text']!, _reasonTextMeta),
      );
    }
    if (data.containsKey('created_at')) {
      context.handle(
        _createdAtMeta,
        createdAt.isAcceptableOrUnknown(data['created_at']!, _createdAtMeta),
      );
    } else if (isInserting) {
      context.missing(_createdAtMeta);
    }
    if (data.containsKey('updated_at')) {
      context.handle(
        _updatedAtMeta,
        updatedAt.isAcceptableOrUnknown(data['updated_at']!, _updatedAtMeta),
      );
    } else if (isInserting) {
      context.missing(_updatedAtMeta);
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {id};
  @override
  LocalAttempt map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return LocalAttempt(
      id: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}id'],
      )!,
      userId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}user_id'],
      )!,
      companyId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}company_id'],
      )!,
      jobId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}job_id'],
      )!,
      taskId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}task_id'],
      )!,
      state: $LocalAttemptsTable.$converterstate.fromSql(
        attachedDatabase.typeMapping.read(
          DriftSqlType.string,
          data['${effectivePrefix}state'],
        )!,
      ),
      serverAttemptId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}server_attempt_id'],
      ),
      attemptNo: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}attempt_no'],
      ),
      jobVersion: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}job_version'],
      ),
      templateVersionId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}template_version_id'],
      ),
      issueId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}issue_id'],
      ),
      reasonText: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}reason_text'],
      ),
      createdAt: attachedDatabase.typeMapping.read(
        DriftSqlType.dateTime,
        data['${effectivePrefix}created_at'],
      )!,
      updatedAt: attachedDatabase.typeMapping.read(
        DriftSqlType.dateTime,
        data['${effectivePrefix}updated_at'],
      )!,
    );
  }

  @override
  $LocalAttemptsTable createAlias(String alias) {
    return $LocalAttemptsTable(attachedDatabase, alias);
  }

  static JsonTypeConverter2<LocalAttemptState, String, String> $converterstate =
      const EnumNameConverter<LocalAttemptState>(LocalAttemptState.values);
}

class LocalAttempt extends DataClass implements Insertable<LocalAttempt> {
  /// Client id (UUID v4), also the idempotency key.
  final String id;
  final String userId;
  final String companyId;
  final String jobId;
  final String taskId;
  final LocalAttemptState state;

  /// Server attempt id, known once the attempt or its first asset is acknowledged.
  final String? serverAttemptId;
  final int? attemptNo;
  final int? jobVersion;
  final String? templateVersionId;

  /// Correction answered by this attempt, if any.
  final String? issueId;
  final String? reasonText;
  final DateTime createdAt;
  final DateTime updatedAt;
  const LocalAttempt({
    required this.id,
    required this.userId,
    required this.companyId,
    required this.jobId,
    required this.taskId,
    required this.state,
    this.serverAttemptId,
    this.attemptNo,
    this.jobVersion,
    this.templateVersionId,
    this.issueId,
    this.reasonText,
    required this.createdAt,
    required this.updatedAt,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['id'] = Variable<String>(id);
    map['user_id'] = Variable<String>(userId);
    map['company_id'] = Variable<String>(companyId);
    map['job_id'] = Variable<String>(jobId);
    map['task_id'] = Variable<String>(taskId);
    {
      map['state'] = Variable<String>(
        $LocalAttemptsTable.$converterstate.toSql(state),
      );
    }
    if (!nullToAbsent || serverAttemptId != null) {
      map['server_attempt_id'] = Variable<String>(serverAttemptId);
    }
    if (!nullToAbsent || attemptNo != null) {
      map['attempt_no'] = Variable<int>(attemptNo);
    }
    if (!nullToAbsent || jobVersion != null) {
      map['job_version'] = Variable<int>(jobVersion);
    }
    if (!nullToAbsent || templateVersionId != null) {
      map['template_version_id'] = Variable<String>(templateVersionId);
    }
    if (!nullToAbsent || issueId != null) {
      map['issue_id'] = Variable<String>(issueId);
    }
    if (!nullToAbsent || reasonText != null) {
      map['reason_text'] = Variable<String>(reasonText);
    }
    map['created_at'] = Variable<DateTime>(createdAt);
    map['updated_at'] = Variable<DateTime>(updatedAt);
    return map;
  }

  LocalAttemptsCompanion toCompanion(bool nullToAbsent) {
    return LocalAttemptsCompanion(
      id: Value(id),
      userId: Value(userId),
      companyId: Value(companyId),
      jobId: Value(jobId),
      taskId: Value(taskId),
      state: Value(state),
      serverAttemptId: serverAttemptId == null && nullToAbsent
          ? const Value.absent()
          : Value(serverAttemptId),
      attemptNo: attemptNo == null && nullToAbsent
          ? const Value.absent()
          : Value(attemptNo),
      jobVersion: jobVersion == null && nullToAbsent
          ? const Value.absent()
          : Value(jobVersion),
      templateVersionId: templateVersionId == null && nullToAbsent
          ? const Value.absent()
          : Value(templateVersionId),
      issueId: issueId == null && nullToAbsent
          ? const Value.absent()
          : Value(issueId),
      reasonText: reasonText == null && nullToAbsent
          ? const Value.absent()
          : Value(reasonText),
      createdAt: Value(createdAt),
      updatedAt: Value(updatedAt),
    );
  }

  factory LocalAttempt.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return LocalAttempt(
      id: serializer.fromJson<String>(json['id']),
      userId: serializer.fromJson<String>(json['userId']),
      companyId: serializer.fromJson<String>(json['companyId']),
      jobId: serializer.fromJson<String>(json['jobId']),
      taskId: serializer.fromJson<String>(json['taskId']),
      state: $LocalAttemptsTable.$converterstate.fromJson(
        serializer.fromJson<String>(json['state']),
      ),
      serverAttemptId: serializer.fromJson<String?>(json['serverAttemptId']),
      attemptNo: serializer.fromJson<int?>(json['attemptNo']),
      jobVersion: serializer.fromJson<int?>(json['jobVersion']),
      templateVersionId: serializer.fromJson<String?>(
        json['templateVersionId'],
      ),
      issueId: serializer.fromJson<String?>(json['issueId']),
      reasonText: serializer.fromJson<String?>(json['reasonText']),
      createdAt: serializer.fromJson<DateTime>(json['createdAt']),
      updatedAt: serializer.fromJson<DateTime>(json['updatedAt']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'id': serializer.toJson<String>(id),
      'userId': serializer.toJson<String>(userId),
      'companyId': serializer.toJson<String>(companyId),
      'jobId': serializer.toJson<String>(jobId),
      'taskId': serializer.toJson<String>(taskId),
      'state': serializer.toJson<String>(
        $LocalAttemptsTable.$converterstate.toJson(state),
      ),
      'serverAttemptId': serializer.toJson<String?>(serverAttemptId),
      'attemptNo': serializer.toJson<int?>(attemptNo),
      'jobVersion': serializer.toJson<int?>(jobVersion),
      'templateVersionId': serializer.toJson<String?>(templateVersionId),
      'issueId': serializer.toJson<String?>(issueId),
      'reasonText': serializer.toJson<String?>(reasonText),
      'createdAt': serializer.toJson<DateTime>(createdAt),
      'updatedAt': serializer.toJson<DateTime>(updatedAt),
    };
  }

  LocalAttempt copyWith({
    String? id,
    String? userId,
    String? companyId,
    String? jobId,
    String? taskId,
    LocalAttemptState? state,
    Value<String?> serverAttemptId = const Value.absent(),
    Value<int?> attemptNo = const Value.absent(),
    Value<int?> jobVersion = const Value.absent(),
    Value<String?> templateVersionId = const Value.absent(),
    Value<String?> issueId = const Value.absent(),
    Value<String?> reasonText = const Value.absent(),
    DateTime? createdAt,
    DateTime? updatedAt,
  }) => LocalAttempt(
    id: id ?? this.id,
    userId: userId ?? this.userId,
    companyId: companyId ?? this.companyId,
    jobId: jobId ?? this.jobId,
    taskId: taskId ?? this.taskId,
    state: state ?? this.state,
    serverAttemptId: serverAttemptId.present
        ? serverAttemptId.value
        : this.serverAttemptId,
    attemptNo: attemptNo.present ? attemptNo.value : this.attemptNo,
    jobVersion: jobVersion.present ? jobVersion.value : this.jobVersion,
    templateVersionId: templateVersionId.present
        ? templateVersionId.value
        : this.templateVersionId,
    issueId: issueId.present ? issueId.value : this.issueId,
    reasonText: reasonText.present ? reasonText.value : this.reasonText,
    createdAt: createdAt ?? this.createdAt,
    updatedAt: updatedAt ?? this.updatedAt,
  );
  LocalAttempt copyWithCompanion(LocalAttemptsCompanion data) {
    return LocalAttempt(
      id: data.id.present ? data.id.value : this.id,
      userId: data.userId.present ? data.userId.value : this.userId,
      companyId: data.companyId.present ? data.companyId.value : this.companyId,
      jobId: data.jobId.present ? data.jobId.value : this.jobId,
      taskId: data.taskId.present ? data.taskId.value : this.taskId,
      state: data.state.present ? data.state.value : this.state,
      serverAttemptId: data.serverAttemptId.present
          ? data.serverAttemptId.value
          : this.serverAttemptId,
      attemptNo: data.attemptNo.present ? data.attemptNo.value : this.attemptNo,
      jobVersion: data.jobVersion.present
          ? data.jobVersion.value
          : this.jobVersion,
      templateVersionId: data.templateVersionId.present
          ? data.templateVersionId.value
          : this.templateVersionId,
      issueId: data.issueId.present ? data.issueId.value : this.issueId,
      reasonText: data.reasonText.present
          ? data.reasonText.value
          : this.reasonText,
      createdAt: data.createdAt.present ? data.createdAt.value : this.createdAt,
      updatedAt: data.updatedAt.present ? data.updatedAt.value : this.updatedAt,
    );
  }

  @override
  String toString() {
    return (StringBuffer('LocalAttempt(')
          ..write('id: $id, ')
          ..write('userId: $userId, ')
          ..write('companyId: $companyId, ')
          ..write('jobId: $jobId, ')
          ..write('taskId: $taskId, ')
          ..write('state: $state, ')
          ..write('serverAttemptId: $serverAttemptId, ')
          ..write('attemptNo: $attemptNo, ')
          ..write('jobVersion: $jobVersion, ')
          ..write('templateVersionId: $templateVersionId, ')
          ..write('issueId: $issueId, ')
          ..write('reasonText: $reasonText, ')
          ..write('createdAt: $createdAt, ')
          ..write('updatedAt: $updatedAt')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(
    id,
    userId,
    companyId,
    jobId,
    taskId,
    state,
    serverAttemptId,
    attemptNo,
    jobVersion,
    templateVersionId,
    issueId,
    reasonText,
    createdAt,
    updatedAt,
  );
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is LocalAttempt &&
          other.id == this.id &&
          other.userId == this.userId &&
          other.companyId == this.companyId &&
          other.jobId == this.jobId &&
          other.taskId == this.taskId &&
          other.state == this.state &&
          other.serverAttemptId == this.serverAttemptId &&
          other.attemptNo == this.attemptNo &&
          other.jobVersion == this.jobVersion &&
          other.templateVersionId == this.templateVersionId &&
          other.issueId == this.issueId &&
          other.reasonText == this.reasonText &&
          other.createdAt == this.createdAt &&
          other.updatedAt == this.updatedAt);
}

class LocalAttemptsCompanion extends UpdateCompanion<LocalAttempt> {
  final Value<String> id;
  final Value<String> userId;
  final Value<String> companyId;
  final Value<String> jobId;
  final Value<String> taskId;
  final Value<LocalAttemptState> state;
  final Value<String?> serverAttemptId;
  final Value<int?> attemptNo;
  final Value<int?> jobVersion;
  final Value<String?> templateVersionId;
  final Value<String?> issueId;
  final Value<String?> reasonText;
  final Value<DateTime> createdAt;
  final Value<DateTime> updatedAt;
  final Value<int> rowid;
  const LocalAttemptsCompanion({
    this.id = const Value.absent(),
    this.userId = const Value.absent(),
    this.companyId = const Value.absent(),
    this.jobId = const Value.absent(),
    this.taskId = const Value.absent(),
    this.state = const Value.absent(),
    this.serverAttemptId = const Value.absent(),
    this.attemptNo = const Value.absent(),
    this.jobVersion = const Value.absent(),
    this.templateVersionId = const Value.absent(),
    this.issueId = const Value.absent(),
    this.reasonText = const Value.absent(),
    this.createdAt = const Value.absent(),
    this.updatedAt = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  LocalAttemptsCompanion.insert({
    required String id,
    required String userId,
    required String companyId,
    required String jobId,
    required String taskId,
    required LocalAttemptState state,
    this.serverAttemptId = const Value.absent(),
    this.attemptNo = const Value.absent(),
    this.jobVersion = const Value.absent(),
    this.templateVersionId = const Value.absent(),
    this.issueId = const Value.absent(),
    this.reasonText = const Value.absent(),
    required DateTime createdAt,
    required DateTime updatedAt,
    this.rowid = const Value.absent(),
  }) : id = Value(id),
       userId = Value(userId),
       companyId = Value(companyId),
       jobId = Value(jobId),
       taskId = Value(taskId),
       state = Value(state),
       createdAt = Value(createdAt),
       updatedAt = Value(updatedAt);
  static Insertable<LocalAttempt> custom({
    Expression<String>? id,
    Expression<String>? userId,
    Expression<String>? companyId,
    Expression<String>? jobId,
    Expression<String>? taskId,
    Expression<String>? state,
    Expression<String>? serverAttemptId,
    Expression<int>? attemptNo,
    Expression<int>? jobVersion,
    Expression<String>? templateVersionId,
    Expression<String>? issueId,
    Expression<String>? reasonText,
    Expression<DateTime>? createdAt,
    Expression<DateTime>? updatedAt,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (id != null) 'id': id,
      if (userId != null) 'user_id': userId,
      if (companyId != null) 'company_id': companyId,
      if (jobId != null) 'job_id': jobId,
      if (taskId != null) 'task_id': taskId,
      if (state != null) 'state': state,
      if (serverAttemptId != null) 'server_attempt_id': serverAttemptId,
      if (attemptNo != null) 'attempt_no': attemptNo,
      if (jobVersion != null) 'job_version': jobVersion,
      if (templateVersionId != null) 'template_version_id': templateVersionId,
      if (issueId != null) 'issue_id': issueId,
      if (reasonText != null) 'reason_text': reasonText,
      if (createdAt != null) 'created_at': createdAt,
      if (updatedAt != null) 'updated_at': updatedAt,
      if (rowid != null) 'rowid': rowid,
    });
  }

  LocalAttemptsCompanion copyWith({
    Value<String>? id,
    Value<String>? userId,
    Value<String>? companyId,
    Value<String>? jobId,
    Value<String>? taskId,
    Value<LocalAttemptState>? state,
    Value<String?>? serverAttemptId,
    Value<int?>? attemptNo,
    Value<int?>? jobVersion,
    Value<String?>? templateVersionId,
    Value<String?>? issueId,
    Value<String?>? reasonText,
    Value<DateTime>? createdAt,
    Value<DateTime>? updatedAt,
    Value<int>? rowid,
  }) {
    return LocalAttemptsCompanion(
      id: id ?? this.id,
      userId: userId ?? this.userId,
      companyId: companyId ?? this.companyId,
      jobId: jobId ?? this.jobId,
      taskId: taskId ?? this.taskId,
      state: state ?? this.state,
      serverAttemptId: serverAttemptId ?? this.serverAttemptId,
      attemptNo: attemptNo ?? this.attemptNo,
      jobVersion: jobVersion ?? this.jobVersion,
      templateVersionId: templateVersionId ?? this.templateVersionId,
      issueId: issueId ?? this.issueId,
      reasonText: reasonText ?? this.reasonText,
      createdAt: createdAt ?? this.createdAt,
      updatedAt: updatedAt ?? this.updatedAt,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (id.present) {
      map['id'] = Variable<String>(id.value);
    }
    if (userId.present) {
      map['user_id'] = Variable<String>(userId.value);
    }
    if (companyId.present) {
      map['company_id'] = Variable<String>(companyId.value);
    }
    if (jobId.present) {
      map['job_id'] = Variable<String>(jobId.value);
    }
    if (taskId.present) {
      map['task_id'] = Variable<String>(taskId.value);
    }
    if (state.present) {
      map['state'] = Variable<String>(
        $LocalAttemptsTable.$converterstate.toSql(state.value),
      );
    }
    if (serverAttemptId.present) {
      map['server_attempt_id'] = Variable<String>(serverAttemptId.value);
    }
    if (attemptNo.present) {
      map['attempt_no'] = Variable<int>(attemptNo.value);
    }
    if (jobVersion.present) {
      map['job_version'] = Variable<int>(jobVersion.value);
    }
    if (templateVersionId.present) {
      map['template_version_id'] = Variable<String>(templateVersionId.value);
    }
    if (issueId.present) {
      map['issue_id'] = Variable<String>(issueId.value);
    }
    if (reasonText.present) {
      map['reason_text'] = Variable<String>(reasonText.value);
    }
    if (createdAt.present) {
      map['created_at'] = Variable<DateTime>(createdAt.value);
    }
    if (updatedAt.present) {
      map['updated_at'] = Variable<DateTime>(updatedAt.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('LocalAttemptsCompanion(')
          ..write('id: $id, ')
          ..write('userId: $userId, ')
          ..write('companyId: $companyId, ')
          ..write('jobId: $jobId, ')
          ..write('taskId: $taskId, ')
          ..write('state: $state, ')
          ..write('serverAttemptId: $serverAttemptId, ')
          ..write('attemptNo: $attemptNo, ')
          ..write('jobVersion: $jobVersion, ')
          ..write('templateVersionId: $templateVersionId, ')
          ..write('issueId: $issueId, ')
          ..write('reasonText: $reasonText, ')
          ..write('createdAt: $createdAt, ')
          ..write('updatedAt: $updatedAt, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $LocalCapturesTable extends LocalCaptures
    with TableInfo<$LocalCapturesTable, LocalCapture> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $LocalCapturesTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _idMeta = const VerificationMeta('id');
  @override
  late final GeneratedColumn<String> id = GeneratedColumn<String>(
    'id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _userIdMeta = const VerificationMeta('userId');
  @override
  late final GeneratedColumn<String> userId = GeneratedColumn<String>(
    'user_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _companyIdMeta = const VerificationMeta(
    'companyId',
  );
  @override
  late final GeneratedColumn<String> companyId = GeneratedColumn<String>(
    'company_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _jobIdMeta = const VerificationMeta('jobId');
  @override
  late final GeneratedColumn<String> jobId = GeneratedColumn<String>(
    'job_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _jobNumberMeta = const VerificationMeta(
    'jobNumber',
  );
  @override
  late final GeneratedColumn<String> jobNumber = GeneratedColumn<String>(
    'job_number',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _taskIdMeta = const VerificationMeta('taskId');
  @override
  late final GeneratedColumn<String> taskId = GeneratedColumn<String>(
    'task_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _taskCodeMeta = const VerificationMeta(
    'taskCode',
  );
  @override
  late final GeneratedColumn<String> taskCode = GeneratedColumn<String>(
    'task_code',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _slotIdMeta = const VerificationMeta('slotId');
  @override
  late final GeneratedColumn<String> slotId = GeneratedColumn<String>(
    'slot_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _labelMeta = const VerificationMeta('label');
  @override
  late final GeneratedColumn<String> label = GeneratedColumn<String>(
    'label',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _attemptIdMeta = const VerificationMeta(
    'attemptId',
  );
  @override
  late final GeneratedColumn<String> attemptId = GeneratedColumn<String>(
    'attempt_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _kindMeta = const VerificationMeta('kind');
  @override
  late final GeneratedColumn<String> kind = GeneratedColumn<String>(
    'kind',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  @override
  late final GeneratedColumnWithTypeConverter<LocalCaptureState, String> state =
      GeneratedColumn<String>(
        'state',
        aliasedName,
        false,
        type: DriftSqlType.string,
        requiredDuringInsert: true,
      ).withConverter<LocalCaptureState>($LocalCapturesTable.$converterstate);
  static const VerificationMeta _fileNameMeta = const VerificationMeta(
    'fileName',
  );
  @override
  late final GeneratedColumn<String> fileName = GeneratedColumn<String>(
    'file_name',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _metadataJsonMeta = const VerificationMeta(
    'metadataJson',
  );
  @override
  late final GeneratedColumn<String> metadataJson = GeneratedColumn<String>(
    'metadata_json',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _sha256Meta = const VerificationMeta('sha256');
  @override
  late final GeneratedColumn<String> sha256 = GeneratedColumn<String>(
    'sha256',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _sizeBytesMeta = const VerificationMeta(
    'sizeBytes',
  );
  @override
  late final GeneratedColumn<int> sizeBytes = GeneratedColumn<int>(
    'size_bytes',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _mimeTypeMeta = const VerificationMeta(
    'mimeType',
  );
  @override
  late final GeneratedColumn<String> mimeType = GeneratedColumn<String>(
    'mime_type',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _capturedAtMeta = const VerificationMeta(
    'capturedAt',
  );
  @override
  late final GeneratedColumn<DateTime> capturedAt = GeneratedColumn<DateTime>(
    'captured_at',
    aliasedName,
    false,
    type: DriftSqlType.dateTime,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _siteTimezoneMeta = const VerificationMeta(
    'siteTimezone',
  );
  @override
  late final GeneratedColumn<String> siteTimezone = GeneratedColumn<String>(
    'site_timezone',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _serverAssetIdMeta = const VerificationMeta(
    'serverAssetId',
  );
  @override
  late final GeneratedColumn<String> serverAssetId = GeneratedColumn<String>(
    'server_asset_id',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _referenceMeta = const VerificationMeta(
    'reference',
  );
  @override
  late final GeneratedColumn<String> reference = GeneratedColumn<String>(
    'reference',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _reviewStateMeta = const VerificationMeta(
    'reviewState',
  );
  @override
  late final GeneratedColumn<String> reviewState = GeneratedColumn<String>(
    'review_state',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _restrictedReasonMeta = const VerificationMeta(
    'restrictedReason',
  );
  @override
  late final GeneratedColumn<String> restrictedReason = GeneratedColumn<String>(
    'restricted_reason',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _verifiedAtMeta = const VerificationMeta(
    'verifiedAt',
  );
  @override
  late final GeneratedColumn<DateTime> verifiedAt = GeneratedColumn<DateTime>(
    'verified_at',
    aliasedName,
    true,
    type: DriftSqlType.dateTime,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _acknowledgedAtMeta = const VerificationMeta(
    'acknowledgedAt',
  );
  @override
  late final GeneratedColumn<DateTime> acknowledgedAt =
      GeneratedColumn<DateTime>(
        'acknowledged_at',
        aliasedName,
        true,
        type: DriftSqlType.dateTime,
        requiredDuringInsert: false,
      );
  static const VerificationMeta _serverReceivedAtMeta = const VerificationMeta(
    'serverReceivedAt',
  );
  @override
  late final GeneratedColumn<DateTime> serverReceivedAt =
      GeneratedColumn<DateTime>(
        'server_received_at',
        aliasedName,
        true,
        type: DriftSqlType.dateTime,
        requiredDuringInsert: false,
      );
  static const VerificationMeta _updatedAtMeta = const VerificationMeta(
    'updatedAt',
  );
  @override
  late final GeneratedColumn<DateTime> updatedAt = GeneratedColumn<DateTime>(
    'updated_at',
    aliasedName,
    false,
    type: DriftSqlType.dateTime,
    requiredDuringInsert: true,
  );
  @override
  List<GeneratedColumn> get $columns => [
    id,
    userId,
    companyId,
    jobId,
    jobNumber,
    taskId,
    taskCode,
    slotId,
    label,
    attemptId,
    kind,
    state,
    fileName,
    metadataJson,
    sha256,
    sizeBytes,
    mimeType,
    capturedAt,
    siteTimezone,
    serverAssetId,
    reference,
    reviewState,
    restrictedReason,
    verifiedAt,
    acknowledgedAt,
    serverReceivedAt,
    updatedAt,
  ];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'local_captures';
  @override
  VerificationContext validateIntegrity(
    Insertable<LocalCapture> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('id')) {
      context.handle(_idMeta, id.isAcceptableOrUnknown(data['id']!, _idMeta));
    } else if (isInserting) {
      context.missing(_idMeta);
    }
    if (data.containsKey('user_id')) {
      context.handle(
        _userIdMeta,
        userId.isAcceptableOrUnknown(data['user_id']!, _userIdMeta),
      );
    } else if (isInserting) {
      context.missing(_userIdMeta);
    }
    if (data.containsKey('company_id')) {
      context.handle(
        _companyIdMeta,
        companyId.isAcceptableOrUnknown(data['company_id']!, _companyIdMeta),
      );
    } else if (isInserting) {
      context.missing(_companyIdMeta);
    }
    if (data.containsKey('job_id')) {
      context.handle(
        _jobIdMeta,
        jobId.isAcceptableOrUnknown(data['job_id']!, _jobIdMeta),
      );
    } else if (isInserting) {
      context.missing(_jobIdMeta);
    }
    if (data.containsKey('job_number')) {
      context.handle(
        _jobNumberMeta,
        jobNumber.isAcceptableOrUnknown(data['job_number']!, _jobNumberMeta),
      );
    } else if (isInserting) {
      context.missing(_jobNumberMeta);
    }
    if (data.containsKey('task_id')) {
      context.handle(
        _taskIdMeta,
        taskId.isAcceptableOrUnknown(data['task_id']!, _taskIdMeta),
      );
    } else if (isInserting) {
      context.missing(_taskIdMeta);
    }
    if (data.containsKey('task_code')) {
      context.handle(
        _taskCodeMeta,
        taskCode.isAcceptableOrUnknown(data['task_code']!, _taskCodeMeta),
      );
    } else if (isInserting) {
      context.missing(_taskCodeMeta);
    }
    if (data.containsKey('slot_id')) {
      context.handle(
        _slotIdMeta,
        slotId.isAcceptableOrUnknown(data['slot_id']!, _slotIdMeta),
      );
    } else if (isInserting) {
      context.missing(_slotIdMeta);
    }
    if (data.containsKey('label')) {
      context.handle(
        _labelMeta,
        label.isAcceptableOrUnknown(data['label']!, _labelMeta),
      );
    } else if (isInserting) {
      context.missing(_labelMeta);
    }
    if (data.containsKey('attempt_id')) {
      context.handle(
        _attemptIdMeta,
        attemptId.isAcceptableOrUnknown(data['attempt_id']!, _attemptIdMeta),
      );
    } else if (isInserting) {
      context.missing(_attemptIdMeta);
    }
    if (data.containsKey('kind')) {
      context.handle(
        _kindMeta,
        kind.isAcceptableOrUnknown(data['kind']!, _kindMeta),
      );
    } else if (isInserting) {
      context.missing(_kindMeta);
    }
    if (data.containsKey('file_name')) {
      context.handle(
        _fileNameMeta,
        fileName.isAcceptableOrUnknown(data['file_name']!, _fileNameMeta),
      );
    }
    if (data.containsKey('metadata_json')) {
      context.handle(
        _metadataJsonMeta,
        metadataJson.isAcceptableOrUnknown(
          data['metadata_json']!,
          _metadataJsonMeta,
        ),
      );
    } else if (isInserting) {
      context.missing(_metadataJsonMeta);
    }
    if (data.containsKey('sha256')) {
      context.handle(
        _sha256Meta,
        sha256.isAcceptableOrUnknown(data['sha256']!, _sha256Meta),
      );
    } else if (isInserting) {
      context.missing(_sha256Meta);
    }
    if (data.containsKey('size_bytes')) {
      context.handle(
        _sizeBytesMeta,
        sizeBytes.isAcceptableOrUnknown(data['size_bytes']!, _sizeBytesMeta),
      );
    } else if (isInserting) {
      context.missing(_sizeBytesMeta);
    }
    if (data.containsKey('mime_type')) {
      context.handle(
        _mimeTypeMeta,
        mimeType.isAcceptableOrUnknown(data['mime_type']!, _mimeTypeMeta),
      );
    } else if (isInserting) {
      context.missing(_mimeTypeMeta);
    }
    if (data.containsKey('captured_at')) {
      context.handle(
        _capturedAtMeta,
        capturedAt.isAcceptableOrUnknown(data['captured_at']!, _capturedAtMeta),
      );
    } else if (isInserting) {
      context.missing(_capturedAtMeta);
    }
    if (data.containsKey('site_timezone')) {
      context.handle(
        _siteTimezoneMeta,
        siteTimezone.isAcceptableOrUnknown(
          data['site_timezone']!,
          _siteTimezoneMeta,
        ),
      );
    } else if (isInserting) {
      context.missing(_siteTimezoneMeta);
    }
    if (data.containsKey('server_asset_id')) {
      context.handle(
        _serverAssetIdMeta,
        serverAssetId.isAcceptableOrUnknown(
          data['server_asset_id']!,
          _serverAssetIdMeta,
        ),
      );
    }
    if (data.containsKey('reference')) {
      context.handle(
        _referenceMeta,
        reference.isAcceptableOrUnknown(data['reference']!, _referenceMeta),
      );
    }
    if (data.containsKey('review_state')) {
      context.handle(
        _reviewStateMeta,
        reviewState.isAcceptableOrUnknown(
          data['review_state']!,
          _reviewStateMeta,
        ),
      );
    }
    if (data.containsKey('restricted_reason')) {
      context.handle(
        _restrictedReasonMeta,
        restrictedReason.isAcceptableOrUnknown(
          data['restricted_reason']!,
          _restrictedReasonMeta,
        ),
      );
    }
    if (data.containsKey('verified_at')) {
      context.handle(
        _verifiedAtMeta,
        verifiedAt.isAcceptableOrUnknown(data['verified_at']!, _verifiedAtMeta),
      );
    }
    if (data.containsKey('acknowledged_at')) {
      context.handle(
        _acknowledgedAtMeta,
        acknowledgedAt.isAcceptableOrUnknown(
          data['acknowledged_at']!,
          _acknowledgedAtMeta,
        ),
      );
    }
    if (data.containsKey('server_received_at')) {
      context.handle(
        _serverReceivedAtMeta,
        serverReceivedAt.isAcceptableOrUnknown(
          data['server_received_at']!,
          _serverReceivedAtMeta,
        ),
      );
    }
    if (data.containsKey('updated_at')) {
      context.handle(
        _updatedAtMeta,
        updatedAt.isAcceptableOrUnknown(data['updated_at']!, _updatedAtMeta),
      );
    } else if (isInserting) {
      context.missing(_updatedAtMeta);
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {id};
  @override
  LocalCapture map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return LocalCapture(
      id: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}id'],
      )!,
      userId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}user_id'],
      )!,
      companyId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}company_id'],
      )!,
      jobId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}job_id'],
      )!,
      jobNumber: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}job_number'],
      )!,
      taskId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}task_id'],
      )!,
      taskCode: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}task_code'],
      )!,
      slotId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}slot_id'],
      )!,
      label: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}label'],
      )!,
      attemptId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}attempt_id'],
      )!,
      kind: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}kind'],
      )!,
      state: $LocalCapturesTable.$converterstate.fromSql(
        attachedDatabase.typeMapping.read(
          DriftSqlType.string,
          data['${effectivePrefix}state'],
        )!,
      ),
      fileName: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}file_name'],
      ),
      metadataJson: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}metadata_json'],
      )!,
      sha256: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}sha256'],
      )!,
      sizeBytes: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}size_bytes'],
      )!,
      mimeType: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}mime_type'],
      )!,
      capturedAt: attachedDatabase.typeMapping.read(
        DriftSqlType.dateTime,
        data['${effectivePrefix}captured_at'],
      )!,
      siteTimezone: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}site_timezone'],
      )!,
      serverAssetId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}server_asset_id'],
      ),
      reference: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}reference'],
      ),
      reviewState: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}review_state'],
      ),
      restrictedReason: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}restricted_reason'],
      ),
      verifiedAt: attachedDatabase.typeMapping.read(
        DriftSqlType.dateTime,
        data['${effectivePrefix}verified_at'],
      ),
      acknowledgedAt: attachedDatabase.typeMapping.read(
        DriftSqlType.dateTime,
        data['${effectivePrefix}acknowledged_at'],
      ),
      serverReceivedAt: attachedDatabase.typeMapping.read(
        DriftSqlType.dateTime,
        data['${effectivePrefix}server_received_at'],
      ),
      updatedAt: attachedDatabase.typeMapping.read(
        DriftSqlType.dateTime,
        data['${effectivePrefix}updated_at'],
      )!,
    );
  }

  @override
  $LocalCapturesTable createAlias(String alias) {
    return $LocalCapturesTable(attachedDatabase, alias);
  }

  static JsonTypeConverter2<LocalCaptureState, String, String> $converterstate =
      const EnumNameConverter<LocalCaptureState>(LocalCaptureState.values);
}

class LocalCapture extends DataClass implements Insertable<LocalCapture> {
  /// Client id (UUID v4), also the idempotency key.
  final String id;
  final String userId;
  final String companyId;
  final String jobId;
  final String jobNumber;
  final String taskId;
  final String taskCode;
  final String slotId;

  /// Slot or task label shown in lists.
  final String label;
  final String attemptId;

  /// Asset kind sent to the API: `photo`, `selfie`, `label`, `serial_frame`.
  final String kind;
  final LocalCaptureState state;

  /// File name inside the originals vault; null after a purge or discard.
  final String? fileName;
  final String metadataJson;
  final String sha256;
  final int sizeBytes;
  final String mimeType;
  final DateTime capturedAt;
  final String siteTimezone;
  final String? serverAssetId;
  final String? reference;
  final String? reviewState;
  final String? restrictedReason;

  /// The server verified the checksum of the uploaded original.
  final DateTime? verifiedAt;

  /// Device time at which the registration was acknowledged.
  final DateTime? acknowledgedAt;
  final DateTime? serverReceivedAt;
  final DateTime updatedAt;
  const LocalCapture({
    required this.id,
    required this.userId,
    required this.companyId,
    required this.jobId,
    required this.jobNumber,
    required this.taskId,
    required this.taskCode,
    required this.slotId,
    required this.label,
    required this.attemptId,
    required this.kind,
    required this.state,
    this.fileName,
    required this.metadataJson,
    required this.sha256,
    required this.sizeBytes,
    required this.mimeType,
    required this.capturedAt,
    required this.siteTimezone,
    this.serverAssetId,
    this.reference,
    this.reviewState,
    this.restrictedReason,
    this.verifiedAt,
    this.acknowledgedAt,
    this.serverReceivedAt,
    required this.updatedAt,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['id'] = Variable<String>(id);
    map['user_id'] = Variable<String>(userId);
    map['company_id'] = Variable<String>(companyId);
    map['job_id'] = Variable<String>(jobId);
    map['job_number'] = Variable<String>(jobNumber);
    map['task_id'] = Variable<String>(taskId);
    map['task_code'] = Variable<String>(taskCode);
    map['slot_id'] = Variable<String>(slotId);
    map['label'] = Variable<String>(label);
    map['attempt_id'] = Variable<String>(attemptId);
    map['kind'] = Variable<String>(kind);
    {
      map['state'] = Variable<String>(
        $LocalCapturesTable.$converterstate.toSql(state),
      );
    }
    if (!nullToAbsent || fileName != null) {
      map['file_name'] = Variable<String>(fileName);
    }
    map['metadata_json'] = Variable<String>(metadataJson);
    map['sha256'] = Variable<String>(sha256);
    map['size_bytes'] = Variable<int>(sizeBytes);
    map['mime_type'] = Variable<String>(mimeType);
    map['captured_at'] = Variable<DateTime>(capturedAt);
    map['site_timezone'] = Variable<String>(siteTimezone);
    if (!nullToAbsent || serverAssetId != null) {
      map['server_asset_id'] = Variable<String>(serverAssetId);
    }
    if (!nullToAbsent || reference != null) {
      map['reference'] = Variable<String>(reference);
    }
    if (!nullToAbsent || reviewState != null) {
      map['review_state'] = Variable<String>(reviewState);
    }
    if (!nullToAbsent || restrictedReason != null) {
      map['restricted_reason'] = Variable<String>(restrictedReason);
    }
    if (!nullToAbsent || verifiedAt != null) {
      map['verified_at'] = Variable<DateTime>(verifiedAt);
    }
    if (!nullToAbsent || acknowledgedAt != null) {
      map['acknowledged_at'] = Variable<DateTime>(acknowledgedAt);
    }
    if (!nullToAbsent || serverReceivedAt != null) {
      map['server_received_at'] = Variable<DateTime>(serverReceivedAt);
    }
    map['updated_at'] = Variable<DateTime>(updatedAt);
    return map;
  }

  LocalCapturesCompanion toCompanion(bool nullToAbsent) {
    return LocalCapturesCompanion(
      id: Value(id),
      userId: Value(userId),
      companyId: Value(companyId),
      jobId: Value(jobId),
      jobNumber: Value(jobNumber),
      taskId: Value(taskId),
      taskCode: Value(taskCode),
      slotId: Value(slotId),
      label: Value(label),
      attemptId: Value(attemptId),
      kind: Value(kind),
      state: Value(state),
      fileName: fileName == null && nullToAbsent
          ? const Value.absent()
          : Value(fileName),
      metadataJson: Value(metadataJson),
      sha256: Value(sha256),
      sizeBytes: Value(sizeBytes),
      mimeType: Value(mimeType),
      capturedAt: Value(capturedAt),
      siteTimezone: Value(siteTimezone),
      serverAssetId: serverAssetId == null && nullToAbsent
          ? const Value.absent()
          : Value(serverAssetId),
      reference: reference == null && nullToAbsent
          ? const Value.absent()
          : Value(reference),
      reviewState: reviewState == null && nullToAbsent
          ? const Value.absent()
          : Value(reviewState),
      restrictedReason: restrictedReason == null && nullToAbsent
          ? const Value.absent()
          : Value(restrictedReason),
      verifiedAt: verifiedAt == null && nullToAbsent
          ? const Value.absent()
          : Value(verifiedAt),
      acknowledgedAt: acknowledgedAt == null && nullToAbsent
          ? const Value.absent()
          : Value(acknowledgedAt),
      serverReceivedAt: serverReceivedAt == null && nullToAbsent
          ? const Value.absent()
          : Value(serverReceivedAt),
      updatedAt: Value(updatedAt),
    );
  }

  factory LocalCapture.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return LocalCapture(
      id: serializer.fromJson<String>(json['id']),
      userId: serializer.fromJson<String>(json['userId']),
      companyId: serializer.fromJson<String>(json['companyId']),
      jobId: serializer.fromJson<String>(json['jobId']),
      jobNumber: serializer.fromJson<String>(json['jobNumber']),
      taskId: serializer.fromJson<String>(json['taskId']),
      taskCode: serializer.fromJson<String>(json['taskCode']),
      slotId: serializer.fromJson<String>(json['slotId']),
      label: serializer.fromJson<String>(json['label']),
      attemptId: serializer.fromJson<String>(json['attemptId']),
      kind: serializer.fromJson<String>(json['kind']),
      state: $LocalCapturesTable.$converterstate.fromJson(
        serializer.fromJson<String>(json['state']),
      ),
      fileName: serializer.fromJson<String?>(json['fileName']),
      metadataJson: serializer.fromJson<String>(json['metadataJson']),
      sha256: serializer.fromJson<String>(json['sha256']),
      sizeBytes: serializer.fromJson<int>(json['sizeBytes']),
      mimeType: serializer.fromJson<String>(json['mimeType']),
      capturedAt: serializer.fromJson<DateTime>(json['capturedAt']),
      siteTimezone: serializer.fromJson<String>(json['siteTimezone']),
      serverAssetId: serializer.fromJson<String?>(json['serverAssetId']),
      reference: serializer.fromJson<String?>(json['reference']),
      reviewState: serializer.fromJson<String?>(json['reviewState']),
      restrictedReason: serializer.fromJson<String?>(json['restrictedReason']),
      verifiedAt: serializer.fromJson<DateTime?>(json['verifiedAt']),
      acknowledgedAt: serializer.fromJson<DateTime?>(json['acknowledgedAt']),
      serverReceivedAt: serializer.fromJson<DateTime?>(
        json['serverReceivedAt'],
      ),
      updatedAt: serializer.fromJson<DateTime>(json['updatedAt']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'id': serializer.toJson<String>(id),
      'userId': serializer.toJson<String>(userId),
      'companyId': serializer.toJson<String>(companyId),
      'jobId': serializer.toJson<String>(jobId),
      'jobNumber': serializer.toJson<String>(jobNumber),
      'taskId': serializer.toJson<String>(taskId),
      'taskCode': serializer.toJson<String>(taskCode),
      'slotId': serializer.toJson<String>(slotId),
      'label': serializer.toJson<String>(label),
      'attemptId': serializer.toJson<String>(attemptId),
      'kind': serializer.toJson<String>(kind),
      'state': serializer.toJson<String>(
        $LocalCapturesTable.$converterstate.toJson(state),
      ),
      'fileName': serializer.toJson<String?>(fileName),
      'metadataJson': serializer.toJson<String>(metadataJson),
      'sha256': serializer.toJson<String>(sha256),
      'sizeBytes': serializer.toJson<int>(sizeBytes),
      'mimeType': serializer.toJson<String>(mimeType),
      'capturedAt': serializer.toJson<DateTime>(capturedAt),
      'siteTimezone': serializer.toJson<String>(siteTimezone),
      'serverAssetId': serializer.toJson<String?>(serverAssetId),
      'reference': serializer.toJson<String?>(reference),
      'reviewState': serializer.toJson<String?>(reviewState),
      'restrictedReason': serializer.toJson<String?>(restrictedReason),
      'verifiedAt': serializer.toJson<DateTime?>(verifiedAt),
      'acknowledgedAt': serializer.toJson<DateTime?>(acknowledgedAt),
      'serverReceivedAt': serializer.toJson<DateTime?>(serverReceivedAt),
      'updatedAt': serializer.toJson<DateTime>(updatedAt),
    };
  }

  LocalCapture copyWith({
    String? id,
    String? userId,
    String? companyId,
    String? jobId,
    String? jobNumber,
    String? taskId,
    String? taskCode,
    String? slotId,
    String? label,
    String? attemptId,
    String? kind,
    LocalCaptureState? state,
    Value<String?> fileName = const Value.absent(),
    String? metadataJson,
    String? sha256,
    int? sizeBytes,
    String? mimeType,
    DateTime? capturedAt,
    String? siteTimezone,
    Value<String?> serverAssetId = const Value.absent(),
    Value<String?> reference = const Value.absent(),
    Value<String?> reviewState = const Value.absent(),
    Value<String?> restrictedReason = const Value.absent(),
    Value<DateTime?> verifiedAt = const Value.absent(),
    Value<DateTime?> acknowledgedAt = const Value.absent(),
    Value<DateTime?> serverReceivedAt = const Value.absent(),
    DateTime? updatedAt,
  }) => LocalCapture(
    id: id ?? this.id,
    userId: userId ?? this.userId,
    companyId: companyId ?? this.companyId,
    jobId: jobId ?? this.jobId,
    jobNumber: jobNumber ?? this.jobNumber,
    taskId: taskId ?? this.taskId,
    taskCode: taskCode ?? this.taskCode,
    slotId: slotId ?? this.slotId,
    label: label ?? this.label,
    attemptId: attemptId ?? this.attemptId,
    kind: kind ?? this.kind,
    state: state ?? this.state,
    fileName: fileName.present ? fileName.value : this.fileName,
    metadataJson: metadataJson ?? this.metadataJson,
    sha256: sha256 ?? this.sha256,
    sizeBytes: sizeBytes ?? this.sizeBytes,
    mimeType: mimeType ?? this.mimeType,
    capturedAt: capturedAt ?? this.capturedAt,
    siteTimezone: siteTimezone ?? this.siteTimezone,
    serverAssetId: serverAssetId.present
        ? serverAssetId.value
        : this.serverAssetId,
    reference: reference.present ? reference.value : this.reference,
    reviewState: reviewState.present ? reviewState.value : this.reviewState,
    restrictedReason: restrictedReason.present
        ? restrictedReason.value
        : this.restrictedReason,
    verifiedAt: verifiedAt.present ? verifiedAt.value : this.verifiedAt,
    acknowledgedAt: acknowledgedAt.present
        ? acknowledgedAt.value
        : this.acknowledgedAt,
    serverReceivedAt: serverReceivedAt.present
        ? serverReceivedAt.value
        : this.serverReceivedAt,
    updatedAt: updatedAt ?? this.updatedAt,
  );
  LocalCapture copyWithCompanion(LocalCapturesCompanion data) {
    return LocalCapture(
      id: data.id.present ? data.id.value : this.id,
      userId: data.userId.present ? data.userId.value : this.userId,
      companyId: data.companyId.present ? data.companyId.value : this.companyId,
      jobId: data.jobId.present ? data.jobId.value : this.jobId,
      jobNumber: data.jobNumber.present ? data.jobNumber.value : this.jobNumber,
      taskId: data.taskId.present ? data.taskId.value : this.taskId,
      taskCode: data.taskCode.present ? data.taskCode.value : this.taskCode,
      slotId: data.slotId.present ? data.slotId.value : this.slotId,
      label: data.label.present ? data.label.value : this.label,
      attemptId: data.attemptId.present ? data.attemptId.value : this.attemptId,
      kind: data.kind.present ? data.kind.value : this.kind,
      state: data.state.present ? data.state.value : this.state,
      fileName: data.fileName.present ? data.fileName.value : this.fileName,
      metadataJson: data.metadataJson.present
          ? data.metadataJson.value
          : this.metadataJson,
      sha256: data.sha256.present ? data.sha256.value : this.sha256,
      sizeBytes: data.sizeBytes.present ? data.sizeBytes.value : this.sizeBytes,
      mimeType: data.mimeType.present ? data.mimeType.value : this.mimeType,
      capturedAt: data.capturedAt.present
          ? data.capturedAt.value
          : this.capturedAt,
      siteTimezone: data.siteTimezone.present
          ? data.siteTimezone.value
          : this.siteTimezone,
      serverAssetId: data.serverAssetId.present
          ? data.serverAssetId.value
          : this.serverAssetId,
      reference: data.reference.present ? data.reference.value : this.reference,
      reviewState: data.reviewState.present
          ? data.reviewState.value
          : this.reviewState,
      restrictedReason: data.restrictedReason.present
          ? data.restrictedReason.value
          : this.restrictedReason,
      verifiedAt: data.verifiedAt.present
          ? data.verifiedAt.value
          : this.verifiedAt,
      acknowledgedAt: data.acknowledgedAt.present
          ? data.acknowledgedAt.value
          : this.acknowledgedAt,
      serverReceivedAt: data.serverReceivedAt.present
          ? data.serverReceivedAt.value
          : this.serverReceivedAt,
      updatedAt: data.updatedAt.present ? data.updatedAt.value : this.updatedAt,
    );
  }

  @override
  String toString() {
    return (StringBuffer('LocalCapture(')
          ..write('id: $id, ')
          ..write('userId: $userId, ')
          ..write('companyId: $companyId, ')
          ..write('jobId: $jobId, ')
          ..write('jobNumber: $jobNumber, ')
          ..write('taskId: $taskId, ')
          ..write('taskCode: $taskCode, ')
          ..write('slotId: $slotId, ')
          ..write('label: $label, ')
          ..write('attemptId: $attemptId, ')
          ..write('kind: $kind, ')
          ..write('state: $state, ')
          ..write('fileName: $fileName, ')
          ..write('metadataJson: $metadataJson, ')
          ..write('sha256: $sha256, ')
          ..write('sizeBytes: $sizeBytes, ')
          ..write('mimeType: $mimeType, ')
          ..write('capturedAt: $capturedAt, ')
          ..write('siteTimezone: $siteTimezone, ')
          ..write('serverAssetId: $serverAssetId, ')
          ..write('reference: $reference, ')
          ..write('reviewState: $reviewState, ')
          ..write('restrictedReason: $restrictedReason, ')
          ..write('verifiedAt: $verifiedAt, ')
          ..write('acknowledgedAt: $acknowledgedAt, ')
          ..write('serverReceivedAt: $serverReceivedAt, ')
          ..write('updatedAt: $updatedAt')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hashAll([
    id,
    userId,
    companyId,
    jobId,
    jobNumber,
    taskId,
    taskCode,
    slotId,
    label,
    attemptId,
    kind,
    state,
    fileName,
    metadataJson,
    sha256,
    sizeBytes,
    mimeType,
    capturedAt,
    siteTimezone,
    serverAssetId,
    reference,
    reviewState,
    restrictedReason,
    verifiedAt,
    acknowledgedAt,
    serverReceivedAt,
    updatedAt,
  ]);
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is LocalCapture &&
          other.id == this.id &&
          other.userId == this.userId &&
          other.companyId == this.companyId &&
          other.jobId == this.jobId &&
          other.jobNumber == this.jobNumber &&
          other.taskId == this.taskId &&
          other.taskCode == this.taskCode &&
          other.slotId == this.slotId &&
          other.label == this.label &&
          other.attemptId == this.attemptId &&
          other.kind == this.kind &&
          other.state == this.state &&
          other.fileName == this.fileName &&
          other.metadataJson == this.metadataJson &&
          other.sha256 == this.sha256 &&
          other.sizeBytes == this.sizeBytes &&
          other.mimeType == this.mimeType &&
          other.capturedAt == this.capturedAt &&
          other.siteTimezone == this.siteTimezone &&
          other.serverAssetId == this.serverAssetId &&
          other.reference == this.reference &&
          other.reviewState == this.reviewState &&
          other.restrictedReason == this.restrictedReason &&
          other.verifiedAt == this.verifiedAt &&
          other.acknowledgedAt == this.acknowledgedAt &&
          other.serverReceivedAt == this.serverReceivedAt &&
          other.updatedAt == this.updatedAt);
}

class LocalCapturesCompanion extends UpdateCompanion<LocalCapture> {
  final Value<String> id;
  final Value<String> userId;
  final Value<String> companyId;
  final Value<String> jobId;
  final Value<String> jobNumber;
  final Value<String> taskId;
  final Value<String> taskCode;
  final Value<String> slotId;
  final Value<String> label;
  final Value<String> attemptId;
  final Value<String> kind;
  final Value<LocalCaptureState> state;
  final Value<String?> fileName;
  final Value<String> metadataJson;
  final Value<String> sha256;
  final Value<int> sizeBytes;
  final Value<String> mimeType;
  final Value<DateTime> capturedAt;
  final Value<String> siteTimezone;
  final Value<String?> serverAssetId;
  final Value<String?> reference;
  final Value<String?> reviewState;
  final Value<String?> restrictedReason;
  final Value<DateTime?> verifiedAt;
  final Value<DateTime?> acknowledgedAt;
  final Value<DateTime?> serverReceivedAt;
  final Value<DateTime> updatedAt;
  final Value<int> rowid;
  const LocalCapturesCompanion({
    this.id = const Value.absent(),
    this.userId = const Value.absent(),
    this.companyId = const Value.absent(),
    this.jobId = const Value.absent(),
    this.jobNumber = const Value.absent(),
    this.taskId = const Value.absent(),
    this.taskCode = const Value.absent(),
    this.slotId = const Value.absent(),
    this.label = const Value.absent(),
    this.attemptId = const Value.absent(),
    this.kind = const Value.absent(),
    this.state = const Value.absent(),
    this.fileName = const Value.absent(),
    this.metadataJson = const Value.absent(),
    this.sha256 = const Value.absent(),
    this.sizeBytes = const Value.absent(),
    this.mimeType = const Value.absent(),
    this.capturedAt = const Value.absent(),
    this.siteTimezone = const Value.absent(),
    this.serverAssetId = const Value.absent(),
    this.reference = const Value.absent(),
    this.reviewState = const Value.absent(),
    this.restrictedReason = const Value.absent(),
    this.verifiedAt = const Value.absent(),
    this.acknowledgedAt = const Value.absent(),
    this.serverReceivedAt = const Value.absent(),
    this.updatedAt = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  LocalCapturesCompanion.insert({
    required String id,
    required String userId,
    required String companyId,
    required String jobId,
    required String jobNumber,
    required String taskId,
    required String taskCode,
    required String slotId,
    required String label,
    required String attemptId,
    required String kind,
    required LocalCaptureState state,
    this.fileName = const Value.absent(),
    required String metadataJson,
    required String sha256,
    required int sizeBytes,
    required String mimeType,
    required DateTime capturedAt,
    required String siteTimezone,
    this.serverAssetId = const Value.absent(),
    this.reference = const Value.absent(),
    this.reviewState = const Value.absent(),
    this.restrictedReason = const Value.absent(),
    this.verifiedAt = const Value.absent(),
    this.acknowledgedAt = const Value.absent(),
    this.serverReceivedAt = const Value.absent(),
    required DateTime updatedAt,
    this.rowid = const Value.absent(),
  }) : id = Value(id),
       userId = Value(userId),
       companyId = Value(companyId),
       jobId = Value(jobId),
       jobNumber = Value(jobNumber),
       taskId = Value(taskId),
       taskCode = Value(taskCode),
       slotId = Value(slotId),
       label = Value(label),
       attemptId = Value(attemptId),
       kind = Value(kind),
       state = Value(state),
       metadataJson = Value(metadataJson),
       sha256 = Value(sha256),
       sizeBytes = Value(sizeBytes),
       mimeType = Value(mimeType),
       capturedAt = Value(capturedAt),
       siteTimezone = Value(siteTimezone),
       updatedAt = Value(updatedAt);
  static Insertable<LocalCapture> custom({
    Expression<String>? id,
    Expression<String>? userId,
    Expression<String>? companyId,
    Expression<String>? jobId,
    Expression<String>? jobNumber,
    Expression<String>? taskId,
    Expression<String>? taskCode,
    Expression<String>? slotId,
    Expression<String>? label,
    Expression<String>? attemptId,
    Expression<String>? kind,
    Expression<String>? state,
    Expression<String>? fileName,
    Expression<String>? metadataJson,
    Expression<String>? sha256,
    Expression<int>? sizeBytes,
    Expression<String>? mimeType,
    Expression<DateTime>? capturedAt,
    Expression<String>? siteTimezone,
    Expression<String>? serverAssetId,
    Expression<String>? reference,
    Expression<String>? reviewState,
    Expression<String>? restrictedReason,
    Expression<DateTime>? verifiedAt,
    Expression<DateTime>? acknowledgedAt,
    Expression<DateTime>? serverReceivedAt,
    Expression<DateTime>? updatedAt,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (id != null) 'id': id,
      if (userId != null) 'user_id': userId,
      if (companyId != null) 'company_id': companyId,
      if (jobId != null) 'job_id': jobId,
      if (jobNumber != null) 'job_number': jobNumber,
      if (taskId != null) 'task_id': taskId,
      if (taskCode != null) 'task_code': taskCode,
      if (slotId != null) 'slot_id': slotId,
      if (label != null) 'label': label,
      if (attemptId != null) 'attempt_id': attemptId,
      if (kind != null) 'kind': kind,
      if (state != null) 'state': state,
      if (fileName != null) 'file_name': fileName,
      if (metadataJson != null) 'metadata_json': metadataJson,
      if (sha256 != null) 'sha256': sha256,
      if (sizeBytes != null) 'size_bytes': sizeBytes,
      if (mimeType != null) 'mime_type': mimeType,
      if (capturedAt != null) 'captured_at': capturedAt,
      if (siteTimezone != null) 'site_timezone': siteTimezone,
      if (serverAssetId != null) 'server_asset_id': serverAssetId,
      if (reference != null) 'reference': reference,
      if (reviewState != null) 'review_state': reviewState,
      if (restrictedReason != null) 'restricted_reason': restrictedReason,
      if (verifiedAt != null) 'verified_at': verifiedAt,
      if (acknowledgedAt != null) 'acknowledged_at': acknowledgedAt,
      if (serverReceivedAt != null) 'server_received_at': serverReceivedAt,
      if (updatedAt != null) 'updated_at': updatedAt,
      if (rowid != null) 'rowid': rowid,
    });
  }

  LocalCapturesCompanion copyWith({
    Value<String>? id,
    Value<String>? userId,
    Value<String>? companyId,
    Value<String>? jobId,
    Value<String>? jobNumber,
    Value<String>? taskId,
    Value<String>? taskCode,
    Value<String>? slotId,
    Value<String>? label,
    Value<String>? attemptId,
    Value<String>? kind,
    Value<LocalCaptureState>? state,
    Value<String?>? fileName,
    Value<String>? metadataJson,
    Value<String>? sha256,
    Value<int>? sizeBytes,
    Value<String>? mimeType,
    Value<DateTime>? capturedAt,
    Value<String>? siteTimezone,
    Value<String?>? serverAssetId,
    Value<String?>? reference,
    Value<String?>? reviewState,
    Value<String?>? restrictedReason,
    Value<DateTime?>? verifiedAt,
    Value<DateTime?>? acknowledgedAt,
    Value<DateTime?>? serverReceivedAt,
    Value<DateTime>? updatedAt,
    Value<int>? rowid,
  }) {
    return LocalCapturesCompanion(
      id: id ?? this.id,
      userId: userId ?? this.userId,
      companyId: companyId ?? this.companyId,
      jobId: jobId ?? this.jobId,
      jobNumber: jobNumber ?? this.jobNumber,
      taskId: taskId ?? this.taskId,
      taskCode: taskCode ?? this.taskCode,
      slotId: slotId ?? this.slotId,
      label: label ?? this.label,
      attemptId: attemptId ?? this.attemptId,
      kind: kind ?? this.kind,
      state: state ?? this.state,
      fileName: fileName ?? this.fileName,
      metadataJson: metadataJson ?? this.metadataJson,
      sha256: sha256 ?? this.sha256,
      sizeBytes: sizeBytes ?? this.sizeBytes,
      mimeType: mimeType ?? this.mimeType,
      capturedAt: capturedAt ?? this.capturedAt,
      siteTimezone: siteTimezone ?? this.siteTimezone,
      serverAssetId: serverAssetId ?? this.serverAssetId,
      reference: reference ?? this.reference,
      reviewState: reviewState ?? this.reviewState,
      restrictedReason: restrictedReason ?? this.restrictedReason,
      verifiedAt: verifiedAt ?? this.verifiedAt,
      acknowledgedAt: acknowledgedAt ?? this.acknowledgedAt,
      serverReceivedAt: serverReceivedAt ?? this.serverReceivedAt,
      updatedAt: updatedAt ?? this.updatedAt,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (id.present) {
      map['id'] = Variable<String>(id.value);
    }
    if (userId.present) {
      map['user_id'] = Variable<String>(userId.value);
    }
    if (companyId.present) {
      map['company_id'] = Variable<String>(companyId.value);
    }
    if (jobId.present) {
      map['job_id'] = Variable<String>(jobId.value);
    }
    if (jobNumber.present) {
      map['job_number'] = Variable<String>(jobNumber.value);
    }
    if (taskId.present) {
      map['task_id'] = Variable<String>(taskId.value);
    }
    if (taskCode.present) {
      map['task_code'] = Variable<String>(taskCode.value);
    }
    if (slotId.present) {
      map['slot_id'] = Variable<String>(slotId.value);
    }
    if (label.present) {
      map['label'] = Variable<String>(label.value);
    }
    if (attemptId.present) {
      map['attempt_id'] = Variable<String>(attemptId.value);
    }
    if (kind.present) {
      map['kind'] = Variable<String>(kind.value);
    }
    if (state.present) {
      map['state'] = Variable<String>(
        $LocalCapturesTable.$converterstate.toSql(state.value),
      );
    }
    if (fileName.present) {
      map['file_name'] = Variable<String>(fileName.value);
    }
    if (metadataJson.present) {
      map['metadata_json'] = Variable<String>(metadataJson.value);
    }
    if (sha256.present) {
      map['sha256'] = Variable<String>(sha256.value);
    }
    if (sizeBytes.present) {
      map['size_bytes'] = Variable<int>(sizeBytes.value);
    }
    if (mimeType.present) {
      map['mime_type'] = Variable<String>(mimeType.value);
    }
    if (capturedAt.present) {
      map['captured_at'] = Variable<DateTime>(capturedAt.value);
    }
    if (siteTimezone.present) {
      map['site_timezone'] = Variable<String>(siteTimezone.value);
    }
    if (serverAssetId.present) {
      map['server_asset_id'] = Variable<String>(serverAssetId.value);
    }
    if (reference.present) {
      map['reference'] = Variable<String>(reference.value);
    }
    if (reviewState.present) {
      map['review_state'] = Variable<String>(reviewState.value);
    }
    if (restrictedReason.present) {
      map['restricted_reason'] = Variable<String>(restrictedReason.value);
    }
    if (verifiedAt.present) {
      map['verified_at'] = Variable<DateTime>(verifiedAt.value);
    }
    if (acknowledgedAt.present) {
      map['acknowledged_at'] = Variable<DateTime>(acknowledgedAt.value);
    }
    if (serverReceivedAt.present) {
      map['server_received_at'] = Variable<DateTime>(serverReceivedAt.value);
    }
    if (updatedAt.present) {
      map['updated_at'] = Variable<DateTime>(updatedAt.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('LocalCapturesCompanion(')
          ..write('id: $id, ')
          ..write('userId: $userId, ')
          ..write('companyId: $companyId, ')
          ..write('jobId: $jobId, ')
          ..write('jobNumber: $jobNumber, ')
          ..write('taskId: $taskId, ')
          ..write('taskCode: $taskCode, ')
          ..write('slotId: $slotId, ')
          ..write('label: $label, ')
          ..write('attemptId: $attemptId, ')
          ..write('kind: $kind, ')
          ..write('state: $state, ')
          ..write('fileName: $fileName, ')
          ..write('metadataJson: $metadataJson, ')
          ..write('sha256: $sha256, ')
          ..write('sizeBytes: $sizeBytes, ')
          ..write('mimeType: $mimeType, ')
          ..write('capturedAt: $capturedAt, ')
          ..write('siteTimezone: $siteTimezone, ')
          ..write('serverAssetId: $serverAssetId, ')
          ..write('reference: $reference, ')
          ..write('reviewState: $reviewState, ')
          ..write('restrictedReason: $restrictedReason, ')
          ..write('verifiedAt: $verifiedAt, ')
          ..write('acknowledgedAt: $acknowledgedAt, ')
          ..write('serverReceivedAt: $serverReceivedAt, ')
          ..write('updatedAt: $updatedAt, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $LocalSerialsTable extends LocalSerials
    with TableInfo<$LocalSerialsTable, LocalSerial> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $LocalSerialsTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _idMeta = const VerificationMeta('id');
  @override
  late final GeneratedColumn<String> id = GeneratedColumn<String>(
    'id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _userIdMeta = const VerificationMeta('userId');
  @override
  late final GeneratedColumn<String> userId = GeneratedColumn<String>(
    'user_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _companyIdMeta = const VerificationMeta(
    'companyId',
  );
  @override
  late final GeneratedColumn<String> companyId = GeneratedColumn<String>(
    'company_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _jobIdMeta = const VerificationMeta('jobId');
  @override
  late final GeneratedColumn<String> jobId = GeneratedColumn<String>(
    'job_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _taskIdMeta = const VerificationMeta('taskId');
  @override
  late final GeneratedColumn<String> taskId = GeneratedColumn<String>(
    'task_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _slotIdMeta = const VerificationMeta('slotId');
  @override
  late final GeneratedColumn<String> slotId = GeneratedColumn<String>(
    'slot_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _equipmentLineIdMeta = const VerificationMeta(
    'equipmentLineId',
  );
  @override
  late final GeneratedColumn<String> equipmentLineId = GeneratedColumn<String>(
    'equipment_line_id',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _valueMeta = const VerificationMeta('value');
  @override
  late final GeneratedColumn<String> value = GeneratedColumn<String>(
    'value',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _decodedValueMeta = const VerificationMeta(
    'decodedValue',
  );
  @override
  late final GeneratedColumn<String> decodedValue = GeneratedColumn<String>(
    'decoded_value',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _symbologyMeta = const VerificationMeta(
    'symbology',
  );
  @override
  late final GeneratedColumn<String> symbology = GeneratedColumn<String>(
    'symbology',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _decodeMethodMeta = const VerificationMeta(
    'decodeMethod',
  );
  @override
  late final GeneratedColumn<String> decodeMethod = GeneratedColumn<String>(
    'decode_method',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _sourceCaptureIdMeta = const VerificationMeta(
    'sourceCaptureId',
  );
  @override
  late final GeneratedColumn<String> sourceCaptureId = GeneratedColumn<String>(
    'source_capture_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _correctionReasonMeta = const VerificationMeta(
    'correctionReason',
  );
  @override
  late final GeneratedColumn<String> correctionReason = GeneratedColumn<String>(
    'correction_reason',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _noteMeta = const VerificationMeta('note');
  @override
  late final GeneratedColumn<String> note = GeneratedColumn<String>(
    'note',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  @override
  late final GeneratedColumnWithTypeConverter<LocalSerialState, String> state =
      GeneratedColumn<String>(
        'state',
        aliasedName,
        false,
        type: DriftSqlType.string,
        requiredDuringInsert: true,
      ).withConverter<LocalSerialState>($LocalSerialsTable.$converterstate);
  static const VerificationMeta _capturedAtMeta = const VerificationMeta(
    'capturedAt',
  );
  @override
  late final GeneratedColumn<DateTime> capturedAt = GeneratedColumn<DateTime>(
    'captured_at',
    aliasedName,
    false,
    type: DriftSqlType.dateTime,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _serverSerialIdMeta = const VerificationMeta(
    'serverSerialId',
  );
  @override
  late final GeneratedColumn<String> serverSerialId = GeneratedColumn<String>(
    'server_serial_id',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _serverStatusMeta = const VerificationMeta(
    'serverStatus',
  );
  @override
  late final GeneratedColumn<String> serverStatus = GeneratedColumn<String>(
    'server_status',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _duplicateScopeMeta = const VerificationMeta(
    'duplicateScope',
  );
  @override
  late final GeneratedColumn<String> duplicateScope = GeneratedColumn<String>(
    'duplicate_scope',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _duplicateJsonMeta = const VerificationMeta(
    'duplicateJson',
  );
  @override
  late final GeneratedColumn<String> duplicateJson = GeneratedColumn<String>(
    'duplicate_json',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _acknowledgedAtMeta = const VerificationMeta(
    'acknowledgedAt',
  );
  @override
  late final GeneratedColumn<DateTime> acknowledgedAt =
      GeneratedColumn<DateTime>(
        'acknowledged_at',
        aliasedName,
        true,
        type: DriftSqlType.dateTime,
        requiredDuringInsert: false,
      );
  static const VerificationMeta _updatedAtMeta = const VerificationMeta(
    'updatedAt',
  );
  @override
  late final GeneratedColumn<DateTime> updatedAt = GeneratedColumn<DateTime>(
    'updated_at',
    aliasedName,
    false,
    type: DriftSqlType.dateTime,
    requiredDuringInsert: true,
  );
  @override
  List<GeneratedColumn> get $columns => [
    id,
    userId,
    companyId,
    jobId,
    taskId,
    slotId,
    equipmentLineId,
    value,
    decodedValue,
    symbology,
    decodeMethod,
    sourceCaptureId,
    correctionReason,
    note,
    state,
    capturedAt,
    serverSerialId,
    serverStatus,
    duplicateScope,
    duplicateJson,
    acknowledgedAt,
    updatedAt,
  ];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'local_serials';
  @override
  VerificationContext validateIntegrity(
    Insertable<LocalSerial> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('id')) {
      context.handle(_idMeta, id.isAcceptableOrUnknown(data['id']!, _idMeta));
    } else if (isInserting) {
      context.missing(_idMeta);
    }
    if (data.containsKey('user_id')) {
      context.handle(
        _userIdMeta,
        userId.isAcceptableOrUnknown(data['user_id']!, _userIdMeta),
      );
    } else if (isInserting) {
      context.missing(_userIdMeta);
    }
    if (data.containsKey('company_id')) {
      context.handle(
        _companyIdMeta,
        companyId.isAcceptableOrUnknown(data['company_id']!, _companyIdMeta),
      );
    } else if (isInserting) {
      context.missing(_companyIdMeta);
    }
    if (data.containsKey('job_id')) {
      context.handle(
        _jobIdMeta,
        jobId.isAcceptableOrUnknown(data['job_id']!, _jobIdMeta),
      );
    } else if (isInserting) {
      context.missing(_jobIdMeta);
    }
    if (data.containsKey('task_id')) {
      context.handle(
        _taskIdMeta,
        taskId.isAcceptableOrUnknown(data['task_id']!, _taskIdMeta),
      );
    } else if (isInserting) {
      context.missing(_taskIdMeta);
    }
    if (data.containsKey('slot_id')) {
      context.handle(
        _slotIdMeta,
        slotId.isAcceptableOrUnknown(data['slot_id']!, _slotIdMeta),
      );
    } else if (isInserting) {
      context.missing(_slotIdMeta);
    }
    if (data.containsKey('equipment_line_id')) {
      context.handle(
        _equipmentLineIdMeta,
        equipmentLineId.isAcceptableOrUnknown(
          data['equipment_line_id']!,
          _equipmentLineIdMeta,
        ),
      );
    }
    if (data.containsKey('value')) {
      context.handle(
        _valueMeta,
        value.isAcceptableOrUnknown(data['value']!, _valueMeta),
      );
    } else if (isInserting) {
      context.missing(_valueMeta);
    }
    if (data.containsKey('decoded_value')) {
      context.handle(
        _decodedValueMeta,
        decodedValue.isAcceptableOrUnknown(
          data['decoded_value']!,
          _decodedValueMeta,
        ),
      );
    }
    if (data.containsKey('symbology')) {
      context.handle(
        _symbologyMeta,
        symbology.isAcceptableOrUnknown(data['symbology']!, _symbologyMeta),
      );
    }
    if (data.containsKey('decode_method')) {
      context.handle(
        _decodeMethodMeta,
        decodeMethod.isAcceptableOrUnknown(
          data['decode_method']!,
          _decodeMethodMeta,
        ),
      );
    } else if (isInserting) {
      context.missing(_decodeMethodMeta);
    }
    if (data.containsKey('source_capture_id')) {
      context.handle(
        _sourceCaptureIdMeta,
        sourceCaptureId.isAcceptableOrUnknown(
          data['source_capture_id']!,
          _sourceCaptureIdMeta,
        ),
      );
    } else if (isInserting) {
      context.missing(_sourceCaptureIdMeta);
    }
    if (data.containsKey('correction_reason')) {
      context.handle(
        _correctionReasonMeta,
        correctionReason.isAcceptableOrUnknown(
          data['correction_reason']!,
          _correctionReasonMeta,
        ),
      );
    }
    if (data.containsKey('note')) {
      context.handle(
        _noteMeta,
        note.isAcceptableOrUnknown(data['note']!, _noteMeta),
      );
    }
    if (data.containsKey('captured_at')) {
      context.handle(
        _capturedAtMeta,
        capturedAt.isAcceptableOrUnknown(data['captured_at']!, _capturedAtMeta),
      );
    } else if (isInserting) {
      context.missing(_capturedAtMeta);
    }
    if (data.containsKey('server_serial_id')) {
      context.handle(
        _serverSerialIdMeta,
        serverSerialId.isAcceptableOrUnknown(
          data['server_serial_id']!,
          _serverSerialIdMeta,
        ),
      );
    }
    if (data.containsKey('server_status')) {
      context.handle(
        _serverStatusMeta,
        serverStatus.isAcceptableOrUnknown(
          data['server_status']!,
          _serverStatusMeta,
        ),
      );
    }
    if (data.containsKey('duplicate_scope')) {
      context.handle(
        _duplicateScopeMeta,
        duplicateScope.isAcceptableOrUnknown(
          data['duplicate_scope']!,
          _duplicateScopeMeta,
        ),
      );
    }
    if (data.containsKey('duplicate_json')) {
      context.handle(
        _duplicateJsonMeta,
        duplicateJson.isAcceptableOrUnknown(
          data['duplicate_json']!,
          _duplicateJsonMeta,
        ),
      );
    }
    if (data.containsKey('acknowledged_at')) {
      context.handle(
        _acknowledgedAtMeta,
        acknowledgedAt.isAcceptableOrUnknown(
          data['acknowledged_at']!,
          _acknowledgedAtMeta,
        ),
      );
    }
    if (data.containsKey('updated_at')) {
      context.handle(
        _updatedAtMeta,
        updatedAt.isAcceptableOrUnknown(data['updated_at']!, _updatedAtMeta),
      );
    } else if (isInserting) {
      context.missing(_updatedAtMeta);
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {id};
  @override
  LocalSerial map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return LocalSerial(
      id: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}id'],
      )!,
      userId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}user_id'],
      )!,
      companyId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}company_id'],
      )!,
      jobId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}job_id'],
      )!,
      taskId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}task_id'],
      )!,
      slotId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}slot_id'],
      )!,
      equipmentLineId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}equipment_line_id'],
      ),
      value: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}value'],
      )!,
      decodedValue: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}decoded_value'],
      ),
      symbology: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}symbology'],
      ),
      decodeMethod: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}decode_method'],
      )!,
      sourceCaptureId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}source_capture_id'],
      )!,
      correctionReason: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}correction_reason'],
      ),
      note: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}note'],
      ),
      state: $LocalSerialsTable.$converterstate.fromSql(
        attachedDatabase.typeMapping.read(
          DriftSqlType.string,
          data['${effectivePrefix}state'],
        )!,
      ),
      capturedAt: attachedDatabase.typeMapping.read(
        DriftSqlType.dateTime,
        data['${effectivePrefix}captured_at'],
      )!,
      serverSerialId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}server_serial_id'],
      ),
      serverStatus: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}server_status'],
      ),
      duplicateScope: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}duplicate_scope'],
      ),
      duplicateJson: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}duplicate_json'],
      ),
      acknowledgedAt: attachedDatabase.typeMapping.read(
        DriftSqlType.dateTime,
        data['${effectivePrefix}acknowledged_at'],
      ),
      updatedAt: attachedDatabase.typeMapping.read(
        DriftSqlType.dateTime,
        data['${effectivePrefix}updated_at'],
      )!,
    );
  }

  @override
  $LocalSerialsTable createAlias(String alias) {
    return $LocalSerialsTable(attachedDatabase, alias);
  }

  static JsonTypeConverter2<LocalSerialState, String, String> $converterstate =
      const EnumNameConverter<LocalSerialState>(LocalSerialState.values);
}

class LocalSerial extends DataClass implements Insertable<LocalSerial> {
  /// Client id (UUID v4), also the idempotency key.
  final String id;
  final String userId;
  final String companyId;
  final String jobId;
  final String taskId;
  final String slotId;
  final String? equipmentLineId;

  /// Normalised value: no spaces, upper case, leading zeros kept.
  final String value;
  final String? decodedValue;
  final String? symbology;
  final String decodeMethod;

  /// Capture the value was read from.
  final String sourceCaptureId;
  final String? correctionReason;
  final String? note;
  final LocalSerialState state;
  final DateTime capturedAt;
  final String? serverSerialId;
  final String? serverStatus;
  final String? duplicateScope;

  /// Existing record the server disclosed for a duplicate, as JSON.
  final String? duplicateJson;
  final DateTime? acknowledgedAt;
  final DateTime updatedAt;
  const LocalSerial({
    required this.id,
    required this.userId,
    required this.companyId,
    required this.jobId,
    required this.taskId,
    required this.slotId,
    this.equipmentLineId,
    required this.value,
    this.decodedValue,
    this.symbology,
    required this.decodeMethod,
    required this.sourceCaptureId,
    this.correctionReason,
    this.note,
    required this.state,
    required this.capturedAt,
    this.serverSerialId,
    this.serverStatus,
    this.duplicateScope,
    this.duplicateJson,
    this.acknowledgedAt,
    required this.updatedAt,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['id'] = Variable<String>(id);
    map['user_id'] = Variable<String>(userId);
    map['company_id'] = Variable<String>(companyId);
    map['job_id'] = Variable<String>(jobId);
    map['task_id'] = Variable<String>(taskId);
    map['slot_id'] = Variable<String>(slotId);
    if (!nullToAbsent || equipmentLineId != null) {
      map['equipment_line_id'] = Variable<String>(equipmentLineId);
    }
    map['value'] = Variable<String>(value);
    if (!nullToAbsent || decodedValue != null) {
      map['decoded_value'] = Variable<String>(decodedValue);
    }
    if (!nullToAbsent || symbology != null) {
      map['symbology'] = Variable<String>(symbology);
    }
    map['decode_method'] = Variable<String>(decodeMethod);
    map['source_capture_id'] = Variable<String>(sourceCaptureId);
    if (!nullToAbsent || correctionReason != null) {
      map['correction_reason'] = Variable<String>(correctionReason);
    }
    if (!nullToAbsent || note != null) {
      map['note'] = Variable<String>(note);
    }
    {
      map['state'] = Variable<String>(
        $LocalSerialsTable.$converterstate.toSql(state),
      );
    }
    map['captured_at'] = Variable<DateTime>(capturedAt);
    if (!nullToAbsent || serverSerialId != null) {
      map['server_serial_id'] = Variable<String>(serverSerialId);
    }
    if (!nullToAbsent || serverStatus != null) {
      map['server_status'] = Variable<String>(serverStatus);
    }
    if (!nullToAbsent || duplicateScope != null) {
      map['duplicate_scope'] = Variable<String>(duplicateScope);
    }
    if (!nullToAbsent || duplicateJson != null) {
      map['duplicate_json'] = Variable<String>(duplicateJson);
    }
    if (!nullToAbsent || acknowledgedAt != null) {
      map['acknowledged_at'] = Variable<DateTime>(acknowledgedAt);
    }
    map['updated_at'] = Variable<DateTime>(updatedAt);
    return map;
  }

  LocalSerialsCompanion toCompanion(bool nullToAbsent) {
    return LocalSerialsCompanion(
      id: Value(id),
      userId: Value(userId),
      companyId: Value(companyId),
      jobId: Value(jobId),
      taskId: Value(taskId),
      slotId: Value(slotId),
      equipmentLineId: equipmentLineId == null && nullToAbsent
          ? const Value.absent()
          : Value(equipmentLineId),
      value: Value(value),
      decodedValue: decodedValue == null && nullToAbsent
          ? const Value.absent()
          : Value(decodedValue),
      symbology: symbology == null && nullToAbsent
          ? const Value.absent()
          : Value(symbology),
      decodeMethod: Value(decodeMethod),
      sourceCaptureId: Value(sourceCaptureId),
      correctionReason: correctionReason == null && nullToAbsent
          ? const Value.absent()
          : Value(correctionReason),
      note: note == null && nullToAbsent ? const Value.absent() : Value(note),
      state: Value(state),
      capturedAt: Value(capturedAt),
      serverSerialId: serverSerialId == null && nullToAbsent
          ? const Value.absent()
          : Value(serverSerialId),
      serverStatus: serverStatus == null && nullToAbsent
          ? const Value.absent()
          : Value(serverStatus),
      duplicateScope: duplicateScope == null && nullToAbsent
          ? const Value.absent()
          : Value(duplicateScope),
      duplicateJson: duplicateJson == null && nullToAbsent
          ? const Value.absent()
          : Value(duplicateJson),
      acknowledgedAt: acknowledgedAt == null && nullToAbsent
          ? const Value.absent()
          : Value(acknowledgedAt),
      updatedAt: Value(updatedAt),
    );
  }

  factory LocalSerial.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return LocalSerial(
      id: serializer.fromJson<String>(json['id']),
      userId: serializer.fromJson<String>(json['userId']),
      companyId: serializer.fromJson<String>(json['companyId']),
      jobId: serializer.fromJson<String>(json['jobId']),
      taskId: serializer.fromJson<String>(json['taskId']),
      slotId: serializer.fromJson<String>(json['slotId']),
      equipmentLineId: serializer.fromJson<String?>(json['equipmentLineId']),
      value: serializer.fromJson<String>(json['value']),
      decodedValue: serializer.fromJson<String?>(json['decodedValue']),
      symbology: serializer.fromJson<String?>(json['symbology']),
      decodeMethod: serializer.fromJson<String>(json['decodeMethod']),
      sourceCaptureId: serializer.fromJson<String>(json['sourceCaptureId']),
      correctionReason: serializer.fromJson<String?>(json['correctionReason']),
      note: serializer.fromJson<String?>(json['note']),
      state: $LocalSerialsTable.$converterstate.fromJson(
        serializer.fromJson<String>(json['state']),
      ),
      capturedAt: serializer.fromJson<DateTime>(json['capturedAt']),
      serverSerialId: serializer.fromJson<String?>(json['serverSerialId']),
      serverStatus: serializer.fromJson<String?>(json['serverStatus']),
      duplicateScope: serializer.fromJson<String?>(json['duplicateScope']),
      duplicateJson: serializer.fromJson<String?>(json['duplicateJson']),
      acknowledgedAt: serializer.fromJson<DateTime?>(json['acknowledgedAt']),
      updatedAt: serializer.fromJson<DateTime>(json['updatedAt']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'id': serializer.toJson<String>(id),
      'userId': serializer.toJson<String>(userId),
      'companyId': serializer.toJson<String>(companyId),
      'jobId': serializer.toJson<String>(jobId),
      'taskId': serializer.toJson<String>(taskId),
      'slotId': serializer.toJson<String>(slotId),
      'equipmentLineId': serializer.toJson<String?>(equipmentLineId),
      'value': serializer.toJson<String>(value),
      'decodedValue': serializer.toJson<String?>(decodedValue),
      'symbology': serializer.toJson<String?>(symbology),
      'decodeMethod': serializer.toJson<String>(decodeMethod),
      'sourceCaptureId': serializer.toJson<String>(sourceCaptureId),
      'correctionReason': serializer.toJson<String?>(correctionReason),
      'note': serializer.toJson<String?>(note),
      'state': serializer.toJson<String>(
        $LocalSerialsTable.$converterstate.toJson(state),
      ),
      'capturedAt': serializer.toJson<DateTime>(capturedAt),
      'serverSerialId': serializer.toJson<String?>(serverSerialId),
      'serverStatus': serializer.toJson<String?>(serverStatus),
      'duplicateScope': serializer.toJson<String?>(duplicateScope),
      'duplicateJson': serializer.toJson<String?>(duplicateJson),
      'acknowledgedAt': serializer.toJson<DateTime?>(acknowledgedAt),
      'updatedAt': serializer.toJson<DateTime>(updatedAt),
    };
  }

  LocalSerial copyWith({
    String? id,
    String? userId,
    String? companyId,
    String? jobId,
    String? taskId,
    String? slotId,
    Value<String?> equipmentLineId = const Value.absent(),
    String? value,
    Value<String?> decodedValue = const Value.absent(),
    Value<String?> symbology = const Value.absent(),
    String? decodeMethod,
    String? sourceCaptureId,
    Value<String?> correctionReason = const Value.absent(),
    Value<String?> note = const Value.absent(),
    LocalSerialState? state,
    DateTime? capturedAt,
    Value<String?> serverSerialId = const Value.absent(),
    Value<String?> serverStatus = const Value.absent(),
    Value<String?> duplicateScope = const Value.absent(),
    Value<String?> duplicateJson = const Value.absent(),
    Value<DateTime?> acknowledgedAt = const Value.absent(),
    DateTime? updatedAt,
  }) => LocalSerial(
    id: id ?? this.id,
    userId: userId ?? this.userId,
    companyId: companyId ?? this.companyId,
    jobId: jobId ?? this.jobId,
    taskId: taskId ?? this.taskId,
    slotId: slotId ?? this.slotId,
    equipmentLineId: equipmentLineId.present
        ? equipmentLineId.value
        : this.equipmentLineId,
    value: value ?? this.value,
    decodedValue: decodedValue.present ? decodedValue.value : this.decodedValue,
    symbology: symbology.present ? symbology.value : this.symbology,
    decodeMethod: decodeMethod ?? this.decodeMethod,
    sourceCaptureId: sourceCaptureId ?? this.sourceCaptureId,
    correctionReason: correctionReason.present
        ? correctionReason.value
        : this.correctionReason,
    note: note.present ? note.value : this.note,
    state: state ?? this.state,
    capturedAt: capturedAt ?? this.capturedAt,
    serverSerialId: serverSerialId.present
        ? serverSerialId.value
        : this.serverSerialId,
    serverStatus: serverStatus.present ? serverStatus.value : this.serverStatus,
    duplicateScope: duplicateScope.present
        ? duplicateScope.value
        : this.duplicateScope,
    duplicateJson: duplicateJson.present
        ? duplicateJson.value
        : this.duplicateJson,
    acknowledgedAt: acknowledgedAt.present
        ? acknowledgedAt.value
        : this.acknowledgedAt,
    updatedAt: updatedAt ?? this.updatedAt,
  );
  LocalSerial copyWithCompanion(LocalSerialsCompanion data) {
    return LocalSerial(
      id: data.id.present ? data.id.value : this.id,
      userId: data.userId.present ? data.userId.value : this.userId,
      companyId: data.companyId.present ? data.companyId.value : this.companyId,
      jobId: data.jobId.present ? data.jobId.value : this.jobId,
      taskId: data.taskId.present ? data.taskId.value : this.taskId,
      slotId: data.slotId.present ? data.slotId.value : this.slotId,
      equipmentLineId: data.equipmentLineId.present
          ? data.equipmentLineId.value
          : this.equipmentLineId,
      value: data.value.present ? data.value.value : this.value,
      decodedValue: data.decodedValue.present
          ? data.decodedValue.value
          : this.decodedValue,
      symbology: data.symbology.present ? data.symbology.value : this.symbology,
      decodeMethod: data.decodeMethod.present
          ? data.decodeMethod.value
          : this.decodeMethod,
      sourceCaptureId: data.sourceCaptureId.present
          ? data.sourceCaptureId.value
          : this.sourceCaptureId,
      correctionReason: data.correctionReason.present
          ? data.correctionReason.value
          : this.correctionReason,
      note: data.note.present ? data.note.value : this.note,
      state: data.state.present ? data.state.value : this.state,
      capturedAt: data.capturedAt.present
          ? data.capturedAt.value
          : this.capturedAt,
      serverSerialId: data.serverSerialId.present
          ? data.serverSerialId.value
          : this.serverSerialId,
      serverStatus: data.serverStatus.present
          ? data.serverStatus.value
          : this.serverStatus,
      duplicateScope: data.duplicateScope.present
          ? data.duplicateScope.value
          : this.duplicateScope,
      duplicateJson: data.duplicateJson.present
          ? data.duplicateJson.value
          : this.duplicateJson,
      acknowledgedAt: data.acknowledgedAt.present
          ? data.acknowledgedAt.value
          : this.acknowledgedAt,
      updatedAt: data.updatedAt.present ? data.updatedAt.value : this.updatedAt,
    );
  }

  @override
  String toString() {
    return (StringBuffer('LocalSerial(')
          ..write('id: $id, ')
          ..write('userId: $userId, ')
          ..write('companyId: $companyId, ')
          ..write('jobId: $jobId, ')
          ..write('taskId: $taskId, ')
          ..write('slotId: $slotId, ')
          ..write('equipmentLineId: $equipmentLineId, ')
          ..write('value: $value, ')
          ..write('decodedValue: $decodedValue, ')
          ..write('symbology: $symbology, ')
          ..write('decodeMethod: $decodeMethod, ')
          ..write('sourceCaptureId: $sourceCaptureId, ')
          ..write('correctionReason: $correctionReason, ')
          ..write('note: $note, ')
          ..write('state: $state, ')
          ..write('capturedAt: $capturedAt, ')
          ..write('serverSerialId: $serverSerialId, ')
          ..write('serverStatus: $serverStatus, ')
          ..write('duplicateScope: $duplicateScope, ')
          ..write('duplicateJson: $duplicateJson, ')
          ..write('acknowledgedAt: $acknowledgedAt, ')
          ..write('updatedAt: $updatedAt')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hashAll([
    id,
    userId,
    companyId,
    jobId,
    taskId,
    slotId,
    equipmentLineId,
    value,
    decodedValue,
    symbology,
    decodeMethod,
    sourceCaptureId,
    correctionReason,
    note,
    state,
    capturedAt,
    serverSerialId,
    serverStatus,
    duplicateScope,
    duplicateJson,
    acknowledgedAt,
    updatedAt,
  ]);
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is LocalSerial &&
          other.id == this.id &&
          other.userId == this.userId &&
          other.companyId == this.companyId &&
          other.jobId == this.jobId &&
          other.taskId == this.taskId &&
          other.slotId == this.slotId &&
          other.equipmentLineId == this.equipmentLineId &&
          other.value == this.value &&
          other.decodedValue == this.decodedValue &&
          other.symbology == this.symbology &&
          other.decodeMethod == this.decodeMethod &&
          other.sourceCaptureId == this.sourceCaptureId &&
          other.correctionReason == this.correctionReason &&
          other.note == this.note &&
          other.state == this.state &&
          other.capturedAt == this.capturedAt &&
          other.serverSerialId == this.serverSerialId &&
          other.serverStatus == this.serverStatus &&
          other.duplicateScope == this.duplicateScope &&
          other.duplicateJson == this.duplicateJson &&
          other.acknowledgedAt == this.acknowledgedAt &&
          other.updatedAt == this.updatedAt);
}

class LocalSerialsCompanion extends UpdateCompanion<LocalSerial> {
  final Value<String> id;
  final Value<String> userId;
  final Value<String> companyId;
  final Value<String> jobId;
  final Value<String> taskId;
  final Value<String> slotId;
  final Value<String?> equipmentLineId;
  final Value<String> value;
  final Value<String?> decodedValue;
  final Value<String?> symbology;
  final Value<String> decodeMethod;
  final Value<String> sourceCaptureId;
  final Value<String?> correctionReason;
  final Value<String?> note;
  final Value<LocalSerialState> state;
  final Value<DateTime> capturedAt;
  final Value<String?> serverSerialId;
  final Value<String?> serverStatus;
  final Value<String?> duplicateScope;
  final Value<String?> duplicateJson;
  final Value<DateTime?> acknowledgedAt;
  final Value<DateTime> updatedAt;
  final Value<int> rowid;
  const LocalSerialsCompanion({
    this.id = const Value.absent(),
    this.userId = const Value.absent(),
    this.companyId = const Value.absent(),
    this.jobId = const Value.absent(),
    this.taskId = const Value.absent(),
    this.slotId = const Value.absent(),
    this.equipmentLineId = const Value.absent(),
    this.value = const Value.absent(),
    this.decodedValue = const Value.absent(),
    this.symbology = const Value.absent(),
    this.decodeMethod = const Value.absent(),
    this.sourceCaptureId = const Value.absent(),
    this.correctionReason = const Value.absent(),
    this.note = const Value.absent(),
    this.state = const Value.absent(),
    this.capturedAt = const Value.absent(),
    this.serverSerialId = const Value.absent(),
    this.serverStatus = const Value.absent(),
    this.duplicateScope = const Value.absent(),
    this.duplicateJson = const Value.absent(),
    this.acknowledgedAt = const Value.absent(),
    this.updatedAt = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  LocalSerialsCompanion.insert({
    required String id,
    required String userId,
    required String companyId,
    required String jobId,
    required String taskId,
    required String slotId,
    this.equipmentLineId = const Value.absent(),
    required String value,
    this.decodedValue = const Value.absent(),
    this.symbology = const Value.absent(),
    required String decodeMethod,
    required String sourceCaptureId,
    this.correctionReason = const Value.absent(),
    this.note = const Value.absent(),
    required LocalSerialState state,
    required DateTime capturedAt,
    this.serverSerialId = const Value.absent(),
    this.serverStatus = const Value.absent(),
    this.duplicateScope = const Value.absent(),
    this.duplicateJson = const Value.absent(),
    this.acknowledgedAt = const Value.absent(),
    required DateTime updatedAt,
    this.rowid = const Value.absent(),
  }) : id = Value(id),
       userId = Value(userId),
       companyId = Value(companyId),
       jobId = Value(jobId),
       taskId = Value(taskId),
       slotId = Value(slotId),
       value = Value(value),
       decodeMethod = Value(decodeMethod),
       sourceCaptureId = Value(sourceCaptureId),
       state = Value(state),
       capturedAt = Value(capturedAt),
       updatedAt = Value(updatedAt);
  static Insertable<LocalSerial> custom({
    Expression<String>? id,
    Expression<String>? userId,
    Expression<String>? companyId,
    Expression<String>? jobId,
    Expression<String>? taskId,
    Expression<String>? slotId,
    Expression<String>? equipmentLineId,
    Expression<String>? value,
    Expression<String>? decodedValue,
    Expression<String>? symbology,
    Expression<String>? decodeMethod,
    Expression<String>? sourceCaptureId,
    Expression<String>? correctionReason,
    Expression<String>? note,
    Expression<String>? state,
    Expression<DateTime>? capturedAt,
    Expression<String>? serverSerialId,
    Expression<String>? serverStatus,
    Expression<String>? duplicateScope,
    Expression<String>? duplicateJson,
    Expression<DateTime>? acknowledgedAt,
    Expression<DateTime>? updatedAt,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (id != null) 'id': id,
      if (userId != null) 'user_id': userId,
      if (companyId != null) 'company_id': companyId,
      if (jobId != null) 'job_id': jobId,
      if (taskId != null) 'task_id': taskId,
      if (slotId != null) 'slot_id': slotId,
      if (equipmentLineId != null) 'equipment_line_id': equipmentLineId,
      if (value != null) 'value': value,
      if (decodedValue != null) 'decoded_value': decodedValue,
      if (symbology != null) 'symbology': symbology,
      if (decodeMethod != null) 'decode_method': decodeMethod,
      if (sourceCaptureId != null) 'source_capture_id': sourceCaptureId,
      if (correctionReason != null) 'correction_reason': correctionReason,
      if (note != null) 'note': note,
      if (state != null) 'state': state,
      if (capturedAt != null) 'captured_at': capturedAt,
      if (serverSerialId != null) 'server_serial_id': serverSerialId,
      if (serverStatus != null) 'server_status': serverStatus,
      if (duplicateScope != null) 'duplicate_scope': duplicateScope,
      if (duplicateJson != null) 'duplicate_json': duplicateJson,
      if (acknowledgedAt != null) 'acknowledged_at': acknowledgedAt,
      if (updatedAt != null) 'updated_at': updatedAt,
      if (rowid != null) 'rowid': rowid,
    });
  }

  LocalSerialsCompanion copyWith({
    Value<String>? id,
    Value<String>? userId,
    Value<String>? companyId,
    Value<String>? jobId,
    Value<String>? taskId,
    Value<String>? slotId,
    Value<String?>? equipmentLineId,
    Value<String>? value,
    Value<String?>? decodedValue,
    Value<String?>? symbology,
    Value<String>? decodeMethod,
    Value<String>? sourceCaptureId,
    Value<String?>? correctionReason,
    Value<String?>? note,
    Value<LocalSerialState>? state,
    Value<DateTime>? capturedAt,
    Value<String?>? serverSerialId,
    Value<String?>? serverStatus,
    Value<String?>? duplicateScope,
    Value<String?>? duplicateJson,
    Value<DateTime?>? acknowledgedAt,
    Value<DateTime>? updatedAt,
    Value<int>? rowid,
  }) {
    return LocalSerialsCompanion(
      id: id ?? this.id,
      userId: userId ?? this.userId,
      companyId: companyId ?? this.companyId,
      jobId: jobId ?? this.jobId,
      taskId: taskId ?? this.taskId,
      slotId: slotId ?? this.slotId,
      equipmentLineId: equipmentLineId ?? this.equipmentLineId,
      value: value ?? this.value,
      decodedValue: decodedValue ?? this.decodedValue,
      symbology: symbology ?? this.symbology,
      decodeMethod: decodeMethod ?? this.decodeMethod,
      sourceCaptureId: sourceCaptureId ?? this.sourceCaptureId,
      correctionReason: correctionReason ?? this.correctionReason,
      note: note ?? this.note,
      state: state ?? this.state,
      capturedAt: capturedAt ?? this.capturedAt,
      serverSerialId: serverSerialId ?? this.serverSerialId,
      serverStatus: serverStatus ?? this.serverStatus,
      duplicateScope: duplicateScope ?? this.duplicateScope,
      duplicateJson: duplicateJson ?? this.duplicateJson,
      acknowledgedAt: acknowledgedAt ?? this.acknowledgedAt,
      updatedAt: updatedAt ?? this.updatedAt,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (id.present) {
      map['id'] = Variable<String>(id.value);
    }
    if (userId.present) {
      map['user_id'] = Variable<String>(userId.value);
    }
    if (companyId.present) {
      map['company_id'] = Variable<String>(companyId.value);
    }
    if (jobId.present) {
      map['job_id'] = Variable<String>(jobId.value);
    }
    if (taskId.present) {
      map['task_id'] = Variable<String>(taskId.value);
    }
    if (slotId.present) {
      map['slot_id'] = Variable<String>(slotId.value);
    }
    if (equipmentLineId.present) {
      map['equipment_line_id'] = Variable<String>(equipmentLineId.value);
    }
    if (value.present) {
      map['value'] = Variable<String>(value.value);
    }
    if (decodedValue.present) {
      map['decoded_value'] = Variable<String>(decodedValue.value);
    }
    if (symbology.present) {
      map['symbology'] = Variable<String>(symbology.value);
    }
    if (decodeMethod.present) {
      map['decode_method'] = Variable<String>(decodeMethod.value);
    }
    if (sourceCaptureId.present) {
      map['source_capture_id'] = Variable<String>(sourceCaptureId.value);
    }
    if (correctionReason.present) {
      map['correction_reason'] = Variable<String>(correctionReason.value);
    }
    if (note.present) {
      map['note'] = Variable<String>(note.value);
    }
    if (state.present) {
      map['state'] = Variable<String>(
        $LocalSerialsTable.$converterstate.toSql(state.value),
      );
    }
    if (capturedAt.present) {
      map['captured_at'] = Variable<DateTime>(capturedAt.value);
    }
    if (serverSerialId.present) {
      map['server_serial_id'] = Variable<String>(serverSerialId.value);
    }
    if (serverStatus.present) {
      map['server_status'] = Variable<String>(serverStatus.value);
    }
    if (duplicateScope.present) {
      map['duplicate_scope'] = Variable<String>(duplicateScope.value);
    }
    if (duplicateJson.present) {
      map['duplicate_json'] = Variable<String>(duplicateJson.value);
    }
    if (acknowledgedAt.present) {
      map['acknowledged_at'] = Variable<DateTime>(acknowledgedAt.value);
    }
    if (updatedAt.present) {
      map['updated_at'] = Variable<DateTime>(updatedAt.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('LocalSerialsCompanion(')
          ..write('id: $id, ')
          ..write('userId: $userId, ')
          ..write('companyId: $companyId, ')
          ..write('jobId: $jobId, ')
          ..write('taskId: $taskId, ')
          ..write('slotId: $slotId, ')
          ..write('equipmentLineId: $equipmentLineId, ')
          ..write('value: $value, ')
          ..write('decodedValue: $decodedValue, ')
          ..write('symbology: $symbology, ')
          ..write('decodeMethod: $decodeMethod, ')
          ..write('sourceCaptureId: $sourceCaptureId, ')
          ..write('correctionReason: $correctionReason, ')
          ..write('note: $note, ')
          ..write('state: $state, ')
          ..write('capturedAt: $capturedAt, ')
          ..write('serverSerialId: $serverSerialId, ')
          ..write('serverStatus: $serverStatus, ')
          ..write('duplicateScope: $duplicateScope, ')
          ..write('duplicateJson: $duplicateJson, ')
          ..write('acknowledgedAt: $acknowledgedAt, ')
          ..write('updatedAt: $updatedAt, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $LocalCheckInsTable extends LocalCheckIns
    with TableInfo<$LocalCheckInsTable, LocalCheckIn> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $LocalCheckInsTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _idMeta = const VerificationMeta('id');
  @override
  late final GeneratedColumn<String> id = GeneratedColumn<String>(
    'id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _userIdMeta = const VerificationMeta('userId');
  @override
  late final GeneratedColumn<String> userId = GeneratedColumn<String>(
    'user_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _companyIdMeta = const VerificationMeta(
    'companyId',
  );
  @override
  late final GeneratedColumn<String> companyId = GeneratedColumn<String>(
    'company_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _jobIdMeta = const VerificationMeta('jobId');
  @override
  late final GeneratedColumn<String> jobId = GeneratedColumn<String>(
    'job_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _taskIdMeta = const VerificationMeta('taskId');
  @override
  late final GeneratedColumn<String> taskId = GeneratedColumn<String>(
    'task_id',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _deviceCodeMeta = const VerificationMeta(
    'deviceCode',
  );
  @override
  late final GeneratedColumn<String> deviceCode = GeneratedColumn<String>(
    'device_code',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _deviceAcceptedMeta = const VerificationMeta(
    'deviceAccepted',
  );
  @override
  late final GeneratedColumn<bool> deviceAccepted = GeneratedColumn<bool>(
    'device_accepted',
    aliasedName,
    false,
    type: DriftSqlType.bool,
    requiredDuringInsert: true,
    defaultConstraints: GeneratedColumn.constraintIsAlways(
      'CHECK ("device_accepted" IN (0, 1))',
    ),
  );
  static const VerificationMeta _distanceMMeta = const VerificationMeta(
    'distanceM',
  );
  @override
  late final GeneratedColumn<double> distanceM = GeneratedColumn<double>(
    'distance_m',
    aliasedName,
    true,
    type: DriftSqlType.double,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _accuracyMMeta = const VerificationMeta(
    'accuracyM',
  );
  @override
  late final GeneratedColumn<double> accuracyM = GeneratedColumn<double>(
    'accuracy_m',
    aliasedName,
    true,
    type: DriftSqlType.double,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _payloadJsonMeta = const VerificationMeta(
    'payloadJson',
  );
  @override
  late final GeneratedColumn<String> payloadJson = GeneratedColumn<String>(
    'payload_json',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _resultJsonMeta = const VerificationMeta(
    'resultJson',
  );
  @override
  late final GeneratedColumn<String> resultJson = GeneratedColumn<String>(
    'result_json',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _serverAcceptedMeta = const VerificationMeta(
    'serverAccepted',
  );
  @override
  late final GeneratedColumn<bool> serverAccepted = GeneratedColumn<bool>(
    'server_accepted',
    aliasedName,
    true,
    type: DriftSqlType.bool,
    requiredDuringInsert: false,
    defaultConstraints: GeneratedColumn.constraintIsAlways(
      'CHECK ("server_accepted" IN (0, 1))',
    ),
  );
  static const VerificationMeta _capturedAtMeta = const VerificationMeta(
    'capturedAt',
  );
  @override
  late final GeneratedColumn<DateTime> capturedAt = GeneratedColumn<DateTime>(
    'captured_at',
    aliasedName,
    false,
    type: DriftSqlType.dateTime,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _acknowledgedAtMeta = const VerificationMeta(
    'acknowledgedAt',
  );
  @override
  late final GeneratedColumn<DateTime> acknowledgedAt =
      GeneratedColumn<DateTime>(
        'acknowledged_at',
        aliasedName,
        true,
        type: DriftSqlType.dateTime,
        requiredDuringInsert: false,
      );
  @override
  List<GeneratedColumn> get $columns => [
    id,
    userId,
    companyId,
    jobId,
    taskId,
    deviceCode,
    deviceAccepted,
    distanceM,
    accuracyM,
    payloadJson,
    resultJson,
    serverAccepted,
    capturedAt,
    acknowledgedAt,
  ];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'local_check_ins';
  @override
  VerificationContext validateIntegrity(
    Insertable<LocalCheckIn> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('id')) {
      context.handle(_idMeta, id.isAcceptableOrUnknown(data['id']!, _idMeta));
    } else if (isInserting) {
      context.missing(_idMeta);
    }
    if (data.containsKey('user_id')) {
      context.handle(
        _userIdMeta,
        userId.isAcceptableOrUnknown(data['user_id']!, _userIdMeta),
      );
    } else if (isInserting) {
      context.missing(_userIdMeta);
    }
    if (data.containsKey('company_id')) {
      context.handle(
        _companyIdMeta,
        companyId.isAcceptableOrUnknown(data['company_id']!, _companyIdMeta),
      );
    } else if (isInserting) {
      context.missing(_companyIdMeta);
    }
    if (data.containsKey('job_id')) {
      context.handle(
        _jobIdMeta,
        jobId.isAcceptableOrUnknown(data['job_id']!, _jobIdMeta),
      );
    } else if (isInserting) {
      context.missing(_jobIdMeta);
    }
    if (data.containsKey('task_id')) {
      context.handle(
        _taskIdMeta,
        taskId.isAcceptableOrUnknown(data['task_id']!, _taskIdMeta),
      );
    }
    if (data.containsKey('device_code')) {
      context.handle(
        _deviceCodeMeta,
        deviceCode.isAcceptableOrUnknown(data['device_code']!, _deviceCodeMeta),
      );
    } else if (isInserting) {
      context.missing(_deviceCodeMeta);
    }
    if (data.containsKey('device_accepted')) {
      context.handle(
        _deviceAcceptedMeta,
        deviceAccepted.isAcceptableOrUnknown(
          data['device_accepted']!,
          _deviceAcceptedMeta,
        ),
      );
    } else if (isInserting) {
      context.missing(_deviceAcceptedMeta);
    }
    if (data.containsKey('distance_m')) {
      context.handle(
        _distanceMMeta,
        distanceM.isAcceptableOrUnknown(data['distance_m']!, _distanceMMeta),
      );
    }
    if (data.containsKey('accuracy_m')) {
      context.handle(
        _accuracyMMeta,
        accuracyM.isAcceptableOrUnknown(data['accuracy_m']!, _accuracyMMeta),
      );
    }
    if (data.containsKey('payload_json')) {
      context.handle(
        _payloadJsonMeta,
        payloadJson.isAcceptableOrUnknown(
          data['payload_json']!,
          _payloadJsonMeta,
        ),
      );
    } else if (isInserting) {
      context.missing(_payloadJsonMeta);
    }
    if (data.containsKey('result_json')) {
      context.handle(
        _resultJsonMeta,
        resultJson.isAcceptableOrUnknown(data['result_json']!, _resultJsonMeta),
      );
    }
    if (data.containsKey('server_accepted')) {
      context.handle(
        _serverAcceptedMeta,
        serverAccepted.isAcceptableOrUnknown(
          data['server_accepted']!,
          _serverAcceptedMeta,
        ),
      );
    }
    if (data.containsKey('captured_at')) {
      context.handle(
        _capturedAtMeta,
        capturedAt.isAcceptableOrUnknown(data['captured_at']!, _capturedAtMeta),
      );
    } else if (isInserting) {
      context.missing(_capturedAtMeta);
    }
    if (data.containsKey('acknowledged_at')) {
      context.handle(
        _acknowledgedAtMeta,
        acknowledgedAt.isAcceptableOrUnknown(
          data['acknowledged_at']!,
          _acknowledgedAtMeta,
        ),
      );
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {id};
  @override
  LocalCheckIn map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return LocalCheckIn(
      id: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}id'],
      )!,
      userId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}user_id'],
      )!,
      companyId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}company_id'],
      )!,
      jobId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}job_id'],
      )!,
      taskId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}task_id'],
      ),
      deviceCode: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}device_code'],
      )!,
      deviceAccepted: attachedDatabase.typeMapping.read(
        DriftSqlType.bool,
        data['${effectivePrefix}device_accepted'],
      )!,
      distanceM: attachedDatabase.typeMapping.read(
        DriftSqlType.double,
        data['${effectivePrefix}distance_m'],
      ),
      accuracyM: attachedDatabase.typeMapping.read(
        DriftSqlType.double,
        data['${effectivePrefix}accuracy_m'],
      ),
      payloadJson: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}payload_json'],
      )!,
      resultJson: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}result_json'],
      ),
      serverAccepted: attachedDatabase.typeMapping.read(
        DriftSqlType.bool,
        data['${effectivePrefix}server_accepted'],
      ),
      capturedAt: attachedDatabase.typeMapping.read(
        DriftSqlType.dateTime,
        data['${effectivePrefix}captured_at'],
      )!,
      acknowledgedAt: attachedDatabase.typeMapping.read(
        DriftSqlType.dateTime,
        data['${effectivePrefix}acknowledged_at'],
      ),
    );
  }

  @override
  $LocalCheckInsTable createAlias(String alias) {
    return $LocalCheckInsTable(attachedDatabase, alias);
  }
}

class LocalCheckIn extends DataClass implements Insertable<LocalCheckIn> {
  /// Client id (UUID v4), also the idempotency key.
  final String id;
  final String userId;
  final String companyId;
  final String jobId;
  final String? taskId;

  /// Device evaluation code (`LocationCode.name`).
  final String deviceCode;

  /// The device expects the arrival to satisfy CHK-01.
  final bool deviceAccepted;
  final double? distanceM;
  final double? accuracyM;

  /// Frozen request body.
  final String payloadJson;

  /// `FieldCheckInResponse`, once acknowledged.
  final String? resultJson;
  final bool? serverAccepted;
  final DateTime capturedAt;
  final DateTime? acknowledgedAt;
  const LocalCheckIn({
    required this.id,
    required this.userId,
    required this.companyId,
    required this.jobId,
    this.taskId,
    required this.deviceCode,
    required this.deviceAccepted,
    this.distanceM,
    this.accuracyM,
    required this.payloadJson,
    this.resultJson,
    this.serverAccepted,
    required this.capturedAt,
    this.acknowledgedAt,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['id'] = Variable<String>(id);
    map['user_id'] = Variable<String>(userId);
    map['company_id'] = Variable<String>(companyId);
    map['job_id'] = Variable<String>(jobId);
    if (!nullToAbsent || taskId != null) {
      map['task_id'] = Variable<String>(taskId);
    }
    map['device_code'] = Variable<String>(deviceCode);
    map['device_accepted'] = Variable<bool>(deviceAccepted);
    if (!nullToAbsent || distanceM != null) {
      map['distance_m'] = Variable<double>(distanceM);
    }
    if (!nullToAbsent || accuracyM != null) {
      map['accuracy_m'] = Variable<double>(accuracyM);
    }
    map['payload_json'] = Variable<String>(payloadJson);
    if (!nullToAbsent || resultJson != null) {
      map['result_json'] = Variable<String>(resultJson);
    }
    if (!nullToAbsent || serverAccepted != null) {
      map['server_accepted'] = Variable<bool>(serverAccepted);
    }
    map['captured_at'] = Variable<DateTime>(capturedAt);
    if (!nullToAbsent || acknowledgedAt != null) {
      map['acknowledged_at'] = Variable<DateTime>(acknowledgedAt);
    }
    return map;
  }

  LocalCheckInsCompanion toCompanion(bool nullToAbsent) {
    return LocalCheckInsCompanion(
      id: Value(id),
      userId: Value(userId),
      companyId: Value(companyId),
      jobId: Value(jobId),
      taskId: taskId == null && nullToAbsent
          ? const Value.absent()
          : Value(taskId),
      deviceCode: Value(deviceCode),
      deviceAccepted: Value(deviceAccepted),
      distanceM: distanceM == null && nullToAbsent
          ? const Value.absent()
          : Value(distanceM),
      accuracyM: accuracyM == null && nullToAbsent
          ? const Value.absent()
          : Value(accuracyM),
      payloadJson: Value(payloadJson),
      resultJson: resultJson == null && nullToAbsent
          ? const Value.absent()
          : Value(resultJson),
      serverAccepted: serverAccepted == null && nullToAbsent
          ? const Value.absent()
          : Value(serverAccepted),
      capturedAt: Value(capturedAt),
      acknowledgedAt: acknowledgedAt == null && nullToAbsent
          ? const Value.absent()
          : Value(acknowledgedAt),
    );
  }

  factory LocalCheckIn.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return LocalCheckIn(
      id: serializer.fromJson<String>(json['id']),
      userId: serializer.fromJson<String>(json['userId']),
      companyId: serializer.fromJson<String>(json['companyId']),
      jobId: serializer.fromJson<String>(json['jobId']),
      taskId: serializer.fromJson<String?>(json['taskId']),
      deviceCode: serializer.fromJson<String>(json['deviceCode']),
      deviceAccepted: serializer.fromJson<bool>(json['deviceAccepted']),
      distanceM: serializer.fromJson<double?>(json['distanceM']),
      accuracyM: serializer.fromJson<double?>(json['accuracyM']),
      payloadJson: serializer.fromJson<String>(json['payloadJson']),
      resultJson: serializer.fromJson<String?>(json['resultJson']),
      serverAccepted: serializer.fromJson<bool?>(json['serverAccepted']),
      capturedAt: serializer.fromJson<DateTime>(json['capturedAt']),
      acknowledgedAt: serializer.fromJson<DateTime?>(json['acknowledgedAt']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'id': serializer.toJson<String>(id),
      'userId': serializer.toJson<String>(userId),
      'companyId': serializer.toJson<String>(companyId),
      'jobId': serializer.toJson<String>(jobId),
      'taskId': serializer.toJson<String?>(taskId),
      'deviceCode': serializer.toJson<String>(deviceCode),
      'deviceAccepted': serializer.toJson<bool>(deviceAccepted),
      'distanceM': serializer.toJson<double?>(distanceM),
      'accuracyM': serializer.toJson<double?>(accuracyM),
      'payloadJson': serializer.toJson<String>(payloadJson),
      'resultJson': serializer.toJson<String?>(resultJson),
      'serverAccepted': serializer.toJson<bool?>(serverAccepted),
      'capturedAt': serializer.toJson<DateTime>(capturedAt),
      'acknowledgedAt': serializer.toJson<DateTime?>(acknowledgedAt),
    };
  }

  LocalCheckIn copyWith({
    String? id,
    String? userId,
    String? companyId,
    String? jobId,
    Value<String?> taskId = const Value.absent(),
    String? deviceCode,
    bool? deviceAccepted,
    Value<double?> distanceM = const Value.absent(),
    Value<double?> accuracyM = const Value.absent(),
    String? payloadJson,
    Value<String?> resultJson = const Value.absent(),
    Value<bool?> serverAccepted = const Value.absent(),
    DateTime? capturedAt,
    Value<DateTime?> acknowledgedAt = const Value.absent(),
  }) => LocalCheckIn(
    id: id ?? this.id,
    userId: userId ?? this.userId,
    companyId: companyId ?? this.companyId,
    jobId: jobId ?? this.jobId,
    taskId: taskId.present ? taskId.value : this.taskId,
    deviceCode: deviceCode ?? this.deviceCode,
    deviceAccepted: deviceAccepted ?? this.deviceAccepted,
    distanceM: distanceM.present ? distanceM.value : this.distanceM,
    accuracyM: accuracyM.present ? accuracyM.value : this.accuracyM,
    payloadJson: payloadJson ?? this.payloadJson,
    resultJson: resultJson.present ? resultJson.value : this.resultJson,
    serverAccepted: serverAccepted.present
        ? serverAccepted.value
        : this.serverAccepted,
    capturedAt: capturedAt ?? this.capturedAt,
    acknowledgedAt: acknowledgedAt.present
        ? acknowledgedAt.value
        : this.acknowledgedAt,
  );
  LocalCheckIn copyWithCompanion(LocalCheckInsCompanion data) {
    return LocalCheckIn(
      id: data.id.present ? data.id.value : this.id,
      userId: data.userId.present ? data.userId.value : this.userId,
      companyId: data.companyId.present ? data.companyId.value : this.companyId,
      jobId: data.jobId.present ? data.jobId.value : this.jobId,
      taskId: data.taskId.present ? data.taskId.value : this.taskId,
      deviceCode: data.deviceCode.present
          ? data.deviceCode.value
          : this.deviceCode,
      deviceAccepted: data.deviceAccepted.present
          ? data.deviceAccepted.value
          : this.deviceAccepted,
      distanceM: data.distanceM.present ? data.distanceM.value : this.distanceM,
      accuracyM: data.accuracyM.present ? data.accuracyM.value : this.accuracyM,
      payloadJson: data.payloadJson.present
          ? data.payloadJson.value
          : this.payloadJson,
      resultJson: data.resultJson.present
          ? data.resultJson.value
          : this.resultJson,
      serverAccepted: data.serverAccepted.present
          ? data.serverAccepted.value
          : this.serverAccepted,
      capturedAt: data.capturedAt.present
          ? data.capturedAt.value
          : this.capturedAt,
      acknowledgedAt: data.acknowledgedAt.present
          ? data.acknowledgedAt.value
          : this.acknowledgedAt,
    );
  }

  @override
  String toString() {
    return (StringBuffer('LocalCheckIn(')
          ..write('id: $id, ')
          ..write('userId: $userId, ')
          ..write('companyId: $companyId, ')
          ..write('jobId: $jobId, ')
          ..write('taskId: $taskId, ')
          ..write('deviceCode: $deviceCode, ')
          ..write('deviceAccepted: $deviceAccepted, ')
          ..write('distanceM: $distanceM, ')
          ..write('accuracyM: $accuracyM, ')
          ..write('payloadJson: $payloadJson, ')
          ..write('resultJson: $resultJson, ')
          ..write('serverAccepted: $serverAccepted, ')
          ..write('capturedAt: $capturedAt, ')
          ..write('acknowledgedAt: $acknowledgedAt')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(
    id,
    userId,
    companyId,
    jobId,
    taskId,
    deviceCode,
    deviceAccepted,
    distanceM,
    accuracyM,
    payloadJson,
    resultJson,
    serverAccepted,
    capturedAt,
    acknowledgedAt,
  );
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is LocalCheckIn &&
          other.id == this.id &&
          other.userId == this.userId &&
          other.companyId == this.companyId &&
          other.jobId == this.jobId &&
          other.taskId == this.taskId &&
          other.deviceCode == this.deviceCode &&
          other.deviceAccepted == this.deviceAccepted &&
          other.distanceM == this.distanceM &&
          other.accuracyM == this.accuracyM &&
          other.payloadJson == this.payloadJson &&
          other.resultJson == this.resultJson &&
          other.serverAccepted == this.serverAccepted &&
          other.capturedAt == this.capturedAt &&
          other.acknowledgedAt == this.acknowledgedAt);
}

class LocalCheckInsCompanion extends UpdateCompanion<LocalCheckIn> {
  final Value<String> id;
  final Value<String> userId;
  final Value<String> companyId;
  final Value<String> jobId;
  final Value<String?> taskId;
  final Value<String> deviceCode;
  final Value<bool> deviceAccepted;
  final Value<double?> distanceM;
  final Value<double?> accuracyM;
  final Value<String> payloadJson;
  final Value<String?> resultJson;
  final Value<bool?> serverAccepted;
  final Value<DateTime> capturedAt;
  final Value<DateTime?> acknowledgedAt;
  final Value<int> rowid;
  const LocalCheckInsCompanion({
    this.id = const Value.absent(),
    this.userId = const Value.absent(),
    this.companyId = const Value.absent(),
    this.jobId = const Value.absent(),
    this.taskId = const Value.absent(),
    this.deviceCode = const Value.absent(),
    this.deviceAccepted = const Value.absent(),
    this.distanceM = const Value.absent(),
    this.accuracyM = const Value.absent(),
    this.payloadJson = const Value.absent(),
    this.resultJson = const Value.absent(),
    this.serverAccepted = const Value.absent(),
    this.capturedAt = const Value.absent(),
    this.acknowledgedAt = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  LocalCheckInsCompanion.insert({
    required String id,
    required String userId,
    required String companyId,
    required String jobId,
    this.taskId = const Value.absent(),
    required String deviceCode,
    required bool deviceAccepted,
    this.distanceM = const Value.absent(),
    this.accuracyM = const Value.absent(),
    required String payloadJson,
    this.resultJson = const Value.absent(),
    this.serverAccepted = const Value.absent(),
    required DateTime capturedAt,
    this.acknowledgedAt = const Value.absent(),
    this.rowid = const Value.absent(),
  }) : id = Value(id),
       userId = Value(userId),
       companyId = Value(companyId),
       jobId = Value(jobId),
       deviceCode = Value(deviceCode),
       deviceAccepted = Value(deviceAccepted),
       payloadJson = Value(payloadJson),
       capturedAt = Value(capturedAt);
  static Insertable<LocalCheckIn> custom({
    Expression<String>? id,
    Expression<String>? userId,
    Expression<String>? companyId,
    Expression<String>? jobId,
    Expression<String>? taskId,
    Expression<String>? deviceCode,
    Expression<bool>? deviceAccepted,
    Expression<double>? distanceM,
    Expression<double>? accuracyM,
    Expression<String>? payloadJson,
    Expression<String>? resultJson,
    Expression<bool>? serverAccepted,
    Expression<DateTime>? capturedAt,
    Expression<DateTime>? acknowledgedAt,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (id != null) 'id': id,
      if (userId != null) 'user_id': userId,
      if (companyId != null) 'company_id': companyId,
      if (jobId != null) 'job_id': jobId,
      if (taskId != null) 'task_id': taskId,
      if (deviceCode != null) 'device_code': deviceCode,
      if (deviceAccepted != null) 'device_accepted': deviceAccepted,
      if (distanceM != null) 'distance_m': distanceM,
      if (accuracyM != null) 'accuracy_m': accuracyM,
      if (payloadJson != null) 'payload_json': payloadJson,
      if (resultJson != null) 'result_json': resultJson,
      if (serverAccepted != null) 'server_accepted': serverAccepted,
      if (capturedAt != null) 'captured_at': capturedAt,
      if (acknowledgedAt != null) 'acknowledged_at': acknowledgedAt,
      if (rowid != null) 'rowid': rowid,
    });
  }

  LocalCheckInsCompanion copyWith({
    Value<String>? id,
    Value<String>? userId,
    Value<String>? companyId,
    Value<String>? jobId,
    Value<String?>? taskId,
    Value<String>? deviceCode,
    Value<bool>? deviceAccepted,
    Value<double?>? distanceM,
    Value<double?>? accuracyM,
    Value<String>? payloadJson,
    Value<String?>? resultJson,
    Value<bool?>? serverAccepted,
    Value<DateTime>? capturedAt,
    Value<DateTime?>? acknowledgedAt,
    Value<int>? rowid,
  }) {
    return LocalCheckInsCompanion(
      id: id ?? this.id,
      userId: userId ?? this.userId,
      companyId: companyId ?? this.companyId,
      jobId: jobId ?? this.jobId,
      taskId: taskId ?? this.taskId,
      deviceCode: deviceCode ?? this.deviceCode,
      deviceAccepted: deviceAccepted ?? this.deviceAccepted,
      distanceM: distanceM ?? this.distanceM,
      accuracyM: accuracyM ?? this.accuracyM,
      payloadJson: payloadJson ?? this.payloadJson,
      resultJson: resultJson ?? this.resultJson,
      serverAccepted: serverAccepted ?? this.serverAccepted,
      capturedAt: capturedAt ?? this.capturedAt,
      acknowledgedAt: acknowledgedAt ?? this.acknowledgedAt,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (id.present) {
      map['id'] = Variable<String>(id.value);
    }
    if (userId.present) {
      map['user_id'] = Variable<String>(userId.value);
    }
    if (companyId.present) {
      map['company_id'] = Variable<String>(companyId.value);
    }
    if (jobId.present) {
      map['job_id'] = Variable<String>(jobId.value);
    }
    if (taskId.present) {
      map['task_id'] = Variable<String>(taskId.value);
    }
    if (deviceCode.present) {
      map['device_code'] = Variable<String>(deviceCode.value);
    }
    if (deviceAccepted.present) {
      map['device_accepted'] = Variable<bool>(deviceAccepted.value);
    }
    if (distanceM.present) {
      map['distance_m'] = Variable<double>(distanceM.value);
    }
    if (accuracyM.present) {
      map['accuracy_m'] = Variable<double>(accuracyM.value);
    }
    if (payloadJson.present) {
      map['payload_json'] = Variable<String>(payloadJson.value);
    }
    if (resultJson.present) {
      map['result_json'] = Variable<String>(resultJson.value);
    }
    if (serverAccepted.present) {
      map['server_accepted'] = Variable<bool>(serverAccepted.value);
    }
    if (capturedAt.present) {
      map['captured_at'] = Variable<DateTime>(capturedAt.value);
    }
    if (acknowledgedAt.present) {
      map['acknowledged_at'] = Variable<DateTime>(acknowledgedAt.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('LocalCheckInsCompanion(')
          ..write('id: $id, ')
          ..write('userId: $userId, ')
          ..write('companyId: $companyId, ')
          ..write('jobId: $jobId, ')
          ..write('taskId: $taskId, ')
          ..write('deviceCode: $deviceCode, ')
          ..write('deviceAccepted: $deviceAccepted, ')
          ..write('distanceM: $distanceM, ')
          ..write('accuracyM: $accuracyM, ')
          ..write('payloadJson: $payloadJson, ')
          ..write('resultJson: $resultJson, ')
          ..write('serverAccepted: $serverAccepted, ')
          ..write('capturedAt: $capturedAt, ')
          ..write('acknowledgedAt: $acknowledgedAt, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $LocalSiteReviewsTable extends LocalSiteReviews
    with TableInfo<$LocalSiteReviewsTable, LocalSiteReview> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $LocalSiteReviewsTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _idMeta = const VerificationMeta('id');
  @override
  late final GeneratedColumn<String> id = GeneratedColumn<String>(
    'id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _userIdMeta = const VerificationMeta('userId');
  @override
  late final GeneratedColumn<String> userId = GeneratedColumn<String>(
    'user_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _companyIdMeta = const VerificationMeta(
    'companyId',
  );
  @override
  late final GeneratedColumn<String> companyId = GeneratedColumn<String>(
    'company_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _jobIdMeta = const VerificationMeta('jobId');
  @override
  late final GeneratedColumn<String> jobId = GeneratedColumn<String>(
    'job_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _checkInIdMeta = const VerificationMeta(
    'checkInId',
  );
  @override
  late final GeneratedColumn<String> checkInId = GeneratedColumn<String>(
    'check_in_id',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _reasonMeta = const VerificationMeta('reason');
  @override
  late final GeneratedColumn<String> reason = GeneratedColumn<String>(
    'reason',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _referenceMeta = const VerificationMeta(
    'reference',
  );
  @override
  late final GeneratedColumn<String> reference = GeneratedColumn<String>(
    'reference',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _statusMeta = const VerificationMeta('status');
  @override
  late final GeneratedColumn<String> status = GeneratedColumn<String>(
    'status',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _createdAtMeta = const VerificationMeta(
    'createdAt',
  );
  @override
  late final GeneratedColumn<DateTime> createdAt = GeneratedColumn<DateTime>(
    'created_at',
    aliasedName,
    false,
    type: DriftSqlType.dateTime,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _acknowledgedAtMeta = const VerificationMeta(
    'acknowledgedAt',
  );
  @override
  late final GeneratedColumn<DateTime> acknowledgedAt =
      GeneratedColumn<DateTime>(
        'acknowledged_at',
        aliasedName,
        true,
        type: DriftSqlType.dateTime,
        requiredDuringInsert: false,
      );
  @override
  List<GeneratedColumn> get $columns => [
    id,
    userId,
    companyId,
    jobId,
    checkInId,
    reason,
    reference,
    status,
    createdAt,
    acknowledgedAt,
  ];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'local_site_reviews';
  @override
  VerificationContext validateIntegrity(
    Insertable<LocalSiteReview> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('id')) {
      context.handle(_idMeta, id.isAcceptableOrUnknown(data['id']!, _idMeta));
    } else if (isInserting) {
      context.missing(_idMeta);
    }
    if (data.containsKey('user_id')) {
      context.handle(
        _userIdMeta,
        userId.isAcceptableOrUnknown(data['user_id']!, _userIdMeta),
      );
    } else if (isInserting) {
      context.missing(_userIdMeta);
    }
    if (data.containsKey('company_id')) {
      context.handle(
        _companyIdMeta,
        companyId.isAcceptableOrUnknown(data['company_id']!, _companyIdMeta),
      );
    } else if (isInserting) {
      context.missing(_companyIdMeta);
    }
    if (data.containsKey('job_id')) {
      context.handle(
        _jobIdMeta,
        jobId.isAcceptableOrUnknown(data['job_id']!, _jobIdMeta),
      );
    } else if (isInserting) {
      context.missing(_jobIdMeta);
    }
    if (data.containsKey('check_in_id')) {
      context.handle(
        _checkInIdMeta,
        checkInId.isAcceptableOrUnknown(data['check_in_id']!, _checkInIdMeta),
      );
    }
    if (data.containsKey('reason')) {
      context.handle(
        _reasonMeta,
        reason.isAcceptableOrUnknown(data['reason']!, _reasonMeta),
      );
    } else if (isInserting) {
      context.missing(_reasonMeta);
    }
    if (data.containsKey('reference')) {
      context.handle(
        _referenceMeta,
        reference.isAcceptableOrUnknown(data['reference']!, _referenceMeta),
      );
    }
    if (data.containsKey('status')) {
      context.handle(
        _statusMeta,
        status.isAcceptableOrUnknown(data['status']!, _statusMeta),
      );
    }
    if (data.containsKey('created_at')) {
      context.handle(
        _createdAtMeta,
        createdAt.isAcceptableOrUnknown(data['created_at']!, _createdAtMeta),
      );
    } else if (isInserting) {
      context.missing(_createdAtMeta);
    }
    if (data.containsKey('acknowledged_at')) {
      context.handle(
        _acknowledgedAtMeta,
        acknowledgedAt.isAcceptableOrUnknown(
          data['acknowledged_at']!,
          _acknowledgedAtMeta,
        ),
      );
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {id};
  @override
  LocalSiteReview map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return LocalSiteReview(
      id: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}id'],
      )!,
      userId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}user_id'],
      )!,
      companyId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}company_id'],
      )!,
      jobId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}job_id'],
      )!,
      checkInId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}check_in_id'],
      ),
      reason: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}reason'],
      )!,
      reference: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}reference'],
      ),
      status: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}status'],
      ),
      createdAt: attachedDatabase.typeMapping.read(
        DriftSqlType.dateTime,
        data['${effectivePrefix}created_at'],
      )!,
      acknowledgedAt: attachedDatabase.typeMapping.read(
        DriftSqlType.dateTime,
        data['${effectivePrefix}acknowledged_at'],
      ),
    );
  }

  @override
  $LocalSiteReviewsTable createAlias(String alias) {
    return $LocalSiteReviewsTable(attachedDatabase, alias);
  }
}

class LocalSiteReview extends DataClass implements Insertable<LocalSiteReview> {
  /// Client id (UUID v4), also the idempotency key.
  final String id;
  final String userId;
  final String companyId;
  final String jobId;
  final String? checkInId;
  final String reason;
  final String? reference;
  final String? status;
  final DateTime createdAt;
  final DateTime? acknowledgedAt;
  const LocalSiteReview({
    required this.id,
    required this.userId,
    required this.companyId,
    required this.jobId,
    this.checkInId,
    required this.reason,
    this.reference,
    this.status,
    required this.createdAt,
    this.acknowledgedAt,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['id'] = Variable<String>(id);
    map['user_id'] = Variable<String>(userId);
    map['company_id'] = Variable<String>(companyId);
    map['job_id'] = Variable<String>(jobId);
    if (!nullToAbsent || checkInId != null) {
      map['check_in_id'] = Variable<String>(checkInId);
    }
    map['reason'] = Variable<String>(reason);
    if (!nullToAbsent || reference != null) {
      map['reference'] = Variable<String>(reference);
    }
    if (!nullToAbsent || status != null) {
      map['status'] = Variable<String>(status);
    }
    map['created_at'] = Variable<DateTime>(createdAt);
    if (!nullToAbsent || acknowledgedAt != null) {
      map['acknowledged_at'] = Variable<DateTime>(acknowledgedAt);
    }
    return map;
  }

  LocalSiteReviewsCompanion toCompanion(bool nullToAbsent) {
    return LocalSiteReviewsCompanion(
      id: Value(id),
      userId: Value(userId),
      companyId: Value(companyId),
      jobId: Value(jobId),
      checkInId: checkInId == null && nullToAbsent
          ? const Value.absent()
          : Value(checkInId),
      reason: Value(reason),
      reference: reference == null && nullToAbsent
          ? const Value.absent()
          : Value(reference),
      status: status == null && nullToAbsent
          ? const Value.absent()
          : Value(status),
      createdAt: Value(createdAt),
      acknowledgedAt: acknowledgedAt == null && nullToAbsent
          ? const Value.absent()
          : Value(acknowledgedAt),
    );
  }

  factory LocalSiteReview.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return LocalSiteReview(
      id: serializer.fromJson<String>(json['id']),
      userId: serializer.fromJson<String>(json['userId']),
      companyId: serializer.fromJson<String>(json['companyId']),
      jobId: serializer.fromJson<String>(json['jobId']),
      checkInId: serializer.fromJson<String?>(json['checkInId']),
      reason: serializer.fromJson<String>(json['reason']),
      reference: serializer.fromJson<String?>(json['reference']),
      status: serializer.fromJson<String?>(json['status']),
      createdAt: serializer.fromJson<DateTime>(json['createdAt']),
      acknowledgedAt: serializer.fromJson<DateTime?>(json['acknowledgedAt']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'id': serializer.toJson<String>(id),
      'userId': serializer.toJson<String>(userId),
      'companyId': serializer.toJson<String>(companyId),
      'jobId': serializer.toJson<String>(jobId),
      'checkInId': serializer.toJson<String?>(checkInId),
      'reason': serializer.toJson<String>(reason),
      'reference': serializer.toJson<String?>(reference),
      'status': serializer.toJson<String?>(status),
      'createdAt': serializer.toJson<DateTime>(createdAt),
      'acknowledgedAt': serializer.toJson<DateTime?>(acknowledgedAt),
    };
  }

  LocalSiteReview copyWith({
    String? id,
    String? userId,
    String? companyId,
    String? jobId,
    Value<String?> checkInId = const Value.absent(),
    String? reason,
    Value<String?> reference = const Value.absent(),
    Value<String?> status = const Value.absent(),
    DateTime? createdAt,
    Value<DateTime?> acknowledgedAt = const Value.absent(),
  }) => LocalSiteReview(
    id: id ?? this.id,
    userId: userId ?? this.userId,
    companyId: companyId ?? this.companyId,
    jobId: jobId ?? this.jobId,
    checkInId: checkInId.present ? checkInId.value : this.checkInId,
    reason: reason ?? this.reason,
    reference: reference.present ? reference.value : this.reference,
    status: status.present ? status.value : this.status,
    createdAt: createdAt ?? this.createdAt,
    acknowledgedAt: acknowledgedAt.present
        ? acknowledgedAt.value
        : this.acknowledgedAt,
  );
  LocalSiteReview copyWithCompanion(LocalSiteReviewsCompanion data) {
    return LocalSiteReview(
      id: data.id.present ? data.id.value : this.id,
      userId: data.userId.present ? data.userId.value : this.userId,
      companyId: data.companyId.present ? data.companyId.value : this.companyId,
      jobId: data.jobId.present ? data.jobId.value : this.jobId,
      checkInId: data.checkInId.present ? data.checkInId.value : this.checkInId,
      reason: data.reason.present ? data.reason.value : this.reason,
      reference: data.reference.present ? data.reference.value : this.reference,
      status: data.status.present ? data.status.value : this.status,
      createdAt: data.createdAt.present ? data.createdAt.value : this.createdAt,
      acknowledgedAt: data.acknowledgedAt.present
          ? data.acknowledgedAt.value
          : this.acknowledgedAt,
    );
  }

  @override
  String toString() {
    return (StringBuffer('LocalSiteReview(')
          ..write('id: $id, ')
          ..write('userId: $userId, ')
          ..write('companyId: $companyId, ')
          ..write('jobId: $jobId, ')
          ..write('checkInId: $checkInId, ')
          ..write('reason: $reason, ')
          ..write('reference: $reference, ')
          ..write('status: $status, ')
          ..write('createdAt: $createdAt, ')
          ..write('acknowledgedAt: $acknowledgedAt')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(
    id,
    userId,
    companyId,
    jobId,
    checkInId,
    reason,
    reference,
    status,
    createdAt,
    acknowledgedAt,
  );
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is LocalSiteReview &&
          other.id == this.id &&
          other.userId == this.userId &&
          other.companyId == this.companyId &&
          other.jobId == this.jobId &&
          other.checkInId == this.checkInId &&
          other.reason == this.reason &&
          other.reference == this.reference &&
          other.status == this.status &&
          other.createdAt == this.createdAt &&
          other.acknowledgedAt == this.acknowledgedAt);
}

class LocalSiteReviewsCompanion extends UpdateCompanion<LocalSiteReview> {
  final Value<String> id;
  final Value<String> userId;
  final Value<String> companyId;
  final Value<String> jobId;
  final Value<String?> checkInId;
  final Value<String> reason;
  final Value<String?> reference;
  final Value<String?> status;
  final Value<DateTime> createdAt;
  final Value<DateTime?> acknowledgedAt;
  final Value<int> rowid;
  const LocalSiteReviewsCompanion({
    this.id = const Value.absent(),
    this.userId = const Value.absent(),
    this.companyId = const Value.absent(),
    this.jobId = const Value.absent(),
    this.checkInId = const Value.absent(),
    this.reason = const Value.absent(),
    this.reference = const Value.absent(),
    this.status = const Value.absent(),
    this.createdAt = const Value.absent(),
    this.acknowledgedAt = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  LocalSiteReviewsCompanion.insert({
    required String id,
    required String userId,
    required String companyId,
    required String jobId,
    this.checkInId = const Value.absent(),
    required String reason,
    this.reference = const Value.absent(),
    this.status = const Value.absent(),
    required DateTime createdAt,
    this.acknowledgedAt = const Value.absent(),
    this.rowid = const Value.absent(),
  }) : id = Value(id),
       userId = Value(userId),
       companyId = Value(companyId),
       jobId = Value(jobId),
       reason = Value(reason),
       createdAt = Value(createdAt);
  static Insertable<LocalSiteReview> custom({
    Expression<String>? id,
    Expression<String>? userId,
    Expression<String>? companyId,
    Expression<String>? jobId,
    Expression<String>? checkInId,
    Expression<String>? reason,
    Expression<String>? reference,
    Expression<String>? status,
    Expression<DateTime>? createdAt,
    Expression<DateTime>? acknowledgedAt,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (id != null) 'id': id,
      if (userId != null) 'user_id': userId,
      if (companyId != null) 'company_id': companyId,
      if (jobId != null) 'job_id': jobId,
      if (checkInId != null) 'check_in_id': checkInId,
      if (reason != null) 'reason': reason,
      if (reference != null) 'reference': reference,
      if (status != null) 'status': status,
      if (createdAt != null) 'created_at': createdAt,
      if (acknowledgedAt != null) 'acknowledged_at': acknowledgedAt,
      if (rowid != null) 'rowid': rowid,
    });
  }

  LocalSiteReviewsCompanion copyWith({
    Value<String>? id,
    Value<String>? userId,
    Value<String>? companyId,
    Value<String>? jobId,
    Value<String?>? checkInId,
    Value<String>? reason,
    Value<String?>? reference,
    Value<String?>? status,
    Value<DateTime>? createdAt,
    Value<DateTime?>? acknowledgedAt,
    Value<int>? rowid,
  }) {
    return LocalSiteReviewsCompanion(
      id: id ?? this.id,
      userId: userId ?? this.userId,
      companyId: companyId ?? this.companyId,
      jobId: jobId ?? this.jobId,
      checkInId: checkInId ?? this.checkInId,
      reason: reason ?? this.reason,
      reference: reference ?? this.reference,
      status: status ?? this.status,
      createdAt: createdAt ?? this.createdAt,
      acknowledgedAt: acknowledgedAt ?? this.acknowledgedAt,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (id.present) {
      map['id'] = Variable<String>(id.value);
    }
    if (userId.present) {
      map['user_id'] = Variable<String>(userId.value);
    }
    if (companyId.present) {
      map['company_id'] = Variable<String>(companyId.value);
    }
    if (jobId.present) {
      map['job_id'] = Variable<String>(jobId.value);
    }
    if (checkInId.present) {
      map['check_in_id'] = Variable<String>(checkInId.value);
    }
    if (reason.present) {
      map['reason'] = Variable<String>(reason.value);
    }
    if (reference.present) {
      map['reference'] = Variable<String>(reference.value);
    }
    if (status.present) {
      map['status'] = Variable<String>(status.value);
    }
    if (createdAt.present) {
      map['created_at'] = Variable<DateTime>(createdAt.value);
    }
    if (acknowledgedAt.present) {
      map['acknowledged_at'] = Variable<DateTime>(acknowledgedAt.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('LocalSiteReviewsCompanion(')
          ..write('id: $id, ')
          ..write('userId: $userId, ')
          ..write('companyId: $companyId, ')
          ..write('jobId: $jobId, ')
          ..write('checkInId: $checkInId, ')
          ..write('reason: $reason, ')
          ..write('reference: $reference, ')
          ..write('status: $status, ')
          ..write('createdAt: $createdAt, ')
          ..write('acknowledgedAt: $acknowledgedAt, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $LocalReportsTable extends LocalReports
    with TableInfo<$LocalReportsTable, LocalReport> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $LocalReportsTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _idMeta = const VerificationMeta('id');
  @override
  late final GeneratedColumn<String> id = GeneratedColumn<String>(
    'id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _userIdMeta = const VerificationMeta('userId');
  @override
  late final GeneratedColumn<String> userId = GeneratedColumn<String>(
    'user_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _companyIdMeta = const VerificationMeta(
    'companyId',
  );
  @override
  late final GeneratedColumn<String> companyId = GeneratedColumn<String>(
    'company_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _jobIdMeta = const VerificationMeta('jobId');
  @override
  late final GeneratedColumn<String> jobId = GeneratedColumn<String>(
    'job_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  @override
  late final GeneratedColumnWithTypeConverter<LocalReportKind, String> kind =
      GeneratedColumn<String>(
        'kind',
        aliasedName,
        false,
        type: DriftSqlType.string,
        requiredDuringInsert: true,
      ).withConverter<LocalReportKind>($LocalReportsTable.$converterkind);
  static const VerificationMeta _taskIdMeta = const VerificationMeta('taskId');
  @override
  late final GeneratedColumn<String> taskId = GeneratedColumn<String>(
    'task_id',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _issueIdMeta = const VerificationMeta(
    'issueId',
  );
  @override
  late final GeneratedColumn<String> issueId = GeneratedColumn<String>(
    'issue_id',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _requestIdMeta = const VerificationMeta(
    'requestId',
  );
  @override
  late final GeneratedColumn<String> requestId = GeneratedColumn<String>(
    'request_id',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _reportTypeMeta = const VerificationMeta(
    'reportType',
  );
  @override
  late final GeneratedColumn<String> reportType = GeneratedColumn<String>(
    'report_type',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _reasonCodeMeta = const VerificationMeta(
    'reasonCode',
  );
  @override
  late final GeneratedColumn<String> reasonCode = GeneratedColumn<String>(
    'reason_code',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _detailsMeta = const VerificationMeta(
    'details',
  );
  @override
  late final GeneratedColumn<String> details = GeneratedColumn<String>(
    'details',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _targetLabelMeta = const VerificationMeta(
    'targetLabel',
  );
  @override
  late final GeneratedColumn<String> targetLabel = GeneratedColumn<String>(
    'target_label',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _resultIssueIdMeta = const VerificationMeta(
    'resultIssueId',
  );
  @override
  late final GeneratedColumn<String> resultIssueId = GeneratedColumn<String>(
    'result_issue_id',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _referenceMeta = const VerificationMeta(
    'reference',
  );
  @override
  late final GeneratedColumn<String> reference = GeneratedColumn<String>(
    'reference',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _statusMeta = const VerificationMeta('status');
  @override
  late final GeneratedColumn<String> status = GeneratedColumn<String>(
    'status',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _originalReceivedAtMeta =
      const VerificationMeta('originalReceivedAt');
  @override
  late final GeneratedColumn<DateTime> originalReceivedAt =
      GeneratedColumn<DateTime>(
        'original_received_at',
        aliasedName,
        true,
        type: DriftSqlType.dateTime,
        requiredDuringInsert: false,
      );
  static const VerificationMeta _createdAtMeta = const VerificationMeta(
    'createdAt',
  );
  @override
  late final GeneratedColumn<DateTime> createdAt = GeneratedColumn<DateTime>(
    'created_at',
    aliasedName,
    false,
    type: DriftSqlType.dateTime,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _acknowledgedAtMeta = const VerificationMeta(
    'acknowledgedAt',
  );
  @override
  late final GeneratedColumn<DateTime> acknowledgedAt =
      GeneratedColumn<DateTime>(
        'acknowledged_at',
        aliasedName,
        true,
        type: DriftSqlType.dateTime,
        requiredDuringInsert: false,
      );
  @override
  List<GeneratedColumn> get $columns => [
    id,
    userId,
    companyId,
    jobId,
    kind,
    taskId,
    issueId,
    requestId,
    reportType,
    reasonCode,
    details,
    targetLabel,
    resultIssueId,
    reference,
    status,
    originalReceivedAt,
    createdAt,
    acknowledgedAt,
  ];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'local_reports';
  @override
  VerificationContext validateIntegrity(
    Insertable<LocalReport> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('id')) {
      context.handle(_idMeta, id.isAcceptableOrUnknown(data['id']!, _idMeta));
    } else if (isInserting) {
      context.missing(_idMeta);
    }
    if (data.containsKey('user_id')) {
      context.handle(
        _userIdMeta,
        userId.isAcceptableOrUnknown(data['user_id']!, _userIdMeta),
      );
    } else if (isInserting) {
      context.missing(_userIdMeta);
    }
    if (data.containsKey('company_id')) {
      context.handle(
        _companyIdMeta,
        companyId.isAcceptableOrUnknown(data['company_id']!, _companyIdMeta),
      );
    } else if (isInserting) {
      context.missing(_companyIdMeta);
    }
    if (data.containsKey('job_id')) {
      context.handle(
        _jobIdMeta,
        jobId.isAcceptableOrUnknown(data['job_id']!, _jobIdMeta),
      );
    } else if (isInserting) {
      context.missing(_jobIdMeta);
    }
    if (data.containsKey('task_id')) {
      context.handle(
        _taskIdMeta,
        taskId.isAcceptableOrUnknown(data['task_id']!, _taskIdMeta),
      );
    }
    if (data.containsKey('issue_id')) {
      context.handle(
        _issueIdMeta,
        issueId.isAcceptableOrUnknown(data['issue_id']!, _issueIdMeta),
      );
    }
    if (data.containsKey('request_id')) {
      context.handle(
        _requestIdMeta,
        requestId.isAcceptableOrUnknown(data['request_id']!, _requestIdMeta),
      );
    }
    if (data.containsKey('report_type')) {
      context.handle(
        _reportTypeMeta,
        reportType.isAcceptableOrUnknown(data['report_type']!, _reportTypeMeta),
      );
    }
    if (data.containsKey('reason_code')) {
      context.handle(
        _reasonCodeMeta,
        reasonCode.isAcceptableOrUnknown(data['reason_code']!, _reasonCodeMeta),
      );
    }
    if (data.containsKey('details')) {
      context.handle(
        _detailsMeta,
        details.isAcceptableOrUnknown(data['details']!, _detailsMeta),
      );
    } else if (isInserting) {
      context.missing(_detailsMeta);
    }
    if (data.containsKey('target_label')) {
      context.handle(
        _targetLabelMeta,
        targetLabel.isAcceptableOrUnknown(
          data['target_label']!,
          _targetLabelMeta,
        ),
      );
    } else if (isInserting) {
      context.missing(_targetLabelMeta);
    }
    if (data.containsKey('result_issue_id')) {
      context.handle(
        _resultIssueIdMeta,
        resultIssueId.isAcceptableOrUnknown(
          data['result_issue_id']!,
          _resultIssueIdMeta,
        ),
      );
    }
    if (data.containsKey('reference')) {
      context.handle(
        _referenceMeta,
        reference.isAcceptableOrUnknown(data['reference']!, _referenceMeta),
      );
    }
    if (data.containsKey('status')) {
      context.handle(
        _statusMeta,
        status.isAcceptableOrUnknown(data['status']!, _statusMeta),
      );
    }
    if (data.containsKey('original_received_at')) {
      context.handle(
        _originalReceivedAtMeta,
        originalReceivedAt.isAcceptableOrUnknown(
          data['original_received_at']!,
          _originalReceivedAtMeta,
        ),
      );
    }
    if (data.containsKey('created_at')) {
      context.handle(
        _createdAtMeta,
        createdAt.isAcceptableOrUnknown(data['created_at']!, _createdAtMeta),
      );
    } else if (isInserting) {
      context.missing(_createdAtMeta);
    }
    if (data.containsKey('acknowledged_at')) {
      context.handle(
        _acknowledgedAtMeta,
        acknowledgedAt.isAcceptableOrUnknown(
          data['acknowledged_at']!,
          _acknowledgedAtMeta,
        ),
      );
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {id};
  @override
  LocalReport map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return LocalReport(
      id: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}id'],
      )!,
      userId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}user_id'],
      )!,
      companyId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}company_id'],
      )!,
      jobId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}job_id'],
      )!,
      kind: $LocalReportsTable.$converterkind.fromSql(
        attachedDatabase.typeMapping.read(
          DriftSqlType.string,
          data['${effectivePrefix}kind'],
        )!,
      ),
      taskId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}task_id'],
      ),
      issueId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}issue_id'],
      ),
      requestId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}request_id'],
      ),
      reportType: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}report_type'],
      ),
      reasonCode: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}reason_code'],
      ),
      details: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}details'],
      )!,
      targetLabel: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}target_label'],
      )!,
      resultIssueId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}result_issue_id'],
      ),
      reference: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}reference'],
      ),
      status: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}status'],
      ),
      originalReceivedAt: attachedDatabase.typeMapping.read(
        DriftSqlType.dateTime,
        data['${effectivePrefix}original_received_at'],
      ),
      createdAt: attachedDatabase.typeMapping.read(
        DriftSqlType.dateTime,
        data['${effectivePrefix}created_at'],
      )!,
      acknowledgedAt: attachedDatabase.typeMapping.read(
        DriftSqlType.dateTime,
        data['${effectivePrefix}acknowledged_at'],
      ),
    );
  }

  @override
  $LocalReportsTable createAlias(String alias) {
    return $LocalReportsTable(attachedDatabase, alias);
  }

  static JsonTypeConverter2<LocalReportKind, String, String> $converterkind =
      const EnumNameConverter<LocalReportKind>(LocalReportKind.values);
}

class LocalReport extends DataClass implements Insertable<LocalReport> {
  /// Client id (UUID v4), also the idempotency key.
  final String id;
  final String userId;
  final String companyId;
  final String jobId;
  final LocalReportKind kind;
  final String? taskId;

  /// Correction that was escalated.
  final String? issueId;

  /// Signature request the report is about.
  final String? requestId;

  /// `declaration_issue` or `design_mismatch`.
  final String? reportType;
  final String? reasonCode;
  final String details;

  /// Task, correction or declaration shown with the report.
  final String targetLabel;

  /// Issue the server created. After `HOLD_EXISTS` the hold that was already
  /// there, while the report itself stays refused.
  final String? resultIssueId;
  final String? reference;
  final String? status;

  /// `TASK_COMPLETE`: when the server had received the original.
  final DateTime? originalReceivedAt;
  final DateTime createdAt;
  final DateTime? acknowledgedAt;
  const LocalReport({
    required this.id,
    required this.userId,
    required this.companyId,
    required this.jobId,
    required this.kind,
    this.taskId,
    this.issueId,
    this.requestId,
    this.reportType,
    this.reasonCode,
    required this.details,
    required this.targetLabel,
    this.resultIssueId,
    this.reference,
    this.status,
    this.originalReceivedAt,
    required this.createdAt,
    this.acknowledgedAt,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['id'] = Variable<String>(id);
    map['user_id'] = Variable<String>(userId);
    map['company_id'] = Variable<String>(companyId);
    map['job_id'] = Variable<String>(jobId);
    {
      map['kind'] = Variable<String>(
        $LocalReportsTable.$converterkind.toSql(kind),
      );
    }
    if (!nullToAbsent || taskId != null) {
      map['task_id'] = Variable<String>(taskId);
    }
    if (!nullToAbsent || issueId != null) {
      map['issue_id'] = Variable<String>(issueId);
    }
    if (!nullToAbsent || requestId != null) {
      map['request_id'] = Variable<String>(requestId);
    }
    if (!nullToAbsent || reportType != null) {
      map['report_type'] = Variable<String>(reportType);
    }
    if (!nullToAbsent || reasonCode != null) {
      map['reason_code'] = Variable<String>(reasonCode);
    }
    map['details'] = Variable<String>(details);
    map['target_label'] = Variable<String>(targetLabel);
    if (!nullToAbsent || resultIssueId != null) {
      map['result_issue_id'] = Variable<String>(resultIssueId);
    }
    if (!nullToAbsent || reference != null) {
      map['reference'] = Variable<String>(reference);
    }
    if (!nullToAbsent || status != null) {
      map['status'] = Variable<String>(status);
    }
    if (!nullToAbsent || originalReceivedAt != null) {
      map['original_received_at'] = Variable<DateTime>(originalReceivedAt);
    }
    map['created_at'] = Variable<DateTime>(createdAt);
    if (!nullToAbsent || acknowledgedAt != null) {
      map['acknowledged_at'] = Variable<DateTime>(acknowledgedAt);
    }
    return map;
  }

  LocalReportsCompanion toCompanion(bool nullToAbsent) {
    return LocalReportsCompanion(
      id: Value(id),
      userId: Value(userId),
      companyId: Value(companyId),
      jobId: Value(jobId),
      kind: Value(kind),
      taskId: taskId == null && nullToAbsent
          ? const Value.absent()
          : Value(taskId),
      issueId: issueId == null && nullToAbsent
          ? const Value.absent()
          : Value(issueId),
      requestId: requestId == null && nullToAbsent
          ? const Value.absent()
          : Value(requestId),
      reportType: reportType == null && nullToAbsent
          ? const Value.absent()
          : Value(reportType),
      reasonCode: reasonCode == null && nullToAbsent
          ? const Value.absent()
          : Value(reasonCode),
      details: Value(details),
      targetLabel: Value(targetLabel),
      resultIssueId: resultIssueId == null && nullToAbsent
          ? const Value.absent()
          : Value(resultIssueId),
      reference: reference == null && nullToAbsent
          ? const Value.absent()
          : Value(reference),
      status: status == null && nullToAbsent
          ? const Value.absent()
          : Value(status),
      originalReceivedAt: originalReceivedAt == null && nullToAbsent
          ? const Value.absent()
          : Value(originalReceivedAt),
      createdAt: Value(createdAt),
      acknowledgedAt: acknowledgedAt == null && nullToAbsent
          ? const Value.absent()
          : Value(acknowledgedAt),
    );
  }

  factory LocalReport.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return LocalReport(
      id: serializer.fromJson<String>(json['id']),
      userId: serializer.fromJson<String>(json['userId']),
      companyId: serializer.fromJson<String>(json['companyId']),
      jobId: serializer.fromJson<String>(json['jobId']),
      kind: $LocalReportsTable.$converterkind.fromJson(
        serializer.fromJson<String>(json['kind']),
      ),
      taskId: serializer.fromJson<String?>(json['taskId']),
      issueId: serializer.fromJson<String?>(json['issueId']),
      requestId: serializer.fromJson<String?>(json['requestId']),
      reportType: serializer.fromJson<String?>(json['reportType']),
      reasonCode: serializer.fromJson<String?>(json['reasonCode']),
      details: serializer.fromJson<String>(json['details']),
      targetLabel: serializer.fromJson<String>(json['targetLabel']),
      resultIssueId: serializer.fromJson<String?>(json['resultIssueId']),
      reference: serializer.fromJson<String?>(json['reference']),
      status: serializer.fromJson<String?>(json['status']),
      originalReceivedAt: serializer.fromJson<DateTime?>(
        json['originalReceivedAt'],
      ),
      createdAt: serializer.fromJson<DateTime>(json['createdAt']),
      acknowledgedAt: serializer.fromJson<DateTime?>(json['acknowledgedAt']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'id': serializer.toJson<String>(id),
      'userId': serializer.toJson<String>(userId),
      'companyId': serializer.toJson<String>(companyId),
      'jobId': serializer.toJson<String>(jobId),
      'kind': serializer.toJson<String>(
        $LocalReportsTable.$converterkind.toJson(kind),
      ),
      'taskId': serializer.toJson<String?>(taskId),
      'issueId': serializer.toJson<String?>(issueId),
      'requestId': serializer.toJson<String?>(requestId),
      'reportType': serializer.toJson<String?>(reportType),
      'reasonCode': serializer.toJson<String?>(reasonCode),
      'details': serializer.toJson<String>(details),
      'targetLabel': serializer.toJson<String>(targetLabel),
      'resultIssueId': serializer.toJson<String?>(resultIssueId),
      'reference': serializer.toJson<String?>(reference),
      'status': serializer.toJson<String?>(status),
      'originalReceivedAt': serializer.toJson<DateTime?>(originalReceivedAt),
      'createdAt': serializer.toJson<DateTime>(createdAt),
      'acknowledgedAt': serializer.toJson<DateTime?>(acknowledgedAt),
    };
  }

  LocalReport copyWith({
    String? id,
    String? userId,
    String? companyId,
    String? jobId,
    LocalReportKind? kind,
    Value<String?> taskId = const Value.absent(),
    Value<String?> issueId = const Value.absent(),
    Value<String?> requestId = const Value.absent(),
    Value<String?> reportType = const Value.absent(),
    Value<String?> reasonCode = const Value.absent(),
    String? details,
    String? targetLabel,
    Value<String?> resultIssueId = const Value.absent(),
    Value<String?> reference = const Value.absent(),
    Value<String?> status = const Value.absent(),
    Value<DateTime?> originalReceivedAt = const Value.absent(),
    DateTime? createdAt,
    Value<DateTime?> acknowledgedAt = const Value.absent(),
  }) => LocalReport(
    id: id ?? this.id,
    userId: userId ?? this.userId,
    companyId: companyId ?? this.companyId,
    jobId: jobId ?? this.jobId,
    kind: kind ?? this.kind,
    taskId: taskId.present ? taskId.value : this.taskId,
    issueId: issueId.present ? issueId.value : this.issueId,
    requestId: requestId.present ? requestId.value : this.requestId,
    reportType: reportType.present ? reportType.value : this.reportType,
    reasonCode: reasonCode.present ? reasonCode.value : this.reasonCode,
    details: details ?? this.details,
    targetLabel: targetLabel ?? this.targetLabel,
    resultIssueId: resultIssueId.present
        ? resultIssueId.value
        : this.resultIssueId,
    reference: reference.present ? reference.value : this.reference,
    status: status.present ? status.value : this.status,
    originalReceivedAt: originalReceivedAt.present
        ? originalReceivedAt.value
        : this.originalReceivedAt,
    createdAt: createdAt ?? this.createdAt,
    acknowledgedAt: acknowledgedAt.present
        ? acknowledgedAt.value
        : this.acknowledgedAt,
  );
  LocalReport copyWithCompanion(LocalReportsCompanion data) {
    return LocalReport(
      id: data.id.present ? data.id.value : this.id,
      userId: data.userId.present ? data.userId.value : this.userId,
      companyId: data.companyId.present ? data.companyId.value : this.companyId,
      jobId: data.jobId.present ? data.jobId.value : this.jobId,
      kind: data.kind.present ? data.kind.value : this.kind,
      taskId: data.taskId.present ? data.taskId.value : this.taskId,
      issueId: data.issueId.present ? data.issueId.value : this.issueId,
      requestId: data.requestId.present ? data.requestId.value : this.requestId,
      reportType: data.reportType.present
          ? data.reportType.value
          : this.reportType,
      reasonCode: data.reasonCode.present
          ? data.reasonCode.value
          : this.reasonCode,
      details: data.details.present ? data.details.value : this.details,
      targetLabel: data.targetLabel.present
          ? data.targetLabel.value
          : this.targetLabel,
      resultIssueId: data.resultIssueId.present
          ? data.resultIssueId.value
          : this.resultIssueId,
      reference: data.reference.present ? data.reference.value : this.reference,
      status: data.status.present ? data.status.value : this.status,
      originalReceivedAt: data.originalReceivedAt.present
          ? data.originalReceivedAt.value
          : this.originalReceivedAt,
      createdAt: data.createdAt.present ? data.createdAt.value : this.createdAt,
      acknowledgedAt: data.acknowledgedAt.present
          ? data.acknowledgedAt.value
          : this.acknowledgedAt,
    );
  }

  @override
  String toString() {
    return (StringBuffer('LocalReport(')
          ..write('id: $id, ')
          ..write('userId: $userId, ')
          ..write('companyId: $companyId, ')
          ..write('jobId: $jobId, ')
          ..write('kind: $kind, ')
          ..write('taskId: $taskId, ')
          ..write('issueId: $issueId, ')
          ..write('requestId: $requestId, ')
          ..write('reportType: $reportType, ')
          ..write('reasonCode: $reasonCode, ')
          ..write('details: $details, ')
          ..write('targetLabel: $targetLabel, ')
          ..write('resultIssueId: $resultIssueId, ')
          ..write('reference: $reference, ')
          ..write('status: $status, ')
          ..write('originalReceivedAt: $originalReceivedAt, ')
          ..write('createdAt: $createdAt, ')
          ..write('acknowledgedAt: $acknowledgedAt')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(
    id,
    userId,
    companyId,
    jobId,
    kind,
    taskId,
    issueId,
    requestId,
    reportType,
    reasonCode,
    details,
    targetLabel,
    resultIssueId,
    reference,
    status,
    originalReceivedAt,
    createdAt,
    acknowledgedAt,
  );
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is LocalReport &&
          other.id == this.id &&
          other.userId == this.userId &&
          other.companyId == this.companyId &&
          other.jobId == this.jobId &&
          other.kind == this.kind &&
          other.taskId == this.taskId &&
          other.issueId == this.issueId &&
          other.requestId == this.requestId &&
          other.reportType == this.reportType &&
          other.reasonCode == this.reasonCode &&
          other.details == this.details &&
          other.targetLabel == this.targetLabel &&
          other.resultIssueId == this.resultIssueId &&
          other.reference == this.reference &&
          other.status == this.status &&
          other.originalReceivedAt == this.originalReceivedAt &&
          other.createdAt == this.createdAt &&
          other.acknowledgedAt == this.acknowledgedAt);
}

class LocalReportsCompanion extends UpdateCompanion<LocalReport> {
  final Value<String> id;
  final Value<String> userId;
  final Value<String> companyId;
  final Value<String> jobId;
  final Value<LocalReportKind> kind;
  final Value<String?> taskId;
  final Value<String?> issueId;
  final Value<String?> requestId;
  final Value<String?> reportType;
  final Value<String?> reasonCode;
  final Value<String> details;
  final Value<String> targetLabel;
  final Value<String?> resultIssueId;
  final Value<String?> reference;
  final Value<String?> status;
  final Value<DateTime?> originalReceivedAt;
  final Value<DateTime> createdAt;
  final Value<DateTime?> acknowledgedAt;
  final Value<int> rowid;
  const LocalReportsCompanion({
    this.id = const Value.absent(),
    this.userId = const Value.absent(),
    this.companyId = const Value.absent(),
    this.jobId = const Value.absent(),
    this.kind = const Value.absent(),
    this.taskId = const Value.absent(),
    this.issueId = const Value.absent(),
    this.requestId = const Value.absent(),
    this.reportType = const Value.absent(),
    this.reasonCode = const Value.absent(),
    this.details = const Value.absent(),
    this.targetLabel = const Value.absent(),
    this.resultIssueId = const Value.absent(),
    this.reference = const Value.absent(),
    this.status = const Value.absent(),
    this.originalReceivedAt = const Value.absent(),
    this.createdAt = const Value.absent(),
    this.acknowledgedAt = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  LocalReportsCompanion.insert({
    required String id,
    required String userId,
    required String companyId,
    required String jobId,
    required LocalReportKind kind,
    this.taskId = const Value.absent(),
    this.issueId = const Value.absent(),
    this.requestId = const Value.absent(),
    this.reportType = const Value.absent(),
    this.reasonCode = const Value.absent(),
    required String details,
    required String targetLabel,
    this.resultIssueId = const Value.absent(),
    this.reference = const Value.absent(),
    this.status = const Value.absent(),
    this.originalReceivedAt = const Value.absent(),
    required DateTime createdAt,
    this.acknowledgedAt = const Value.absent(),
    this.rowid = const Value.absent(),
  }) : id = Value(id),
       userId = Value(userId),
       companyId = Value(companyId),
       jobId = Value(jobId),
       kind = Value(kind),
       details = Value(details),
       targetLabel = Value(targetLabel),
       createdAt = Value(createdAt);
  static Insertable<LocalReport> custom({
    Expression<String>? id,
    Expression<String>? userId,
    Expression<String>? companyId,
    Expression<String>? jobId,
    Expression<String>? kind,
    Expression<String>? taskId,
    Expression<String>? issueId,
    Expression<String>? requestId,
    Expression<String>? reportType,
    Expression<String>? reasonCode,
    Expression<String>? details,
    Expression<String>? targetLabel,
    Expression<String>? resultIssueId,
    Expression<String>? reference,
    Expression<String>? status,
    Expression<DateTime>? originalReceivedAt,
    Expression<DateTime>? createdAt,
    Expression<DateTime>? acknowledgedAt,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (id != null) 'id': id,
      if (userId != null) 'user_id': userId,
      if (companyId != null) 'company_id': companyId,
      if (jobId != null) 'job_id': jobId,
      if (kind != null) 'kind': kind,
      if (taskId != null) 'task_id': taskId,
      if (issueId != null) 'issue_id': issueId,
      if (requestId != null) 'request_id': requestId,
      if (reportType != null) 'report_type': reportType,
      if (reasonCode != null) 'reason_code': reasonCode,
      if (details != null) 'details': details,
      if (targetLabel != null) 'target_label': targetLabel,
      if (resultIssueId != null) 'result_issue_id': resultIssueId,
      if (reference != null) 'reference': reference,
      if (status != null) 'status': status,
      if (originalReceivedAt != null)
        'original_received_at': originalReceivedAt,
      if (createdAt != null) 'created_at': createdAt,
      if (acknowledgedAt != null) 'acknowledged_at': acknowledgedAt,
      if (rowid != null) 'rowid': rowid,
    });
  }

  LocalReportsCompanion copyWith({
    Value<String>? id,
    Value<String>? userId,
    Value<String>? companyId,
    Value<String>? jobId,
    Value<LocalReportKind>? kind,
    Value<String?>? taskId,
    Value<String?>? issueId,
    Value<String?>? requestId,
    Value<String?>? reportType,
    Value<String?>? reasonCode,
    Value<String>? details,
    Value<String>? targetLabel,
    Value<String?>? resultIssueId,
    Value<String?>? reference,
    Value<String?>? status,
    Value<DateTime?>? originalReceivedAt,
    Value<DateTime>? createdAt,
    Value<DateTime?>? acknowledgedAt,
    Value<int>? rowid,
  }) {
    return LocalReportsCompanion(
      id: id ?? this.id,
      userId: userId ?? this.userId,
      companyId: companyId ?? this.companyId,
      jobId: jobId ?? this.jobId,
      kind: kind ?? this.kind,
      taskId: taskId ?? this.taskId,
      issueId: issueId ?? this.issueId,
      requestId: requestId ?? this.requestId,
      reportType: reportType ?? this.reportType,
      reasonCode: reasonCode ?? this.reasonCode,
      details: details ?? this.details,
      targetLabel: targetLabel ?? this.targetLabel,
      resultIssueId: resultIssueId ?? this.resultIssueId,
      reference: reference ?? this.reference,
      status: status ?? this.status,
      originalReceivedAt: originalReceivedAt ?? this.originalReceivedAt,
      createdAt: createdAt ?? this.createdAt,
      acknowledgedAt: acknowledgedAt ?? this.acknowledgedAt,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (id.present) {
      map['id'] = Variable<String>(id.value);
    }
    if (userId.present) {
      map['user_id'] = Variable<String>(userId.value);
    }
    if (companyId.present) {
      map['company_id'] = Variable<String>(companyId.value);
    }
    if (jobId.present) {
      map['job_id'] = Variable<String>(jobId.value);
    }
    if (kind.present) {
      map['kind'] = Variable<String>(
        $LocalReportsTable.$converterkind.toSql(kind.value),
      );
    }
    if (taskId.present) {
      map['task_id'] = Variable<String>(taskId.value);
    }
    if (issueId.present) {
      map['issue_id'] = Variable<String>(issueId.value);
    }
    if (requestId.present) {
      map['request_id'] = Variable<String>(requestId.value);
    }
    if (reportType.present) {
      map['report_type'] = Variable<String>(reportType.value);
    }
    if (reasonCode.present) {
      map['reason_code'] = Variable<String>(reasonCode.value);
    }
    if (details.present) {
      map['details'] = Variable<String>(details.value);
    }
    if (targetLabel.present) {
      map['target_label'] = Variable<String>(targetLabel.value);
    }
    if (resultIssueId.present) {
      map['result_issue_id'] = Variable<String>(resultIssueId.value);
    }
    if (reference.present) {
      map['reference'] = Variable<String>(reference.value);
    }
    if (status.present) {
      map['status'] = Variable<String>(status.value);
    }
    if (originalReceivedAt.present) {
      map['original_received_at'] = Variable<DateTime>(
        originalReceivedAt.value,
      );
    }
    if (createdAt.present) {
      map['created_at'] = Variable<DateTime>(createdAt.value);
    }
    if (acknowledgedAt.present) {
      map['acknowledged_at'] = Variable<DateTime>(acknowledgedAt.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('LocalReportsCompanion(')
          ..write('id: $id, ')
          ..write('userId: $userId, ')
          ..write('companyId: $companyId, ')
          ..write('jobId: $jobId, ')
          ..write('kind: $kind, ')
          ..write('taskId: $taskId, ')
          ..write('issueId: $issueId, ')
          ..write('requestId: $requestId, ')
          ..write('reportType: $reportType, ')
          ..write('reasonCode: $reasonCode, ')
          ..write('details: $details, ')
          ..write('targetLabel: $targetLabel, ')
          ..write('resultIssueId: $resultIssueId, ')
          ..write('reference: $reference, ')
          ..write('status: $status, ')
          ..write('originalReceivedAt: $originalReceivedAt, ')
          ..write('createdAt: $createdAt, ')
          ..write('acknowledgedAt: $acknowledgedAt, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $LocalDocumentsTable extends LocalDocuments
    with TableInfo<$LocalDocumentsTable, LocalDocument> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $LocalDocumentsTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _idMeta = const VerificationMeta('id');
  @override
  late final GeneratedColumn<String> id = GeneratedColumn<String>(
    'id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _userIdMeta = const VerificationMeta('userId');
  @override
  late final GeneratedColumn<String> userId = GeneratedColumn<String>(
    'user_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _companyIdMeta = const VerificationMeta(
    'companyId',
  );
  @override
  late final GeneratedColumn<String> companyId = GeneratedColumn<String>(
    'company_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _jobIdMeta = const VerificationMeta('jobId');
  @override
  late final GeneratedColumn<String> jobId = GeneratedColumn<String>(
    'job_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _jobNumberMeta = const VerificationMeta(
    'jobNumber',
  );
  @override
  late final GeneratedColumn<String> jobNumber = GeneratedColumn<String>(
    'job_number',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _taskIdMeta = const VerificationMeta('taskId');
  @override
  late final GeneratedColumn<String> taskId = GeneratedColumn<String>(
    'task_id',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  @override
  late final GeneratedColumnWithTypeConverter<LocalDocumentState, String>
  state = GeneratedColumn<String>(
    'state',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  ).withConverter<LocalDocumentState>($LocalDocumentsTable.$converterstate);
  static const VerificationMeta _docGroupMeta = const VerificationMeta(
    'docGroup',
  );
  @override
  late final GeneratedColumn<String> docGroup = GeneratedColumn<String>(
    'doc_group',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _fileNameMeta = const VerificationMeta(
    'fileName',
  );
  @override
  late final GeneratedColumn<String> fileName = GeneratedColumn<String>(
    'file_name',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _mimeTypeMeta = const VerificationMeta(
    'mimeType',
  );
  @override
  late final GeneratedColumn<String> mimeType = GeneratedColumn<String>(
    'mime_type',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _sizeBytesMeta = const VerificationMeta(
    'sizeBytes',
  );
  @override
  late final GeneratedColumn<int> sizeBytes = GeneratedColumn<int>(
    'size_bytes',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _sha256Meta = const VerificationMeta('sha256');
  @override
  late final GeneratedColumn<String> sha256 = GeneratedColumn<String>(
    'sha256',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _vaultFileMeta = const VerificationMeta(
    'vaultFile',
  );
  @override
  late final GeneratedColumn<String> vaultFile = GeneratedColumn<String>(
    'vault_file',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _certificateReferenceMeta =
      const VerificationMeta('certificateReference');
  @override
  late final GeneratedColumn<String> certificateReference =
      GeneratedColumn<String>(
        'certificate_reference',
        aliasedName,
        true,
        type: DriftSqlType.string,
        requiredDuringInsert: false,
      );
  static const VerificationMeta _issueDateMeta = const VerificationMeta(
    'issueDate',
  );
  @override
  late final GeneratedColumn<String> issueDate = GeneratedColumn<String>(
    'issue_date',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _serverDocumentIdMeta = const VerificationMeta(
    'serverDocumentId',
  );
  @override
  late final GeneratedColumn<String> serverDocumentId = GeneratedColumn<String>(
    'server_document_id',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _resultJsonMeta = const VerificationMeta(
    'resultJson',
  );
  @override
  late final GeneratedColumn<String> resultJson = GeneratedColumn<String>(
    'result_json',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _duplicateJsonMeta = const VerificationMeta(
    'duplicateJson',
  );
  @override
  late final GeneratedColumn<String> duplicateJson = GeneratedColumn<String>(
    'duplicate_json',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _createdAtMeta = const VerificationMeta(
    'createdAt',
  );
  @override
  late final GeneratedColumn<DateTime> createdAt = GeneratedColumn<DateTime>(
    'created_at',
    aliasedName,
    false,
    type: DriftSqlType.dateTime,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _updatedAtMeta = const VerificationMeta(
    'updatedAt',
  );
  @override
  late final GeneratedColumn<DateTime> updatedAt = GeneratedColumn<DateTime>(
    'updated_at',
    aliasedName,
    false,
    type: DriftSqlType.dateTime,
    requiredDuringInsert: true,
  );
  @override
  List<GeneratedColumn> get $columns => [
    id,
    userId,
    companyId,
    jobId,
    jobNumber,
    taskId,
    state,
    docGroup,
    fileName,
    mimeType,
    sizeBytes,
    sha256,
    vaultFile,
    certificateReference,
    issueDate,
    serverDocumentId,
    resultJson,
    duplicateJson,
    createdAt,
    updatedAt,
  ];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'local_documents';
  @override
  VerificationContext validateIntegrity(
    Insertable<LocalDocument> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('id')) {
      context.handle(_idMeta, id.isAcceptableOrUnknown(data['id']!, _idMeta));
    } else if (isInserting) {
      context.missing(_idMeta);
    }
    if (data.containsKey('user_id')) {
      context.handle(
        _userIdMeta,
        userId.isAcceptableOrUnknown(data['user_id']!, _userIdMeta),
      );
    } else if (isInserting) {
      context.missing(_userIdMeta);
    }
    if (data.containsKey('company_id')) {
      context.handle(
        _companyIdMeta,
        companyId.isAcceptableOrUnknown(data['company_id']!, _companyIdMeta),
      );
    } else if (isInserting) {
      context.missing(_companyIdMeta);
    }
    if (data.containsKey('job_id')) {
      context.handle(
        _jobIdMeta,
        jobId.isAcceptableOrUnknown(data['job_id']!, _jobIdMeta),
      );
    } else if (isInserting) {
      context.missing(_jobIdMeta);
    }
    if (data.containsKey('job_number')) {
      context.handle(
        _jobNumberMeta,
        jobNumber.isAcceptableOrUnknown(data['job_number']!, _jobNumberMeta),
      );
    } else if (isInserting) {
      context.missing(_jobNumberMeta);
    }
    if (data.containsKey('task_id')) {
      context.handle(
        _taskIdMeta,
        taskId.isAcceptableOrUnknown(data['task_id']!, _taskIdMeta),
      );
    }
    if (data.containsKey('doc_group')) {
      context.handle(
        _docGroupMeta,
        docGroup.isAcceptableOrUnknown(data['doc_group']!, _docGroupMeta),
      );
    }
    if (data.containsKey('file_name')) {
      context.handle(
        _fileNameMeta,
        fileName.isAcceptableOrUnknown(data['file_name']!, _fileNameMeta),
      );
    } else if (isInserting) {
      context.missing(_fileNameMeta);
    }
    if (data.containsKey('mime_type')) {
      context.handle(
        _mimeTypeMeta,
        mimeType.isAcceptableOrUnknown(data['mime_type']!, _mimeTypeMeta),
      );
    } else if (isInserting) {
      context.missing(_mimeTypeMeta);
    }
    if (data.containsKey('size_bytes')) {
      context.handle(
        _sizeBytesMeta,
        sizeBytes.isAcceptableOrUnknown(data['size_bytes']!, _sizeBytesMeta),
      );
    } else if (isInserting) {
      context.missing(_sizeBytesMeta);
    }
    if (data.containsKey('sha256')) {
      context.handle(
        _sha256Meta,
        sha256.isAcceptableOrUnknown(data['sha256']!, _sha256Meta),
      );
    } else if (isInserting) {
      context.missing(_sha256Meta);
    }
    if (data.containsKey('vault_file')) {
      context.handle(
        _vaultFileMeta,
        vaultFile.isAcceptableOrUnknown(data['vault_file']!, _vaultFileMeta),
      );
    }
    if (data.containsKey('certificate_reference')) {
      context.handle(
        _certificateReferenceMeta,
        certificateReference.isAcceptableOrUnknown(
          data['certificate_reference']!,
          _certificateReferenceMeta,
        ),
      );
    }
    if (data.containsKey('issue_date')) {
      context.handle(
        _issueDateMeta,
        issueDate.isAcceptableOrUnknown(data['issue_date']!, _issueDateMeta),
      );
    }
    if (data.containsKey('server_document_id')) {
      context.handle(
        _serverDocumentIdMeta,
        serverDocumentId.isAcceptableOrUnknown(
          data['server_document_id']!,
          _serverDocumentIdMeta,
        ),
      );
    }
    if (data.containsKey('result_json')) {
      context.handle(
        _resultJsonMeta,
        resultJson.isAcceptableOrUnknown(data['result_json']!, _resultJsonMeta),
      );
    }
    if (data.containsKey('duplicate_json')) {
      context.handle(
        _duplicateJsonMeta,
        duplicateJson.isAcceptableOrUnknown(
          data['duplicate_json']!,
          _duplicateJsonMeta,
        ),
      );
    }
    if (data.containsKey('created_at')) {
      context.handle(
        _createdAtMeta,
        createdAt.isAcceptableOrUnknown(data['created_at']!, _createdAtMeta),
      );
    } else if (isInserting) {
      context.missing(_createdAtMeta);
    }
    if (data.containsKey('updated_at')) {
      context.handle(
        _updatedAtMeta,
        updatedAt.isAcceptableOrUnknown(data['updated_at']!, _updatedAtMeta),
      );
    } else if (isInserting) {
      context.missing(_updatedAtMeta);
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {id};
  @override
  LocalDocument map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return LocalDocument(
      id: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}id'],
      )!,
      userId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}user_id'],
      )!,
      companyId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}company_id'],
      )!,
      jobId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}job_id'],
      )!,
      jobNumber: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}job_number'],
      )!,
      taskId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}task_id'],
      ),
      state: $LocalDocumentsTable.$converterstate.fromSql(
        attachedDatabase.typeMapping.read(
          DriftSqlType.string,
          data['${effectivePrefix}state'],
        )!,
      ),
      docGroup: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}doc_group'],
      ),
      fileName: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}file_name'],
      )!,
      mimeType: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}mime_type'],
      )!,
      sizeBytes: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}size_bytes'],
      )!,
      sha256: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}sha256'],
      )!,
      vaultFile: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}vault_file'],
      ),
      certificateReference: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}certificate_reference'],
      ),
      issueDate: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}issue_date'],
      ),
      serverDocumentId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}server_document_id'],
      ),
      resultJson: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}result_json'],
      ),
      duplicateJson: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}duplicate_json'],
      ),
      createdAt: attachedDatabase.typeMapping.read(
        DriftSqlType.dateTime,
        data['${effectivePrefix}created_at'],
      )!,
      updatedAt: attachedDatabase.typeMapping.read(
        DriftSqlType.dateTime,
        data['${effectivePrefix}updated_at'],
      )!,
    );
  }

  @override
  $LocalDocumentsTable createAlias(String alias) {
    return $LocalDocumentsTable(attachedDatabase, alias);
  }

  static JsonTypeConverter2<LocalDocumentState, String, String>
  $converterstate = const EnumNameConverter<LocalDocumentState>(
    LocalDocumentState.values,
  );
}

class LocalDocument extends DataClass implements Insertable<LocalDocument> {
  /// Client id (UUID v4), also the idempotency key.
  final String id;
  final String userId;
  final String companyId;
  final String jobId;
  final String jobNumber;
  final String? taskId;
  final LocalDocumentState state;

  /// `coes` or `other`; null until the form is sent.
  final String? docGroup;
  final String fileName;
  final String mimeType;
  final int sizeBytes;
  final String sha256;

  /// Encrypted copy in the originals vault; null once the server verified it.
  final String? vaultFile;
  final String? certificateReference;

  /// `yyyy-MM-dd`.
  final String? issueDate;
  final String? serverDocumentId;

  /// `FieldDocumentRegistered`, once acknowledged.
  final String? resultJson;

  /// `DUPLICATE_FILE` details of the server.
  final String? duplicateJson;
  final DateTime createdAt;
  final DateTime updatedAt;
  const LocalDocument({
    required this.id,
    required this.userId,
    required this.companyId,
    required this.jobId,
    required this.jobNumber,
    this.taskId,
    required this.state,
    this.docGroup,
    required this.fileName,
    required this.mimeType,
    required this.sizeBytes,
    required this.sha256,
    this.vaultFile,
    this.certificateReference,
    this.issueDate,
    this.serverDocumentId,
    this.resultJson,
    this.duplicateJson,
    required this.createdAt,
    required this.updatedAt,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['id'] = Variable<String>(id);
    map['user_id'] = Variable<String>(userId);
    map['company_id'] = Variable<String>(companyId);
    map['job_id'] = Variable<String>(jobId);
    map['job_number'] = Variable<String>(jobNumber);
    if (!nullToAbsent || taskId != null) {
      map['task_id'] = Variable<String>(taskId);
    }
    {
      map['state'] = Variable<String>(
        $LocalDocumentsTable.$converterstate.toSql(state),
      );
    }
    if (!nullToAbsent || docGroup != null) {
      map['doc_group'] = Variable<String>(docGroup);
    }
    map['file_name'] = Variable<String>(fileName);
    map['mime_type'] = Variable<String>(mimeType);
    map['size_bytes'] = Variable<int>(sizeBytes);
    map['sha256'] = Variable<String>(sha256);
    if (!nullToAbsent || vaultFile != null) {
      map['vault_file'] = Variable<String>(vaultFile);
    }
    if (!nullToAbsent || certificateReference != null) {
      map['certificate_reference'] = Variable<String>(certificateReference);
    }
    if (!nullToAbsent || issueDate != null) {
      map['issue_date'] = Variable<String>(issueDate);
    }
    if (!nullToAbsent || serverDocumentId != null) {
      map['server_document_id'] = Variable<String>(serverDocumentId);
    }
    if (!nullToAbsent || resultJson != null) {
      map['result_json'] = Variable<String>(resultJson);
    }
    if (!nullToAbsent || duplicateJson != null) {
      map['duplicate_json'] = Variable<String>(duplicateJson);
    }
    map['created_at'] = Variable<DateTime>(createdAt);
    map['updated_at'] = Variable<DateTime>(updatedAt);
    return map;
  }

  LocalDocumentsCompanion toCompanion(bool nullToAbsent) {
    return LocalDocumentsCompanion(
      id: Value(id),
      userId: Value(userId),
      companyId: Value(companyId),
      jobId: Value(jobId),
      jobNumber: Value(jobNumber),
      taskId: taskId == null && nullToAbsent
          ? const Value.absent()
          : Value(taskId),
      state: Value(state),
      docGroup: docGroup == null && nullToAbsent
          ? const Value.absent()
          : Value(docGroup),
      fileName: Value(fileName),
      mimeType: Value(mimeType),
      sizeBytes: Value(sizeBytes),
      sha256: Value(sha256),
      vaultFile: vaultFile == null && nullToAbsent
          ? const Value.absent()
          : Value(vaultFile),
      certificateReference: certificateReference == null && nullToAbsent
          ? const Value.absent()
          : Value(certificateReference),
      issueDate: issueDate == null && nullToAbsent
          ? const Value.absent()
          : Value(issueDate),
      serverDocumentId: serverDocumentId == null && nullToAbsent
          ? const Value.absent()
          : Value(serverDocumentId),
      resultJson: resultJson == null && nullToAbsent
          ? const Value.absent()
          : Value(resultJson),
      duplicateJson: duplicateJson == null && nullToAbsent
          ? const Value.absent()
          : Value(duplicateJson),
      createdAt: Value(createdAt),
      updatedAt: Value(updatedAt),
    );
  }

  factory LocalDocument.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return LocalDocument(
      id: serializer.fromJson<String>(json['id']),
      userId: serializer.fromJson<String>(json['userId']),
      companyId: serializer.fromJson<String>(json['companyId']),
      jobId: serializer.fromJson<String>(json['jobId']),
      jobNumber: serializer.fromJson<String>(json['jobNumber']),
      taskId: serializer.fromJson<String?>(json['taskId']),
      state: $LocalDocumentsTable.$converterstate.fromJson(
        serializer.fromJson<String>(json['state']),
      ),
      docGroup: serializer.fromJson<String?>(json['docGroup']),
      fileName: serializer.fromJson<String>(json['fileName']),
      mimeType: serializer.fromJson<String>(json['mimeType']),
      sizeBytes: serializer.fromJson<int>(json['sizeBytes']),
      sha256: serializer.fromJson<String>(json['sha256']),
      vaultFile: serializer.fromJson<String?>(json['vaultFile']),
      certificateReference: serializer.fromJson<String?>(
        json['certificateReference'],
      ),
      issueDate: serializer.fromJson<String?>(json['issueDate']),
      serverDocumentId: serializer.fromJson<String?>(json['serverDocumentId']),
      resultJson: serializer.fromJson<String?>(json['resultJson']),
      duplicateJson: serializer.fromJson<String?>(json['duplicateJson']),
      createdAt: serializer.fromJson<DateTime>(json['createdAt']),
      updatedAt: serializer.fromJson<DateTime>(json['updatedAt']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'id': serializer.toJson<String>(id),
      'userId': serializer.toJson<String>(userId),
      'companyId': serializer.toJson<String>(companyId),
      'jobId': serializer.toJson<String>(jobId),
      'jobNumber': serializer.toJson<String>(jobNumber),
      'taskId': serializer.toJson<String?>(taskId),
      'state': serializer.toJson<String>(
        $LocalDocumentsTable.$converterstate.toJson(state),
      ),
      'docGroup': serializer.toJson<String?>(docGroup),
      'fileName': serializer.toJson<String>(fileName),
      'mimeType': serializer.toJson<String>(mimeType),
      'sizeBytes': serializer.toJson<int>(sizeBytes),
      'sha256': serializer.toJson<String>(sha256),
      'vaultFile': serializer.toJson<String?>(vaultFile),
      'certificateReference': serializer.toJson<String?>(certificateReference),
      'issueDate': serializer.toJson<String?>(issueDate),
      'serverDocumentId': serializer.toJson<String?>(serverDocumentId),
      'resultJson': serializer.toJson<String?>(resultJson),
      'duplicateJson': serializer.toJson<String?>(duplicateJson),
      'createdAt': serializer.toJson<DateTime>(createdAt),
      'updatedAt': serializer.toJson<DateTime>(updatedAt),
    };
  }

  LocalDocument copyWith({
    String? id,
    String? userId,
    String? companyId,
    String? jobId,
    String? jobNumber,
    Value<String?> taskId = const Value.absent(),
    LocalDocumentState? state,
    Value<String?> docGroup = const Value.absent(),
    String? fileName,
    String? mimeType,
    int? sizeBytes,
    String? sha256,
    Value<String?> vaultFile = const Value.absent(),
    Value<String?> certificateReference = const Value.absent(),
    Value<String?> issueDate = const Value.absent(),
    Value<String?> serverDocumentId = const Value.absent(),
    Value<String?> resultJson = const Value.absent(),
    Value<String?> duplicateJson = const Value.absent(),
    DateTime? createdAt,
    DateTime? updatedAt,
  }) => LocalDocument(
    id: id ?? this.id,
    userId: userId ?? this.userId,
    companyId: companyId ?? this.companyId,
    jobId: jobId ?? this.jobId,
    jobNumber: jobNumber ?? this.jobNumber,
    taskId: taskId.present ? taskId.value : this.taskId,
    state: state ?? this.state,
    docGroup: docGroup.present ? docGroup.value : this.docGroup,
    fileName: fileName ?? this.fileName,
    mimeType: mimeType ?? this.mimeType,
    sizeBytes: sizeBytes ?? this.sizeBytes,
    sha256: sha256 ?? this.sha256,
    vaultFile: vaultFile.present ? vaultFile.value : this.vaultFile,
    certificateReference: certificateReference.present
        ? certificateReference.value
        : this.certificateReference,
    issueDate: issueDate.present ? issueDate.value : this.issueDate,
    serverDocumentId: serverDocumentId.present
        ? serverDocumentId.value
        : this.serverDocumentId,
    resultJson: resultJson.present ? resultJson.value : this.resultJson,
    duplicateJson: duplicateJson.present
        ? duplicateJson.value
        : this.duplicateJson,
    createdAt: createdAt ?? this.createdAt,
    updatedAt: updatedAt ?? this.updatedAt,
  );
  LocalDocument copyWithCompanion(LocalDocumentsCompanion data) {
    return LocalDocument(
      id: data.id.present ? data.id.value : this.id,
      userId: data.userId.present ? data.userId.value : this.userId,
      companyId: data.companyId.present ? data.companyId.value : this.companyId,
      jobId: data.jobId.present ? data.jobId.value : this.jobId,
      jobNumber: data.jobNumber.present ? data.jobNumber.value : this.jobNumber,
      taskId: data.taskId.present ? data.taskId.value : this.taskId,
      state: data.state.present ? data.state.value : this.state,
      docGroup: data.docGroup.present ? data.docGroup.value : this.docGroup,
      fileName: data.fileName.present ? data.fileName.value : this.fileName,
      mimeType: data.mimeType.present ? data.mimeType.value : this.mimeType,
      sizeBytes: data.sizeBytes.present ? data.sizeBytes.value : this.sizeBytes,
      sha256: data.sha256.present ? data.sha256.value : this.sha256,
      vaultFile: data.vaultFile.present ? data.vaultFile.value : this.vaultFile,
      certificateReference: data.certificateReference.present
          ? data.certificateReference.value
          : this.certificateReference,
      issueDate: data.issueDate.present ? data.issueDate.value : this.issueDate,
      serverDocumentId: data.serverDocumentId.present
          ? data.serverDocumentId.value
          : this.serverDocumentId,
      resultJson: data.resultJson.present
          ? data.resultJson.value
          : this.resultJson,
      duplicateJson: data.duplicateJson.present
          ? data.duplicateJson.value
          : this.duplicateJson,
      createdAt: data.createdAt.present ? data.createdAt.value : this.createdAt,
      updatedAt: data.updatedAt.present ? data.updatedAt.value : this.updatedAt,
    );
  }

  @override
  String toString() {
    return (StringBuffer('LocalDocument(')
          ..write('id: $id, ')
          ..write('userId: $userId, ')
          ..write('companyId: $companyId, ')
          ..write('jobId: $jobId, ')
          ..write('jobNumber: $jobNumber, ')
          ..write('taskId: $taskId, ')
          ..write('state: $state, ')
          ..write('docGroup: $docGroup, ')
          ..write('fileName: $fileName, ')
          ..write('mimeType: $mimeType, ')
          ..write('sizeBytes: $sizeBytes, ')
          ..write('sha256: $sha256, ')
          ..write('vaultFile: $vaultFile, ')
          ..write('certificateReference: $certificateReference, ')
          ..write('issueDate: $issueDate, ')
          ..write('serverDocumentId: $serverDocumentId, ')
          ..write('resultJson: $resultJson, ')
          ..write('duplicateJson: $duplicateJson, ')
          ..write('createdAt: $createdAt, ')
          ..write('updatedAt: $updatedAt')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(
    id,
    userId,
    companyId,
    jobId,
    jobNumber,
    taskId,
    state,
    docGroup,
    fileName,
    mimeType,
    sizeBytes,
    sha256,
    vaultFile,
    certificateReference,
    issueDate,
    serverDocumentId,
    resultJson,
    duplicateJson,
    createdAt,
    updatedAt,
  );
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is LocalDocument &&
          other.id == this.id &&
          other.userId == this.userId &&
          other.companyId == this.companyId &&
          other.jobId == this.jobId &&
          other.jobNumber == this.jobNumber &&
          other.taskId == this.taskId &&
          other.state == this.state &&
          other.docGroup == this.docGroup &&
          other.fileName == this.fileName &&
          other.mimeType == this.mimeType &&
          other.sizeBytes == this.sizeBytes &&
          other.sha256 == this.sha256 &&
          other.vaultFile == this.vaultFile &&
          other.certificateReference == this.certificateReference &&
          other.issueDate == this.issueDate &&
          other.serverDocumentId == this.serverDocumentId &&
          other.resultJson == this.resultJson &&
          other.duplicateJson == this.duplicateJson &&
          other.createdAt == this.createdAt &&
          other.updatedAt == this.updatedAt);
}

class LocalDocumentsCompanion extends UpdateCompanion<LocalDocument> {
  final Value<String> id;
  final Value<String> userId;
  final Value<String> companyId;
  final Value<String> jobId;
  final Value<String> jobNumber;
  final Value<String?> taskId;
  final Value<LocalDocumentState> state;
  final Value<String?> docGroup;
  final Value<String> fileName;
  final Value<String> mimeType;
  final Value<int> sizeBytes;
  final Value<String> sha256;
  final Value<String?> vaultFile;
  final Value<String?> certificateReference;
  final Value<String?> issueDate;
  final Value<String?> serverDocumentId;
  final Value<String?> resultJson;
  final Value<String?> duplicateJson;
  final Value<DateTime> createdAt;
  final Value<DateTime> updatedAt;
  final Value<int> rowid;
  const LocalDocumentsCompanion({
    this.id = const Value.absent(),
    this.userId = const Value.absent(),
    this.companyId = const Value.absent(),
    this.jobId = const Value.absent(),
    this.jobNumber = const Value.absent(),
    this.taskId = const Value.absent(),
    this.state = const Value.absent(),
    this.docGroup = const Value.absent(),
    this.fileName = const Value.absent(),
    this.mimeType = const Value.absent(),
    this.sizeBytes = const Value.absent(),
    this.sha256 = const Value.absent(),
    this.vaultFile = const Value.absent(),
    this.certificateReference = const Value.absent(),
    this.issueDate = const Value.absent(),
    this.serverDocumentId = const Value.absent(),
    this.resultJson = const Value.absent(),
    this.duplicateJson = const Value.absent(),
    this.createdAt = const Value.absent(),
    this.updatedAt = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  LocalDocumentsCompanion.insert({
    required String id,
    required String userId,
    required String companyId,
    required String jobId,
    required String jobNumber,
    this.taskId = const Value.absent(),
    required LocalDocumentState state,
    this.docGroup = const Value.absent(),
    required String fileName,
    required String mimeType,
    required int sizeBytes,
    required String sha256,
    this.vaultFile = const Value.absent(),
    this.certificateReference = const Value.absent(),
    this.issueDate = const Value.absent(),
    this.serverDocumentId = const Value.absent(),
    this.resultJson = const Value.absent(),
    this.duplicateJson = const Value.absent(),
    required DateTime createdAt,
    required DateTime updatedAt,
    this.rowid = const Value.absent(),
  }) : id = Value(id),
       userId = Value(userId),
       companyId = Value(companyId),
       jobId = Value(jobId),
       jobNumber = Value(jobNumber),
       state = Value(state),
       fileName = Value(fileName),
       mimeType = Value(mimeType),
       sizeBytes = Value(sizeBytes),
       sha256 = Value(sha256),
       createdAt = Value(createdAt),
       updatedAt = Value(updatedAt);
  static Insertable<LocalDocument> custom({
    Expression<String>? id,
    Expression<String>? userId,
    Expression<String>? companyId,
    Expression<String>? jobId,
    Expression<String>? jobNumber,
    Expression<String>? taskId,
    Expression<String>? state,
    Expression<String>? docGroup,
    Expression<String>? fileName,
    Expression<String>? mimeType,
    Expression<int>? sizeBytes,
    Expression<String>? sha256,
    Expression<String>? vaultFile,
    Expression<String>? certificateReference,
    Expression<String>? issueDate,
    Expression<String>? serverDocumentId,
    Expression<String>? resultJson,
    Expression<String>? duplicateJson,
    Expression<DateTime>? createdAt,
    Expression<DateTime>? updatedAt,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (id != null) 'id': id,
      if (userId != null) 'user_id': userId,
      if (companyId != null) 'company_id': companyId,
      if (jobId != null) 'job_id': jobId,
      if (jobNumber != null) 'job_number': jobNumber,
      if (taskId != null) 'task_id': taskId,
      if (state != null) 'state': state,
      if (docGroup != null) 'doc_group': docGroup,
      if (fileName != null) 'file_name': fileName,
      if (mimeType != null) 'mime_type': mimeType,
      if (sizeBytes != null) 'size_bytes': sizeBytes,
      if (sha256 != null) 'sha256': sha256,
      if (vaultFile != null) 'vault_file': vaultFile,
      if (certificateReference != null)
        'certificate_reference': certificateReference,
      if (issueDate != null) 'issue_date': issueDate,
      if (serverDocumentId != null) 'server_document_id': serverDocumentId,
      if (resultJson != null) 'result_json': resultJson,
      if (duplicateJson != null) 'duplicate_json': duplicateJson,
      if (createdAt != null) 'created_at': createdAt,
      if (updatedAt != null) 'updated_at': updatedAt,
      if (rowid != null) 'rowid': rowid,
    });
  }

  LocalDocumentsCompanion copyWith({
    Value<String>? id,
    Value<String>? userId,
    Value<String>? companyId,
    Value<String>? jobId,
    Value<String>? jobNumber,
    Value<String?>? taskId,
    Value<LocalDocumentState>? state,
    Value<String?>? docGroup,
    Value<String>? fileName,
    Value<String>? mimeType,
    Value<int>? sizeBytes,
    Value<String>? sha256,
    Value<String?>? vaultFile,
    Value<String?>? certificateReference,
    Value<String?>? issueDate,
    Value<String?>? serverDocumentId,
    Value<String?>? resultJson,
    Value<String?>? duplicateJson,
    Value<DateTime>? createdAt,
    Value<DateTime>? updatedAt,
    Value<int>? rowid,
  }) {
    return LocalDocumentsCompanion(
      id: id ?? this.id,
      userId: userId ?? this.userId,
      companyId: companyId ?? this.companyId,
      jobId: jobId ?? this.jobId,
      jobNumber: jobNumber ?? this.jobNumber,
      taskId: taskId ?? this.taskId,
      state: state ?? this.state,
      docGroup: docGroup ?? this.docGroup,
      fileName: fileName ?? this.fileName,
      mimeType: mimeType ?? this.mimeType,
      sizeBytes: sizeBytes ?? this.sizeBytes,
      sha256: sha256 ?? this.sha256,
      vaultFile: vaultFile ?? this.vaultFile,
      certificateReference: certificateReference ?? this.certificateReference,
      issueDate: issueDate ?? this.issueDate,
      serverDocumentId: serverDocumentId ?? this.serverDocumentId,
      resultJson: resultJson ?? this.resultJson,
      duplicateJson: duplicateJson ?? this.duplicateJson,
      createdAt: createdAt ?? this.createdAt,
      updatedAt: updatedAt ?? this.updatedAt,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (id.present) {
      map['id'] = Variable<String>(id.value);
    }
    if (userId.present) {
      map['user_id'] = Variable<String>(userId.value);
    }
    if (companyId.present) {
      map['company_id'] = Variable<String>(companyId.value);
    }
    if (jobId.present) {
      map['job_id'] = Variable<String>(jobId.value);
    }
    if (jobNumber.present) {
      map['job_number'] = Variable<String>(jobNumber.value);
    }
    if (taskId.present) {
      map['task_id'] = Variable<String>(taskId.value);
    }
    if (state.present) {
      map['state'] = Variable<String>(
        $LocalDocumentsTable.$converterstate.toSql(state.value),
      );
    }
    if (docGroup.present) {
      map['doc_group'] = Variable<String>(docGroup.value);
    }
    if (fileName.present) {
      map['file_name'] = Variable<String>(fileName.value);
    }
    if (mimeType.present) {
      map['mime_type'] = Variable<String>(mimeType.value);
    }
    if (sizeBytes.present) {
      map['size_bytes'] = Variable<int>(sizeBytes.value);
    }
    if (sha256.present) {
      map['sha256'] = Variable<String>(sha256.value);
    }
    if (vaultFile.present) {
      map['vault_file'] = Variable<String>(vaultFile.value);
    }
    if (certificateReference.present) {
      map['certificate_reference'] = Variable<String>(
        certificateReference.value,
      );
    }
    if (issueDate.present) {
      map['issue_date'] = Variable<String>(issueDate.value);
    }
    if (serverDocumentId.present) {
      map['server_document_id'] = Variable<String>(serverDocumentId.value);
    }
    if (resultJson.present) {
      map['result_json'] = Variable<String>(resultJson.value);
    }
    if (duplicateJson.present) {
      map['duplicate_json'] = Variable<String>(duplicateJson.value);
    }
    if (createdAt.present) {
      map['created_at'] = Variable<DateTime>(createdAt.value);
    }
    if (updatedAt.present) {
      map['updated_at'] = Variable<DateTime>(updatedAt.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('LocalDocumentsCompanion(')
          ..write('id: $id, ')
          ..write('userId: $userId, ')
          ..write('companyId: $companyId, ')
          ..write('jobId: $jobId, ')
          ..write('jobNumber: $jobNumber, ')
          ..write('taskId: $taskId, ')
          ..write('state: $state, ')
          ..write('docGroup: $docGroup, ')
          ..write('fileName: $fileName, ')
          ..write('mimeType: $mimeType, ')
          ..write('sizeBytes: $sizeBytes, ')
          ..write('sha256: $sha256, ')
          ..write('vaultFile: $vaultFile, ')
          ..write('certificateReference: $certificateReference, ')
          ..write('issueDate: $issueDate, ')
          ..write('serverDocumentId: $serverDocumentId, ')
          ..write('resultJson: $resultJson, ')
          ..write('duplicateJson: $duplicateJson, ')
          ..write('createdAt: $createdAt, ')
          ..write('updatedAt: $updatedAt, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $PendingActionsTable extends PendingActions
    with TableInfo<$PendingActionsTable, PendingAction> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $PendingActionsTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _idMeta = const VerificationMeta('id');
  @override
  late final GeneratedColumn<String> id = GeneratedColumn<String>(
    'id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _userIdMeta = const VerificationMeta('userId');
  @override
  late final GeneratedColumn<String> userId = GeneratedColumn<String>(
    'user_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _companyIdMeta = const VerificationMeta(
    'companyId',
  );
  @override
  late final GeneratedColumn<String> companyId = GeneratedColumn<String>(
    'company_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _actionMeta = const VerificationMeta('action');
  @override
  late final GeneratedColumn<String> action = GeneratedColumn<String>(
    'action',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _subjectIdMeta = const VerificationMeta(
    'subjectId',
  );
  @override
  late final GeneratedColumn<String> subjectId = GeneratedColumn<String>(
    'subject_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _createdAtMeta = const VerificationMeta(
    'createdAt',
  );
  @override
  late final GeneratedColumn<DateTime> createdAt = GeneratedColumn<DateTime>(
    'created_at',
    aliasedName,
    false,
    type: DriftSqlType.dateTime,
    requiredDuringInsert: true,
  );
  @override
  List<GeneratedColumn> get $columns => [
    id,
    userId,
    companyId,
    action,
    subjectId,
    createdAt,
  ];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'pending_actions';
  @override
  VerificationContext validateIntegrity(
    Insertable<PendingAction> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('id')) {
      context.handle(_idMeta, id.isAcceptableOrUnknown(data['id']!, _idMeta));
    } else if (isInserting) {
      context.missing(_idMeta);
    }
    if (data.containsKey('user_id')) {
      context.handle(
        _userIdMeta,
        userId.isAcceptableOrUnknown(data['user_id']!, _userIdMeta),
      );
    } else if (isInserting) {
      context.missing(_userIdMeta);
    }
    if (data.containsKey('company_id')) {
      context.handle(
        _companyIdMeta,
        companyId.isAcceptableOrUnknown(data['company_id']!, _companyIdMeta),
      );
    } else if (isInserting) {
      context.missing(_companyIdMeta);
    }
    if (data.containsKey('action')) {
      context.handle(
        _actionMeta,
        action.isAcceptableOrUnknown(data['action']!, _actionMeta),
      );
    } else if (isInserting) {
      context.missing(_actionMeta);
    }
    if (data.containsKey('subject_id')) {
      context.handle(
        _subjectIdMeta,
        subjectId.isAcceptableOrUnknown(data['subject_id']!, _subjectIdMeta),
      );
    } else if (isInserting) {
      context.missing(_subjectIdMeta);
    }
    if (data.containsKey('created_at')) {
      context.handle(
        _createdAtMeta,
        createdAt.isAcceptableOrUnknown(data['created_at']!, _createdAtMeta),
      );
    } else if (isInserting) {
      context.missing(_createdAtMeta);
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {
    userId,
    companyId,
    action,
    subjectId,
  };
  @override
  PendingAction map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return PendingAction(
      id: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}id'],
      )!,
      userId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}user_id'],
      )!,
      companyId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}company_id'],
      )!,
      action: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}action'],
      )!,
      subjectId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}subject_id'],
      )!,
      createdAt: attachedDatabase.typeMapping.read(
        DriftSqlType.dateTime,
        data['${effectivePrefix}created_at'],
      )!,
    );
  }

  @override
  $PendingActionsTable createAlias(String alias) {
    return $PendingActionsTable(attachedDatabase, alias);
  }
}

class PendingAction extends DataClass implements Insertable<PendingAction> {
  final String id;
  final String userId;
  final String companyId;

  /// `FieldAction.name`.
  final String action;

  /// Issue, signature request or job the action is about.
  final String subjectId;
  final DateTime createdAt;
  const PendingAction({
    required this.id,
    required this.userId,
    required this.companyId,
    required this.action,
    required this.subjectId,
    required this.createdAt,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['id'] = Variable<String>(id);
    map['user_id'] = Variable<String>(userId);
    map['company_id'] = Variable<String>(companyId);
    map['action'] = Variable<String>(action);
    map['subject_id'] = Variable<String>(subjectId);
    map['created_at'] = Variable<DateTime>(createdAt);
    return map;
  }

  PendingActionsCompanion toCompanion(bool nullToAbsent) {
    return PendingActionsCompanion(
      id: Value(id),
      userId: Value(userId),
      companyId: Value(companyId),
      action: Value(action),
      subjectId: Value(subjectId),
      createdAt: Value(createdAt),
    );
  }

  factory PendingAction.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return PendingAction(
      id: serializer.fromJson<String>(json['id']),
      userId: serializer.fromJson<String>(json['userId']),
      companyId: serializer.fromJson<String>(json['companyId']),
      action: serializer.fromJson<String>(json['action']),
      subjectId: serializer.fromJson<String>(json['subjectId']),
      createdAt: serializer.fromJson<DateTime>(json['createdAt']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'id': serializer.toJson<String>(id),
      'userId': serializer.toJson<String>(userId),
      'companyId': serializer.toJson<String>(companyId),
      'action': serializer.toJson<String>(action),
      'subjectId': serializer.toJson<String>(subjectId),
      'createdAt': serializer.toJson<DateTime>(createdAt),
    };
  }

  PendingAction copyWith({
    String? id,
    String? userId,
    String? companyId,
    String? action,
    String? subjectId,
    DateTime? createdAt,
  }) => PendingAction(
    id: id ?? this.id,
    userId: userId ?? this.userId,
    companyId: companyId ?? this.companyId,
    action: action ?? this.action,
    subjectId: subjectId ?? this.subjectId,
    createdAt: createdAt ?? this.createdAt,
  );
  PendingAction copyWithCompanion(PendingActionsCompanion data) {
    return PendingAction(
      id: data.id.present ? data.id.value : this.id,
      userId: data.userId.present ? data.userId.value : this.userId,
      companyId: data.companyId.present ? data.companyId.value : this.companyId,
      action: data.action.present ? data.action.value : this.action,
      subjectId: data.subjectId.present ? data.subjectId.value : this.subjectId,
      createdAt: data.createdAt.present ? data.createdAt.value : this.createdAt,
    );
  }

  @override
  String toString() {
    return (StringBuffer('PendingAction(')
          ..write('id: $id, ')
          ..write('userId: $userId, ')
          ..write('companyId: $companyId, ')
          ..write('action: $action, ')
          ..write('subjectId: $subjectId, ')
          ..write('createdAt: $createdAt')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode =>
      Object.hash(id, userId, companyId, action, subjectId, createdAt);
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is PendingAction &&
          other.id == this.id &&
          other.userId == this.userId &&
          other.companyId == this.companyId &&
          other.action == this.action &&
          other.subjectId == this.subjectId &&
          other.createdAt == this.createdAt);
}

class PendingActionsCompanion extends UpdateCompanion<PendingAction> {
  final Value<String> id;
  final Value<String> userId;
  final Value<String> companyId;
  final Value<String> action;
  final Value<String> subjectId;
  final Value<DateTime> createdAt;
  final Value<int> rowid;
  const PendingActionsCompanion({
    this.id = const Value.absent(),
    this.userId = const Value.absent(),
    this.companyId = const Value.absent(),
    this.action = const Value.absent(),
    this.subjectId = const Value.absent(),
    this.createdAt = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  PendingActionsCompanion.insert({
    required String id,
    required String userId,
    required String companyId,
    required String action,
    required String subjectId,
    required DateTime createdAt,
    this.rowid = const Value.absent(),
  }) : id = Value(id),
       userId = Value(userId),
       companyId = Value(companyId),
       action = Value(action),
       subjectId = Value(subjectId),
       createdAt = Value(createdAt);
  static Insertable<PendingAction> custom({
    Expression<String>? id,
    Expression<String>? userId,
    Expression<String>? companyId,
    Expression<String>? action,
    Expression<String>? subjectId,
    Expression<DateTime>? createdAt,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (id != null) 'id': id,
      if (userId != null) 'user_id': userId,
      if (companyId != null) 'company_id': companyId,
      if (action != null) 'action': action,
      if (subjectId != null) 'subject_id': subjectId,
      if (createdAt != null) 'created_at': createdAt,
      if (rowid != null) 'rowid': rowid,
    });
  }

  PendingActionsCompanion copyWith({
    Value<String>? id,
    Value<String>? userId,
    Value<String>? companyId,
    Value<String>? action,
    Value<String>? subjectId,
    Value<DateTime>? createdAt,
    Value<int>? rowid,
  }) {
    return PendingActionsCompanion(
      id: id ?? this.id,
      userId: userId ?? this.userId,
      companyId: companyId ?? this.companyId,
      action: action ?? this.action,
      subjectId: subjectId ?? this.subjectId,
      createdAt: createdAt ?? this.createdAt,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (id.present) {
      map['id'] = Variable<String>(id.value);
    }
    if (userId.present) {
      map['user_id'] = Variable<String>(userId.value);
    }
    if (companyId.present) {
      map['company_id'] = Variable<String>(companyId.value);
    }
    if (action.present) {
      map['action'] = Variable<String>(action.value);
    }
    if (subjectId.present) {
      map['subject_id'] = Variable<String>(subjectId.value);
    }
    if (createdAt.present) {
      map['created_at'] = Variable<DateTime>(createdAt.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('PendingActionsCompanion(')
          ..write('id: $id, ')
          ..write('userId: $userId, ')
          ..write('companyId: $companyId, ')
          ..write('action: $action, ')
          ..write('subjectId: $subjectId, ')
          ..write('createdAt: $createdAt, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $CaptureQueueItemsTable extends CaptureQueueItems
    with TableInfo<$CaptureQueueItemsTable, QueueItem> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $CaptureQueueItemsTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _idMeta = const VerificationMeta('id');
  @override
  late final GeneratedColumn<String> id = GeneratedColumn<String>(
    'id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _userIdMeta = const VerificationMeta('userId');
  @override
  late final GeneratedColumn<String> userId = GeneratedColumn<String>(
    'user_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _companyIdMeta = const VerificationMeta(
    'companyId',
  );
  @override
  late final GeneratedColumn<String> companyId = GeneratedColumn<String>(
    'company_id',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _kindMeta = const VerificationMeta('kind');
  @override
  late final GeneratedColumn<String> kind = GeneratedColumn<String>(
    'kind',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _labelMeta = const VerificationMeta('label');
  @override
  late final GeneratedColumn<String> label = GeneratedColumn<String>(
    'label',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _jobIdMeta = const VerificationMeta('jobId');
  @override
  late final GeneratedColumn<String> jobId = GeneratedColumn<String>(
    'job_id',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _jobNumberMeta = const VerificationMeta(
    'jobNumber',
  );
  @override
  late final GeneratedColumn<String> jobNumber = GeneratedColumn<String>(
    'job_number',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _taskIdMeta = const VerificationMeta('taskId');
  @override
  late final GeneratedColumn<String> taskId = GeneratedColumn<String>(
    'task_id',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _dependsOnIdMeta = const VerificationMeta(
    'dependsOnId',
  );
  @override
  late final GeneratedColumn<String> dependsOnId = GeneratedColumn<String>(
    'depends_on_id',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _methodMeta = const VerificationMeta('method');
  @override
  late final GeneratedColumn<String> method = GeneratedColumn<String>(
    'method',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _pathMeta = const VerificationMeta('path');
  @override
  late final GeneratedColumn<String> path = GeneratedColumn<String>(
    'path',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _payloadJsonMeta = const VerificationMeta(
    'payloadJson',
  );
  @override
  late final GeneratedColumn<String> payloadJson = GeneratedColumn<String>(
    'payload_json',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _filePathMeta = const VerificationMeta(
    'filePath',
  );
  @override
  late final GeneratedColumn<String> filePath = GeneratedColumn<String>(
    'file_path',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _sha256Meta = const VerificationMeta('sha256');
  @override
  late final GeneratedColumn<String> sha256 = GeneratedColumn<String>(
    'sha256',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _sizeBytesMeta = const VerificationMeta(
    'sizeBytes',
  );
  @override
  late final GeneratedColumn<int> sizeBytes = GeneratedColumn<int>(
    'size_bytes',
    aliasedName,
    true,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
  );
  @override
  late final GeneratedColumnWithTypeConverter<QueueItemState, String> state =
      GeneratedColumn<String>(
        'state',
        aliasedName,
        false,
        type: DriftSqlType.string,
        requiredDuringInsert: true,
      ).withConverter<QueueItemState>($CaptureQueueItemsTable.$converterstate);
  static const VerificationMeta _attemptsMeta = const VerificationMeta(
    'attempts',
  );
  @override
  late final GeneratedColumn<int> attempts = GeneratedColumn<int>(
    'attempts',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
    defaultValue: const Constant(0),
  );
  static const VerificationMeta _nextAttemptAtMeta = const VerificationMeta(
    'nextAttemptAt',
  );
  @override
  late final GeneratedColumn<DateTime> nextAttemptAt =
      GeneratedColumn<DateTime>(
        'next_attempt_at',
        aliasedName,
        true,
        type: DriftSqlType.dateTime,
        requiredDuringInsert: false,
      );
  static const VerificationMeta _lastErrorCodeMeta = const VerificationMeta(
    'lastErrorCode',
  );
  @override
  late final GeneratedColumn<String> lastErrorCode = GeneratedColumn<String>(
    'last_error_code',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _lastErrorMessageMeta = const VerificationMeta(
    'lastErrorMessage',
  );
  @override
  late final GeneratedColumn<String> lastErrorMessage = GeneratedColumn<String>(
    'last_error_message',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _reviewReasonMeta = const VerificationMeta(
    'reviewReason',
  );
  @override
  late final GeneratedColumn<String> reviewReason = GeneratedColumn<String>(
    'review_reason',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _progressMeta = const VerificationMeta(
    'progress',
  );
  @override
  late final GeneratedColumn<double> progress = GeneratedColumn<double>(
    'progress',
    aliasedName,
    false,
    type: DriftSqlType.double,
    requiredDuringInsert: false,
    defaultValue: const Constant(0),
  );
  static const VerificationMeta _uploadIdMeta = const VerificationMeta(
    'uploadId',
  );
  @override
  late final GeneratedColumn<String> uploadId = GeneratedColumn<String>(
    'upload_id',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _priorityMeta = const VerificationMeta(
    'priority',
  );
  @override
  late final GeneratedColumn<int> priority = GeneratedColumn<int>(
    'priority',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
    defaultValue: const Constant(100),
  );
  static const VerificationMeta _capturedAtMeta = const VerificationMeta(
    'capturedAt',
  );
  @override
  late final GeneratedColumn<DateTime> capturedAt = GeneratedColumn<DateTime>(
    'captured_at',
    aliasedName,
    true,
    type: DriftSqlType.dateTime,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _createdAtMeta = const VerificationMeta(
    'createdAt',
  );
  @override
  late final GeneratedColumn<DateTime> createdAt = GeneratedColumn<DateTime>(
    'created_at',
    aliasedName,
    false,
    type: DriftSqlType.dateTime,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _updatedAtMeta = const VerificationMeta(
    'updatedAt',
  );
  @override
  late final GeneratedColumn<DateTime> updatedAt = GeneratedColumn<DateTime>(
    'updated_at',
    aliasedName,
    false,
    type: DriftSqlType.dateTime,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _syncedAtMeta = const VerificationMeta(
    'syncedAt',
  );
  @override
  late final GeneratedColumn<DateTime> syncedAt = GeneratedColumn<DateTime>(
    'synced_at',
    aliasedName,
    true,
    type: DriftSqlType.dateTime,
    requiredDuringInsert: false,
  );
  @override
  List<GeneratedColumn> get $columns => [
    id,
    userId,
    companyId,
    kind,
    label,
    jobId,
    jobNumber,
    taskId,
    dependsOnId,
    method,
    path,
    payloadJson,
    filePath,
    sha256,
    sizeBytes,
    state,
    attempts,
    nextAttemptAt,
    lastErrorCode,
    lastErrorMessage,
    reviewReason,
    progress,
    uploadId,
    priority,
    capturedAt,
    createdAt,
    updatedAt,
    syncedAt,
  ];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'capture_queue_items';
  @override
  VerificationContext validateIntegrity(
    Insertable<QueueItem> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('id')) {
      context.handle(_idMeta, id.isAcceptableOrUnknown(data['id']!, _idMeta));
    } else if (isInserting) {
      context.missing(_idMeta);
    }
    if (data.containsKey('user_id')) {
      context.handle(
        _userIdMeta,
        userId.isAcceptableOrUnknown(data['user_id']!, _userIdMeta),
      );
    } else if (isInserting) {
      context.missing(_userIdMeta);
    }
    if (data.containsKey('company_id')) {
      context.handle(
        _companyIdMeta,
        companyId.isAcceptableOrUnknown(data['company_id']!, _companyIdMeta),
      );
    }
    if (data.containsKey('kind')) {
      context.handle(
        _kindMeta,
        kind.isAcceptableOrUnknown(data['kind']!, _kindMeta),
      );
    } else if (isInserting) {
      context.missing(_kindMeta);
    }
    if (data.containsKey('label')) {
      context.handle(
        _labelMeta,
        label.isAcceptableOrUnknown(data['label']!, _labelMeta),
      );
    } else if (isInserting) {
      context.missing(_labelMeta);
    }
    if (data.containsKey('job_id')) {
      context.handle(
        _jobIdMeta,
        jobId.isAcceptableOrUnknown(data['job_id']!, _jobIdMeta),
      );
    }
    if (data.containsKey('job_number')) {
      context.handle(
        _jobNumberMeta,
        jobNumber.isAcceptableOrUnknown(data['job_number']!, _jobNumberMeta),
      );
    }
    if (data.containsKey('task_id')) {
      context.handle(
        _taskIdMeta,
        taskId.isAcceptableOrUnknown(data['task_id']!, _taskIdMeta),
      );
    }
    if (data.containsKey('depends_on_id')) {
      context.handle(
        _dependsOnIdMeta,
        dependsOnId.isAcceptableOrUnknown(
          data['depends_on_id']!,
          _dependsOnIdMeta,
        ),
      );
    }
    if (data.containsKey('method')) {
      context.handle(
        _methodMeta,
        method.isAcceptableOrUnknown(data['method']!, _methodMeta),
      );
    } else if (isInserting) {
      context.missing(_methodMeta);
    }
    if (data.containsKey('path')) {
      context.handle(
        _pathMeta,
        path.isAcceptableOrUnknown(data['path']!, _pathMeta),
      );
    } else if (isInserting) {
      context.missing(_pathMeta);
    }
    if (data.containsKey('payload_json')) {
      context.handle(
        _payloadJsonMeta,
        payloadJson.isAcceptableOrUnknown(
          data['payload_json']!,
          _payloadJsonMeta,
        ),
      );
    }
    if (data.containsKey('file_path')) {
      context.handle(
        _filePathMeta,
        filePath.isAcceptableOrUnknown(data['file_path']!, _filePathMeta),
      );
    }
    if (data.containsKey('sha256')) {
      context.handle(
        _sha256Meta,
        sha256.isAcceptableOrUnknown(data['sha256']!, _sha256Meta),
      );
    }
    if (data.containsKey('size_bytes')) {
      context.handle(
        _sizeBytesMeta,
        sizeBytes.isAcceptableOrUnknown(data['size_bytes']!, _sizeBytesMeta),
      );
    }
    if (data.containsKey('attempts')) {
      context.handle(
        _attemptsMeta,
        attempts.isAcceptableOrUnknown(data['attempts']!, _attemptsMeta),
      );
    }
    if (data.containsKey('next_attempt_at')) {
      context.handle(
        _nextAttemptAtMeta,
        nextAttemptAt.isAcceptableOrUnknown(
          data['next_attempt_at']!,
          _nextAttemptAtMeta,
        ),
      );
    }
    if (data.containsKey('last_error_code')) {
      context.handle(
        _lastErrorCodeMeta,
        lastErrorCode.isAcceptableOrUnknown(
          data['last_error_code']!,
          _lastErrorCodeMeta,
        ),
      );
    }
    if (data.containsKey('last_error_message')) {
      context.handle(
        _lastErrorMessageMeta,
        lastErrorMessage.isAcceptableOrUnknown(
          data['last_error_message']!,
          _lastErrorMessageMeta,
        ),
      );
    }
    if (data.containsKey('review_reason')) {
      context.handle(
        _reviewReasonMeta,
        reviewReason.isAcceptableOrUnknown(
          data['review_reason']!,
          _reviewReasonMeta,
        ),
      );
    }
    if (data.containsKey('progress')) {
      context.handle(
        _progressMeta,
        progress.isAcceptableOrUnknown(data['progress']!, _progressMeta),
      );
    }
    if (data.containsKey('upload_id')) {
      context.handle(
        _uploadIdMeta,
        uploadId.isAcceptableOrUnknown(data['upload_id']!, _uploadIdMeta),
      );
    }
    if (data.containsKey('priority')) {
      context.handle(
        _priorityMeta,
        priority.isAcceptableOrUnknown(data['priority']!, _priorityMeta),
      );
    }
    if (data.containsKey('captured_at')) {
      context.handle(
        _capturedAtMeta,
        capturedAt.isAcceptableOrUnknown(data['captured_at']!, _capturedAtMeta),
      );
    }
    if (data.containsKey('created_at')) {
      context.handle(
        _createdAtMeta,
        createdAt.isAcceptableOrUnknown(data['created_at']!, _createdAtMeta),
      );
    } else if (isInserting) {
      context.missing(_createdAtMeta);
    }
    if (data.containsKey('updated_at')) {
      context.handle(
        _updatedAtMeta,
        updatedAt.isAcceptableOrUnknown(data['updated_at']!, _updatedAtMeta),
      );
    } else if (isInserting) {
      context.missing(_updatedAtMeta);
    }
    if (data.containsKey('synced_at')) {
      context.handle(
        _syncedAtMeta,
        syncedAt.isAcceptableOrUnknown(data['synced_at']!, _syncedAtMeta),
      );
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {id};
  @override
  QueueItem map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return QueueItem(
      id: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}id'],
      )!,
      userId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}user_id'],
      )!,
      companyId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}company_id'],
      ),
      kind: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}kind'],
      )!,
      label: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}label'],
      )!,
      jobId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}job_id'],
      ),
      jobNumber: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}job_number'],
      ),
      taskId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}task_id'],
      ),
      dependsOnId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}depends_on_id'],
      ),
      method: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}method'],
      )!,
      path: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}path'],
      )!,
      payloadJson: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}payload_json'],
      ),
      filePath: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}file_path'],
      ),
      sha256: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}sha256'],
      ),
      sizeBytes: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}size_bytes'],
      ),
      state: $CaptureQueueItemsTable.$converterstate.fromSql(
        attachedDatabase.typeMapping.read(
          DriftSqlType.string,
          data['${effectivePrefix}state'],
        )!,
      ),
      attempts: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}attempts'],
      )!,
      nextAttemptAt: attachedDatabase.typeMapping.read(
        DriftSqlType.dateTime,
        data['${effectivePrefix}next_attempt_at'],
      ),
      lastErrorCode: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}last_error_code'],
      ),
      lastErrorMessage: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}last_error_message'],
      ),
      reviewReason: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}review_reason'],
      ),
      progress: attachedDatabase.typeMapping.read(
        DriftSqlType.double,
        data['${effectivePrefix}progress'],
      )!,
      uploadId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}upload_id'],
      ),
      priority: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}priority'],
      )!,
      capturedAt: attachedDatabase.typeMapping.read(
        DriftSqlType.dateTime,
        data['${effectivePrefix}captured_at'],
      ),
      createdAt: attachedDatabase.typeMapping.read(
        DriftSqlType.dateTime,
        data['${effectivePrefix}created_at'],
      )!,
      updatedAt: attachedDatabase.typeMapping.read(
        DriftSqlType.dateTime,
        data['${effectivePrefix}updated_at'],
      )!,
      syncedAt: attachedDatabase.typeMapping.read(
        DriftSqlType.dateTime,
        data['${effectivePrefix}synced_at'],
      ),
    );
  }

  @override
  $CaptureQueueItemsTable createAlias(String alias) {
    return $CaptureQueueItemsTable(attachedDatabase, alias);
  }

  static JsonTypeConverter2<QueueItemState, String, String> $converterstate =
      const EnumNameConverter<QueueItemState>(QueueItemState.values);
}

class QueueItem extends DataClass implements Insertable<QueueItem> {
  /// Client id (UUID v4); also sent as the `Idempotency-Key`.
  final String id;
  final String userId;
  final String? companyId;

  /// Handler key, e.g. `consent.location_notice`.
  final String kind;

  /// Display label for the Sync centre.
  final String label;
  final String? jobId;
  final String? jobNumber;
  final String? taskId;

  /// Item that must sync first (e.g. the asset before its serial).
  final String? dependsOnId;
  final String method;
  final String path;
  final String? payloadJson;

  /// Encrypted file for media items.
  final String? filePath;
  final String? sha256;
  final int? sizeBytes;
  final QueueItemState state;
  final int attempts;
  final DateTime? nextAttemptAt;
  final String? lastErrorCode;
  final String? lastErrorMessage;

  /// Set when the server acknowledged the item but keeps it for restricted
  /// review (HTTP 202, e.g. `job_version_changed`): shown as "Held for review".
  final String? reviewReason;

  /// Upload progress 0–1 for media items.
  final double progress;

  /// Server upload session for resumable uploads.
  final String? uploadId;

  /// Lower numbers go first.
  final int priority;

  /// Original capture time (never changed by retries).
  final DateTime? capturedAt;
  final DateTime createdAt;
  final DateTime updatedAt;
  final DateTime? syncedAt;
  const QueueItem({
    required this.id,
    required this.userId,
    this.companyId,
    required this.kind,
    required this.label,
    this.jobId,
    this.jobNumber,
    this.taskId,
    this.dependsOnId,
    required this.method,
    required this.path,
    this.payloadJson,
    this.filePath,
    this.sha256,
    this.sizeBytes,
    required this.state,
    required this.attempts,
    this.nextAttemptAt,
    this.lastErrorCode,
    this.lastErrorMessage,
    this.reviewReason,
    required this.progress,
    this.uploadId,
    required this.priority,
    this.capturedAt,
    required this.createdAt,
    required this.updatedAt,
    this.syncedAt,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['id'] = Variable<String>(id);
    map['user_id'] = Variable<String>(userId);
    if (!nullToAbsent || companyId != null) {
      map['company_id'] = Variable<String>(companyId);
    }
    map['kind'] = Variable<String>(kind);
    map['label'] = Variable<String>(label);
    if (!nullToAbsent || jobId != null) {
      map['job_id'] = Variable<String>(jobId);
    }
    if (!nullToAbsent || jobNumber != null) {
      map['job_number'] = Variable<String>(jobNumber);
    }
    if (!nullToAbsent || taskId != null) {
      map['task_id'] = Variable<String>(taskId);
    }
    if (!nullToAbsent || dependsOnId != null) {
      map['depends_on_id'] = Variable<String>(dependsOnId);
    }
    map['method'] = Variable<String>(method);
    map['path'] = Variable<String>(path);
    if (!nullToAbsent || payloadJson != null) {
      map['payload_json'] = Variable<String>(payloadJson);
    }
    if (!nullToAbsent || filePath != null) {
      map['file_path'] = Variable<String>(filePath);
    }
    if (!nullToAbsent || sha256 != null) {
      map['sha256'] = Variable<String>(sha256);
    }
    if (!nullToAbsent || sizeBytes != null) {
      map['size_bytes'] = Variable<int>(sizeBytes);
    }
    {
      map['state'] = Variable<String>(
        $CaptureQueueItemsTable.$converterstate.toSql(state),
      );
    }
    map['attempts'] = Variable<int>(attempts);
    if (!nullToAbsent || nextAttemptAt != null) {
      map['next_attempt_at'] = Variable<DateTime>(nextAttemptAt);
    }
    if (!nullToAbsent || lastErrorCode != null) {
      map['last_error_code'] = Variable<String>(lastErrorCode);
    }
    if (!nullToAbsent || lastErrorMessage != null) {
      map['last_error_message'] = Variable<String>(lastErrorMessage);
    }
    if (!nullToAbsent || reviewReason != null) {
      map['review_reason'] = Variable<String>(reviewReason);
    }
    map['progress'] = Variable<double>(progress);
    if (!nullToAbsent || uploadId != null) {
      map['upload_id'] = Variable<String>(uploadId);
    }
    map['priority'] = Variable<int>(priority);
    if (!nullToAbsent || capturedAt != null) {
      map['captured_at'] = Variable<DateTime>(capturedAt);
    }
    map['created_at'] = Variable<DateTime>(createdAt);
    map['updated_at'] = Variable<DateTime>(updatedAt);
    if (!nullToAbsent || syncedAt != null) {
      map['synced_at'] = Variable<DateTime>(syncedAt);
    }
    return map;
  }

  CaptureQueueItemsCompanion toCompanion(bool nullToAbsent) {
    return CaptureQueueItemsCompanion(
      id: Value(id),
      userId: Value(userId),
      companyId: companyId == null && nullToAbsent
          ? const Value.absent()
          : Value(companyId),
      kind: Value(kind),
      label: Value(label),
      jobId: jobId == null && nullToAbsent
          ? const Value.absent()
          : Value(jobId),
      jobNumber: jobNumber == null && nullToAbsent
          ? const Value.absent()
          : Value(jobNumber),
      taskId: taskId == null && nullToAbsent
          ? const Value.absent()
          : Value(taskId),
      dependsOnId: dependsOnId == null && nullToAbsent
          ? const Value.absent()
          : Value(dependsOnId),
      method: Value(method),
      path: Value(path),
      payloadJson: payloadJson == null && nullToAbsent
          ? const Value.absent()
          : Value(payloadJson),
      filePath: filePath == null && nullToAbsent
          ? const Value.absent()
          : Value(filePath),
      sha256: sha256 == null && nullToAbsent
          ? const Value.absent()
          : Value(sha256),
      sizeBytes: sizeBytes == null && nullToAbsent
          ? const Value.absent()
          : Value(sizeBytes),
      state: Value(state),
      attempts: Value(attempts),
      nextAttemptAt: nextAttemptAt == null && nullToAbsent
          ? const Value.absent()
          : Value(nextAttemptAt),
      lastErrorCode: lastErrorCode == null && nullToAbsent
          ? const Value.absent()
          : Value(lastErrorCode),
      lastErrorMessage: lastErrorMessage == null && nullToAbsent
          ? const Value.absent()
          : Value(lastErrorMessage),
      reviewReason: reviewReason == null && nullToAbsent
          ? const Value.absent()
          : Value(reviewReason),
      progress: Value(progress),
      uploadId: uploadId == null && nullToAbsent
          ? const Value.absent()
          : Value(uploadId),
      priority: Value(priority),
      capturedAt: capturedAt == null && nullToAbsent
          ? const Value.absent()
          : Value(capturedAt),
      createdAt: Value(createdAt),
      updatedAt: Value(updatedAt),
      syncedAt: syncedAt == null && nullToAbsent
          ? const Value.absent()
          : Value(syncedAt),
    );
  }

  factory QueueItem.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return QueueItem(
      id: serializer.fromJson<String>(json['id']),
      userId: serializer.fromJson<String>(json['userId']),
      companyId: serializer.fromJson<String?>(json['companyId']),
      kind: serializer.fromJson<String>(json['kind']),
      label: serializer.fromJson<String>(json['label']),
      jobId: serializer.fromJson<String?>(json['jobId']),
      jobNumber: serializer.fromJson<String?>(json['jobNumber']),
      taskId: serializer.fromJson<String?>(json['taskId']),
      dependsOnId: serializer.fromJson<String?>(json['dependsOnId']),
      method: serializer.fromJson<String>(json['method']),
      path: serializer.fromJson<String>(json['path']),
      payloadJson: serializer.fromJson<String?>(json['payloadJson']),
      filePath: serializer.fromJson<String?>(json['filePath']),
      sha256: serializer.fromJson<String?>(json['sha256']),
      sizeBytes: serializer.fromJson<int?>(json['sizeBytes']),
      state: $CaptureQueueItemsTable.$converterstate.fromJson(
        serializer.fromJson<String>(json['state']),
      ),
      attempts: serializer.fromJson<int>(json['attempts']),
      nextAttemptAt: serializer.fromJson<DateTime?>(json['nextAttemptAt']),
      lastErrorCode: serializer.fromJson<String?>(json['lastErrorCode']),
      lastErrorMessage: serializer.fromJson<String?>(json['lastErrorMessage']),
      reviewReason: serializer.fromJson<String?>(json['reviewReason']),
      progress: serializer.fromJson<double>(json['progress']),
      uploadId: serializer.fromJson<String?>(json['uploadId']),
      priority: serializer.fromJson<int>(json['priority']),
      capturedAt: serializer.fromJson<DateTime?>(json['capturedAt']),
      createdAt: serializer.fromJson<DateTime>(json['createdAt']),
      updatedAt: serializer.fromJson<DateTime>(json['updatedAt']),
      syncedAt: serializer.fromJson<DateTime?>(json['syncedAt']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'id': serializer.toJson<String>(id),
      'userId': serializer.toJson<String>(userId),
      'companyId': serializer.toJson<String?>(companyId),
      'kind': serializer.toJson<String>(kind),
      'label': serializer.toJson<String>(label),
      'jobId': serializer.toJson<String?>(jobId),
      'jobNumber': serializer.toJson<String?>(jobNumber),
      'taskId': serializer.toJson<String?>(taskId),
      'dependsOnId': serializer.toJson<String?>(dependsOnId),
      'method': serializer.toJson<String>(method),
      'path': serializer.toJson<String>(path),
      'payloadJson': serializer.toJson<String?>(payloadJson),
      'filePath': serializer.toJson<String?>(filePath),
      'sha256': serializer.toJson<String?>(sha256),
      'sizeBytes': serializer.toJson<int?>(sizeBytes),
      'state': serializer.toJson<String>(
        $CaptureQueueItemsTable.$converterstate.toJson(state),
      ),
      'attempts': serializer.toJson<int>(attempts),
      'nextAttemptAt': serializer.toJson<DateTime?>(nextAttemptAt),
      'lastErrorCode': serializer.toJson<String?>(lastErrorCode),
      'lastErrorMessage': serializer.toJson<String?>(lastErrorMessage),
      'reviewReason': serializer.toJson<String?>(reviewReason),
      'progress': serializer.toJson<double>(progress),
      'uploadId': serializer.toJson<String?>(uploadId),
      'priority': serializer.toJson<int>(priority),
      'capturedAt': serializer.toJson<DateTime?>(capturedAt),
      'createdAt': serializer.toJson<DateTime>(createdAt),
      'updatedAt': serializer.toJson<DateTime>(updatedAt),
      'syncedAt': serializer.toJson<DateTime?>(syncedAt),
    };
  }

  QueueItem copyWith({
    String? id,
    String? userId,
    Value<String?> companyId = const Value.absent(),
    String? kind,
    String? label,
    Value<String?> jobId = const Value.absent(),
    Value<String?> jobNumber = const Value.absent(),
    Value<String?> taskId = const Value.absent(),
    Value<String?> dependsOnId = const Value.absent(),
    String? method,
    String? path,
    Value<String?> payloadJson = const Value.absent(),
    Value<String?> filePath = const Value.absent(),
    Value<String?> sha256 = const Value.absent(),
    Value<int?> sizeBytes = const Value.absent(),
    QueueItemState? state,
    int? attempts,
    Value<DateTime?> nextAttemptAt = const Value.absent(),
    Value<String?> lastErrorCode = const Value.absent(),
    Value<String?> lastErrorMessage = const Value.absent(),
    Value<String?> reviewReason = const Value.absent(),
    double? progress,
    Value<String?> uploadId = const Value.absent(),
    int? priority,
    Value<DateTime?> capturedAt = const Value.absent(),
    DateTime? createdAt,
    DateTime? updatedAt,
    Value<DateTime?> syncedAt = const Value.absent(),
  }) => QueueItem(
    id: id ?? this.id,
    userId: userId ?? this.userId,
    companyId: companyId.present ? companyId.value : this.companyId,
    kind: kind ?? this.kind,
    label: label ?? this.label,
    jobId: jobId.present ? jobId.value : this.jobId,
    jobNumber: jobNumber.present ? jobNumber.value : this.jobNumber,
    taskId: taskId.present ? taskId.value : this.taskId,
    dependsOnId: dependsOnId.present ? dependsOnId.value : this.dependsOnId,
    method: method ?? this.method,
    path: path ?? this.path,
    payloadJson: payloadJson.present ? payloadJson.value : this.payloadJson,
    filePath: filePath.present ? filePath.value : this.filePath,
    sha256: sha256.present ? sha256.value : this.sha256,
    sizeBytes: sizeBytes.present ? sizeBytes.value : this.sizeBytes,
    state: state ?? this.state,
    attempts: attempts ?? this.attempts,
    nextAttemptAt: nextAttemptAt.present
        ? nextAttemptAt.value
        : this.nextAttemptAt,
    lastErrorCode: lastErrorCode.present
        ? lastErrorCode.value
        : this.lastErrorCode,
    lastErrorMessage: lastErrorMessage.present
        ? lastErrorMessage.value
        : this.lastErrorMessage,
    reviewReason: reviewReason.present ? reviewReason.value : this.reviewReason,
    progress: progress ?? this.progress,
    uploadId: uploadId.present ? uploadId.value : this.uploadId,
    priority: priority ?? this.priority,
    capturedAt: capturedAt.present ? capturedAt.value : this.capturedAt,
    createdAt: createdAt ?? this.createdAt,
    updatedAt: updatedAt ?? this.updatedAt,
    syncedAt: syncedAt.present ? syncedAt.value : this.syncedAt,
  );
  QueueItem copyWithCompanion(CaptureQueueItemsCompanion data) {
    return QueueItem(
      id: data.id.present ? data.id.value : this.id,
      userId: data.userId.present ? data.userId.value : this.userId,
      companyId: data.companyId.present ? data.companyId.value : this.companyId,
      kind: data.kind.present ? data.kind.value : this.kind,
      label: data.label.present ? data.label.value : this.label,
      jobId: data.jobId.present ? data.jobId.value : this.jobId,
      jobNumber: data.jobNumber.present ? data.jobNumber.value : this.jobNumber,
      taskId: data.taskId.present ? data.taskId.value : this.taskId,
      dependsOnId: data.dependsOnId.present
          ? data.dependsOnId.value
          : this.dependsOnId,
      method: data.method.present ? data.method.value : this.method,
      path: data.path.present ? data.path.value : this.path,
      payloadJson: data.payloadJson.present
          ? data.payloadJson.value
          : this.payloadJson,
      filePath: data.filePath.present ? data.filePath.value : this.filePath,
      sha256: data.sha256.present ? data.sha256.value : this.sha256,
      sizeBytes: data.sizeBytes.present ? data.sizeBytes.value : this.sizeBytes,
      state: data.state.present ? data.state.value : this.state,
      attempts: data.attempts.present ? data.attempts.value : this.attempts,
      nextAttemptAt: data.nextAttemptAt.present
          ? data.nextAttemptAt.value
          : this.nextAttemptAt,
      lastErrorCode: data.lastErrorCode.present
          ? data.lastErrorCode.value
          : this.lastErrorCode,
      lastErrorMessage: data.lastErrorMessage.present
          ? data.lastErrorMessage.value
          : this.lastErrorMessage,
      reviewReason: data.reviewReason.present
          ? data.reviewReason.value
          : this.reviewReason,
      progress: data.progress.present ? data.progress.value : this.progress,
      uploadId: data.uploadId.present ? data.uploadId.value : this.uploadId,
      priority: data.priority.present ? data.priority.value : this.priority,
      capturedAt: data.capturedAt.present
          ? data.capturedAt.value
          : this.capturedAt,
      createdAt: data.createdAt.present ? data.createdAt.value : this.createdAt,
      updatedAt: data.updatedAt.present ? data.updatedAt.value : this.updatedAt,
      syncedAt: data.syncedAt.present ? data.syncedAt.value : this.syncedAt,
    );
  }

  @override
  String toString() {
    return (StringBuffer('QueueItem(')
          ..write('id: $id, ')
          ..write('userId: $userId, ')
          ..write('companyId: $companyId, ')
          ..write('kind: $kind, ')
          ..write('label: $label, ')
          ..write('jobId: $jobId, ')
          ..write('jobNumber: $jobNumber, ')
          ..write('taskId: $taskId, ')
          ..write('dependsOnId: $dependsOnId, ')
          ..write('method: $method, ')
          ..write('path: $path, ')
          ..write('payloadJson: $payloadJson, ')
          ..write('filePath: $filePath, ')
          ..write('sha256: $sha256, ')
          ..write('sizeBytes: $sizeBytes, ')
          ..write('state: $state, ')
          ..write('attempts: $attempts, ')
          ..write('nextAttemptAt: $nextAttemptAt, ')
          ..write('lastErrorCode: $lastErrorCode, ')
          ..write('lastErrorMessage: $lastErrorMessage, ')
          ..write('reviewReason: $reviewReason, ')
          ..write('progress: $progress, ')
          ..write('uploadId: $uploadId, ')
          ..write('priority: $priority, ')
          ..write('capturedAt: $capturedAt, ')
          ..write('createdAt: $createdAt, ')
          ..write('updatedAt: $updatedAt, ')
          ..write('syncedAt: $syncedAt')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hashAll([
    id,
    userId,
    companyId,
    kind,
    label,
    jobId,
    jobNumber,
    taskId,
    dependsOnId,
    method,
    path,
    payloadJson,
    filePath,
    sha256,
    sizeBytes,
    state,
    attempts,
    nextAttemptAt,
    lastErrorCode,
    lastErrorMessage,
    reviewReason,
    progress,
    uploadId,
    priority,
    capturedAt,
    createdAt,
    updatedAt,
    syncedAt,
  ]);
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is QueueItem &&
          other.id == this.id &&
          other.userId == this.userId &&
          other.companyId == this.companyId &&
          other.kind == this.kind &&
          other.label == this.label &&
          other.jobId == this.jobId &&
          other.jobNumber == this.jobNumber &&
          other.taskId == this.taskId &&
          other.dependsOnId == this.dependsOnId &&
          other.method == this.method &&
          other.path == this.path &&
          other.payloadJson == this.payloadJson &&
          other.filePath == this.filePath &&
          other.sha256 == this.sha256 &&
          other.sizeBytes == this.sizeBytes &&
          other.state == this.state &&
          other.attempts == this.attempts &&
          other.nextAttemptAt == this.nextAttemptAt &&
          other.lastErrorCode == this.lastErrorCode &&
          other.lastErrorMessage == this.lastErrorMessage &&
          other.reviewReason == this.reviewReason &&
          other.progress == this.progress &&
          other.uploadId == this.uploadId &&
          other.priority == this.priority &&
          other.capturedAt == this.capturedAt &&
          other.createdAt == this.createdAt &&
          other.updatedAt == this.updatedAt &&
          other.syncedAt == this.syncedAt);
}

class CaptureQueueItemsCompanion extends UpdateCompanion<QueueItem> {
  final Value<String> id;
  final Value<String> userId;
  final Value<String?> companyId;
  final Value<String> kind;
  final Value<String> label;
  final Value<String?> jobId;
  final Value<String?> jobNumber;
  final Value<String?> taskId;
  final Value<String?> dependsOnId;
  final Value<String> method;
  final Value<String> path;
  final Value<String?> payloadJson;
  final Value<String?> filePath;
  final Value<String?> sha256;
  final Value<int?> sizeBytes;
  final Value<QueueItemState> state;
  final Value<int> attempts;
  final Value<DateTime?> nextAttemptAt;
  final Value<String?> lastErrorCode;
  final Value<String?> lastErrorMessage;
  final Value<String?> reviewReason;
  final Value<double> progress;
  final Value<String?> uploadId;
  final Value<int> priority;
  final Value<DateTime?> capturedAt;
  final Value<DateTime> createdAt;
  final Value<DateTime> updatedAt;
  final Value<DateTime?> syncedAt;
  final Value<int> rowid;
  const CaptureQueueItemsCompanion({
    this.id = const Value.absent(),
    this.userId = const Value.absent(),
    this.companyId = const Value.absent(),
    this.kind = const Value.absent(),
    this.label = const Value.absent(),
    this.jobId = const Value.absent(),
    this.jobNumber = const Value.absent(),
    this.taskId = const Value.absent(),
    this.dependsOnId = const Value.absent(),
    this.method = const Value.absent(),
    this.path = const Value.absent(),
    this.payloadJson = const Value.absent(),
    this.filePath = const Value.absent(),
    this.sha256 = const Value.absent(),
    this.sizeBytes = const Value.absent(),
    this.state = const Value.absent(),
    this.attempts = const Value.absent(),
    this.nextAttemptAt = const Value.absent(),
    this.lastErrorCode = const Value.absent(),
    this.lastErrorMessage = const Value.absent(),
    this.reviewReason = const Value.absent(),
    this.progress = const Value.absent(),
    this.uploadId = const Value.absent(),
    this.priority = const Value.absent(),
    this.capturedAt = const Value.absent(),
    this.createdAt = const Value.absent(),
    this.updatedAt = const Value.absent(),
    this.syncedAt = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  CaptureQueueItemsCompanion.insert({
    required String id,
    required String userId,
    this.companyId = const Value.absent(),
    required String kind,
    required String label,
    this.jobId = const Value.absent(),
    this.jobNumber = const Value.absent(),
    this.taskId = const Value.absent(),
    this.dependsOnId = const Value.absent(),
    required String method,
    required String path,
    this.payloadJson = const Value.absent(),
    this.filePath = const Value.absent(),
    this.sha256 = const Value.absent(),
    this.sizeBytes = const Value.absent(),
    required QueueItemState state,
    this.attempts = const Value.absent(),
    this.nextAttemptAt = const Value.absent(),
    this.lastErrorCode = const Value.absent(),
    this.lastErrorMessage = const Value.absent(),
    this.reviewReason = const Value.absent(),
    this.progress = const Value.absent(),
    this.uploadId = const Value.absent(),
    this.priority = const Value.absent(),
    this.capturedAt = const Value.absent(),
    required DateTime createdAt,
    required DateTime updatedAt,
    this.syncedAt = const Value.absent(),
    this.rowid = const Value.absent(),
  }) : id = Value(id),
       userId = Value(userId),
       kind = Value(kind),
       label = Value(label),
       method = Value(method),
       path = Value(path),
       state = Value(state),
       createdAt = Value(createdAt),
       updatedAt = Value(updatedAt);
  static Insertable<QueueItem> custom({
    Expression<String>? id,
    Expression<String>? userId,
    Expression<String>? companyId,
    Expression<String>? kind,
    Expression<String>? label,
    Expression<String>? jobId,
    Expression<String>? jobNumber,
    Expression<String>? taskId,
    Expression<String>? dependsOnId,
    Expression<String>? method,
    Expression<String>? path,
    Expression<String>? payloadJson,
    Expression<String>? filePath,
    Expression<String>? sha256,
    Expression<int>? sizeBytes,
    Expression<String>? state,
    Expression<int>? attempts,
    Expression<DateTime>? nextAttemptAt,
    Expression<String>? lastErrorCode,
    Expression<String>? lastErrorMessage,
    Expression<String>? reviewReason,
    Expression<double>? progress,
    Expression<String>? uploadId,
    Expression<int>? priority,
    Expression<DateTime>? capturedAt,
    Expression<DateTime>? createdAt,
    Expression<DateTime>? updatedAt,
    Expression<DateTime>? syncedAt,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (id != null) 'id': id,
      if (userId != null) 'user_id': userId,
      if (companyId != null) 'company_id': companyId,
      if (kind != null) 'kind': kind,
      if (label != null) 'label': label,
      if (jobId != null) 'job_id': jobId,
      if (jobNumber != null) 'job_number': jobNumber,
      if (taskId != null) 'task_id': taskId,
      if (dependsOnId != null) 'depends_on_id': dependsOnId,
      if (method != null) 'method': method,
      if (path != null) 'path': path,
      if (payloadJson != null) 'payload_json': payloadJson,
      if (filePath != null) 'file_path': filePath,
      if (sha256 != null) 'sha256': sha256,
      if (sizeBytes != null) 'size_bytes': sizeBytes,
      if (state != null) 'state': state,
      if (attempts != null) 'attempts': attempts,
      if (nextAttemptAt != null) 'next_attempt_at': nextAttemptAt,
      if (lastErrorCode != null) 'last_error_code': lastErrorCode,
      if (lastErrorMessage != null) 'last_error_message': lastErrorMessage,
      if (reviewReason != null) 'review_reason': reviewReason,
      if (progress != null) 'progress': progress,
      if (uploadId != null) 'upload_id': uploadId,
      if (priority != null) 'priority': priority,
      if (capturedAt != null) 'captured_at': capturedAt,
      if (createdAt != null) 'created_at': createdAt,
      if (updatedAt != null) 'updated_at': updatedAt,
      if (syncedAt != null) 'synced_at': syncedAt,
      if (rowid != null) 'rowid': rowid,
    });
  }

  CaptureQueueItemsCompanion copyWith({
    Value<String>? id,
    Value<String>? userId,
    Value<String?>? companyId,
    Value<String>? kind,
    Value<String>? label,
    Value<String?>? jobId,
    Value<String?>? jobNumber,
    Value<String?>? taskId,
    Value<String?>? dependsOnId,
    Value<String>? method,
    Value<String>? path,
    Value<String?>? payloadJson,
    Value<String?>? filePath,
    Value<String?>? sha256,
    Value<int?>? sizeBytes,
    Value<QueueItemState>? state,
    Value<int>? attempts,
    Value<DateTime?>? nextAttemptAt,
    Value<String?>? lastErrorCode,
    Value<String?>? lastErrorMessage,
    Value<String?>? reviewReason,
    Value<double>? progress,
    Value<String?>? uploadId,
    Value<int>? priority,
    Value<DateTime?>? capturedAt,
    Value<DateTime>? createdAt,
    Value<DateTime>? updatedAt,
    Value<DateTime?>? syncedAt,
    Value<int>? rowid,
  }) {
    return CaptureQueueItemsCompanion(
      id: id ?? this.id,
      userId: userId ?? this.userId,
      companyId: companyId ?? this.companyId,
      kind: kind ?? this.kind,
      label: label ?? this.label,
      jobId: jobId ?? this.jobId,
      jobNumber: jobNumber ?? this.jobNumber,
      taskId: taskId ?? this.taskId,
      dependsOnId: dependsOnId ?? this.dependsOnId,
      method: method ?? this.method,
      path: path ?? this.path,
      payloadJson: payloadJson ?? this.payloadJson,
      filePath: filePath ?? this.filePath,
      sha256: sha256 ?? this.sha256,
      sizeBytes: sizeBytes ?? this.sizeBytes,
      state: state ?? this.state,
      attempts: attempts ?? this.attempts,
      nextAttemptAt: nextAttemptAt ?? this.nextAttemptAt,
      lastErrorCode: lastErrorCode ?? this.lastErrorCode,
      lastErrorMessage: lastErrorMessage ?? this.lastErrorMessage,
      reviewReason: reviewReason ?? this.reviewReason,
      progress: progress ?? this.progress,
      uploadId: uploadId ?? this.uploadId,
      priority: priority ?? this.priority,
      capturedAt: capturedAt ?? this.capturedAt,
      createdAt: createdAt ?? this.createdAt,
      updatedAt: updatedAt ?? this.updatedAt,
      syncedAt: syncedAt ?? this.syncedAt,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (id.present) {
      map['id'] = Variable<String>(id.value);
    }
    if (userId.present) {
      map['user_id'] = Variable<String>(userId.value);
    }
    if (companyId.present) {
      map['company_id'] = Variable<String>(companyId.value);
    }
    if (kind.present) {
      map['kind'] = Variable<String>(kind.value);
    }
    if (label.present) {
      map['label'] = Variable<String>(label.value);
    }
    if (jobId.present) {
      map['job_id'] = Variable<String>(jobId.value);
    }
    if (jobNumber.present) {
      map['job_number'] = Variable<String>(jobNumber.value);
    }
    if (taskId.present) {
      map['task_id'] = Variable<String>(taskId.value);
    }
    if (dependsOnId.present) {
      map['depends_on_id'] = Variable<String>(dependsOnId.value);
    }
    if (method.present) {
      map['method'] = Variable<String>(method.value);
    }
    if (path.present) {
      map['path'] = Variable<String>(path.value);
    }
    if (payloadJson.present) {
      map['payload_json'] = Variable<String>(payloadJson.value);
    }
    if (filePath.present) {
      map['file_path'] = Variable<String>(filePath.value);
    }
    if (sha256.present) {
      map['sha256'] = Variable<String>(sha256.value);
    }
    if (sizeBytes.present) {
      map['size_bytes'] = Variable<int>(sizeBytes.value);
    }
    if (state.present) {
      map['state'] = Variable<String>(
        $CaptureQueueItemsTable.$converterstate.toSql(state.value),
      );
    }
    if (attempts.present) {
      map['attempts'] = Variable<int>(attempts.value);
    }
    if (nextAttemptAt.present) {
      map['next_attempt_at'] = Variable<DateTime>(nextAttemptAt.value);
    }
    if (lastErrorCode.present) {
      map['last_error_code'] = Variable<String>(lastErrorCode.value);
    }
    if (lastErrorMessage.present) {
      map['last_error_message'] = Variable<String>(lastErrorMessage.value);
    }
    if (reviewReason.present) {
      map['review_reason'] = Variable<String>(reviewReason.value);
    }
    if (progress.present) {
      map['progress'] = Variable<double>(progress.value);
    }
    if (uploadId.present) {
      map['upload_id'] = Variable<String>(uploadId.value);
    }
    if (priority.present) {
      map['priority'] = Variable<int>(priority.value);
    }
    if (capturedAt.present) {
      map['captured_at'] = Variable<DateTime>(capturedAt.value);
    }
    if (createdAt.present) {
      map['created_at'] = Variable<DateTime>(createdAt.value);
    }
    if (updatedAt.present) {
      map['updated_at'] = Variable<DateTime>(updatedAt.value);
    }
    if (syncedAt.present) {
      map['synced_at'] = Variable<DateTime>(syncedAt.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('CaptureQueueItemsCompanion(')
          ..write('id: $id, ')
          ..write('userId: $userId, ')
          ..write('companyId: $companyId, ')
          ..write('kind: $kind, ')
          ..write('label: $label, ')
          ..write('jobId: $jobId, ')
          ..write('jobNumber: $jobNumber, ')
          ..write('taskId: $taskId, ')
          ..write('dependsOnId: $dependsOnId, ')
          ..write('method: $method, ')
          ..write('path: $path, ')
          ..write('payloadJson: $payloadJson, ')
          ..write('filePath: $filePath, ')
          ..write('sha256: $sha256, ')
          ..write('sizeBytes: $sizeBytes, ')
          ..write('state: $state, ')
          ..write('attempts: $attempts, ')
          ..write('nextAttemptAt: $nextAttemptAt, ')
          ..write('lastErrorCode: $lastErrorCode, ')
          ..write('lastErrorMessage: $lastErrorMessage, ')
          ..write('reviewReason: $reviewReason, ')
          ..write('progress: $progress, ')
          ..write('uploadId: $uploadId, ')
          ..write('priority: $priority, ')
          ..write('capturedAt: $capturedAt, ')
          ..write('createdAt: $createdAt, ')
          ..write('updatedAt: $updatedAt, ')
          ..write('syncedAt: $syncedAt, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $QueueDependenciesTable extends QueueDependencies
    with TableInfo<$QueueDependenciesTable, QueueDependency> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $QueueDependenciesTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _itemIdMeta = const VerificationMeta('itemId');
  @override
  late final GeneratedColumn<String> itemId = GeneratedColumn<String>(
    'item_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
    defaultConstraints: GeneratedColumn.constraintIsAlways(
      'REFERENCES capture_queue_items (id) ON DELETE CASCADE',
    ),
  );
  static const VerificationMeta _dependsOnIdMeta = const VerificationMeta(
    'dependsOnId',
  );
  @override
  late final GeneratedColumn<String> dependsOnId = GeneratedColumn<String>(
    'depends_on_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _hardMeta = const VerificationMeta('hard');
  @override
  late final GeneratedColumn<bool> hard = GeneratedColumn<bool>(
    'hard',
    aliasedName,
    false,
    type: DriftSqlType.bool,
    requiredDuringInsert: false,
    defaultConstraints: GeneratedColumn.constraintIsAlways(
      'CHECK ("hard" IN (0, 1))',
    ),
    defaultValue: const Constant(true),
  );
  @override
  List<GeneratedColumn> get $columns => [itemId, dependsOnId, hard];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'queue_dependencies';
  @override
  VerificationContext validateIntegrity(
    Insertable<QueueDependency> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('item_id')) {
      context.handle(
        _itemIdMeta,
        itemId.isAcceptableOrUnknown(data['item_id']!, _itemIdMeta),
      );
    } else if (isInserting) {
      context.missing(_itemIdMeta);
    }
    if (data.containsKey('depends_on_id')) {
      context.handle(
        _dependsOnIdMeta,
        dependsOnId.isAcceptableOrUnknown(
          data['depends_on_id']!,
          _dependsOnIdMeta,
        ),
      );
    } else if (isInserting) {
      context.missing(_dependsOnIdMeta);
    }
    if (data.containsKey('hard')) {
      context.handle(
        _hardMeta,
        hard.isAcceptableOrUnknown(data['hard']!, _hardMeta),
      );
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {itemId, dependsOnId};
  @override
  QueueDependency map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return QueueDependency(
      itemId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}item_id'],
      )!,
      dependsOnId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}depends_on_id'],
      )!,
      hard: attachedDatabase.typeMapping.read(
        DriftSqlType.bool,
        data['${effectivePrefix}hard'],
      )!,
    );
  }

  @override
  $QueueDependenciesTable createAlias(String alias) {
    return $QueueDependenciesTable(attachedDatabase, alias);
  }
}

class QueueDependency extends DataClass implements Insertable<QueueDependency> {
  final String itemId;
  final String dependsOnId;
  final bool hard;
  const QueueDependency({
    required this.itemId,
    required this.dependsOnId,
    required this.hard,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['item_id'] = Variable<String>(itemId);
    map['depends_on_id'] = Variable<String>(dependsOnId);
    map['hard'] = Variable<bool>(hard);
    return map;
  }

  QueueDependenciesCompanion toCompanion(bool nullToAbsent) {
    return QueueDependenciesCompanion(
      itemId: Value(itemId),
      dependsOnId: Value(dependsOnId),
      hard: Value(hard),
    );
  }

  factory QueueDependency.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return QueueDependency(
      itemId: serializer.fromJson<String>(json['itemId']),
      dependsOnId: serializer.fromJson<String>(json['dependsOnId']),
      hard: serializer.fromJson<bool>(json['hard']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'itemId': serializer.toJson<String>(itemId),
      'dependsOnId': serializer.toJson<String>(dependsOnId),
      'hard': serializer.toJson<bool>(hard),
    };
  }

  QueueDependency copyWith({String? itemId, String? dependsOnId, bool? hard}) =>
      QueueDependency(
        itemId: itemId ?? this.itemId,
        dependsOnId: dependsOnId ?? this.dependsOnId,
        hard: hard ?? this.hard,
      );
  QueueDependency copyWithCompanion(QueueDependenciesCompanion data) {
    return QueueDependency(
      itemId: data.itemId.present ? data.itemId.value : this.itemId,
      dependsOnId: data.dependsOnId.present
          ? data.dependsOnId.value
          : this.dependsOnId,
      hard: data.hard.present ? data.hard.value : this.hard,
    );
  }

  @override
  String toString() {
    return (StringBuffer('QueueDependency(')
          ..write('itemId: $itemId, ')
          ..write('dependsOnId: $dependsOnId, ')
          ..write('hard: $hard')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(itemId, dependsOnId, hard);
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is QueueDependency &&
          other.itemId == this.itemId &&
          other.dependsOnId == this.dependsOnId &&
          other.hard == this.hard);
}

class QueueDependenciesCompanion extends UpdateCompanion<QueueDependency> {
  final Value<String> itemId;
  final Value<String> dependsOnId;
  final Value<bool> hard;
  final Value<int> rowid;
  const QueueDependenciesCompanion({
    this.itemId = const Value.absent(),
    this.dependsOnId = const Value.absent(),
    this.hard = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  QueueDependenciesCompanion.insert({
    required String itemId,
    required String dependsOnId,
    this.hard = const Value.absent(),
    this.rowid = const Value.absent(),
  }) : itemId = Value(itemId),
       dependsOnId = Value(dependsOnId);
  static Insertable<QueueDependency> custom({
    Expression<String>? itemId,
    Expression<String>? dependsOnId,
    Expression<bool>? hard,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (itemId != null) 'item_id': itemId,
      if (dependsOnId != null) 'depends_on_id': dependsOnId,
      if (hard != null) 'hard': hard,
      if (rowid != null) 'rowid': rowid,
    });
  }

  QueueDependenciesCompanion copyWith({
    Value<String>? itemId,
    Value<String>? dependsOnId,
    Value<bool>? hard,
    Value<int>? rowid,
  }) {
    return QueueDependenciesCompanion(
      itemId: itemId ?? this.itemId,
      dependsOnId: dependsOnId ?? this.dependsOnId,
      hard: hard ?? this.hard,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (itemId.present) {
      map['item_id'] = Variable<String>(itemId.value);
    }
    if (dependsOnId.present) {
      map['depends_on_id'] = Variable<String>(dependsOnId.value);
    }
    if (hard.present) {
      map['hard'] = Variable<bool>(hard.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('QueueDependenciesCompanion(')
          ..write('itemId: $itemId, ')
          ..write('dependsOnId: $dependsOnId, ')
          ..write('hard: $hard, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $SyncLeasesTable extends SyncLeases
    with TableInfo<$SyncLeasesTable, SyncLease> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $SyncLeasesTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _userIdMeta = const VerificationMeta('userId');
  @override
  late final GeneratedColumn<String> userId = GeneratedColumn<String>(
    'user_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _ownerMeta = const VerificationMeta('owner');
  @override
  late final GeneratedColumn<String> owner = GeneratedColumn<String>(
    'owner',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _expiresAtMeta = const VerificationMeta(
    'expiresAt',
  );
  @override
  late final GeneratedColumn<DateTime> expiresAt = GeneratedColumn<DateTime>(
    'expires_at',
    aliasedName,
    false,
    type: DriftSqlType.dateTime,
    requiredDuringInsert: true,
  );
  @override
  List<GeneratedColumn> get $columns => [userId, owner, expiresAt];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'sync_leases';
  @override
  VerificationContext validateIntegrity(
    Insertable<SyncLease> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('user_id')) {
      context.handle(
        _userIdMeta,
        userId.isAcceptableOrUnknown(data['user_id']!, _userIdMeta),
      );
    } else if (isInserting) {
      context.missing(_userIdMeta);
    }
    if (data.containsKey('owner')) {
      context.handle(
        _ownerMeta,
        owner.isAcceptableOrUnknown(data['owner']!, _ownerMeta),
      );
    } else if (isInserting) {
      context.missing(_ownerMeta);
    }
    if (data.containsKey('expires_at')) {
      context.handle(
        _expiresAtMeta,
        expiresAt.isAcceptableOrUnknown(data['expires_at']!, _expiresAtMeta),
      );
    } else if (isInserting) {
      context.missing(_expiresAtMeta);
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {userId};
  @override
  SyncLease map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return SyncLease(
      userId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}user_id'],
      )!,
      owner: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}owner'],
      )!,
      expiresAt: attachedDatabase.typeMapping.read(
        DriftSqlType.dateTime,
        data['${effectivePrefix}expires_at'],
      )!,
    );
  }

  @override
  $SyncLeasesTable createAlias(String alias) {
    return $SyncLeasesTable(attachedDatabase, alias);
  }
}

class SyncLease extends DataClass implements Insertable<SyncLease> {
  final String userId;
  final String owner;
  final DateTime expiresAt;
  const SyncLease({
    required this.userId,
    required this.owner,
    required this.expiresAt,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['user_id'] = Variable<String>(userId);
    map['owner'] = Variable<String>(owner);
    map['expires_at'] = Variable<DateTime>(expiresAt);
    return map;
  }

  SyncLeasesCompanion toCompanion(bool nullToAbsent) {
    return SyncLeasesCompanion(
      userId: Value(userId),
      owner: Value(owner),
      expiresAt: Value(expiresAt),
    );
  }

  factory SyncLease.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return SyncLease(
      userId: serializer.fromJson<String>(json['userId']),
      owner: serializer.fromJson<String>(json['owner']),
      expiresAt: serializer.fromJson<DateTime>(json['expiresAt']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'userId': serializer.toJson<String>(userId),
      'owner': serializer.toJson<String>(owner),
      'expiresAt': serializer.toJson<DateTime>(expiresAt),
    };
  }

  SyncLease copyWith({String? userId, String? owner, DateTime? expiresAt}) =>
      SyncLease(
        userId: userId ?? this.userId,
        owner: owner ?? this.owner,
        expiresAt: expiresAt ?? this.expiresAt,
      );
  SyncLease copyWithCompanion(SyncLeasesCompanion data) {
    return SyncLease(
      userId: data.userId.present ? data.userId.value : this.userId,
      owner: data.owner.present ? data.owner.value : this.owner,
      expiresAt: data.expiresAt.present ? data.expiresAt.value : this.expiresAt,
    );
  }

  @override
  String toString() {
    return (StringBuffer('SyncLease(')
          ..write('userId: $userId, ')
          ..write('owner: $owner, ')
          ..write('expiresAt: $expiresAt')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(userId, owner, expiresAt);
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is SyncLease &&
          other.userId == this.userId &&
          other.owner == this.owner &&
          other.expiresAt == this.expiresAt);
}

class SyncLeasesCompanion extends UpdateCompanion<SyncLease> {
  final Value<String> userId;
  final Value<String> owner;
  final Value<DateTime> expiresAt;
  final Value<int> rowid;
  const SyncLeasesCompanion({
    this.userId = const Value.absent(),
    this.owner = const Value.absent(),
    this.expiresAt = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  SyncLeasesCompanion.insert({
    required String userId,
    required String owner,
    required DateTime expiresAt,
    this.rowid = const Value.absent(),
  }) : userId = Value(userId),
       owner = Value(owner),
       expiresAt = Value(expiresAt);
  static Insertable<SyncLease> custom({
    Expression<String>? userId,
    Expression<String>? owner,
    Expression<DateTime>? expiresAt,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (userId != null) 'user_id': userId,
      if (owner != null) 'owner': owner,
      if (expiresAt != null) 'expires_at': expiresAt,
      if (rowid != null) 'rowid': rowid,
    });
  }

  SyncLeasesCompanion copyWith({
    Value<String>? userId,
    Value<String>? owner,
    Value<DateTime>? expiresAt,
    Value<int>? rowid,
  }) {
    return SyncLeasesCompanion(
      userId: userId ?? this.userId,
      owner: owner ?? this.owner,
      expiresAt: expiresAt ?? this.expiresAt,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (userId.present) {
      map['user_id'] = Variable<String>(userId.value);
    }
    if (owner.present) {
      map['owner'] = Variable<String>(owner.value);
    }
    if (expiresAt.present) {
      map['expires_at'] = Variable<DateTime>(expiresAt.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('SyncLeasesCompanion(')
          ..write('userId: $userId, ')
          ..write('owner: $owner, ')
          ..write('expiresAt: $expiresAt, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $UploadPartsTable extends UploadParts
    with TableInfo<$UploadPartsTable, UploadPart> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $UploadPartsTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _queueItemIdMeta = const VerificationMeta(
    'queueItemId',
  );
  @override
  late final GeneratedColumn<String> queueItemId = GeneratedColumn<String>(
    'queue_item_id',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
    defaultConstraints: GeneratedColumn.constraintIsAlways(
      'REFERENCES capture_queue_items (id) ON DELETE CASCADE',
    ),
  );
  static const VerificationMeta _partNumberMeta = const VerificationMeta(
    'partNumber',
  );
  @override
  late final GeneratedColumn<int> partNumber = GeneratedColumn<int>(
    'part_number',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _sizeBytesMeta = const VerificationMeta(
    'sizeBytes',
  );
  @override
  late final GeneratedColumn<int> sizeBytes = GeneratedColumn<int>(
    'size_bytes',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _etagMeta = const VerificationMeta('etag');
  @override
  late final GeneratedColumn<String> etag = GeneratedColumn<String>(
    'etag',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  @override
  late final GeneratedColumnWithTypeConverter<UploadPartState, String> state =
      GeneratedColumn<String>(
        'state',
        aliasedName,
        false,
        type: DriftSqlType.string,
        requiredDuringInsert: true,
      ).withConverter<UploadPartState>($UploadPartsTable.$converterstate);
  static const VerificationMeta _attemptsMeta = const VerificationMeta(
    'attempts',
  );
  @override
  late final GeneratedColumn<int> attempts = GeneratedColumn<int>(
    'attempts',
    aliasedName,
    false,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
    defaultValue: const Constant(0),
  );
  static const VerificationMeta _updatedAtMeta = const VerificationMeta(
    'updatedAt',
  );
  @override
  late final GeneratedColumn<DateTime> updatedAt = GeneratedColumn<DateTime>(
    'updated_at',
    aliasedName,
    false,
    type: DriftSqlType.dateTime,
    requiredDuringInsert: true,
  );
  @override
  List<GeneratedColumn> get $columns => [
    queueItemId,
    partNumber,
    sizeBytes,
    etag,
    state,
    attempts,
    updatedAt,
  ];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'upload_parts';
  @override
  VerificationContext validateIntegrity(
    Insertable<UploadPart> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('queue_item_id')) {
      context.handle(
        _queueItemIdMeta,
        queueItemId.isAcceptableOrUnknown(
          data['queue_item_id']!,
          _queueItemIdMeta,
        ),
      );
    } else if (isInserting) {
      context.missing(_queueItemIdMeta);
    }
    if (data.containsKey('part_number')) {
      context.handle(
        _partNumberMeta,
        partNumber.isAcceptableOrUnknown(data['part_number']!, _partNumberMeta),
      );
    } else if (isInserting) {
      context.missing(_partNumberMeta);
    }
    if (data.containsKey('size_bytes')) {
      context.handle(
        _sizeBytesMeta,
        sizeBytes.isAcceptableOrUnknown(data['size_bytes']!, _sizeBytesMeta),
      );
    } else if (isInserting) {
      context.missing(_sizeBytesMeta);
    }
    if (data.containsKey('etag')) {
      context.handle(
        _etagMeta,
        etag.isAcceptableOrUnknown(data['etag']!, _etagMeta),
      );
    }
    if (data.containsKey('attempts')) {
      context.handle(
        _attemptsMeta,
        attempts.isAcceptableOrUnknown(data['attempts']!, _attemptsMeta),
      );
    }
    if (data.containsKey('updated_at')) {
      context.handle(
        _updatedAtMeta,
        updatedAt.isAcceptableOrUnknown(data['updated_at']!, _updatedAtMeta),
      );
    } else if (isInserting) {
      context.missing(_updatedAtMeta);
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {queueItemId, partNumber};
  @override
  UploadPart map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return UploadPart(
      queueItemId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}queue_item_id'],
      )!,
      partNumber: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}part_number'],
      )!,
      sizeBytes: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}size_bytes'],
      )!,
      etag: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}etag'],
      ),
      state: $UploadPartsTable.$converterstate.fromSql(
        attachedDatabase.typeMapping.read(
          DriftSqlType.string,
          data['${effectivePrefix}state'],
        )!,
      ),
      attempts: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}attempts'],
      )!,
      updatedAt: attachedDatabase.typeMapping.read(
        DriftSqlType.dateTime,
        data['${effectivePrefix}updated_at'],
      )!,
    );
  }

  @override
  $UploadPartsTable createAlias(String alias) {
    return $UploadPartsTable(attachedDatabase, alias);
  }

  static JsonTypeConverter2<UploadPartState, String, String> $converterstate =
      const EnumNameConverter<UploadPartState>(UploadPartState.values);
}

class UploadPart extends DataClass implements Insertable<UploadPart> {
  final String queueItemId;
  final int partNumber;
  final int sizeBytes;
  final String? etag;
  final UploadPartState state;
  final int attempts;
  final DateTime updatedAt;
  const UploadPart({
    required this.queueItemId,
    required this.partNumber,
    required this.sizeBytes,
    this.etag,
    required this.state,
    required this.attempts,
    required this.updatedAt,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['queue_item_id'] = Variable<String>(queueItemId);
    map['part_number'] = Variable<int>(partNumber);
    map['size_bytes'] = Variable<int>(sizeBytes);
    if (!nullToAbsent || etag != null) {
      map['etag'] = Variable<String>(etag);
    }
    {
      map['state'] = Variable<String>(
        $UploadPartsTable.$converterstate.toSql(state),
      );
    }
    map['attempts'] = Variable<int>(attempts);
    map['updated_at'] = Variable<DateTime>(updatedAt);
    return map;
  }

  UploadPartsCompanion toCompanion(bool nullToAbsent) {
    return UploadPartsCompanion(
      queueItemId: Value(queueItemId),
      partNumber: Value(partNumber),
      sizeBytes: Value(sizeBytes),
      etag: etag == null && nullToAbsent ? const Value.absent() : Value(etag),
      state: Value(state),
      attempts: Value(attempts),
      updatedAt: Value(updatedAt),
    );
  }

  factory UploadPart.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return UploadPart(
      queueItemId: serializer.fromJson<String>(json['queueItemId']),
      partNumber: serializer.fromJson<int>(json['partNumber']),
      sizeBytes: serializer.fromJson<int>(json['sizeBytes']),
      etag: serializer.fromJson<String?>(json['etag']),
      state: $UploadPartsTable.$converterstate.fromJson(
        serializer.fromJson<String>(json['state']),
      ),
      attempts: serializer.fromJson<int>(json['attempts']),
      updatedAt: serializer.fromJson<DateTime>(json['updatedAt']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'queueItemId': serializer.toJson<String>(queueItemId),
      'partNumber': serializer.toJson<int>(partNumber),
      'sizeBytes': serializer.toJson<int>(sizeBytes),
      'etag': serializer.toJson<String?>(etag),
      'state': serializer.toJson<String>(
        $UploadPartsTable.$converterstate.toJson(state),
      ),
      'attempts': serializer.toJson<int>(attempts),
      'updatedAt': serializer.toJson<DateTime>(updatedAt),
    };
  }

  UploadPart copyWith({
    String? queueItemId,
    int? partNumber,
    int? sizeBytes,
    Value<String?> etag = const Value.absent(),
    UploadPartState? state,
    int? attempts,
    DateTime? updatedAt,
  }) => UploadPart(
    queueItemId: queueItemId ?? this.queueItemId,
    partNumber: partNumber ?? this.partNumber,
    sizeBytes: sizeBytes ?? this.sizeBytes,
    etag: etag.present ? etag.value : this.etag,
    state: state ?? this.state,
    attempts: attempts ?? this.attempts,
    updatedAt: updatedAt ?? this.updatedAt,
  );
  UploadPart copyWithCompanion(UploadPartsCompanion data) {
    return UploadPart(
      queueItemId: data.queueItemId.present
          ? data.queueItemId.value
          : this.queueItemId,
      partNumber: data.partNumber.present
          ? data.partNumber.value
          : this.partNumber,
      sizeBytes: data.sizeBytes.present ? data.sizeBytes.value : this.sizeBytes,
      etag: data.etag.present ? data.etag.value : this.etag,
      state: data.state.present ? data.state.value : this.state,
      attempts: data.attempts.present ? data.attempts.value : this.attempts,
      updatedAt: data.updatedAt.present ? data.updatedAt.value : this.updatedAt,
    );
  }

  @override
  String toString() {
    return (StringBuffer('UploadPart(')
          ..write('queueItemId: $queueItemId, ')
          ..write('partNumber: $partNumber, ')
          ..write('sizeBytes: $sizeBytes, ')
          ..write('etag: $etag, ')
          ..write('state: $state, ')
          ..write('attempts: $attempts, ')
          ..write('updatedAt: $updatedAt')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode => Object.hash(
    queueItemId,
    partNumber,
    sizeBytes,
    etag,
    state,
    attempts,
    updatedAt,
  );
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is UploadPart &&
          other.queueItemId == this.queueItemId &&
          other.partNumber == this.partNumber &&
          other.sizeBytes == this.sizeBytes &&
          other.etag == this.etag &&
          other.state == this.state &&
          other.attempts == this.attempts &&
          other.updatedAt == this.updatedAt);
}

class UploadPartsCompanion extends UpdateCompanion<UploadPart> {
  final Value<String> queueItemId;
  final Value<int> partNumber;
  final Value<int> sizeBytes;
  final Value<String?> etag;
  final Value<UploadPartState> state;
  final Value<int> attempts;
  final Value<DateTime> updatedAt;
  final Value<int> rowid;
  const UploadPartsCompanion({
    this.queueItemId = const Value.absent(),
    this.partNumber = const Value.absent(),
    this.sizeBytes = const Value.absent(),
    this.etag = const Value.absent(),
    this.state = const Value.absent(),
    this.attempts = const Value.absent(),
    this.updatedAt = const Value.absent(),
    this.rowid = const Value.absent(),
  });
  UploadPartsCompanion.insert({
    required String queueItemId,
    required int partNumber,
    required int sizeBytes,
    this.etag = const Value.absent(),
    required UploadPartState state,
    this.attempts = const Value.absent(),
    required DateTime updatedAt,
    this.rowid = const Value.absent(),
  }) : queueItemId = Value(queueItemId),
       partNumber = Value(partNumber),
       sizeBytes = Value(sizeBytes),
       state = Value(state),
       updatedAt = Value(updatedAt);
  static Insertable<UploadPart> custom({
    Expression<String>? queueItemId,
    Expression<int>? partNumber,
    Expression<int>? sizeBytes,
    Expression<String>? etag,
    Expression<String>? state,
    Expression<int>? attempts,
    Expression<DateTime>? updatedAt,
    Expression<int>? rowid,
  }) {
    return RawValuesInsertable({
      if (queueItemId != null) 'queue_item_id': queueItemId,
      if (partNumber != null) 'part_number': partNumber,
      if (sizeBytes != null) 'size_bytes': sizeBytes,
      if (etag != null) 'etag': etag,
      if (state != null) 'state': state,
      if (attempts != null) 'attempts': attempts,
      if (updatedAt != null) 'updated_at': updatedAt,
      if (rowid != null) 'rowid': rowid,
    });
  }

  UploadPartsCompanion copyWith({
    Value<String>? queueItemId,
    Value<int>? partNumber,
    Value<int>? sizeBytes,
    Value<String?>? etag,
    Value<UploadPartState>? state,
    Value<int>? attempts,
    Value<DateTime>? updatedAt,
    Value<int>? rowid,
  }) {
    return UploadPartsCompanion(
      queueItemId: queueItemId ?? this.queueItemId,
      partNumber: partNumber ?? this.partNumber,
      sizeBytes: sizeBytes ?? this.sizeBytes,
      etag: etag ?? this.etag,
      state: state ?? this.state,
      attempts: attempts ?? this.attempts,
      updatedAt: updatedAt ?? this.updatedAt,
      rowid: rowid ?? this.rowid,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (queueItemId.present) {
      map['queue_item_id'] = Variable<String>(queueItemId.value);
    }
    if (partNumber.present) {
      map['part_number'] = Variable<int>(partNumber.value);
    }
    if (sizeBytes.present) {
      map['size_bytes'] = Variable<int>(sizeBytes.value);
    }
    if (etag.present) {
      map['etag'] = Variable<String>(etag.value);
    }
    if (state.present) {
      map['state'] = Variable<String>(
        $UploadPartsTable.$converterstate.toSql(state.value),
      );
    }
    if (attempts.present) {
      map['attempts'] = Variable<int>(attempts.value);
    }
    if (updatedAt.present) {
      map['updated_at'] = Variable<DateTime>(updatedAt.value);
    }
    if (rowid.present) {
      map['rowid'] = Variable<int>(rowid.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('UploadPartsCompanion(')
          ..write('queueItemId: $queueItemId, ')
          ..write('partNumber: $partNumber, ')
          ..write('sizeBytes: $sizeBytes, ')
          ..write('etag: $etag, ')
          ..write('state: $state, ')
          ..write('attempts: $attempts, ')
          ..write('updatedAt: $updatedAt, ')
          ..write('rowid: $rowid')
          ..write(')'))
        .toString();
  }
}

class $SyncLogTable extends SyncLog
    with TableInfo<$SyncLogTable, SyncLogEntry> {
  @override
  final GeneratedDatabase attachedDatabase;
  final String? _alias;
  $SyncLogTable(this.attachedDatabase, [this._alias]);
  static const VerificationMeta _idMeta = const VerificationMeta('id');
  @override
  late final GeneratedColumn<int> id = GeneratedColumn<int>(
    'id',
    aliasedName,
    false,
    hasAutoIncrement: true,
    type: DriftSqlType.int,
    requiredDuringInsert: false,
    defaultConstraints: GeneratedColumn.constraintIsAlways(
      'PRIMARY KEY AUTOINCREMENT',
    ),
  );
  static const VerificationMeta _atMeta = const VerificationMeta('at');
  @override
  late final GeneratedColumn<DateTime> at = GeneratedColumn<DateTime>(
    'at',
    aliasedName,
    false,
    type: DriftSqlType.dateTime,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _userIdMeta = const VerificationMeta('userId');
  @override
  late final GeneratedColumn<String> userId = GeneratedColumn<String>(
    'user_id',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _queueItemIdMeta = const VerificationMeta(
    'queueItemId',
  );
  @override
  late final GeneratedColumn<String> queueItemId = GeneratedColumn<String>(
    'queue_item_id',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _eventMeta = const VerificationMeta('event');
  @override
  late final GeneratedColumn<String> event = GeneratedColumn<String>(
    'event',
    aliasedName,
    false,
    type: DriftSqlType.string,
    requiredDuringInsert: true,
  );
  static const VerificationMeta _codeMeta = const VerificationMeta('code');
  @override
  late final GeneratedColumn<String> code = GeneratedColumn<String>(
    'code',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  static const VerificationMeta _messageMeta = const VerificationMeta(
    'message',
  );
  @override
  late final GeneratedColumn<String> message = GeneratedColumn<String>(
    'message',
    aliasedName,
    true,
    type: DriftSqlType.string,
    requiredDuringInsert: false,
  );
  @override
  List<GeneratedColumn> get $columns => [
    id,
    at,
    userId,
    queueItemId,
    event,
    code,
    message,
  ];
  @override
  String get aliasedName => _alias ?? actualTableName;
  @override
  String get actualTableName => $name;
  static const String $name = 'sync_log';
  @override
  VerificationContext validateIntegrity(
    Insertable<SyncLogEntry> instance, {
    bool isInserting = false,
  }) {
    final context = VerificationContext();
    final data = instance.toColumns(true);
    if (data.containsKey('id')) {
      context.handle(_idMeta, id.isAcceptableOrUnknown(data['id']!, _idMeta));
    }
    if (data.containsKey('at')) {
      context.handle(_atMeta, at.isAcceptableOrUnknown(data['at']!, _atMeta));
    } else if (isInserting) {
      context.missing(_atMeta);
    }
    if (data.containsKey('user_id')) {
      context.handle(
        _userIdMeta,
        userId.isAcceptableOrUnknown(data['user_id']!, _userIdMeta),
      );
    }
    if (data.containsKey('queue_item_id')) {
      context.handle(
        _queueItemIdMeta,
        queueItemId.isAcceptableOrUnknown(
          data['queue_item_id']!,
          _queueItemIdMeta,
        ),
      );
    }
    if (data.containsKey('event')) {
      context.handle(
        _eventMeta,
        event.isAcceptableOrUnknown(data['event']!, _eventMeta),
      );
    } else if (isInserting) {
      context.missing(_eventMeta);
    }
    if (data.containsKey('code')) {
      context.handle(
        _codeMeta,
        code.isAcceptableOrUnknown(data['code']!, _codeMeta),
      );
    }
    if (data.containsKey('message')) {
      context.handle(
        _messageMeta,
        message.isAcceptableOrUnknown(data['message']!, _messageMeta),
      );
    }
    return context;
  }

  @override
  Set<GeneratedColumn> get $primaryKey => {id};
  @override
  SyncLogEntry map(Map<String, dynamic> data, {String? tablePrefix}) {
    final effectivePrefix = tablePrefix != null ? '$tablePrefix.' : '';
    return SyncLogEntry(
      id: attachedDatabase.typeMapping.read(
        DriftSqlType.int,
        data['${effectivePrefix}id'],
      )!,
      at: attachedDatabase.typeMapping.read(
        DriftSqlType.dateTime,
        data['${effectivePrefix}at'],
      )!,
      userId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}user_id'],
      ),
      queueItemId: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}queue_item_id'],
      ),
      event: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}event'],
      )!,
      code: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}code'],
      ),
      message: attachedDatabase.typeMapping.read(
        DriftSqlType.string,
        data['${effectivePrefix}message'],
      ),
    );
  }

  @override
  $SyncLogTable createAlias(String alias) {
    return $SyncLogTable(attachedDatabase, alias);
  }
}

class SyncLogEntry extends DataClass implements Insertable<SyncLogEntry> {
  final int id;
  final DateTime at;
  final String? userId;
  final String? queueItemId;

  /// `enqueued`, `attempt_failed`, `synced`, `held`, `run_completed`, …
  final String event;
  final String? code;
  final String? message;
  const SyncLogEntry({
    required this.id,
    required this.at,
    this.userId,
    this.queueItemId,
    required this.event,
    this.code,
    this.message,
  });
  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    map['id'] = Variable<int>(id);
    map['at'] = Variable<DateTime>(at);
    if (!nullToAbsent || userId != null) {
      map['user_id'] = Variable<String>(userId);
    }
    if (!nullToAbsent || queueItemId != null) {
      map['queue_item_id'] = Variable<String>(queueItemId);
    }
    map['event'] = Variable<String>(event);
    if (!nullToAbsent || code != null) {
      map['code'] = Variable<String>(code);
    }
    if (!nullToAbsent || message != null) {
      map['message'] = Variable<String>(message);
    }
    return map;
  }

  SyncLogCompanion toCompanion(bool nullToAbsent) {
    return SyncLogCompanion(
      id: Value(id),
      at: Value(at),
      userId: userId == null && nullToAbsent
          ? const Value.absent()
          : Value(userId),
      queueItemId: queueItemId == null && nullToAbsent
          ? const Value.absent()
          : Value(queueItemId),
      event: Value(event),
      code: code == null && nullToAbsent ? const Value.absent() : Value(code),
      message: message == null && nullToAbsent
          ? const Value.absent()
          : Value(message),
    );
  }

  factory SyncLogEntry.fromJson(
    Map<String, dynamic> json, {
    ValueSerializer? serializer,
  }) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return SyncLogEntry(
      id: serializer.fromJson<int>(json['id']),
      at: serializer.fromJson<DateTime>(json['at']),
      userId: serializer.fromJson<String?>(json['userId']),
      queueItemId: serializer.fromJson<String?>(json['queueItemId']),
      event: serializer.fromJson<String>(json['event']),
      code: serializer.fromJson<String?>(json['code']),
      message: serializer.fromJson<String?>(json['message']),
    );
  }
  @override
  Map<String, dynamic> toJson({ValueSerializer? serializer}) {
    serializer ??= driftRuntimeOptions.defaultSerializer;
    return <String, dynamic>{
      'id': serializer.toJson<int>(id),
      'at': serializer.toJson<DateTime>(at),
      'userId': serializer.toJson<String?>(userId),
      'queueItemId': serializer.toJson<String?>(queueItemId),
      'event': serializer.toJson<String>(event),
      'code': serializer.toJson<String?>(code),
      'message': serializer.toJson<String?>(message),
    };
  }

  SyncLogEntry copyWith({
    int? id,
    DateTime? at,
    Value<String?> userId = const Value.absent(),
    Value<String?> queueItemId = const Value.absent(),
    String? event,
    Value<String?> code = const Value.absent(),
    Value<String?> message = const Value.absent(),
  }) => SyncLogEntry(
    id: id ?? this.id,
    at: at ?? this.at,
    userId: userId.present ? userId.value : this.userId,
    queueItemId: queueItemId.present ? queueItemId.value : this.queueItemId,
    event: event ?? this.event,
    code: code.present ? code.value : this.code,
    message: message.present ? message.value : this.message,
  );
  SyncLogEntry copyWithCompanion(SyncLogCompanion data) {
    return SyncLogEntry(
      id: data.id.present ? data.id.value : this.id,
      at: data.at.present ? data.at.value : this.at,
      userId: data.userId.present ? data.userId.value : this.userId,
      queueItemId: data.queueItemId.present
          ? data.queueItemId.value
          : this.queueItemId,
      event: data.event.present ? data.event.value : this.event,
      code: data.code.present ? data.code.value : this.code,
      message: data.message.present ? data.message.value : this.message,
    );
  }

  @override
  String toString() {
    return (StringBuffer('SyncLogEntry(')
          ..write('id: $id, ')
          ..write('at: $at, ')
          ..write('userId: $userId, ')
          ..write('queueItemId: $queueItemId, ')
          ..write('event: $event, ')
          ..write('code: $code, ')
          ..write('message: $message')
          ..write(')'))
        .toString();
  }

  @override
  int get hashCode =>
      Object.hash(id, at, userId, queueItemId, event, code, message);
  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      (other is SyncLogEntry &&
          other.id == this.id &&
          other.at == this.at &&
          other.userId == this.userId &&
          other.queueItemId == this.queueItemId &&
          other.event == this.event &&
          other.code == this.code &&
          other.message == this.message);
}

class SyncLogCompanion extends UpdateCompanion<SyncLogEntry> {
  final Value<int> id;
  final Value<DateTime> at;
  final Value<String?> userId;
  final Value<String?> queueItemId;
  final Value<String> event;
  final Value<String?> code;
  final Value<String?> message;
  const SyncLogCompanion({
    this.id = const Value.absent(),
    this.at = const Value.absent(),
    this.userId = const Value.absent(),
    this.queueItemId = const Value.absent(),
    this.event = const Value.absent(),
    this.code = const Value.absent(),
    this.message = const Value.absent(),
  });
  SyncLogCompanion.insert({
    this.id = const Value.absent(),
    required DateTime at,
    this.userId = const Value.absent(),
    this.queueItemId = const Value.absent(),
    required String event,
    this.code = const Value.absent(),
    this.message = const Value.absent(),
  }) : at = Value(at),
       event = Value(event);
  static Insertable<SyncLogEntry> custom({
    Expression<int>? id,
    Expression<DateTime>? at,
    Expression<String>? userId,
    Expression<String>? queueItemId,
    Expression<String>? event,
    Expression<String>? code,
    Expression<String>? message,
  }) {
    return RawValuesInsertable({
      if (id != null) 'id': id,
      if (at != null) 'at': at,
      if (userId != null) 'user_id': userId,
      if (queueItemId != null) 'queue_item_id': queueItemId,
      if (event != null) 'event': event,
      if (code != null) 'code': code,
      if (message != null) 'message': message,
    });
  }

  SyncLogCompanion copyWith({
    Value<int>? id,
    Value<DateTime>? at,
    Value<String?>? userId,
    Value<String?>? queueItemId,
    Value<String>? event,
    Value<String?>? code,
    Value<String?>? message,
  }) {
    return SyncLogCompanion(
      id: id ?? this.id,
      at: at ?? this.at,
      userId: userId ?? this.userId,
      queueItemId: queueItemId ?? this.queueItemId,
      event: event ?? this.event,
      code: code ?? this.code,
      message: message ?? this.message,
    );
  }

  @override
  Map<String, Expression> toColumns(bool nullToAbsent) {
    final map = <String, Expression>{};
    if (id.present) {
      map['id'] = Variable<int>(id.value);
    }
    if (at.present) {
      map['at'] = Variable<DateTime>(at.value);
    }
    if (userId.present) {
      map['user_id'] = Variable<String>(userId.value);
    }
    if (queueItemId.present) {
      map['queue_item_id'] = Variable<String>(queueItemId.value);
    }
    if (event.present) {
      map['event'] = Variable<String>(event.value);
    }
    if (code.present) {
      map['code'] = Variable<String>(code.value);
    }
    if (message.present) {
      map['message'] = Variable<String>(message.value);
    }
    return map;
  }

  @override
  String toString() {
    return (StringBuffer('SyncLogCompanion(')
          ..write('id: $id, ')
          ..write('at: $at, ')
          ..write('userId: $userId, ')
          ..write('queueItemId: $queueItemId, ')
          ..write('event: $event, ')
          ..write('code: $code, ')
          ..write('message: $message')
          ..write(')'))
        .toString();
  }
}

abstract class _$AppDatabase extends GeneratedDatabase {
  _$AppDatabase(QueryExecutor e) : super(e);
  late final $CachedJobsTable cachedJobs = $CachedJobsTable(this);
  late final $CachedTasksTable cachedTasks = $CachedTasksTable(this);
  late final $CachedSlotsTable cachedSlots = $CachedSlotsTable(this);
  late final $CachedEquipmentLinesTable cachedEquipmentLines =
      $CachedEquipmentLinesTable(this);
  late final $CachedSerialsTable cachedSerials = $CachedSerialsTable(this);
  late final $CachedIssuesTable cachedIssues = $CachedIssuesTable(this);
  late final $CachedSignaturesTable cachedSignatures = $CachedSignaturesTable(
    this,
  );
  late final $CachedContactSheetsTable cachedContactSheets =
      $CachedContactSheetsTable(this);
  late final $CachedFeedsTable cachedFeeds = $CachedFeedsTable(this);
  late final $CachedNotificationsTable cachedNotifications =
      $CachedNotificationsTable(this);
  late final $LocalAttemptsTable localAttempts = $LocalAttemptsTable(this);
  late final $LocalCapturesTable localCaptures = $LocalCapturesTable(this);
  late final $LocalSerialsTable localSerials = $LocalSerialsTable(this);
  late final $LocalCheckInsTable localCheckIns = $LocalCheckInsTable(this);
  late final $LocalSiteReviewsTable localSiteReviews = $LocalSiteReviewsTable(
    this,
  );
  late final $LocalReportsTable localReports = $LocalReportsTable(this);
  late final $LocalDocumentsTable localDocuments = $LocalDocumentsTable(this);
  late final $PendingActionsTable pendingActions = $PendingActionsTable(this);
  late final $CaptureQueueItemsTable captureQueueItems =
      $CaptureQueueItemsTable(this);
  late final $QueueDependenciesTable queueDependencies =
      $QueueDependenciesTable(this);
  late final $SyncLeasesTable syncLeases = $SyncLeasesTable(this);
  late final $UploadPartsTable uploadParts = $UploadPartsTable(this);
  late final $SyncLogTable syncLog = $SyncLogTable(this);
  @override
  Iterable<TableInfo<Table, Object?>> get allTables =>
      allSchemaEntities.whereType<TableInfo<Table, Object?>>();
  @override
  List<DatabaseSchemaEntity> get allSchemaEntities => [
    cachedJobs,
    cachedTasks,
    cachedSlots,
    cachedEquipmentLines,
    cachedSerials,
    cachedIssues,
    cachedSignatures,
    cachedContactSheets,
    cachedFeeds,
    cachedNotifications,
    localAttempts,
    localCaptures,
    localSerials,
    localCheckIns,
    localSiteReviews,
    localReports,
    localDocuments,
    pendingActions,
    captureQueueItems,
    queueDependencies,
    syncLeases,
    uploadParts,
    syncLog,
  ];
  @override
  StreamQueryUpdateRules get streamUpdateRules => const StreamQueryUpdateRules([
    WritePropagation(
      on: TableUpdateQuery.onTableName(
        'capture_queue_items',
        limitUpdateKind: UpdateKind.delete,
      ),
      result: [TableUpdate('queue_dependencies', kind: UpdateKind.delete)],
    ),
    WritePropagation(
      on: TableUpdateQuery.onTableName(
        'capture_queue_items',
        limitUpdateKind: UpdateKind.delete,
      ),
      result: [TableUpdate('upload_parts', kind: UpdateKind.delete)],
    ),
  ]);
  @override
  DriftDatabaseOptions get options =>
      const DriftDatabaseOptions(storeDateTimeAsText: true);
}
