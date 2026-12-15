import { useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewInstance,
  type ViewInstance,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { isCheckbox, isInputGroup, isInputPanel, type InputPanel } from '../core/inputs';
import { gridOffsetPx, gridUnitsToPx, layoutDashboard, GRID_COLUMNS, type LayoutMode, type LayoutSection } from '../core/layout';
import { panelHasQueries } from '../core/datasource';
import type { Panel } from '../core/schema';
import { interpolate } from '../core/variables';
import { useDashboard, usePanelData, usePanelLinks } from './context';
import { LinkIcon } from './links';
import { RenderBoundary } from './RenderBoundary';
import { InputFormContext } from './inputs/formContext';
import { RevealContext } from './inputs/formFields';
import { InputGroupBody } from './inputs/InputGroup';
import { InputPanelBody } from './inputs/InputPanels';
import { panelComponent } from './panels/registry';
import { useLayout } from './panels/common';
import { useDashTheme } from './theme';
import { CONTROL_TEXT_MAX } from './textScale';

const GAP = 8;
const SIDE = 12;
const TITLE_H = 28;
const TABLET_WIDTH = 700;
/** Shortest a panel gets when capped to the viewport. */
const MIN_PANEL_H = 160;

export interface DashboardViewProps {
  /** "auto" uses the phone layout below 700pt of usable width (e.g. phones in portrait) and the original grid above. */
  mode?: LayoutMode | 'auto';
  header?: ReactNode;
  footer?: ReactNode;
  /** Shows pull-to-refresh. Defaults to true when any panel has queries. */
  refreshable?: boolean;
  /**
   * Called on pull-to-refresh before the panels query again, e.g. to fetch new data into the store.
   * The spinner shows until it settles; the panels query again either way.
   */
  onRefresh?: () => Promise<unknown> | void;
  /**
   * Wide screens too lay panels out in lines, keeping their widths, so an input's card grows to
   * fit what it shows (e.g. a text field's suggestions) instead of clipping it at its grid height.
   * InputForm sets it: a form has no charts to keep in line with each other.
   */
  flow?: boolean;
}

/** Renders the dashboard from the nearest <DashboardProvider>. */
export function DashboardView({ mode = 'auto', header, footer, refreshable, onRefresh, flow = false }: DashboardViewProps) {
  const theme = useDashTheme();
  const { dashboard, refresh, variables, variableInfo, setPinned } = useDashboard();
  // Prefer the measured container width (correct in split view and embedded screens);
  // the window width covers the first frame before layout has run.
  const [measured, onLayout] = useLayout();
  const window = useWindowDimensions();
  // Landscape phones put the notch and home indicator on the sides.
  const insets = useSafeAreaInsets();
  const width = (measured.width || window.width) - insets.left - insets.right;
  const layoutMode: LayoutMode = mode === 'auto' ? (width >= TABLET_WIDTH ? 'grid' : 'phone') : mode;
  const sections = useMemo(
    () => layoutDashboard(dashboard, layoutMode, { values: variables, info: variableInfo }),
    [dashboard, layoutMode, variables, variableInfo],
  );
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const { seen, viewportH, onScroll, onViewportLayout, onSectionLayout } = useSeenSections(window.height);
  // Keep every panel within one screen so a chart is never taller than the viewport (landscape phones).
  const maxPanelH = Math.max(MIN_PANEL_H, viewportH - SIDE * 2);
  const contentW = width - SIDE * 2;
  const canRefresh = refreshable ?? dashboard.panels.some((p) => panelHasQueries(p) || p.panels?.some(panelHasQueries));
  const scroll = useRef<ScrollViewInstance>(null);
  const scrollY = useRef(0);
  useRevealFocusedInput(scroll, scrollY);
  const reveal = useCallback((target: ViewInstance) => revealIn(scroll.current, scrollY.current, target), []);
  const [refreshing, setRefreshing] = useState(false);
  const pull = useCallback(() => {
    if (!onRefresh) return refresh();
    setRefreshing(true);
    void Promise.resolve()
      .then(onRefresh)
      .catch(() => {})
      .finally(() => {
        setRefreshing(false);
        refresh();
      });
  }, [onRefresh, refresh]);

  return (
    <View style={[styles.fill, { backgroundColor: theme.background }]} onLayout={onLayout}>
      {width > 0 && (
        <ScrollView
          ref={scroll}
          onScroll={(e) => {
            scrollY.current = e.nativeEvent.contentOffset.y;
            onScroll(e);
          }}
          // A pinned tooltip would scroll away with its chart; close it instead.
          onScrollBeginDrag={() => setPinned(null)}
          onLayout={onViewportLayout}
          scrollEventThrottle={100}
          contentContainerStyle={[styles.content, { paddingLeft: SIDE + insets.left, paddingRight: SIDE + insets.right }]}
          keyboardShouldPersistTaps="handled"
          // Dragging the page closes the keyboard: on a small phone it otherwise covers the tab bar with no way out.
          keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
          refreshControl={canRefresh ? <RefreshControl refreshing={refreshing} onRefresh={pull} /> : undefined}
        >
          {header}
          <RevealContext.Provider value={reveal}>
            {sections.map((section) => {
              const collapsed = toggled[section.key] ?? section.collapsed;
              return (
                <View key={section.key} style={styles.section} onLayout={(e) => onSectionLayout(section.key, e)}>
                  {section.row && (
                    <Pressable
                      onPress={() => setToggled((t) => ({ ...t, [section.key]: !collapsed }))}
                      style={styles.rowHeader}
                      accessibilityRole="button"
                      accessibilityState={{ expanded: !collapsed }}
                    >
                      <Text style={[styles.chevron, { color: theme.textMuted }]}>{collapsed ? '▸' : '▾'}</Text>
                      <Text style={[styles.rowTitle, { color: theme.text }]} numberOfLines={2} maxFontSizeMultiplier={CONTROL_TEXT_MAX}>
                        {interpolate(section.row.title ?? '', { values: variables, info: variableInfo, scoped: section.row.scopedVars, timezone: dashboard.timezone })}
                      </Text>
                    </Pressable>
                  )}
                  {!collapsed && layoutMode === 'grid' && !flow && (
                    <GridSection grid={section.grid} width={contentW} maxPanelH={maxPanelH} deferred={!seen.has(section.key)} />
                  )}
                  {!collapsed &&
                    (layoutMode === 'phone' || flow) &&
                    section.rows.map((row, ri) => (
                      <View key={ri} style={styles.row}>
                        {row.cells.map((cell) => {
                          const w = (contentW + GAP) * (cell.span / GRID_COLUMNS) - GAP;
                          return (
                            <PanelCard key={cell.key} panel={cell.panel} width={w} height={Math.min(gridUnitsToPx(row.h), maxPanelH)} deferred={!seen.has(section.key)} grow />
                          );
                        })}
                      </View>
                    ))}
                </View>
              );
            })}
          </RevealContext.Provider>
        </ScrollView>
      )}
      {footer}
    </View>
  );
}

/** Space left below a revealed field, so its edge isn't flush with the keyboard or the form's footer. */
const REVEAL_MARGIN = 16;

/** Scrolls `view` so `target` is fully in sight, or its top is when it's taller than the view. */
function revealIn(view: ScrollViewInstance | null, scrollY: number, target: ViewInstance) {
  if (!view) return;
  view.measureInWindow((_vx, viewTop, _vw, viewH) => {
    target.measureInWindow((_tx, top, _tw, h) => {
      const above = viewTop + REVEAL_MARGIN - top;
      const below = top + h + REVEAL_MARGIN - (viewTop + viewH);
      const by = above > 0 ? -above : below > 0 ? Math.min(below, -above) : 0;
      if (by) view.scrollTo({ y: Math.max(0, scrollY + by), animated: true });
    });
  });
}

/**
 * iOS doesn't scroll a focused field into view. Once the keyboard is up and the screen has made room for it, a field
 * near the bottom of a form can sit below what's visible, so you'd type without seeing it. Android does this itself.
 */
function useRevealFocusedInput(scroll: RefObject<ScrollViewInstance | null>, scrollY: RefObject<number>) {
  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    const sub = Keyboard.addListener('keyboardDidShow', () => {
      const input = TextInput.State.currentlyFocusedInput();
      const view = scroll.current;
      if (!input || !view) return;
      view.measureInWindow((_vx, viewTop, _vw, viewH) => {
        input.measureInWindow((_ix, inputTop, _iw, inputH) => {
          // Only fields in this scroll view's column, starting below its top edge.
          if (inputTop < viewTop) return;
          const overflow = inputTop + inputH + REVEAL_MARGIN - (viewTop + viewH);
          if (overflow > 0) view.scrollTo({ y: scrollY.current + overflow, animated: true });
        });
      });
    });
    return () => sub.remove();
  }, [scroll, scrollY]);
}

