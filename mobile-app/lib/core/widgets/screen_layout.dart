import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../theme/app_theme.dart';

/// Page frame for light screens: safe area, optional [header] and a scrolling
/// [ScreenBody]-style content area. Keeps a 390 px phone layout centred on
/// wider screens (tablets, foldables).
class ScreenScaffold extends StatelessWidget {
  const ScreenScaffold({
    super.key,
    required this.body,
    this.header,
    this.bottomNavigationBar,
    this.overlayStyle = AppTheme.lightPageOverlay,
  });

  final Widget? header;
  final Widget body;
  final Widget? bottomNavigationBar;
  final SystemUiOverlayStyle overlayStyle;

  /// Content width cap; the design is drawn for a 390 px handset.
  static const double maxContentWidth = 560;

  @override
  Widget build(BuildContext context) {
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: overlayStyle,
      child: Scaffold(
        bottomNavigationBar: bottomNavigationBar,
        body: SafeArea(
          bottom: bottomNavigationBar == null,
          child: Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: maxContentWidth),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  ?header,
                  Expanded(child: body),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// Scrolling content column (`.mob .content`: 18 px sides, 15 px gaps). Widgets
/// in [bottom] are pushed to the bottom of the screen when there is room
/// (`.push`), and scroll with the content otherwise.
class ScreenBody extends StatelessWidget {
  const ScreenBody({
    super.key,
    required this.content,
    this.bottom = const [],
    this.gap = 15,
    this.padding = const EdgeInsets.fromLTRB(18, 3, 18, 19),
    this.onRefresh,
    this.controller,
  });

  /// Scrolling content at the top.
  final List<Widget> content;

  /// Bottom actions (`.push`).
  final List<Widget> bottom;
  final double gap;
  final EdgeInsets padding;
  final RefreshCallback? onRefresh;
  final ScrollController? controller;

  @override
  Widget build(BuildContext context) {
    final scroll = CustomScrollView(
      controller: controller,
      physics: const AlwaysScrollableScrollPhysics(),
      slivers: [
        SliverPadding(
          padding: EdgeInsets.fromLTRB(padding.left, padding.top, padding.right, 0),
          sliver: SliverList.list(children: _withGaps(content, gap)),
        ),
        SliverFillRemaining(
          hasScrollBody: false,
          child: Padding(
            padding: EdgeInsets.fromLTRB(padding.left, bottom.isEmpty ? 0 : gap, padding.right, padding.bottom),
            child: Column(
              mainAxisAlignment: MainAxisAlignment.end,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: _withGaps(bottom, 8),
            ),
          ),
        ),
      ],
    );
    if (onRefresh == null) return scroll;
    return RefreshIndicator(onRefresh: onRefresh!, child: scroll);
  }

  static List<Widget> _withGaps(List<Widget> widgets, double gap) {
    final result = <Widget>[];
    for (var i = 0; i < widgets.length; i++) {
      if (i > 0) result.add(SizedBox(height: gap));
      result.add(widgets[i]);
    }
    return result;
  }
}

/// `.big` title with the muted `.subhead` beneath it.
class ScreenTitle extends StatelessWidget {
  const ScreenTitle({super.key, required this.title, this.subtitle});

  final String title;
  final String? subtitle;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Semantics(header: true, child: Text(title, style: theme.textTheme.headlineSmall)),
        if (subtitle != null) ...[
          const SizedBox(height: 2),
          Text(subtitle!, style: theme.textTheme.bodyMedium?.copyWith(fontSize: 13, color: theme.colorScheme.onSurfaceVariant)),
        ],
      ],
    );
  }
}
