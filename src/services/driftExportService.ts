import { ExportBundle } from '../types/curriculum';

export interface DriftReferenceFile {
  filename: string;
  title: string;
  summary: string;
  language: 'dart' | 'json';
  content: string;
}

export function getFlutterDriftReferenceFiles(bundle?: ExportBundle): DriftReferenceFile[] {
  const tablesDart = `// lib/data/local/tables.dart
// Profile-Aware Drift SQLite table definitions for Alif & Abacus (Android, iOS, Web)
import 'package:drift/drift.dart';

class CurriculumProfiles extends Table {
  TextColumn get id => text()();
  TextColumn get name => text()();
  TextColumn get version => text().withDefault(const Constant('1.0.0'))();
  TextColumn get description => text().withDefault(const Constant(''))();
  RealColumn get defaultStrokeWidth => real().withDefault(const Constant(0.052))();
  RealColumn get defaultHitTolerance => real().withDefault(const Constant(0.155))();
  DateTimeColumn get updatedAt => dateTime().withDefault(currentDateAndTime)();

  @override
  Set<Column> get primaryKey => {id};
}

class LearningItems extends Table {
  TextColumn get id => text()();
  TextColumn get profileId => text().withDefault(const Constant('default-custom'))();
  TextColumn get language => text()(); // 'en' | 'ur'
  TextColumn get moduleType => text()(); // 'alphabet' | 'word' | 'counting'
  TextColumn get symbol => text()();
  TextColumn get secondarySymbol => text().nullable()();
  TextColumn get label => text()();
  TextColumn get bilingualGloss => text().nullable()();
  TextColumn get transliteration => text().nullable()();
  TextColumn get phonicsPrompt => text()();
  TextColumn get themeCategory => text().nullable()(); // 'animals' | 'fruits' | 'nature' | 'home'
  TextColumn get linkedLetter => text().nullable()(); // Linked alphabet symbol (start, middle, or end)
  TextColumn get letterBreakdownJson => text().nullable()(); // JSON list of constituent letters
  IntColumn get numericValue => integer().nullable()();
  TextColumn get visualKey => text()();
  TextColumn get audioAssetPath => text().nullable()();
  TextColumn get fontFamilyOverride => text().nullable()();
  IntColumn get sortOrder => integer().withDefault(const Constant(0))();
  BoolColumn get isActive => boolean().withDefault(const Constant(true))();
  DateTimeColumn get updatedAt => dateTime().withDefault(currentDateAndTime)();

  @override
  Set<Column> get primaryKey => {id, profileId};
}

class TracePaths extends Table {
  TextColumn get id => text()();
  TextColumn get profileId => text().withDefault(const Constant('default-custom'))();
  TextColumn get learningItemId => text()();
  TextColumn get language => text()(); // 'en' | 'ur'
  TextColumn get guideText => text()();
  TextColumn get fontFamily => text()(); // e.g. 'JameelNooriNastaliq' or 'Outfit'
  RealColumn get guideScale => real().withDefault(const Constant(1.0))();
  TextColumn get canvasAspect => text().nullable()(); // '1:1' | '4:3' | '16:9'
  RealColumn get previewZoom => real().withDefault(const Constant(1.0))();
  RealColumn get previewPanX => real().withDefault(const Constant(0.0))();
  RealColumn get previewPanY => real().withDefault(const Constant(0.0))();
  RealColumn get strokeWidthOverride => real().nullable()();
  RealColumn get hitToleranceOverride => real().nullable()();
  DateTimeColumn get updatedAt => dateTime().withDefault(currentDateAndTime)();

  @override
  Set<Column> get primaryKey => {id, profileId};
}

class TraceStrokes extends Table {
  TextColumn get id => text()();
  TextColumn get profileId => text().withDefault(const Constant('default-custom'))();
  TextColumn get tracePathId => text()();
  IntColumn get strokeIndex => integer()(); // 0-based writing order
  TextColumn get pointsJson => text()(); // JSON list of normalized {x, y, corner?} in [0..1]
  TextColumn get directionHint => text().nullable()();
  BoolColumn get isDot => boolean().withDefault(const Constant(false))();

  @override
  Set<Column> get primaryKey => {id, profileId};
}

class AudioManifestEntries extends Table {
  TextColumn get learningItemId => text()();
  TextColumn get profileId => text()();
  TextColumn get fileName => text()();
  TextColumn get assetPath => text()();
  TextColumn get mimeType => text()();
  IntColumn get durationMs => integer().withDefault(const Constant(0))();
  TextColumn get source => text()(); // 'recording' | 'dropped_file' | 'live_capture' | 'ai_tts' | 'seed_path'

  @override
  Set<Column> get primaryKey => {learningItemId, profileId};
}

class AppSettingsTable extends Table {
  TextColumn get id => text().withDefault(const Constant('singleton'))();
  TextColumn get activeProfileId => text().withDefault(const Constant('default-custom'))();
  TextColumn get preferredLanguage => text().withDefault(const Constant('en'))();
  BoolColumn get soundEnabled => boolean().withDefault(const Constant(true))();
  RealColumn get guideOpacity => real().withDefault(const Constant(0.28))();
  TextColumn get handedness => text().withDefault(const Constant('right'))();

  @override
  Set<Column> get primaryKey => {id};
}
`;

  const appDatabaseDart = `// lib/data/local/app_database.dart
// Profile-Aware Offline-First Drift Database for Android, iOS & Web
import 'dart:convert';
import 'package:drift/drift.dart';
import 'tables.dart';

part 'app_database.g.dart';

@DriftDatabase(
  tables: [
    CurriculumProfiles,
    LearningItems,
    TracePaths,
    TraceStrokes,
    AudioManifestEntries,
    AppSettingsTable,
  ],
)
class AppDatabase extends _$AppDatabase {
  AppDatabase(super.executor);

  @override
  int get schemaVersion => 2;

  Future<List<LearningItem>> getActiveItems({
    required String profileId,
    required String language,
    required String moduleType,
  }) {
    return (select(learningItems)
          ..where((t) =>
              t.profileId.equals(profileId) &
              t.language.equals(language) &
              t.moduleType.equals(moduleType) &
              t.isActive.equals(true))
          ..orderBy([(t) => OrderingTerm.asc(t.sortOrder)]))
        .get();
  }

  Future<List<TraceStroke>> getOrderedStrokesForItem(
    String profileId,
    String itemId,
  ) async {
    final path = await (select(tracePaths)
          ..where((t) =>
              t.profileId.equals(profileId) &
              t.learningItemId.equals(itemId)))
        .getSingleOrNull();
    if (path == null) return [];
    return (select(traceStrokes)
          ..where((t) =>
              t.profileId.equals(profileId) &
              t.tracePathId.equals(path.id))
          ..orderBy([(t) => OrderingTerm.asc(t.strokeIndex)]))
        .get();
  }

  Future<void> importJsonBundle(Map<String, dynamic> bundle) async {
    await transaction(() async {
      final profileMap = bundle['profile'] as Map<String, dynamic>?;
      final profileId = (profileMap?['id'] as String?) ?? 'default-custom';

      await into(curriculumProfiles).insertOnConflictUpdate(
        CurriculumProfilesCompanion.insert(
          id: profileId,
          name: (profileMap?['name'] as String?) ?? 'Imported Profile',
          version: Value((profileMap?['version'] as String?) ?? '1.0.0'),
          description: Value((profileMap?['description'] as String?) ?? ''),
          defaultStrokeWidth: Value(
            (profileMap?['defaultStrokeWidth'] as num?)?.toDouble() ?? 0.052,
          ),
          defaultHitTolerance: Value(
            (profileMap?['defaultHitTolerance'] as num?)?.toDouble() ?? 0.155,
          ),
        ),
      );

      final items = (bundle['learningItems'] as List<dynamic>? ?? []);
      for (final raw in items) {
        final map = raw as Map<String, dynamic>;
        await into(learningItems).insertOnConflictUpdate(
          LearningItemsCompanion.insert(
            id: map['id'] as String,
            profileId: Value(profileId),
            language: map['language'] as String,
            moduleType: map['moduleType'] as String,
            symbol: map['symbol'] as String,
            secondarySymbol: Value(map['secondarySymbol'] as String?),
            label: map['label'] as String,
            bilingualGloss: Value(map['bilingualGloss'] as String?),
            transliteration: Value(map['transliteration'] as String?),
            phonicsPrompt: map['phonicsPrompt'] as String? ?? map['label'] as String,
            themeCategory: Value(map['themeCategory'] as String?),
            linkedLetter: Value(map['linkedLetter'] as String?),
            letterBreakdownJson: Value(
              map['letterBreakdown'] != null ? jsonEncode(map['letterBreakdown']) : null,
            ),
            numericValue: Value(map['numericValue'] as int?),
            visualKey: map['visualKey'] as String? ?? 'star',
            audioAssetPath: Value(map['audioAssetPath'] as String?),
            fontFamilyOverride: Value(map['fontFamilyOverride'] as String?),
            sortOrder: Value(map['sortOrder'] as int? ?? 0),
            isActive: Value(map['isActive'] as bool? ?? true),
          ),
        );
      }

      final paths = (bundle['tracePaths'] as List<dynamic>? ?? []);
      for (final rawPath in paths) {
        final p = rawPath as Map<String, dynamic>;
        final pathId = p['id'] as String;
        final panMap = p['previewPan'] as Map<String, dynamic>?;
        await into(tracePaths).insertOnConflictUpdate(
          TracePathsCompanion.insert(
            id: pathId,
            profileId: Value(profileId),
            learningItemId: p['learningItemId'] as String,
            language: p['language'] as String,
            guideText: p['guideText'] as String,
            fontFamily: p['fontFamily'] as String,
            guideScale: Value((p['guideScale'] as num?)?.toDouble() ?? 1.0),
            canvasAspect: Value(p['canvasAspect'] as String?),
            previewZoom: Value((p['previewZoom'] as num?)?.toDouble() ?? 1.0),
            previewPanX: Value((panMap?['x'] as num?)?.toDouble() ?? 0.0),
            previewPanY: Value((panMap?['y'] as num?)?.toDouble() ?? 0.0),
            strokeWidthOverride: Value((p['strokeWidth'] as num?)?.toDouble()),
            hitToleranceOverride: Value((p['hitTolerance'] as num?)?.toDouble()),
          ),
        );
        await (delete(traceStrokes)
              ..where((s) => s.profileId.equals(profileId) & s.tracePathId.equals(pathId)))
            .go();
        final strokes = (p['strokes'] as List<dynamic>? ?? []);
        for (var i = 0; i < strokes.length; i++) {
          final s = strokes[i] as Map<String, dynamic>;
          await into(traceStrokes).insert(
            TraceStrokesCompanion.insert(
              id: s['id'] as String,
              profileId: Value(profileId),
              tracePathId: pathId,
              strokeIndex: s['strokeIndex'] as int? ?? i,
              pointsJson: jsonEncode(s['points']),
              directionHint: Value(s['directionHint'] as String?),
              isDot: Value(s['isDot'] as bool? ?? false),
            ),
          );
        }
      }

      final audioEntries = (bundle['audioManifest'] as List<dynamic>? ?? []);
      for (final rawAudio in audioEntries) {
        final a = rawAudio as Map<String, dynamic>;
        await into(audioManifestEntries).insertOnConflictUpdate(
          AudioManifestEntriesCompanion.insert(
            learningItemId: a['learningItemId'] as String,
            profileId: profileId,
            fileName: a['fileName'] as String,
            assetPath: a['assetPath'] as String,
            mimeType: a['mimeType'] as String? ?? 'audio/mpeg',
            durationMs: Value(a['durationMs'] as int? ?? 0),
            source: a['source'] as String? ?? 'seed_path',
          ),
        );
      }
    });
  }
}
`;

  const tracePainterDart = `// lib/features/tracing/trace_canvas_painter.dart
// Flutter CustomPainter rendering normalized [0..1] multi-stroke paths
// respecting profile-level & per-item strokeWidth and hitTolerance rules.
import 'package:flutter/material.dart';

class TraceVertex {
  final double dx; // Normalized 0.0..1.0
  final double dy; // Normalized 0.0..1.0
  final bool corner; // True for sharp bend / cusp vertex

  const TraceVertex(this.dx, this.dy, {this.corner = false});
}

class NormalizedStroke {
  final int strokeIndex;
  final List<TraceVertex> points;
  final bool isDot;
  final String? directionHint;

  const NormalizedStroke({
    required this.strokeIndex,
    required this.points,
    this.isDot = false,
    this.directionHint,
  });
}

class GuidedTracePainter extends CustomPainter {
  final List<NormalizedStroke> strokes;
  final int activeStrokeIndex;
  final List<Offset> userDrawnPoints;
  final Offset? demoCursor;
  final double strokeWidthRatio; // Resolved: item override ?? profile default (0.052)
  final double hitTolerance;     // Resolved: item override ?? profile default (0.155)
  final double previewZoom;
  final Offset previewPan;

  const GuidedTracePainter({
    required this.strokes,
    required this.activeStrokeIndex,
    required this.userDrawnPoints,
    this.demoCursor,
    this.strokeWidthRatio = 0.052,
    this.hitTolerance = 0.155,
    this.previewZoom = 1.0,
    this.previewPan = Offset.zero,
  });

  @override
  void paint(Canvas canvas, Size size) {
    final unit = size.shortestSide;
    canvas.save();
    canvas.translate(size.width / 2, size.height / 2);
    canvas.scale(previewZoom, previewZoom);
    canvas.translate(
      -(0.5 + previewPan.dx) * size.width,
      -(0.5 + previewPan.dy) * size.height,
    );

    final completedPaint = Paint()
      ..color = const Color(0xFF3E7B5E)
      ..strokeWidth = unit * strokeWidthRatio
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round
      ..style = PaintingStyle.stroke;

    final bandPaint = Paint()
      ..color = const Color(0xFF2F5D8C).withOpacity(0.14)
      ..strokeWidth = unit * (hitTolerance * 0.78)
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round
      ..style = PaintingStyle.stroke;

    final guidePaint = Paint()
      ..color = const Color(0xFF2F5D8C).withOpacity(0.42)
      ..strokeWidth = unit * (strokeWidthRatio * 0.62)
      ..strokeCap = StrokeCap.round
      ..style = PaintingStyle.stroke;

    final activeUserPaint = Paint()
      ..color = const Color(0xFF2F5D8C)
      ..strokeWidth = unit * strokeWidthRatio
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round
      ..style = PaintingStyle.stroke;

    for (final stroke in strokes) {
      final scaled = stroke.points
          .map((p) => Offset(p.dx * size.width, p.dy * size.height))
          .toList();
      if (scaled.isEmpty) continue;

      final isDone = stroke.strokeIndex < activeStrokeIndex;
      final isCurrent = stroke.strokeIndex == activeStrokeIndex;

      if (stroke.isDot || scaled.length == 1) {
        if (isCurrent) {
          canvas.drawCircle(
            scaled.first,
            unit * (hitTolerance * 0.55),
            Paint()..color = const Color(0xFFC86D3B).withOpacity(0.12),
          );
        }
        canvas.drawCircle(
          scaled.first,
          unit * (isDone ? 0.036 : 0.03),
          Paint()
            ..color = isDone
                ? const Color(0xFF3E7B5E)
                : const Color(0xFFC86D3B).withOpacity(0.45),
        );
        continue;
      }

      // Split into smooth Catmull-Rom sub-chains at every sharp corner vertex
      final path = Path()..moveTo(scaled.first.dx, scaled.first.dy);
      var chainStart = 0;
      for (var i = 1; i < scaled.length; i++) {
        final isCornerBreak = i < scaled.length - 1 && stroke.points[i].corner;
        if (isCornerBreak || i == scaled.length - 1) {
          final chain = scaled.sublist(chainStart, i + 1);
          if (chain.length == 2) {
            path.lineTo(chain[1].dx, chain[1].dy);
          } else {
            for (var k = 0; k < chain.length - 1; k++) {
              final p0 = k == 0 ? chain[0] : chain[k - 1];
              final p1 = chain[k];
              final p2 = chain[k + 1];
              final p3 = k + 2 < chain.length ? chain[k + 2] : p2;
              path.cubicTo(
                p1.dx + (p2.dx - p0.dx) / 6,
                p1.dy + (p2.dy - p0.dy) / 6,
                p2.dx - (p3.dx - p1.dx) / 6,
                p2.dy - (p3.dy - p1.dy) / 6,
                p2.dx,
                p2.dy,
              );
            }
          }
          chainStart = i;
        }
      }
      if (isCurrent) {
        canvas.drawPath(path, bandPaint);
      }
      canvas.drawPath(path, isDone ? completedPaint : guidePaint);
    }

    if (userDrawnPoints.length > 1) {
      final userPath = Path()
        ..moveTo(userDrawnPoints.first.dx * size.width,
            userDrawnPoints.first.dy * size.height);
      for (var i = 1; i < userDrawnPoints.length; i++) {
        userPath.lineTo(
          userDrawnPoints[i].dx * size.width,
          userDrawnPoints[i].dy * size.height,
        );
      }
      canvas.drawPath(userPath, activeUserPaint);
    }

    if (demoCursor != null) {
      canvas.drawCircle(
        Offset(demoCursor!.dx * size.width, demoCursor!.dy * size.height),
        unit * 0.038,
        Paint()..color = const Color(0xFFC86D3B),
      );
    }

    canvas.restore();
  }

  @override
  bool shouldRepaint(covariant GuidedTracePainter oldDelegate) => true;
}
`;

  const files: DriftReferenceFile[] = [
    {
      filename: 'tables.dart',
      title: 'Profile-Aware Drift SQLite Tables',
      summary:
        'Relational schema including CurriculumProfiles, AudioManifestEntries, and per-item width/tolerance overrides.',
      language: 'dart',
      content: tablesDart,
    },
    {
      filename: 'app_database.dart',
      title: 'Profile-Aware Drift Database & Importer',
      summary:
        'Offline-first @DriftDatabase v2 class importing profile metadata, trace overrides, and audio manifest.',
      language: 'dart',
      content: appDatabaseDart,
    },
    {
      filename: 'trace_canvas_painter.dart',
      title: 'Flutter Guided Trace Painter',
      summary:
        'Normalized [0..1] CustomPainter accepting resolved strokeWidthRatio and hitTolerance bands.',
      language: 'dart',
      content: tracePainterDart,
    },
  ];

  if (bundle) {
    if (bundle.audioManifest) {
      files.push({
        filename: 'audio_manifest.json',
        title: 'Profile Audio Asset Manifest',
        summary: `${bundle.audioManifest.length} audio asset mappings for profile "${
          bundle.profile?.name ?? 'Default'
        }".`,
        language: 'json',
        content: JSON.stringify(
          {
            profile: bundle.profile,
            audioManifest: bundle.audioManifest,
          },
          null,
          2
        ),
      });
    }

    files.push({
      filename: 'alif_abacus_seed.json',
      title: 'Live Profile Curriculum & Trace JSON',
      summary: `${bundle.learningItems.length} learning items and ${bundle.tracePaths.length} trace paths for profile "${
        bundle.profile?.name ?? 'Default'
      }".`,
      language: 'json',
      content: JSON.stringify(bundle, null, 2),
    });
  }

  return files;
}

export function triggerTextDownload(
  filename: string,
  content: string,
  mimeType = 'text/plain'
): void {
  const blob = new Blob([content], { type: `${mimeType};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function triggerBlobDownload(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