/**
 * A section's panels where Grafana puts them. Rather than capping one panel to the viewport,
 * which would leave it out of line with its neighbours, the whole grid is scaled down
 * vertically until its tallest panel fits (landscape phones).
 */
function GridSection({ grid, width, maxPanelH, deferred }: { grid: LayoutSection['grid']; width: number; maxPanelH: number; deferred: boolean }) {
  const colW = (width + GAP) / GRID_COLUMNS;
  const tallest = Math.max(0, ...grid.cells.map((c) => gridUnitsToPx(c.h)));
  const scale = tallest > maxPanelH ? maxPanelH / tallest : 1;
  return (
    <View style={{ height: gridUnitsToPx(grid.h) * scale }}>
      {grid.cells.map((cell) => (
        <View key={cell.key} style={[styles.gridCell, { left: cell.x * colW, top: gridOffsetPx(cell.y) * scale }]}>
          <PanelCard panel={cell.panel} width={cell.w * colW - GAP} height={gridUnitsToPx(cell.h) * scale} deferred={deferred} />
        </View>
      ))}
    </View>
  );
}

/**
 * Tracks which sections have come within a screen of the viewport. Their panels query from then
 * on; the rest render as empty cards, so a dashboard with dozens of repeated rows doesn't send
 * every query at once.
 */
function useSeenSections(viewportHeight: number) {
  const [seen, setSeen] = useState<ReadonlySet<string>>(new Set());
  const view = useRef({ y: 0, h: viewportHeight });
  const [viewportH, setViewportH] = useState(viewportHeight);
  const positions = useRef(new Map<string, { y: number; h: number }>());

  const reveal = useCallback(() => {
    const { y, h } = view.current;
    setSeen((prev) => {
      let next: Set<string> | null = null;
      for (const [key, p] of positions.current) {
        if (!prev.has(key) && p.y < y + 2 * h && p.y + p.h > y - h) (next ??= new Set(prev)).add(key);
      }
      return next ?? prev;
    });
  }, []);

  const onScroll = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      view.current = { y: e.nativeEvent.contentOffset.y, h: e.nativeEvent.layoutMeasurement.height };
      reveal();
    },
    [reveal],
  );

  // Rotation changes the viewport without a scroll event.
  const onViewportLayout = useCallback(
    (e: LayoutChangeEvent) => {
      const h = e.nativeEvent.layout.height;
      view.current = { ...view.current, h };
      setViewportH(h);
      reveal();
    },
    [reveal],
  );

  const onSectionLayout = useCallback(
    (key: string, e: LayoutChangeEvent) => {
      const { y, height } = e.nativeEvent.layout;
      positions.current.set(key, { y, h: height });
      reveal();
    },
    [reveal],
  );

  return { seen, viewportH, onScroll, onViewportLayout, onSectionLayout };
}

interface PanelCardProps {
  panel: Panel;
  width: number;
  height: number;
  deferred?: boolean;
  /**
   * Phone and flow layouts: an input's card takes `height` as a minimum and grows to fit, so choices that wrap onto
   * more rows, or a text field's suggestions, aren't cut off. Grid cards sit at fixed offsets and keep their height.
   */
  grow?: boolean;
}

/** One panel in its card. A panel that fails to render shows why in its place; the rest of the dashboard carries on. */
export function PanelCard(props: PanelCardProps) {
  const { panel, width, height } = props;
  return (
    <RenderBoundary resetKeys={[panel, width, height]} fallback={(error) => <PanelError panel={panel} width={width} height={height} error={error} />}>
      <PanelCardContent {...props} />
    </RenderBoundary>
  );
}

function PanelError({ panel, width, height, error }: { panel: Panel; width: number; height: number; error: Error }) {
  const theme = useDashTheme();
  return (
    <View style={[styles.card, { width, height, backgroundColor: theme.surface, borderColor: theme.danger }]} accessibilityRole="alert">
      {/* The raw title: interpolating it may be what failed. */}
      {!!panel.title && (
        <Text style={[styles.title, styles.errorTitle, { color: theme.text }]} numberOfLines={1}>
          {panel.title}
        </Text>
      )}
      <Text style={[styles.errorText, { color: theme.danger }]}>This panel couldn’t be shown.</Text>
      <Text style={[styles.errorText, { color: theme.textMuted }]} numberOfLines={3}>
        {error.message}
      </Text>
    </View>
  );
}

function PanelCardContent({ panel, width, height, deferred, grow }: PanelCardProps) {
  const theme = useDashTheme();
  const { fontScale } = useWindowDimensions();
  const { dashboard, variables, variableInfo } = useDashboard();
  const { resolve, openLinks } = usePanelLinks(panel);
  const group = isInputGroup(panel);
  const input = isInputPanel(panel) || group;
  const form = useContext(InputFormContext);
  const problem = group ? form?.group?.(panel)?.problem : isInputPanel(panel) ? form?.problem?.(panel.options.metric) : undefined;
  const hasLinks = !!panel.links?.length;
  const filled = !group && isInputPanel(panel) && !!form?.filled?.(panel.options.metric);
  // A checkbox's title is its label, in the body; a voice fill still shows in the card's border.
  const hasTitle = (!!panel.title && !isCheckbox(panel)) || hasLinks || !!problem || (filled && !isCheckbox(panel));
  const title = panel.title ? interpolate(panel.title, { values: variables, info: variableInfo, scoped: panel.scopedVars, timezone: dashboard.timezone }) : '';
  // The title row grows with Larger Text (up to the controls' cap) instead of clipping its title.
  const titleH = Math.ceil((TITLE_H - 8) * Math.min(Math.max(1, fontScale), CONTROL_TEXT_MAX)) + 8;
  // A group scrolls its items inside its card, so only single inputs grow.
  const size = grow && input && !group ? { minHeight: height } : { height };
  return (
    <View style={[styles.card, { width, ...size, backgroundColor: theme.surface, borderColor: filled ? theme.accent : theme.border }, filled && { borderWidth: 2 }]}>
      {hasTitle && (
        <View style={[styles.titleRow, { height: titleH - 8 }]}>
          <Text style={[styles.title, { color: theme.text }]} numberOfLines={1} maxFontSizeMultiplier={CONTROL_TEXT_MAX}>
            {title}
          </Text>
          {filled && !problem && (
            <Text style={[styles.problem, { color: theme.accent }]} numberOfLines={1} maxFontSizeMultiplier={CONTROL_TEXT_MAX}>
              From voice
            </Text>
          )}
          {!!problem && (
            <Text style={[styles.problem, { color: theme.danger }]} numberOfLines={1} maxFontSizeMultiplier={CONTROL_TEXT_MAX} accessibilityRole="alert">
              {problem}
            </Text>
          )}
          {hasLinks && (
            <Pressable
              onPress={() => openLinks(resolve(panel.links), title || undefined)}
              accessibilityRole="button"
              accessibilityLabel={panel.links!.length === 1 ? (panel.links![0].title || 'Open link') : 'Panel links'}
              hitSlop={10}
              style={({ pressed }) => [styles.titleLink, pressed && { opacity: 0.6 }]}
            >
              <LinkIcon color={theme.textMuted} />
            </Pressable>
          )}
        </View>
      )}
      <View style={styles.body}>
        {deferred && !input ? null : input ? (
          group ? <InputGroupBody panel={panel} /> : <InputPanelBody panel={panel as InputPanel} />
        ) : (
          <DataPanelBody panel={panel} width={width - 24} height={height - (hasTitle ? titleH : 0) - 16} />
        )}
      </View>
    </View>
  );
}

function DataPanelBody({ panel, width, height }: { panel: Panel; width: number; height: number }) {
  const theme = useDashTheme();
  const needsData = panelHasQueries(panel);
  const data = usePanelData(panel, width, needsData);
  const Component = panelComponent(panel.type);

  if (needsData && data.error) {
    return (
      <View style={styles.center}>
        <Text style={[styles.error, { color: theme.danger }]} numberOfLines={4}>
          {data.error}
        </Text>
      </View>
    );
  }
  if (needsData && data.loading && !data.frames.length) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={theme.textMuted} />
      </View>
    );
  }
  // panelComponent looks up a module-level registry, so the component's identity is stable per panel type.
  // eslint-disable-next-line react-hooks/static-components
  return <Component panel={panel} frames={data.frames} width={width} height={height} />;
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: SIDE, paddingBottom: 32, gap: GAP },
  section: { gap: GAP },
  rowHeader: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 6 },
  chevron: { fontSize: 14, width: 14 },
  rowTitle: { fontSize: 15, fontWeight: '600' },
  row: { flexDirection: 'row', gap: GAP },
  gridCell: { position: 'absolute' },
  card: { borderRadius: 10, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 12, paddingVertical: 8, overflow: 'hidden' },
  titleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginBottom: 8 },
  title: { flex: 1, fontSize: 13, fontWeight: '600' },
  titleLink: { paddingTop: 1 },
  problem: { fontSize: 12, fontWeight: '600', flexShrink: 1 },
  body: { flex: 1 },
  errorTitle: { flex: 0, marginBottom: 6 },
  errorText: { fontSize: 12, lineHeight: 17 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 8 },
  error: { fontSize: 12, textAlign: 'center' },
});
