import ImageEditDialog, {
  type ImageEdit,
} from "./image-markup/ImageEditDialog";
import SnapshotProperties from "./snapshot/SnapshotProperties";
import { captureSnapshot, type SnapshotOptions } from "./snapshot/capture";
import type { ViewBounds } from "./appearance";
import {
  collectImageAssets,
  maxImageLibraryFile,
  type ImageAsset,
  type ImageAssets,
} from "./image-markup/assets";
import {
  prepareImageFile,
  prepareImageAssets,
  type ImageRendition,
} from "./image-markup/rendition";
import { placeImageFrame } from "./image-markup/geometry";
import { useHandNavigation } from "./viewing/useHandNavigation";
import { readContent, type ContentIndex } from "./viewing/content-snapping";
import { GridDialog } from "./viewing/DrawingGrid";
import type { SnapTarget } from "./viewing/markup-snapping";
import { liveReadout } from "./viewing/live-readout";
import {
  readReadoutSetting,
  writeReadoutSetting,
} from "./viewing/readout-setting";
import {
  applyPanelSizes,
  PanelResizer,
  usePanelSizes,
} from "./shell/PanelResizer";
import {
  useWorkspaceProfiles,
  WorkspaceProfilesDialog,
} from "./shell/WorkspaceProfilesDialog";
import type { WorkspaceProfile } from "./shell/workspace-profiles";
import {
  activePanels,
  defaultDock,
  defaultShown,
  dockedPanels,
  panelLabels,
  sideLabels,
  type ShownPanels,
} from "./shell/panel-dock";
import {
  applyPanelDock,
  ArrangePanelsDialog,
  DockTargets,
  movePanel,
  panelDragType,
  usePanelDock,
} from "./shell/PanelDock";
import {
  defaultPanelSizes,
  panelSides,
  type PanelSide,
} from "./shell/panel-sizes";
import {
  cycleSort,
  listColumns,
  markupTypeLabel,
  measurementText,
  readListView,
  sortMarkups,
  toggleColumn,
  writeListView,
  type ListView,
} from "./markups-list/list-view";
import {
  fixedVertexCounts,
  vertexTools,
  type CutoutDrawing,
  type CutoutKind,
} from "./viewing/drawing-gestures";
import MeasurementCaptionProperties from "./viewing/MeasurementCaptionProperties";
import RiseDropProperties from "./viewing/RiseDropProperties";
import CutoutProperties from "./viewing/CutoutProperties";
import CurvedPolylengthProperties from "./viewing/CurvedPolylengthProperties";
import { fitArcThroughPoint } from "./viewing/arc-segment";
import BoxedTextDialog, {
  BoxedTextProperties,
  type BoxedTextEdit,
} from "./callout/CalloutDialog";
import { boxedTextFromCorners, resolveBoxedText } from "./callout/geometry";
import {
  boxedTextLabel,
  boxedTextMarkup,
  boxedTextStyleUpdate,
  isBoxedTextKind,
  type BoxedTextKind,
  type BoxedTextMarkup,
} from "./callout/markup";
import WallDimensionsDialog, {
  WallAreaProperties,
} from "./viewing/WallDimensionsDialog";
import { isSimplePolygon } from "./polygon-geometry";
import { ellipseFromCorners } from "./ellipse-geometry";
import {
  hasMeasurementCaptions,
  type CaptionTarget,
} from "./viewing/measurement-captions";
import AutomaticLinks from "./navigation/AutomaticLinks";
import { useModalInvoker } from "./dialogs/useModalInvoker";
import PrintSheetsDialog from "./printing/PrintSheetsDialog";
import { printDocumentSheets, type PrintOptions } from "./printing/print";
import { externalURL } from "../electron/external-url.mjs";
import type { NavigationTarget } from "./navigation/targets";
import {
  DocumentResources,
  documentName,
  type DocumentSessionProps,
  type ReviewDocument,
} from "./documents/session";
import { useToolLibrary } from "./documents/ToolLibraryProvider";
import SheetRevisionDialog from "./page-authoring/SheetRevisionDialog";
import {
  prepareSheetRevisions,
  type RevisionPreparation,
  type applySheetRevisions,
} from "./page-authoring/sheet-revisions";
import DuplicateSheetsReview from "./page-authoring/DuplicateSheetsReview";
import {
  duplicateSheets,
  type DuplicatedSheets,
} from "./page-authoring/duplicate-sheets";
import PDFSearchPanel from "./PDFSearchPanel";
import type { SearchHighlights } from "./pdf-search";
import { textMarkupKinds, type TextMarkupKind } from "./text-markup";
import { loadingText, type PDFTextSelection } from "./PDFTextLayer";
import ToolChest from "./ToolChest";
import {
  emptyToolLibrary,
  writeToolLibrary,
  toolLibraryKey,
  saveTool,
  toolProperties,
  placeTool,
  parseToolLibrary,
  mergeToolLibraries,
  libraryWithSets,
  type SavedTool,
  type ToolSet,
  type ToolLibrary,
} from "./tool-library";
import {
  groupMarkups,
  ungroupMarkups,
  renameGroup,
  normalizeGroups,
  markupUnits,
  selectableUnits,
  selectMarkup,
} from "./markup-groups";
import {
  copyMarkups,
  captureMarkups,
  placePaperMarkups,
  duplicateMarkups,
  pasteMarkups,
  applyMarkupEdits,
  sheetMarkups,
  alignMarkups,
  type Alignment,
} from "./markup-editing";
import MultiMarkupProperties from "./MultiMarkupProperties";
import TransformDialog from "./markup-transform/TransformDialog";
import {
  transformMarkups,
  type SelectionTransform,
} from "./markup-transform/transform";
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  Fragment,
  type CSSProperties,
  type ReactNode,
} from "react";
import type { PageViewport, PDFDocumentProxy } from "pdfjs-dist";
import {
  ArrowUpRight,
  MousePointer2,
  Hand,
  TextSelect,
  Minus,
  Square,
  Circle,
  Cloud,
  Pencil,
  Highlighter,
  Type,
  MessageSquareText,
  TextCursorInput,
  Ruler,
  Radius,
  Diameter,
  Spline,
  Pentagon,
  ScanLine,
  Hash,
  Box,
  BrickWall,
  Triangle,
  FolderOpen,
  Download,
  Printer,
  Save,
  Undo2,
  Redo2,
  ZoomIn,
  ZoomOut,
  RotateCw,
  ChevronLeft,
  ChevronRight,
  Layers,
  FileText,
  Image as ImageIcon,
  Scan as SnapshotIcon,
  X,
  Check,
  Search,
  Copy,
  Trash2,
  Maximize,
  Bookmark,
  LayoutGrid,
  Wrench,
  ChevronsLeft,
  ChevronsRight,
  FilePlus2,
  FileInput,
  SlidersHorizontal,
  List,
} from "lucide-react";
import { MenuBar, type MenuDefinition } from "./shell/MenuBar";
import { CursorPosition } from "./shell/CursorPosition";
import { ShortcutsDialog } from "./shell/ShortcutsDialog";
import {
  commandChord,
  panelChords,
  panelForKey,
  shortcutGroups,
  toolForKey,
  toolShortcut,
  type PanelName,
} from "./shell/shortcuts";
import {
  emptyProject,
  orderedPages,
  validateProjectPages,
  sourcePageDescription,
  includedMarkups,
  pageNumber,
  markupSchema,
  calibrationForMarkup,
  markupScale,
  transformScale,
  updatePageScales,
  scaleForPage,
  type ScalePage,
  updateScaleRegion,
  type Scale,
  type ScaleRegion,
  type ScaleScope,
  ratioScale,
  label,
  markupCSV,
  quantityCSV,
  measurementKinds,
  isRadialMeasurementKind,
  supportsCutouts,
  withSegmentArc,
  wallAreaBreakdown,
  wallAreaLabels,
  wallDimensionsError,
  requiresCalibrationSnapshot,
  distance,
  units,
  type Project,
  type Tool,
  type Markup,
  type Point,
  type Unit,
  type CropBox,
  type WallDimensions,
} from "./model";
import { demoPDF, openPDF, exportPDF } from "./pdf";
import {
  loadProject,
  saveProject,
  download,
  type SourceFiles,
  type DocumentSnapshot,
} from "./project";
import { combinePDFs, type CombinedDocument } from "./pdf-combine";
import SourceLibrary from "./SourceLibrary";
import NavigationEditor from "./navigation/NavigationEditor";
import {
  editNavigation,
  type NavigationEdit,
  type EditedTarget,
} from "./navigation/authoring";
import type { PageLink } from "./navigation/targets";
import BookmarkPanel from "./BookmarkPanel";
import { useNavigation } from "./navigation/useNavigation";
import { useNavigationSource } from "./navigation/useNavigationSource";
import { minimumZoom, maximumZoom } from "./navigation/geometry";
import CropSheet from "./CropSheet";
import BatchCropDialog from "./page-authoring/BatchCropDialog";
import {
  prepareBatchCrop,
  applyBatchCrop,
  type BatchCropPreparation,
  type BatchCropOptions,
} from "./page-authoring/batch-crop";
import ScaleEditor from "./ScaleEditor";
import ScaleControls from "./ScaleControls";
import InsertReview from "./InsertReview";
import {
  copySheets,
  pasteSheets,
  type PasteScale,
} from "./page-authoring/sheet-clipboard";
import ThumbnailMenu, {
  type ThumbnailTarget,
} from "./page-authoring/ThumbnailMenu";
import PastePagesDialog from "./page-authoring/PastePagesDialog";
import BlankSheetsDialog from "./page-authoring/BlankSheetsDialog";
import {
  createBlankPDF,
  type BlankSheetsOptions,
} from "./page-authoring/blank-sheets";
import DocumentView from "./DocumentView";
import PageThumbnail from "./PageThumbnail";
import SheetOrganizer from "./SheetOrganizer";
import QuantitySummary from "./QuantitySummary";
import { convertNativeAnnotations } from "./native-import";
import type { AnnotationCoverage } from "./annotation-data";
import { prepareOriginal, prepareRenderingSource } from "./rendering-source";
const tools = [
  ["select", "Select", MousePointer2],
  ["hand", "Hand", Hand],
  ["text-select", "Select PDF text", TextSelect],
  ["line", "Line", Minus],
  ["arrow", "Arrow", ArrowUpRight],
  ["rectangle", "Rectangle", Square],
  ["ellipse", "Ellipse", Circle],
  ["arc", "Arc", Spline],
  ["cloud", "Cloud", Cloud],
  ["pen", "Pen", Pencil],
  ["highlight", "Highlight", Highlighter],
  ["text", "Text", Type],
  ["callout", "Callout", MessageSquareText],
  ["text-box", "Text box", TextCursorInput],
  ["image", "Image", ImageIcon],
  ["snapshot", "Snapshot", SnapshotIcon],
  ["polygon", "Polygon", Pentagon],
  ["path", "Path", Spline],
  ["length", "Length", Ruler],
  ["polyline", "Polylength", Spline],
  ["area", "Area", Pentagon],
  ["perimeter", "Perimeter", ScanLine],
  ["angle", "Angle", Triangle],
  ["radius", "Radius", Radius],
  ["diameter", "Diameter", Diameter],
  ["count", "Count", Hash],
  ["volume", "Volume", Box],
  ["wall-area", "Wall area", BrickWall],
] as const;
const boxCornerSteps = [
  "Choose the first text box corner",
  "Choose the opposite text box corner",
];
const placementSteps = {
  arc: [
    "Choose the start point",
    "Choose a point on the arc",
    "Choose the end point",
  ],
  callout: ["Choose the leader tip", ...boxCornerSteps],
  "text-box": boxCornerSteps,
  image: ["Choose the first image corner", "Choose the opposite image corner"],
};
const fixedPlacement = (tool: Tool): tool is "arc" | "image" | BoxedTextKind =>
  tool === "arc" || tool === "image" || isBoxedTextKind(tool);

function writeMarkupClipboard(text: string) {
  return window.desktop
    ? window.desktop.writeMarkupClipboard(text)
    : navigator.clipboard.writeText(text);
}

type PreparedSnapshot = {
  markup: Markup;
  view: PageViewport;
  assets: ImageAssets;
};
function projectStamp(project: Project) {
  const { imageAssets: _imageAssets, ...metadata } = project;
  return JSON.stringify(metadata);
}

function fitArcPlacement(draft: Markup, end: Point): Markup | null {
  if (draft.points.length !== 2) return null;
  const [start, through] = draft.points;
  const arc = fitArcThroughPoint(start, through, end);
  return arc
    ? { ...draft, points: [start, end], segmentArcs: { 0: arc } }
    : null;
}

/** The visibility flag of each side; the bottom side keeps its first name. */
const sideFlags = { left: "left", right: "right", bottom: "markups" } as const;
const colors = [
  "#d94841",
  "#d9931c",
  "#218267",
  "#3178c6",
  "#9254b8",
  "#253c45",
];
export default function App({
  id,
  active,
  blocked,
  seed,
  tabs,
  windowMenu,
  onNew,
  sheetClip,
  onCopySheets,
  onOpen,
  onFiles,
  onSample,
  onStatus,
  onLoaded,
  onRegister,
}: DocumentSessionProps) {
  const resources = useRef(new DocumentResources<PDFDocumentProxy>());
  const [exportMode, setExportMode] = useState<"flattened" | "annotations">(
    "flattened",
  );
  const [nativeConversionOpen, setNativeConversionOpen] = useState(false);
  const [annotationCoverage, setAnnotationCoverage] =
    useState<AnnotationCoverage | null>(null);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [printOpen, setPrintOpen] = useState(false);
  const [wallSession, setWallSession] = useState<{
    markupId: string;
    page: number;
    base: DocumentSnapshot;
  } | null>(null);
  const [boxedTextSession, setBoxedTextSession] = useState<{
    entry: BoxedTextMarkup;
    view: PageViewport;
    base: DocumentSnapshot;
    creating: boolean;
  } | null>(null);
  const [imageEditSession, setImageEditSession] = useState<{
    markup: Markup;
    asset: ImageAsset;
    view: PageViewport;
    base: DocumentSnapshot;
  } | null>(null);
  const [pasteAt, setPasteAt] = useState<number | null>(null);
  const [thumbnailMode, setThumbnailMode] = useState(false);
  const [thumbnailMenu, setThumbnailMenu] = useState<ThumbnailTarget | null>(
    null,
  );
  const closeThumbnailMenu = useCallback(() => setThumbnailMenu(null), []);
  useLayoutEffect(() => {
    if (!active || blocked) closeThumbnailMenu();
  }, [active, blocked, closeThumbnailMenu]);
  const [thumbnailSelection, setThumbnailSelection] = useState<number[]>([]);
  const thumbnailAnchor = useRef<number | null>(null);
  const [organizerOpen, setOrganizerOpen] = useState(false);
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const [batchCropSession, setBatchCropSession] =
    useState<BatchCropPreparation | null>(null);
  const [cropSession, setCropSession] = useState<{
    base: DocumentSnapshot;
    page: number;
  } | null>(null);
  const [blankSession, setBlankSession] = useState<{
    base: DocumentSnapshot | null;
    page: number;
    size?: [number, number];
  } | null>(null);
  const [pendingInsert, setPendingInsert] = useState<{
    result: CombinedDocument;
    base: DocumentSnapshot;
  } | null>(null);
  const [pendingDuplicate, setPendingDuplicate] = useState<{
    base: DocumentSnapshot;
    result: DuplicatedSheets;
  } | null>(null);
  const [revisionSession, setRevisionSession] =
    useState<RevisionPreparation | null>(null);
  const revisionInput = useRef<HTMLInputElement>(null);
  const revisionRequest = useRef<{
    base: DocumentSnapshot;
    pages: number[];
  } | null>(null);
  const [originals, setOriginals] = useState<SourceFiles>({});
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null),
    [bytes, setBytes] = useState<Uint8Array | null>(null);
  const [project, setProject] = useState<Project>(emptyProject("Untitled")),
    [saved, setSaved] = useState("");
  const past = useRef<DocumentSnapshot[]>([]),
    future = useRef<DocumentSnapshot[]>([]);
  const [page, setPage] = useState(0),
    [zoom, setZoom] = useState(0.9),
    [tool, setTool] = useState<Tool>("select"),
    [selected, setSelected] = useState<string[]>([]);
  const imageInput = useRef<HTMLInputElement>(null);
  const placementContext = useMemo(
    () => ({ active, blocked, doc, page, project, tool }),
    [active, blocked, doc, page, project, tool],
  );
  const currentPlacementContext = useRef(placementContext);
  const [imageSeed, setImageSeed] = useState<{
    owner: typeof placementContext;
    id: string;
    assets: ImageAssets;
    pixels: ImageRendition;
    name: string;
  } | null>(null);
  const placingImage = imageSeed?.owner === placementContext ? imageSeed : null;
  useLayoutEffect(() => {
    currentPlacementContext.current = placementContext;
    if (draftRef.current?.kind === "image") {
      draftRef.current = null;
      setDraft(null);
      setPlacementError("");
    }
    setImageSeed((seed) => (seed?.owner === placementContext ? seed : null));
  }, [placementContext]);
  const [snapshotOptions, setSnapshotOptions] = useState<SnapshotOptions>({
    dpi: 150,
    includeMarkups: false,
  });
  const [snapshotRegion, setSnapshotRegion] = useState<{
    owner: typeof placementContext;
    area: ViewBounds;
    prepared?: PreparedSnapshot;
    placing?: boolean;
  } | null>(null);
  const activeSnapshot =
    snapshotRegion?.owner === placementContext ? snapshotRegion : null;
  const snapshotJob = useRef<AbortController | null>(null);
  const [preparingSnapshot, setPreparingSnapshot] = useState(false);
  useLayoutEffect(() => {
    setSnapshotRegion((region) =>
      region?.owner === placementContext ? region : null,
    );
    return () => snapshotJob.current?.abort();
  }, [placementContext]);

  const [hoverPoint, setHoverPoint] = useState<Point | null>(null);
  // Markups list presentation is workspace view state, outside editing undo.
  const [listView, setListViewState] = useState(() =>
    readListView(localStorage),
  );
  const setListView = (next: ListView) => {
    setListViewState(next);
    writeListView(localStorage, next);
  };
  const [showGrid, setShowGrid] = useState(false);
  const [snapGrid, setSnapGrid] = useState(false);
  const [gridSpacing, setGridSpacing] = useState(18);
  const [gridDialog, setGridDialog] = useState(false);
  const [crosshair, setCrosshair] = useState(false);
  const [snapToMarkup, setSnapToMarkup] = useState(false);
  const [snapToContent, setSnapToContent] = useState(false);
  const [sheetTargets, setSheetTargets] = useState<{
    doc: PDFDocumentProxy;
    page: number;
    index?: ContentIndex;
    failure?: string;
  }>();
  useEffect(() => {
    if (!doc || !active || !snapToContent) {
      setSheetTargets(undefined);
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    void readContent(doc, page, signal).then(
      (index) => {
        if (!signal.aborted) setSheetTargets({ doc, page, index });
      },
      (error) => {
        if (!signal.aborted)
          setSheetTargets({
            doc,
            page,
            failure:
              error instanceof RangeError
                ? "Too many PDF snap points"
                : "PDF snapping unavailable",
          });
      },
    );
    return () => controller.abort();
  }, [doc, page, active, snapToContent]);
  const content =
    snapToContent && sheetTargets?.doc === doc && sheetTargets?.page === page
      ? sheetTargets
      : undefined;
  const contentMessage = !snapToContent
    ? "Snap to PDF vector endpoints and midpoints"
    : (content?.failure ??
      (!content?.index
        ? "Finding PDF snap points…"
        : content.index.count
          ? content.index.count + " PDF snap points"
          : "No supported PDF linework"));
  const [showReadout, setShowReadout] = useState(() =>
    readReadoutSetting(localStorage),
  );
  const toggleReadout = () => {
    const next = !showReadout;
    setShowReadout(next);
    writeReadoutSetting(localStorage, next);
    setNotice(`Pointer measurement readout ${next ? "on" : "off"}.`);
  };
  const [snapGuide, setSnapGuide] = useState<SnapTarget | null>(null);
  useLayoutEffect(() => {
    setSnapGuide(null);
    setHoverPoint(null);
  }, [
    active,
    blocked,
    doc,
    page,
    zoom,
    tool,
    project,
    selected,
    snapToMarkup,
    snapToContent,
    snapGrid,
    gridSpacing,
  ]);
  const textSelection = useRef<PDFTextSelection>(null);
  const [textState, setTextState] = useState(loadingText);
  const [groupMembers, setGroupMembers] = useState(false),
    [groupName, setGroupName] = useState("");
  const [draft, setDraft] = useState<Markup | null>(null),
    draftRef = useRef<Markup | null>(null);
  const [placementError, setPlacementError] = useState("");
  const [cutoutDraft, setCutoutDraft] = useState<
    | (CutoutDrawing & {
        parent: string;
        base: Project;
      })
    | null
  >(null);
  const [segmentSelection, setSegmentSelection] = useState<{
    parent: string;
    index: number;
  } | null>(null);
  const [arcDraft, setArcDraft] = useState<{
    parent: string;
    index: number;
    base: Project;
    page: number;
    pinned?: Point;
  } | null>(null);
  const [cutoutSelection, setCutoutSelection] = useState<{
    parent: string;
    index: number;
  } | null>(null);
  const [color, setColor] = useState(colors[0]),
    [width, setWidth] = useState(2),
    [comment, setComment] = useState("Review note"),
    [subject, setSubject] = useState(""),
    [author, setAuthor] = useState("Reviewer"),
    [layer, setLayer] = useState("General"),
    [depth, setDepth] = useState(1);
  const [busy, setBusy] = useState(""),
    [notice, setNotice] = useState(""),
    [error, setError] = useState("");
  const [scaleSession, setScaleSession] = useState<{
    base: Project;
    page: number;
    pages: ScalePage[];
    region?: ScaleRegion;
    points?: Point[];
    axis: "both" | "horizontal" | "vertical";
    userUnit: number;
    rotation: number;
  } | null>(null);
  const [regionToRedraw, setRegionToRedraw] = useState<string | null>(null);
  const [calibrationTarget, setCalibrationTarget] = useState<{
    regionId?: string;
    axis: "both" | "horizontal" | "vertical";
  } | null>(null);
  const [scaleScopeValue, setScaleScopeValue] = useState("auto"),
    [highlightRegions, setHighlightRegions] = useState(true),
    [depthUnit, setDepthUnit] = useState<Unit>("ft");
  const scaleScope: ScaleScope =
    scaleScopeValue === "page"
      ? { kind: "page" }
      : scaleScopeValue.startsWith("region:")
        ? { kind: "region", id: scaleScopeValue.slice(7) }
        : { kind: "auto" };
  const [filter, setFilter] = useState("");
  const dock = usePanelDock();
  // The panel each side prefers; the dock decides whether it can show there.
  const [shownPanels, setShownPanels] = useState<ShownPanels>(defaultShown);
  const activePanel = activePanels(dock, shownPanels);
  const [draggedPanel, setDraggedPanel] = useState<PanelName>();
  const [arrangeOpen, setArrangeOpen] = useState(false);
  const [searchFocus, setSearchFocus] = useState(0);
  const [panels, setPanels] = useState({
    left: true,
    right: true,
    markups: true,
    status: true,
  });
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [profilesOpen, setProfilesOpen] = useState(false);
  const panelSizes = usePanelSizes();
  const profiles = useWorkspaceProfiles();
  // A profile restores view state only: it never enters editing undo.
  const applyProfile = (profile: WorkspaceProfile) => {
    setPanels(profile.panels);
    applyPanelDock(profile.dock);
    setShownPanels(profile.shown);
    applyPanelSizes(profile.sizes);
    setListView(profile.list);
    setNotice(`Workspace profile “${profile.name}” applied.`);
  };
  const center = useRef<HTMLElement>(null);
  const sideOpen = (side: PanelSide) =>
    panels[sideFlags[side]] && !!activePanel[side];
  const panelOpen = (name: PanelName) =>
    panels[sideFlags[dock[name]]] && activePanel[dock[name]] === name;
  const revealPanel = (name: PanelName, side = dock[name]) => {
    setShownPanels((value) => ({ ...value, [side]: name }));
    setPanels((value) => ({ ...value, [sideFlags[side]]: true }));
  };
  // Menu and keyboard chords collapse an open panel. A rail click does so only
  // for a panel alone on its side, so repeating the click on a shared side
  // never hides the content.
  const showPanel = (name: PanelName, collapse = true) => {
    if (collapse && panelOpen(name))
      setPanels((value) => ({ ...value, [sideFlags[dock[name]]]: false }));
    else revealPanel(name);
  };
  // Docking is workspace view state: it never enters editing undo.
  const dockPanel = (name: PanelName, side: PanelSide) => {
    if (dock[name] === side) return;
    movePanel(name, side);
    revealPanel(name, side);
    setNotice(`${panelLabels[name]} docked ${sideLabels[side].toLowerCase()}.`);
  };
  const togglePanels = () =>
    setPanels((value) => {
      const shown = !(value.left || value.right || value.markups);
      return { ...value, left: shown, right: shown, markups: shown };
    });
  const openSearch = () => {
    revealPanel("pages");
    setSearchFocus((value) => value + 1);
  };
  const [searchHighlights, setSearchHighlights] =
    useState<SearchHighlights | null>(null);
  const {
    library,
    setLibrary,
    libraryError,
    setLibraryError,
    libraryPending,
    recentTools,
    setRecentTools,
  } = useToolLibrary();
  const [repeatTool, setRepeatTool] = useState(true);
  const [activeSaved, setActiveSaved] = useState<{
    tool: SavedTool;
    set: ToolSet;
    imageAssets?: ImageAssets;
  } | null>(null);
  const insertInput = useRef<HTMLInputElement>(null);
  const workspace = useRef<HTMLDivElement>(null);
  const drawingSurface = useRef<SVGSVGElement>(null);
  const [followLinks, setFollowLinks] = useState(true);
  const [drawingLink, setDrawingLink] = useState(false);
  const [navigationSession, setNavigationSession] = useState<{
    base: DocumentSnapshot;
    kind: "bookmark" | "link" | "automatic";
    captured: Extract<EditedTarget, { kind: "page" }>;
    rect?: PageLink["rect"];
  } | null>(null);
  const openNavigationEditor = (
    kind: "bookmark" | "link" | "automatic",
    rect?: PageLink["rect"],
  ) => {
    if (kind !== "automatic") rememberNavigationInvoker();
    setDrawingLink(false);
    setNavigationSession({
      base: capture(),
      kind,
      captured: navigation.captureTarget(),
      rect,
    });
  };
  const applyNavigationEdit = async (edit: NavigationEdit) => {
    await run(
      "Updating PDF navigation…",
      async () => {
        if (!navigationSession || !isCurrentSnapshot(navigationSession.base))
          throw new Error(
            "The document changed. Reopen the navigation editor.",
          );
        const next = await editNavigation(navigationSession.base, edit);
        await applySnapshot(next, () => {
          past.current.push(capture());
          future.current = [];
        });
        setNavigationSession(null);
        setNotice(
          "PDF navigation updated. Undo restores the previous version; original source files remain unchanged.",
        );
      },
      true,
    );
  };
  useLayoutEffect(() => {
    if (!active) setSearchFocus(0);
  }, [active]);
  const pages = doc ? orderedPages(project, doc.numPages) : [];
  const pagePosition = pages.indexOf(page);
  useLayoutEffect(() => {
    setThumbnailSelection([]);
    thumbnailAnchor.current = page;
  }, [doc, page, project.pageOrder]);
  const selectedPages = thumbnailSelection.length
    ? pages.filter((i) => thumbnailSelection.includes(i))
    : [page];
  const currentStamp = useMemo(() => projectStamp(project), [project]);
  const dirty = !!doc && currentStamp !== saved;
  const committedSnapshot = useRef({ project, pdf: bytes, originals });
  useLayoutEffect(() => {
    committedSnapshot.current = { project, pdf: bytes, originals };
  }, [project, bytes, originals]);
  const matchesSnapshot = (
    base: DocumentSnapshot,
    target: typeof committedSnapshot.current,
  ) =>
    base.project === target.project &&
    base.pdf === target.pdf &&
    base.originals === target.originals;
  const isCurrentSnapshot = (base: DocumentSnapshot) =>
    matchesSnapshot(base, committedSnapshot.current);
  const isRenderedSnapshot = (base: DocumentSnapshot) =>
    matchesSnapshot(base, { project, pdf: bytes, originals });
  const capture = (): DocumentSnapshot => {
    if (!bytes) throw new Error("Open a PDF before editing the document.");
    return { project, pdf: bytes, originals };
  };
  const change = useCallback(
    (next: Project) => {
      if (!bytes) return;
      const base = capture();
      if (!isCurrentSnapshot(base))
        throw new Error(
          "The drawing changed before the edit completed. Try again on the current sheet.",
        );
      const imageAssets = collectImageAssets(next.markups, next.imageAssets);
      past.current.push(base);
      future.current = [];
      if (imageAssets === next.imageAssets) setProject(next);
      else {
        const committed = { ...next };
        if (imageAssets) committed.imageAssets = imageAssets;
        else delete committed.imageAssets;
        setProject(committed);
      }
      if (next.pageOrder && !next.pageOrder.includes(page)) {
        setPage(next.pageOrder[0]);
        setSelected([]);
        draftRef.current = null;
        setDraft(null);
      }
    },
    [project, page, bytes, originals],
  );
  const reportError = useCallback((e: unknown) => {
    setError(e instanceof Error ? e.message : String(e));
  }, []);
  const navigationSource = useNavigationSource(bytes, page);
  const navigation = useNavigation({
    doc,
    source: bytes,
    project,
    page,
    zoom,
    active,
    enabled: !blocked && !busy,
    workspace,
    onPage: setCurrentPage,
    onZoom: setZoom,
    onNotice: setNotice,
    onError: reportError,
  });
  const modalSessionActive = active && !blocked && !!doc;
  const rememberNavigationInvoker = useModalInvoker({
    active: modalSessionActive,
    open: !!navigationSession && navigationSession.kind !== "automatic",
    ready:
      !busy &&
      !navigation.loading &&
      (!!navigationSource.bookmarks || !!navigationSource.error),
  });
  const rememberPrintInvoker = useModalInvoker({
    active: modalSessionActive,
    open: printOpen,
    ready: !busy,
  });
  const rememberWallInvoker = useModalInvoker({
    active: modalSessionActive,
    open: !!wallSession,
    ready: !busy,
  });
  const rememberBoxedTextInvoker = useModalInvoker({
    active: modalSessionActive,
    open: !!boxedTextSession,
    ready: !busy,
  });
  const rememberImageEditInvoker = useModalInvoker({
    active: modalSessionActive,
    open: !!imageEditSession,
    ready: !busy,
  });
  const [transformOpen, setTransformOpen] = useState(false);
  const rememberTransformInvoker = useModalInvoker({
    active: modalSessionActive,
    open: transformOpen,
    ready: !busy,
  });
  const [captionSelection, setCaptionSelection] = useState<{
    id: string;
    target: CaptionTarget;
  } | null>(null);
  const [captionViewport, setCaptionViewport] = useState<{
    doc: PDFDocumentProxy;
    page: number;
    rotation: number;
    view: PageViewport;
  } | null>(null);
  const pageRotation = project.rotations[page] ?? 0;
  const paperView =
    captionViewport?.doc === doc &&
    captionViewport.page === page &&
    captionViewport.rotation === pageRotation
      ? captionViewport.view
      : undefined;
  // usePageCanvas supplies a scale-1 paper view at every zoom. Crop and
  // source edits replace the PDF proxy, which invalidates this binding.
  const onViewReady = useCallback(
    (view: PageViewport, shownPage: number, shownZoom: number) => {
      navigation.onViewReady(view, shownPage, shownZoom);
      if (doc)
        setCaptionViewport((current) =>
          current?.view === view
            ? current
            : { doc, page: shownPage, rotation: pageRotation, view },
        );
    },
    [doc, pageRotation, navigation.onViewReady],
  );
  const handNavigation = useHandNavigation({
    host: workspace,
    enabled: active && !blocked && !busy && !!doc,
    hand: tool === "hand",
    page,
    zoomAt: navigation.zoomAt,
  });
  const followDestination = (target: NavigationTarget) => {
    if (target.kind !== "uri") return void navigation.navigate(target);
    void run("Opening external link…", async () => {
      const url = externalURL(target.url);
      if (window.desktop) await window.desktop.openExternal(url);
      else if (window.confirm(`Open this link in your browser?\n${url}`))
        window.open(url, "_blank", "noopener,noreferrer");
    });
  };
  const setWorkingDraft = (m: Markup | null) => {
    setHoverPoint(null);
    if (!m || fixedPlacement(m.kind)) setPlacementError("");
    if (!m) setSnapGuide(null);
    draftRef.current = m;
    setDraft(m);
  };
  const busyRef = useRef(false);
  const run = async <T,>(
    title: string,
    fn: () => Promise<T>,
    propagate = false,
  ): Promise<T | undefined> => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(title);
    setError("");
    try {
      return await fn();
    } catch (e) {
      reportError(e);
      if (propagate) throw e;
    } finally {
      busyRef.current = false;
      setBusy("");
    }
  };
  const replace = async (
    data: Uint8Array,
    next: Project,
    imported: Awaited<ReturnType<typeof prepareOriginal>> | null = null,
    sourceFiles: SourceFiles = {},
  ) => {
    const prepared =
      imported?.prepared ?? (await prepareRenderingSource(data, next));
    const opened = resources.current.own(await openPDF(prepared.bytes));
    try {
      validateProjectPages(next, opened.numPages);
    } catch (error) {
      await resources.current.release(opened);
      throw error;
    }
    const old = doc;
    setDoc(opened);
    setBytes(data);
    setDrawingLink(false);
    setNavigationSession(null);
    setOriginals(sourceFiles);
    setPendingInsert(null);
    setPendingDuplicate(null);
    setRevisionSession(null);
    setBlankSession(null);
    setActiveSaved(null);
    setSourcesOpen(false);
    setCropSession(null);
    setBatchCropSession(null);
    setScaleSession(null);
    setCalibrationTarget(null);
    setScaleScopeValue("auto");
    setRegionToRedraw(null);
    setProject(next);
    setAnnotationCoverage({
      editable: next.markups.length,
      preserved: prepared.nativeCount ?? 0,
      incomplete: prepared.nativeCount === null,
      reasons: [
        ...new Set([
          ...(imported?.coverage.reasons ?? []),
          ...prepared.reasons,
        ]),
      ],
    });
    setSaved(projectStamp(next));
    past.current = [];
    future.current = [];
    setPage(orderedPages(next, opened.numPages)[0]);
    setOrganizerOpen(false);
    setSelected([]);
    setWorkingDraft(null);
    setTool("select");
    setNotice("Document opened locally");
    if (old) await resources.current.release(old);
    return {
      doc: opened,
      project: next,
      page: orderedPages(next, opened.numPages)[0],
    };
  };
  const applySnapshot = async (
    nextState: DocumentSnapshot,
    onCommit: () => void,
  ) => {
    const next = nextState.project;
    const changedSources =
      nextState.pdf !== bytes ||
      JSON.stringify(project.annotationSources) !==
        JSON.stringify(next.annotationSources) ||
      JSON.stringify(project.crops) !== JSON.stringify(next.crops);
    const prepared = changedSources
      ? await prepareRenderingSource(nextState.pdf, next)
      : null;
    const opened = prepared
      ? resources.current.own(await openPDF(prepared.bytes))
      : null;
    const pageCount = opened?.numPages ?? doc?.numPages ?? 0;
    try {
      validateProjectPages(next, pageCount);
    } catch (error) {
      if (opened) await resources.current.release(opened);
      throw error;
    }
    onCommit();
    setActiveSaved(null);
    setDrawingLink(false);
    setProject(next);
    setBytes(nextState.pdf);
    setOriginals(nextState.originals);
    if (!orderedPages(next, pageCount).includes(page))
      setPage(orderedPages(next, pageCount)[0]);
    setSelected([]);
    setWorkingDraft(null);
    setAnnotationCoverage((current) =>
      current
        ? {
            ...current,
            editable: next.markups.length,
            preserved: prepared
              ? (prepared.nativeCount ?? 0)
              : current.preserved,
            incomplete: prepared
              ? prepared.nativeCount === null
              : current.incomplete,
            reasons: prepared ? prepared.reasons : current.reasons,
          }
        : null,
    );
    if (opened) {
      const old = doc;
      setDoc(opened);
      if (old) await resources.current.release(old);
    }
  };
  const openScaleEditor = (
    options: {
      region?: ScaleRegion;
      bounds?: CropBox;
      points?: Point[];
      axis?: "both" | "horizontal" | "vertical";
    } = {},
  ) =>
    void run("Preparing scale controls…", async () => {
      if (!doc) return;
      const pdfPage = await doc.getPage(page + 1);
      const region =
        (options.region
          ? {
              ...options.region,
              bounds: options.bounds ?? options.region.bounds,
            }
          : undefined) ??
        (options.bounds
          ? {
              id: crypto.randomUUID(),
              page,
              name: `Region ${project.scaleRegions.filter((r) => r.page === page).length + 1}`,
              bounds: options.bounds,
              scale:
                project.scales[page] ?? ratioScale(48, "ft", pdfPage.userUnit),
            }
          : undefined);
      const scalePages: ScalePage[] = [];
      // Fetch each selected document page's own transform once; batch application
      // must never copy raw PDF-point factors between different UserUnit values.
      if (!region)
        for (const [index, sourcePage] of orderedPages(
          project,
          doc.numPages,
        ).entries()) {
          const target =
            sourcePage === page ? pdfPage : await doc.getPage(sourcePage + 1);
          scalePages.push({
            page: sourcePage,
            label: `Sheet ${index + 1} · ${sourcePageDescription(project, sourcePage)}`,
            userUnit: target.userUnit,
            rotation:
              (target.rotate + (project.rotations[sourcePage] ?? 0)) % 360,
          });
        }
      setScaleSession({
        pages: scalePages,
        base: project,
        page,
        region,
        points: options.points,
        axis: options.axis ?? "both",
        userUnit: pdfPage.userUnit,
        rotation: (pdfPage.rotate + (project.rotations[page] ?? 0)) % 360,
      });
    });
  const applyScale = (
    scale: Scale,
    name: string,
    recalculate: boolean,
    selectedPages: number[],
  ) => {
    if (!scaleSession) return;
    if (scaleSession.base !== project)
      throw new Error(
        "The document changed while the scale editor was open. Close it and try again.",
      );
    const next = scaleSession.region
      ? updateScaleRegion(
          project,
          { ...scaleSession.region, name, scale },
          recalculate,
        )
      : updatePageScales(
          project,
          Object.fromEntries(
            selectedPages.map((p) => {
              const target = scaleSession.pages.find((t) => t.page === p);
              if (!target)
                throw new Error(
                  "A selected sheet is unavailable. Reopen the scale editor.",
                );
              return [p, scaleForPage(scale, scaleSession, target)];
            }),
          ),
          recalculate,
        );
    change(next);
    setScaleSession(null);
    setNotice(
      recalculate
        ? "Scale updated and assigned measurements recalculated. Review any unresolved regions in the register."
        : "Scale updated. Existing measurements retain their calibration.",
    );
  };
  const [polygonMeasurement, setPolygonMeasurement] = useState<
    "preserve" | "area" | "perimeter"
  >("preserve");
  const convertNative = () =>
    void run("Converting native annotations…", async () => {
      if (!bytes) return;
      const result = await convertNativeAnnotations(bytes, project, {
        polygonMeasurement,
      });
      if (result.converted)
        await applySnapshot({ ...capture(), project: result.project }, () => {
          past.current.push(capture());
          future.current = [];
        });
      setAnnotationCoverage(result.coverage);
      setNativeConversionOpen(false);
      setNotice(
        `${result.converted} native annotations converted. Originals remain in the .ops source PDF.`,
      );
    });
  const openBatchCrop = (pages: number[]) =>
    void run("Preparing batch crop…", async () => {
      const base = capture();
      const prepared = await prepareBatchCrop(base, pages);
      if (!isCurrentSnapshot(base))
        throw new Error(
          "The document changed while preparing the crop. Try again.",
        );
      setWorkingDraft(null);
      setOrganizerOpen(false);
      setBatchCropSession(prepared);
    });
  const confirmBatchCrop = (options: BatchCropOptions) =>
    void run("Applying batch crop…", async () => {
      if (!batchCropSession) return;
      if (!isCurrentSnapshot(batchCropSession.base))
        throw new Error(
          "The document changed while the crop review was open. Close it and try again.",
        );
      const snapshot = applyBatchCrop(batchCropSession, options);
      if (
        JSON.stringify(snapshot.project.crops) !== JSON.stringify(project.crops)
      )
        await applySnapshot(snapshot, () => {
          past.current.push(capture());
          future.current = [];
        });
      setBatchCropSession(null);
      setNotice(
        `Crop applied to ${batchCropSession.sheets.length} sheets. Original content, markups, scales and quantities are retained.`,
      );
    });
  const applyCrop = (crop: CropBox | null) =>
    void run("Applying sheet crop…", async () => {
      if (!cropSession) return;
      if (!isCurrentSnapshot(cropSession.base))
        throw new Error(
          "The document changed while the crop editor was open. Close it and try again.",
        );
      const crops = { ...project.crops };
      if (crop) crops[cropSession.page] = crop;
      else delete crops[cropSession.page];
      if (JSON.stringify(crops) !== JSON.stringify(project.crops))
        await applySnapshot(
          { ...capture(), project: { ...project, crops } },
          () => {
            past.current.push(capture());
            future.current = [];
          },
        );
      setCropSession(null);
      setNotice(
        "Sheet crop applied. Original content, markups and scales are retained.",
      );
    });
  const openBlankSheets = () =>
    void run("Preparing blank sheets…", async () => {
      const base = doc && bytes ? capture() : null;
      let size: [number, number] | undefined;
      if (doc) {
        const sheet = await doc.getPage(page + 1);
        const viewport = sheet.getViewport({
          scale: 1,
          rotation: (sheet.rotate + (project.rotations[page] ?? 0)) % 360,
        });
        size = [viewport.width, viewport.height];
      }
      setWorkingDraft(null);
      setBlankSession({ base, page, size });
    });
  const createProject = async (options: BlankSheetsOptions) => {
    const file = await createBlankPDF(options);
    const next = emptyProject(file.name);
    const result = await replace(file.bytes, next);
    setSaved("");
    if (sheetClip)
      requestAnimationFrame(() =>
        document
          .querySelector<HTMLButtonElement>(".page-card.selected")
          ?.focus({ preventScroll: true }),
      );
    setNotice(
      `${options.count} blank ${options.count === 1 ? "sheet" : "sheets"} created. Save a project or export a PDF to keep them.`,
    );
    return result;
  };
  const createBlankSheets = (options: BlankSheetsOptions) =>
    void run("Creating blank sheets…", async () => {
      if (!blankSession) return;
      const { base } = blankSession;
      if (base ? !isCurrentSnapshot(base) : !!doc)
        throw new Error(
          "The document changed. Reopen Blank sheets and try again.",
        );
      if (base) {
        const file = await createBlankPDF(options);
        const result = await combinePDFs(base, [file], blankSession.page);
        setSelected([]);
        setPendingInsert({ base, result });
        setBlankSession(null);
      } else await createProject(options);
    });
  const prepareInsert = (files: File[]) =>
    void run("Preparing PDF insertion…", async () => {
      if (!bytes || !doc || !files.length) return;
      const base = capture();
      const inputs = await Promise.all(
        files.map(async (file) => ({
          name: file.name,
          bytes: new Uint8Array(await file.arrayBuffer()),
        })),
      );
      const result = await combinePDFs(base, inputs, page);
      setWorkingDraft(null);
      setSelected([]);
      setPendingInsert({ base, result });
    });
  const confirmInsert = () =>
    void run("Inserting PDFs…", async () => {
      if (!pendingInsert) return;
      if (!isCurrentSnapshot(pendingInsert.base))
        throw new Error(
          "The document changed after insertion was prepared. Cancel and select the PDFs again.",
        );
      const { result } = pendingInsert;
      await applySnapshot(result.snapshot, () => {
        past.current.push(capture());
        future.current = [];
      });
      setPendingInsert(null);
      setNotice(
        `${result.addedPages} ${result.addedPages === 1 ? "sheet" : "sheets"} inserted. Original PDFs are available in Source files and the saved project.`,
      );
    });
  const copyPages = (chosen = selectedPages) =>
    void run("Copying pages…", async () => {
      if (!doc) return;
      const base = capture();
      const clip = await copySheets(
        base,
        chosen,
        await doc.getPageLabels().catch(() => null),
      );
      onCopySheets(clip);
      setOrganizerOpen(false);
      setNotice(
        `Copied ${clip.frames.length} ${clip.frames.length === 1 ? "page" : "pages"}. Choose a destination thumbnail and paste.`,
      );
    });
  const pastePages = (mode: PasteScale, before: boolean) =>
    void run("Pasting pages…", async () => {
      if (!doc || !sheetClip || pasteAt === null) return;
      const base = capture();
      const target = await doc.getPage(pasteAt + 1);
      const result = await pasteSheets(
        base,
        pasteAt,
        sheetClip,
        mode,
        {
          userUnit: target.userUnit,
          rotation: target.rotate + (project.rotations[pasteAt] ?? 0),
        },
        before,
      );
      if (!isCurrentSnapshot(base))
        throw new Error("The destination changed. Paste the pages again.");
      await applySnapshot(result.snapshot, () => {
        past.current.push(base);
        future.current = [];
      });
      setPasteAt(null);
      setCurrentPage(result.first);
      setNotice(
        `Pasted ${result.addedPages} ${result.addedPages === 1 ? "page" : "pages"}. ${result.warnings.join(" ")}`,
      );
    });
  const prepareDuplicate = (pages: number[]) =>
    void run("Preparing sheet copies…", async () => {
      if (!bytes || !doc) return;
      const base = capture();
      const result = await duplicateSheets(base, pages);
      setWorkingDraft(null);
      setSelected([]);
      setOrganizerOpen(false);
      setPendingDuplicate({ base, result });
    });
  const confirmDuplicate = () =>
    void run("Duplicating sheets…", async () => {
      if (!pendingDuplicate) return;
      const { base, result } = pendingDuplicate;
      if (!isCurrentSnapshot(base))
        throw new Error(
          "The document changed. Cancel and select the sheets again.",
        );
      await applySnapshot(result.snapshot, () => {
        past.current.push(capture());
        future.current = [];
      });
      setPage(result.pages[0]);
      setPendingDuplicate(null);
      setNotice(
        `${result.pages.length} ${result.pages.length === 1 ? "sheet duplicated" : "sheets duplicated"}. Copies can be edited independently.`,
      );
    });
  const chooseRevisions = (pages: number[]) => {
    revisionRequest.current = { base: capture(), pages };
    revisionInput.current?.click();
  };
  const prepareRevisions = (files: File[]) =>
    void run("Preparing revised sheets…", async () => {
      const request = revisionRequest.current;
      if (!request || !files.length) return;
      if (!isCurrentSnapshot(request.base))
        throw new Error(
          "The document changed. Select the sheets to replace again.",
        );
      const inputs = await Promise.all(
        files.map(async (file) => ({
          name: file.name,
          bytes: new Uint8Array(await file.arrayBuffer()),
        })),
      );
      const prepared = await prepareSheetRevisions(
        request.base,
        inputs,
        request.pages,
      );
      setOrganizerOpen(false);
      setWorkingDraft(null);
      setSelected([]);
      setRevisionSession(prepared);
    });
  const confirmRevisions = (
    result: Awaited<ReturnType<typeof applySheetRevisions>>,
  ) =>
    void run("Replacing sheets…", async () => {
      if (!revisionSession) return;
      const { base } = revisionSession;
      if (!isCurrentSnapshot(base))
        throw new Error(
          "The document changed. Cancel and prepare the revisions again.",
        );
      await applySnapshot(result.snapshot, () => {
        past.current.push(capture());
        future.current = [];
      });
      setRevisionSession(null);
      setPage(result.pairs[0].revised);
      setNotice(
        `${result.pairs.length} ${result.pairs.length === 1 ? "sheet replaced" : "sheets replaced"}. Previous sheets remain recoverable in Organize sheets.`,
      );
    });
  const [openedName, setOpenedName] = useState(() => documentName(seed));
  const loadingDocument = useRef<Promise<ReviewDocument> | null>(null);
  const loadSeed = (): Promise<ReviewDocument> => {
    if (loadingDocument.current) return loadingDocument.current;
    if (!seed)
      return Promise.reject(
        new Error("Choose a PDF or project in this tab first."),
      );
    setOpenedName(documentName(seed));
    const pending = run(
      "Opening document…",
      async () => {
        if (seed === "sample") {
          const next = emptyProject("North House — A-101.pdf");
          next.scales[0] = ratioScale(48, "ft");
          return replace(await demoPDF(), next);
        }
        if ("blank" in seed) return createProject(seed.blank);
        const raw = await seed.arrayBuffer();
        if (seed.name.toLowerCase().endsWith(".ops")) {
          const loaded = await loadProject(raw);
          await prepareImageAssets(loaded.project.imageAssets);
          return replace(loaded.pdf, loaded.project, null, loaded.originals);
        }
        const original = new Uint8Array(raw);
        const imported = await prepareOriginal(original, seed.name);
        return replace(original, imported.project, imported);
      },
      true,
    )
      .then((result) => {
        if (!result)
          throw new Error(
            "Wait for this document's current operation to finish.",
          );
        return result;
      })
      .finally(() => {
        loadingDocument.current = null;
        onLoaded(id);
      });
    loadingDocument.current = pending;
    return pending;
  };
  useEffect(() => {
    if (active && seed)
      void loadSeed().catch(() => {
        /* The session already reports opening errors. */
      });
  }, [active, seed]);
  const reviewDocument = async (): Promise<ReviewDocument> => {
    if (loadingDocument.current) return loadingDocument.current;
    if (busyRef.current)
      throw new Error("Wait for this document's current operation to finish.");
    if (!doc) return loadSeed();
    return { doc, project, page };
  };
  const undo = () => {
    const previous = past.current.at(-1);
    if (previous)
      void run("Undoing…", () =>
        applySnapshot(previous, () => {
          past.current.pop();
          future.current.push(capture());
        }),
      );
  };
  const redo = () => {
    const next = future.current.at(-1);
    if (next)
      void run("Redoing…", () =>
        applySnapshot(next, () => {
          future.current.pop();
          past.current.push(capture());
        }),
      );
  };
  const selectedMarkups = sheetMarkups(project, page).filter((m) =>
    selected.includes(m.id),
  );
  const selectedMarkup =
    selectedMarkups.length === 1 ? selectedMarkups[0] : undefined;
  const selectedBoxedText = boxedTextMarkup(selectedMarkup);
  const currentBoxedTextSession =
    boxedTextSession &&
    active &&
    !blocked &&
    boxedTextSession.entry.markup.page === page &&
    isRenderedSnapshot(boxedTextSession.base) &&
    (boxedTextSession.creating
      ? tool === boxedTextSession.entry.kind
      : selectedBoxedText?.markup.id === boxedTextSession.entry.markup.id)
      ? boxedTextSession
      : null;
  useLayoutEffect(() => {
    if (boxedTextSession && !currentBoxedTextSession) setBoxedTextSession(null);
  }, [boxedTextSession, currentBoxedTextSession]);
  const openBoxedTextDialog = (entry: BoxedTextMarkup, creating: boolean) => {
    if (busyRef.current || !paperView || !active || blocked) return;
    rememberBoxedTextInvoker();
    setBoxedTextSession({ entry, creating, view: paperView, base: capture() });
  };
  const applyBoxedText = ({ text, points, style }: BoxedTextEdit) => {
    if (busyRef.current || !currentBoxedTextSession) return;
    const {
      kind,
      markup: initial,
      style: initialStyle,
    } = currentBoxedTextSession.entry;
    const update = { text, points, ...boxedTextStyleUpdate(kind, style) };
    if (currentBoxedTextSession.creating) {
      const checked = markupSchema.safeParse({ ...initial, ...update });
      if (!checked.success) {
        reportError(new Error(checked.error.issues[0].message));
        return;
      }
      appendMarkups([checked.data]);
      setTool("select");
    } else if (
      text !== initial.text ||
      points !== initial.points ||
      style.fontSize !== initialStyle.fontSize ||
      style.alignment !== initialStyle.alignment
    ) {
      if (!editMarkup(initial.id, update)) return;
    }
    setBoxedTextSession(null);
  };
  const currentImageEdit =
    imageEditSession &&
    active &&
    !blocked &&
    selectedMarkup?.id === imageEditSession.markup.id &&
    isRenderedSnapshot(imageEditSession.base)
      ? imageEditSession
      : null;
  useLayoutEffect(() => {
    if (imageEditSession && !currentImageEdit) setImageEditSession(null);
  }, [imageEditSession, currentImageEdit]);

  const openImageEditor = () => {
    if (
      busyRef.current ||
      !paperView ||
      !active ||
      blocked ||
      selectedMarkup?.kind !== "image"
    )
      return;
    const asset = project.imageAssets?.[selectedMarkup.imageAssetId!];
    if (!asset)
      return reportError(new Error("The original image asset is missing."));
    rememberImageEditInvoker();
    setImageEditSession({
      markup: selectedMarkup,
      asset,
      view: paperView,
      base: capture(),
    });
  };
  const applyImageEdit = ({ id, asset, points, crop, opacity }: ImageEdit) => {
    if (
      busyRef.current ||
      !currentImageEdit ||
      !isCurrentSnapshot(currentImageEdit.base)
    )
      return;
    try {
      const update = { imageAssetId: id, points, imageCrop: crop, opacity };
      const edited = applyMarkupEdits(
        project,
        new Map([[currentImageEdit.markup.id, update]]),
      );
      const imageAssets = collectImageAssets(
        edited.markups,
        project.imageAssets,
        { [id]: asset },
      );
      change({ ...edited, imageAssets });
      setImageEditSession(null);
    } catch (error) {
      reportError(error);
    }
  };
  const wallSessionCurrent =
    !!wallSession &&
    active &&
    !blocked &&
    wallSession.page === page &&
    wallSession.markupId === selectedMarkup?.id &&
    isRenderedSnapshot(wallSession.base) &&
    selectedMarkup.kind === "wall-area" &&
    !!selectedMarkup.wall;
  const wallMarkup =
    wallSessionCurrent && selectedMarkup?.wall
      ? { ...selectedMarkup, wall: selectedMarkup.wall }
      : null;
  useLayoutEffect(() => {
    if (wallSession && !wallSessionCurrent) setWallSession(null);
  }, [wallSession, wallSessionCurrent]);
  const openWallDimensions = () => {
    if (
      !doc ||
      !active ||
      blocked ||
      busyRef.current ||
      draftRef.current ||
      selectedMarkup?.kind !== "wall-area"
    )
      return;
    rememberWallInvoker();
    setWallSession({ markupId: selectedMarkup.id, page, base: capture() });
  };
  const applyWallDimensions = (wall: WallDimensions) => {
    if (
      busyRef.current ||
      !wallSession ||
      !wallMarkup ||
      !isCurrentSnapshot(wallSession.base)
    )
      return;
    const next = { ...wallMarkup, wall };
    if (
      wallDimensionsError(wallAreaBreakdown(next, project.scales[page])?.issue)
    )
      return;
    if (JSON.stringify(wall) !== JSON.stringify(wallMarkup.wall)) {
      if (!editMarkup(wallSession.markupId, { wall })) return;
    }
    setWallSession(null);
  };
  const activeCutoutDraft =
    active &&
    !blocked &&
    tool === "select" &&
    !drawingLink &&
    cutoutDraft?.parent === selectedMarkup?.id &&
    cutoutDraft?.base === project
      ? cutoutDraft
      : null;
  const selectedCutout =
    cutoutSelection?.parent === selectedMarkup?.id &&
    cutoutSelection &&
    cutoutSelection.index < (selectedMarkup?.cutouts?.length ?? 0)
      ? cutoutSelection.index
      : undefined;
  useLayoutEffect(() => {
    if (cutoutDraft && !activeCutoutDraft) {
      setCutoutDraft(null);
      setHoverPoint(null);
    }
    if (cutoutSelection && selectedCutout === undefined)
      setCutoutSelection(null);
  }, [cutoutDraft, activeCutoutDraft, cutoutSelection, selectedCutout]);
  const selectedSegment =
    selectedMarkup?.page !== page
      ? undefined
      : selectedMarkup.kind === "arc"
        ? 0
        : selectedMarkup.kind === "polyline" &&
            segmentSelection?.parent === selectedMarkup.id &&
            segmentSelection.index < selectedMarkup.points.length - 1
          ? segmentSelection.index
          : undefined;
  const activeArcDraft =
    active &&
    !blocked &&
    tool === "select" &&
    !drawingLink &&
    arcDraft?.parent === selectedMarkup?.id &&
    arcDraft?.base === project &&
    arcDraft?.page === page &&
    arcDraft?.index === selectedSegment
      ? arcDraft
      : null;
  useLayoutEffect(() => {
    if (arcDraft && !activeArcDraft) {
      setArcDraft(null);
      setHoverPoint(null);
    }
    if (
      segmentSelection &&
      (selectedSegment === undefined ||
        segmentSelection.parent !== selectedMarkup?.id)
    )
      setSegmentSelection(null);
  }, [
    arcDraft,
    activeArcDraft,
    segmentSelection,
    selectedSegment,
    selectedMarkup?.id,
  ]);
  const beginArc = () => {
    if (
      busyRef.current ||
      !active ||
      blocked ||
      !selectedMarkup ||
      selectedSegment === undefined
    )
      return false;
    setError("");
    setActiveSaved(null);
    setDrawingLink(false);
    setWorkingDraft(null);
    setTool("select");
    setArcDraft({
      parent: selectedMarkup.id,
      index: selectedSegment,
      base: project,
      page,
    });
    return true;
  };
  const cancelArc = () => {
    setArcDraft(null);
    setHoverPoint(null);
    setSnapGuide(null);
  };
  const pinArc = (point: Point) => {
    if (busyRef.current || !activeArcDraft) return;
    setArcDraft({ ...activeArcDraft, pinned: point });
    setHoverPoint(null);
  };
  const fitSelectedArc = (point?: Point) =>
    point && activeArcDraft && selectedMarkup
      ? fitArcThroughPoint(
          selectedMarkup.points[activeArcDraft.index],
          point,
          selectedMarkup.points[activeArcDraft.index + 1],
        )
      : null;
  const pinnedArc = fitSelectedArc(activeArcDraft?.pinned);
  const applyArc = () => {
    if (busyRef.current || !activeArcDraft || !selectedMarkup || !pinnedArc)
      return;
    const { index } = activeArcDraft;
    const prior = selectedMarkup.segmentArcs?.[index];
    if (
      prior &&
      prior.halfSweep === pinnedArc.halfSweep &&
      prior.midpoint.x === pinnedArc.midpoint.x &&
      prior.midpoint.y === pinnedArc.midpoint.y
    ) {
      cancelArc();
      return;
    }
    if (
      editMarkup(activeArcDraft.parent, {
        segmentArcs: withSegmentArc(selectedMarkup, index, pinnedArc),
      })
    )
      cancelArc();
  };
  const restoreStraightSegment = () => {
    if (
      busyRef.current ||
      !selectedMarkup ||
      selectedMarkup.kind !== "polyline" ||
      selectedSegment === undefined ||
      !selectedMarkup.segmentArcs?.[selectedSegment]
    )
      return false;
    return editMarkup(selectedMarkup.id, {
      segmentArcs: withSegmentArc(selectedMarkup, selectedSegment),
    });
  };
  const beginCutout = (parent: Markup, kind: CutoutKind) => {
    if (busyRef.current || selectedMarkup?.id !== parent.id) return false;
    if (!isSimplePolygon(parent.points)) {
      reportError(
        new Error(
          "Edit the measurement into a simple outline before adding a cutout.",
        ),
      );
      return false;
    }
    setError("");
    setActiveSaved(null);
    setDrawingLink(false);
    setWorkingDraft(null);
    setTool("select");
    setCutoutDraft({ parent: parent.id, base: project, kind, points: [] });
    return true;
  };
  const cancelCutout = () => {
    setCutoutDraft(null);
    setHoverPoint(null);
    setSnapGuide(null);
    setError("");
  };
  const addCutoutPoint = (point: Point) => {
    if (busyRef.current || !activeCutoutDraft) return;
    if (
      activeCutoutDraft.kind === "ellipse" &&
      activeCutoutDraft.points.length === 2
    )
      return;
    const last = activeCutoutDraft.points.at(-1);
    if (last && distance(last, point) < 1e-8) return;
    setCutoutDraft({
      ...activeCutoutDraft,
      points: [...activeCutoutDraft.points, point],
    });
  };
  const finishCutout = () => {
    if (busyRef.current || !activeCutoutDraft || !selectedMarkup) return;
    const { kind, points } = activeCutoutDraft;
    if (points.length < (kind === "ellipse" ? 2 : 3)) {
      setError(
        kind === "ellipse"
          ? "Place two opposite corners to finish the ellipse cutout."
          : "Place at least three corners to finish the cutout.",
      );
      return;
    }
    const cutter =
      kind === "ellipse" ? ellipseFromCorners(points[0], points[1]) : points;
    const cutouts = [...(selectedMarkup.cutouts ?? []), cutter];
    if (!editMarkup(activeCutoutDraft.parent, { cutouts })) return;
    setCutoutSelection({
      parent: activeCutoutDraft.parent,
      index: cutouts.length - 1,
    });
    cancelCutout();
  };
  const removeCutout = (parent: Markup, index: number) => {
    if (
      busyRef.current ||
      selectedMarkup?.id !== parent.id ||
      !parent.cutouts?.[index]
    )
      return false;
    const cutouts = parent.cutouts.filter((_, i) => i !== index);
    if (
      !editMarkup(parent.id, { cutouts: cutouts.length ? cutouts : undefined })
    )
      return false;
    setCutoutSelection(null);
    setError("");
    return true;
  };
  useEffect(() => {
    const available = new Set(
      selectableUnits(project, page, groupMembers)
        .flat()
        .map((m) => m.id),
    );
    setSelected((current) =>
      current.every((id) => available.has(id))
        ? current
        : current.filter((id) => available.has(id)),
    );
  }, [project, page, groupMembers]);
  const remove = () => {
    if (!selectedMarkups.length) return;
    const ids = new Set(selectedMarkups.map((m) => m.id));
    change({
      ...project,
      markups: normalizeGroups(project.markups.filter((m) => !ids.has(m.id))),
    });
    setSelected([]);
  };
  const frameForPage = async () => {
    if (!doc) throw new Error("Open a drawing first.");
    const sheet = await doc.getPage(page + 1);
    return sheet.getViewport({
      scale: 1,
      rotation: (sheet.rotate + (project.rotations[page] ?? 0)) % 360,
    });
  };
  const copySelection = (cut = false) =>
    void run(cut ? "Cutting markups…" : "Copying markups…", async () => {
      if (!selectedMarkups.length) return;
      const text = copyMarkups(project, selectedMarkups, await frameForPage());
      await writeMarkupClipboard(text);
      onCopySheets(null);
      if (cut) {
        if (currentPlacementContext.current !== placementContext)
          throw new Error(
            "The drawing changed while copying. The original markups are still in the project.",
          );
        remove();
      }
      setNotice(
        `${selectedMarkups.length} markup(s) ${cut ? "cut" : "copied"} to the clipboard. Calibration retained.`,
      );
    });
  const pasteSelection = (text?: string) =>
    void run("Pasting markups…", async () => {
      if (!doc) return;
      const content =
        text ??
        (window.desktop
          ? await window.desktop.readMarkupClipboard()
          : await navigator.clipboard.readText());
      const { markups: copies, imageAssets } = pasteMarkups(
        content,
        await frameForPage(),
        page,
      );
      await prepareImageAssets(imageAssets);
      if (currentPlacementContext.current !== placementContext)
        throw new Error(
          "The drawing changed while the clipboard was loading. Copy or paste again on the current sheet.",
        );
      appendMarkups(copies, imageAssets);
      setActiveSaved(null);
      setTool("select");
      setNotice(
        `${copies.length} markup(s) pasted at original paper size with fixed calibration.`,
      );
    });
  const selectAll = () => {
    setActiveSaved(null);
    setTool("select");
    setWorkingDraft(null);
    setSelected(
      selectableUnits(project, page, groupMembers)
        .flat()
        .map((m) => m.id),
    );
  };
  const alignSelection = (alignment: Alignment) =>
    void run("Aligning markups…", async () => {
      change(
        alignMarkups(
          project,
          selectedMarkups,
          await frameForPage(),
          alignment,
          groupMembers,
        ),
      );
    });
  const transformDialogOpen =
    transformOpen &&
    active &&
    !blocked &&
    !!paperView &&
    selectedMarkups.length > 0;
  useLayoutEffect(() => {
    if (transformOpen && !transformDialogOpen) setTransformOpen(false);
  }, [transformOpen, transformDialogOpen]);
  const openTransform = () => {
    if (busyRef.current || !paperView || !active || blocked) return;
    rememberTransformInvoker();
    setTransformOpen(true);
  };
  const transformSelection = (transform: SelectionTransform) => {
    if (busyRef.current || !paperView) return false;
    try {
      change(transformMarkups(project, selectedMarkups, paperView, transform));
      return true;
    } catch (error) {
      reportError(error);
      return false;
    }
  };
  const selectionUnits = markupUnits(selectedMarkups, groupMembers);
  const selectedGroup =
    markupUnits(selectedMarkups).length === 1
      ? selectedMarkups[0]?.groupPath?.[0]
      : undefined;
  const editGroups = (operation: "group" | "ungroup" | "rename") => {
    try {
      const ids = selectedMarkups.map((m) => m.id);
      change(
        operation === "group"
          ? groupMarkups(project, ids, groupName || "Group")
          : operation === "ungroup"
            ? ungroupMarkups(project, ids)
            : renameGroup(project, ids, groupName),
      );
      setGroupName("");
    } catch (error) {
      reportError(error);
    }
  };
  const saveFile = async (
    data: Uint8Array | string,
    name: string,
    type: string,
  ) => {
    if (window.desktop)
      return window.desktop.saveFile({
        data: typeof data === "string" ? new TextEncoder().encode(data) : data,
        name,
      });
    await download(data, name, type);
    return true;
  };
  const save = () =>
    run("Saving project…", async () => {
      if (!bytes) return false;
      if (
        await saveFile(
          await saveProject(project, bytes, originals),
          project.name.replace(/\.[^.]+$/, "") + ".ops",
          "application/zip",
        )
      ) {
        setSaved(currentStamp);
        setNotice("Editable project saved");
        return true;
      }
      return false;
    });
  const openPrint = () => {
    if (!doc || !active || blocked || busyRef.current) return;
    if (!window.desktop?.printSheets) {
      setError("Printing is available in the desktop app.");
      return;
    }
    if (draftRef.current || activeCutoutDraft) {
      setError("Finish or cancel the current markup before printing.");
      return;
    }
    rememberPrintInvoker();
    setPrintOpen(true);
  };
  const printSheets = (options: PrintOptions) => {
    const submit = window.desktop?.printSheets;
    if (!doc || !submit || busyRef.current) return;
    setPrintOpen(false);
    void run("Preparing sheets for printing…", async () => {
      const result = await printDocumentSheets(
        doc,
        project,
        page,
        options,
        submit,
      );
      setNotice(
        result === "submitted" ? "Print job submitted." : "Printing cancelled.",
      );
    });
  };
  useLayoutEffect(() => {
    onRegister(id, {
      save,
      print: openPrint,
      dispose: () => resources.current.dispose(),
      review: reviewDocument,
      navigate: (page) => setCurrentPage(page),
    });
    return () => onRegister(id, null);
  });
  useLayoutEffect(() => {
    onStatus(id, {
      name: doc ? project.name : seed ? documentName(seed) : openedName,
      loaded: !!doc,
      dirty,
      busy,
    });
  }, [id, doc, project.name, seed, openedName, dirty, busy, onStatus]);
  const exportDocument = (selection?: number[]) =>
    void run("Exporting PDF…", async () => {
      if (!bytes || !doc) return;
      const result = await exportPDF(
        bytes,
        project,
        doc,
        exportMode,
        selection,
      );
      if (
        await saveFile(
          result.bytes,
          project.name.replace(/\.[^.]+$/, "") +
            (selection ? "-extracted.pdf" : "-marked.pdf"),
          "application/pdf",
        )
      ) {
        const report = result.pageReport;
        const details = [
          ...result.viewportWarnings,
          report.disabledDestinations
            ? `${report.disabledDestinations} destinations to excluded sheets disabled.`
            : "",
          report.unresolvedDestinations
            ? `${report.unresolvedDestinations} unresolved native destinations retained; review their links.`
            : "",
        ]
          .filter(Boolean)
          .join(" ");
        setNotice(
          (exportMode === "annotations"
            ? "PDF exported with editable annotation objects. Keep an .ops project for hidden layers and all editable project data."
            : "PDF exported with visible markups flattened. Keep your .ops project for editing.") +
            (details ? " " + details : ""),
        );
      }
    });
  const exportCSV = () =>
    void run("Exporting markup register…", async () => {
      // The register follows the Markups list: its filter, order and columns.
      const saved = await saveFile(
        markupCSV(
          project,
          listRows,
          shownColumns.map((c) => c.id),
        ),
        "markup-register.csv",
        "text/csv",
      );
      if (!saved) return;
      const total = includedMarkups(project).length,
        hidden = listColumns.length - shownColumns.length;
      setNotice(
        `Markups CSV exported: ${
          listRows.length === total
            ? `${total} ${total === 1 ? "markup" : "markups"}`
            : `${listRows.length} of ${total} markups (filtered)`
        }${listView.sort ? ", in list order" : ""}${
          hidden
            ? `, ${hidden} hidden ${hidden === 1 ? "column" : "columns"} left out`
            : ""
        }.`,
      );
    });
  const updateLibrary = (next: ToolLibrary) => {
    if (libraryPending)
      throw new Error("Wait for the tool library to finish loading.");
    if (libraryError)
      throw new Error("Recover the stored tool library before changing it.");
    const saved = writeToolLibrary(
      localStorage,
      libraryWithSets(next, next.sets),
    );
    setLibrary(saved);
    setActiveSaved(null);
    setWorkingDraft(null);
  };
  const useSavedTool = (
    saved: SavedTool,
    set: ToolSet,
    imageAssets?: ImageAssets,
  ) => {
    if (!doc || busy || libraryPending) return;
    setWorkingDraft(null);
    setSelected([]);
    setActiveSaved({ tool: saved, set, imageAssets });
    setTool(saved.mode === "drawing" ? "select" : saved.markups[0].kind);
    if (saved.mode === "properties") {
      const style = toolProperties(saved);
      setColor(style.color);
      setWidth(style.width);
      setSubject(style.subject ?? "");
      setLayer(style.layer);
      setDepth(style.depthMeters / units[depthUnit]);
      setComment("");
    }
    setNotice(
      saved.mode === "drawing"
        ? `Click to place ${saved.name}. Escape cancels.`
        : `Draw new geometry using ${saved.name}. Destination calibration applies.`,
    );
  };
  const recordRecent = async (marks: Markup[], committed: Project) => {
    try {
      const recent = saveTool(
        marks.length === 1
          ? marks[0].subject || marks[0].kind
          : marks[0].groupPath?.[0].name || "Collection",
        committed,
        marks,
        await frameForPage(),
      );
      const newAssets = collectImageAssets(
        recent.markups,
        committed.imageAssets,
      );
      setRecentTools((previous) => {
        const tools = [recent, ...previous.tools].slice(0, 20);
        while (true) {
          try {
            return {
              tools,
              imageAssets: collectImageAssets(
                tools.flatMap((tool) => tool.markups),
                previous.imageAssets,
                newAssets,
              ),
            };
          } catch (error) {
            // Recent placements from different documents can outgrow an image registry.
            if (tools.length === 1) return { tools, imageAssets: newAssets };
            tools.pop();
          }
        }
      });
    } catch (error) {
      reportError(error);
    }
  };
  const appendMarkups = (marks: Markup[], incoming?: ImageAssets) => {
    const markups = [...project.markups, ...marks];
    const imageAssets = collectImageAssets(
      markups,
      project.imageAssets,
      incoming,
    );
    const committed = {
      ...project,
      markups,
      ...(imageAssets && { imageAssets }),
    };
    change(committed);
    setSelected(marks.map((m) => m.id));
    setWorkingDraft(null);
    void recordRecent(marks, committed);
  };
  const saveSelectionTool = (setId: string, name: string) =>
    void run("Saving reusable tool…", async () => {
      const saved = saveTool(
        name,
        project,
        selectedMarkups,
        await frameForPage(),
      );
      updateLibrary(
        libraryWithSets(
          library,
          library.sets.map((set) =>
            set.id === setId ? { ...set, tools: [...set.tools, saved] } : set,
          ),
          project.imageAssets,
        ),
      );
      setNotice(`Saved ${saved.name} to the tool library.`);
    });
  const setToolBaseline = (setId: string, source: "page" | "selection") =>
    void run("Setting tool scale…", async () => {
      const scales =
        source === "page"
          ? [project.scales[page]]
          : selectedMarkups.map((m) => {
              if (measurementKinds.has(m.kind) && m.kind !== "count")
                return markupScale(m, project.scales[page]);
              const c = calibrationForMarkup(project, m, scaleScope);
              return c.kind === "unresolved" ? undefined : c.scale;
            });
      if (!scales.length || scales.some((s) => !s))
        throw new Error(
          "Assign an unambiguous scale before using it as a tool-set baseline.",
        );
      const scale = scales[0]!;
      if (
        scales.some(
          (s) =>
            s!.metersPerPoint !== scale.metersPerPoint ||
            (s!.metersPerPointY ?? s!.metersPerPoint) !==
              (scale.metersPerPointY ?? scale.metersPerPoint),
        )
      )
        throw new Error(
          "The selection uses different scales. Choose one scale or use the page scale.",
        );
      const baseline = transformScale(scale, (await frameForPage()).transform);
      updateLibrary({
        ...library,
        sets: library.sets.map((set) =>
          set.id === setId ? { ...set, baseline, scaleEnabled: true } : set,
        ),
      });
      setNotice(
        "Tool-set baseline saved. Saved drawings will match the destination scale when placed.",
      );
    });
  const placeSavedTool = (point: Point) =>
    void run("Placing saved tool…", async () => {
      if (!activeSaved) return;
      const marks = placeTool(
        activeSaved.tool,
        activeSaved.set,
        project,
        await frameForPage(),
        page,
        point,
        scaleScope,
      );
      if (currentPlacementContext.current !== placementContext)
        throw new Error(
          "The drawing changed while placing the tool. Click to place again on the current sheet.",
        );
      appendMarkups(marks, activeSaved.imageAssets);
      if (!repeatTool) {
        setActiveSaved(null);
        setTool("select");
      }
      setNotice(
        `Placed ${activeSaved.tool.name}. Measurement quantities retained.${marks.some((m) => project.hiddenLayers.includes(m.layer)) ? " Some placed layers are hidden." : ""}`,
      );
    });
  const importTools = (file: File) =>
    void run("Importing tool library…", async () => {
      if (file.size > maxImageLibraryFile)
        throw new Error(
          "The tool library is too large. Import a smaller tool set.",
        );
      const incoming = parseToolLibrary(await file.text());
      await prepareImageAssets(incoming.imageAssets);
      updateLibrary(mergeToolLibraries(library, incoming));
      setNotice(
        `Imported ${incoming.sets.length} tool set(s). Existing sets retained.`,
      );
    });
  const resetTools = () => {
    if (
      !window.confirm(
        "Back up the unreadable library and start with an empty library?",
      )
    )
      return;
    void run("Backing up tool library…", async () => {
      const raw = localStorage.getItem(toolLibraryKey);
      if (
        raw !== null &&
        !(await saveFile(
          raw,
          "OpenPlan-library-backup.optools.json",
          "application/json",
        ))
      )
        return;
      const next = writeToolLibrary(localStorage, emptyToolLibrary());
      setLibrary(next);
      setLibraryError("");
      setActiveSaved(null);
      setNotice("Stored library backed up and reset.");
    });
  };
  const createMarkup = (p: Point): Markup => ({
    ...(activeSaved?.tool.mode === "properties"
      ? toolProperties(activeSaved.tool)
      : {}),
    id: crypto.randomUUID(),
    page,
    kind:
      tool === "calibrate"
        ? "length"
        : tool === "select" ||
            tool === "text-select" ||
            tool === "hand" ||
            tool === "snapshot"
          ? "line"
          : tool === "region"
            ? "rectangle"
            : tool,
    points: [p],
    ...(tool === "wall-area" && {
      wall: { heightMeters: null, closed: false, openings: [] },
    }),
    color,
    width,
    text: comment,
    subject,
    author,
    status: "Open",
    layer,
    created: new Date().toISOString(),
    depthMeters: depth * units[depthUnit],
  });
  const withCalibration = (m: Markup): Markup =>
    requiresCalibrationSnapshot(m.kind) && tool !== "calibrate"
      ? { ...m, calibration: calibrationForMarkup(project, m, scaleScope) }
      : m;
  const commit = (m: Markup) => {
    const markup = withCalibration(m);
    appendMarkups([markup]);
    if (activeSaved && !repeatTool) {
      setActiveSaved(null);
      setTool("select");
    }
  };
  const chooseImage = (file: File) =>
    void run("Preparing image…", async () => {
      if (
        !placementContext.active ||
        placementContext.blocked ||
        !placementContext.doc ||
        placementContext.tool !== "image"
      )
        return;
      const { id, asset, pixels } = await prepareImageFile(file);
      if (currentPlacementContext.current !== placementContext) return;
      setWorkingDraft(null);
      setImageSeed({
        owner: placementContext,
        id,
        assets: Object.freeze({ [id]: asset }),
        pixels,
        name: file.name,
      });
    });
  const clearSnapshot = () => {
    snapshotJob.current?.abort();
    setSnapshotRegion(null);
  };
  const cancelSnapshot = () => {
    clearSnapshot();
    setTool("select");
  };
  const prepareSnapshot = (action: "copy" | "place") => {
    if (!activeSnapshot || !doc || busyRef.current) return;
    const region = activeSnapshot;
    const controller = new AbortController();
    const { signal } = controller;
    snapshotJob.current = controller;
    setPreparingSnapshot(true);
    void run("Capturing snapshot…", async () => {
      try {
        let prepared = region.prepared;
        if (!prepared) {
          const captured = await captureSnapshot(
            doc,
            project,
            page,
            region.area,
            snapshotOptions,
            signal,
          );
          if (
            currentPlacementContext.current !== region.owner ||
            signal.aborted
          )
            return;
          const markup = markupSchema.parse({
            ...createMarkup(captured.points[0]),
            kind: "image",
            imageAssetId: captured.id,
            points: captured.points,
            subject: `Snapshot · Sheet ${pageNumber(project, page)}`,
            text: "",
            width: 0,
            depthMeters: 0,
          });
          prepared = {
            markup,
            view: captured.view,
            assets: Object.freeze({ [captured.id]: captured.asset }),
          };
        }
        if (action === "place") {
          setSnapshotRegion({ ...region, prepared, placing: true });
          return;
        }
        setSnapshotRegion({ ...region, prepared });
        const content = copyMarkups(
          { ...project, imageAssets: prepared.assets },
          [prepared.markup],
          prepared.view,
        );
        if (currentPlacementContext.current !== region.owner || signal.aborted)
          return;
        await writeMarkupClipboard(content);
        onCopySheets(null);
        if (currentPlacementContext.current === region.owner && !signal.aborted)
          setNotice("Snapshot copied. Paste it in OpenPlan Studio.");
      } catch (error) {
        if (!signal.aborted && currentPlacementContext.current === region.owner)
          throw error;
      } finally {
        if (snapshotJob.current === controller) {
          snapshotJob.current = null;
          setPreparingSnapshot(false);
        }
      }
    });
  };
  const placeSnapshot = (point: Point) => {
    const prepared = activeSnapshot?.prepared;
    if (!activeSnapshot?.placing || !prepared || !paperView || busyRef.current)
      return;
    if (currentPlacementContext.current !== activeSnapshot.owner) return;
    try {
      const [x, y] = paperView.convertToViewportPoint(point.x, point.y);
      const paper = captureMarkups(project, [prepared.markup], prepared.view);
      const placed = placePaperMarkups(paper, paperView, page, { x, y });
      appendMarkups(placed, prepared.assets);
      clearSnapshot();
      setTool("select");
      setNotice("Snapshot placed as an Image.");
    } catch (error) {
      reportError(error);
    }
  };
  const start = (p: Point) => {
    if (tool === "snapshot") return;
    if (tool === "image") {
      if (!placingImage || !paperView) return;
      const current = draftRef.current;
      try {
        if (current?.kind !== "image") {
          setWorkingDraft({
            ...createMarkup(p),
            imageAssetId: placingImage.id,
            subject: placingImage.name,
            text: "",
            width: 0,
          });
        } else {
          const points = placeImageFrame(
            current.points[0],
            p,
            placingImage.pixels.width / placingImage.pixels.height,
            paperView,
          );
          const markup = markupSchema.safeParse({ ...current, points });
          if (!markup.success) {
            setPlacementError(markup.error.issues[0].message);
            return;
          }
          appendMarkups([markup.data], placingImage.assets);
          setImageSeed(null);
          setTool("select");
        }
      } catch (error) {
        reportError(error);
      }
      return;
    }
    if (isBoxedTextKind(tool)) {
      const current = draftRef.current;
      if (!current) {
        setWorkingDraft({
          ...createMarkup(p),
          text: "",
          ...boxedTextStyleUpdate(tool, { fontSize: 12, alignment: "left" }),
        });
      } else if (current.points.length < fixedVertexCounts[tool]! - 1) {
        setWorkingDraft({ ...current, points: [...current.points, p] });
      } else if (paperView) {
        const points = boxedTextFromCorners(tool, current.points, p, paperView);
        const geometry = resolveBoxedText(tool, points);
        if (!geometry.ok) {
          setPlacementError(geometry.message);
          return;
        }
        const entry = boxedTextMarkup({ ...current, points });
        if (entry) {
          openBoxedTextDialog(entry, true);
          setWorkingDraft(null);
        }
      }
      return;
    }
    if (tool === "arc") {
      const current = draftRef.current;
      if (!current) {
        setWorkingDraft(createMarkup(p));
      } else if (current.points.length === 1) {
        if (distance(current.points[0], p) < 1e-8) {
          setPlacementError(
            "Choose a through point different from the start point.",
          );
          return;
        }
        setWorkingDraft({ ...current, points: [...current.points, p] });
      } else {
        const fitted = fitArcPlacement(current, p);
        if (!fitted) {
          setPlacementError(
            "Choose a distinct end point off the line through the first two points.",
          );
          return;
        }
        const parsed = markupSchema.safeParse(fitted);
        if (!parsed.success) {
          setPlacementError(parsed.error.issues[0].message);
          return;
        }
        commit(parsed.data);
      }
      return;
    }
    if (tool === "text" || tool === "count") {
      commit(createMarkup(p));
      return;
    }
    if (vertexTools.has(tool)) {
      const current = draftRef.current;
      if (current && distance(current.points.at(-1)!, p) < 1e-8) return;
      const next = current
        ? { ...current, points: [...current.points, p] }
        : createMarkup(p);
      if (next.points.length === fixedVertexCounts[tool]) commit(next);
      else setWorkingDraft(withCalibration(next));
      return;
    }
    setWorkingDraft(withCalibration({ ...createMarkup(p), points: [p, p] }));
  };
  const drag = (p: Point) => {
    const current = draftRef.current;
    if (!current) return;
    setWorkingDraft(
      withCalibration({
        ...current,
        points:
          tool === "pen" ? [...current.points, p] : [current.points[0], p],
      }),
    );
  };
  const finish = () => {
    const current = draftRef.current;
    if (!current || fixedPlacement(current.kind)) return;
    const parsed = markupSchema.safeParse(current);
    if (!parsed.success) {
      setNotice(parsed.error.issues[0].message);
      return;
    }
    if (
      current.points.length === 2 &&
      distance(current.points[0], current.points[1]) === 0
    ) {
      setWorkingDraft(null);
      return;
    }
    if (tool === "calibrate") {
      const target = calibrationTarget ?? { axis: "both" as const };
      const region = target.regionId
        ? project.scaleRegions.find(
            (r) => r.id === target.regionId && r.page === page,
          )
        : undefined;
      if (target.regionId && !region) {
        reportError(
          new Error(
            "The calibration region was removed. Choose a scale target again.",
          ),
        );
      } else
        openScaleEditor({ region, points: current.points, axis: target.axis });
      setWorkingDraft(null);
      setTool("select");
      setCalibrationTarget(null);
      return;
    }
    if (tool === "region") {
      const [a, b] = current.points;
      const bounds = {
        x: Math.min(a.x, b.x),
        y: Math.min(a.y, b.y),
        width: Math.abs(b.x - a.x),
        height: Math.abs(b.y - a.y),
      };
      if (!bounds.width || !bounds.height) {
        setNotice("Draw a region with a positive width and height.");
        return;
      }
      const region = regionToRedraw
        ? project.scaleRegions.find(
            (r) => r.id === regionToRedraw && r.page === page,
          )
        : undefined;
      if (regionToRedraw && !region)
        reportError(new Error("The region is unavailable. Select it again."));
      else openScaleEditor({ bounds, region });
      setRegionToRedraw(null);
      setWorkingDraft(null);
      setTool("select");
      return;
    }
    commit(current);
  };
  const annotatePDFText = (kind: TextMarkupKind) => {
    if (busy || !textSelection.current) return;
    try {
      const selection = textSelection.current.annotation();
      const markup = markupSchema.parse({
        id: crypto.randomUUID(),
        page,
        kind,
        points: selection.points,
        color,
        width,
        text: selection.text,
        subject,
        author,
        status: "Open",
        layer,
        created: new Date().toISOString(),
        depthMeters: 0,
      });
      appendMarkups([markup]);
      textSelection.current.clear();
      setNotice(
        "Text annotation added. Select a markup to edit its properties.",
      );
    } catch (error) {
      reportError(error);
    }
  };
  const copyPDFText = () => {
    const text = textSelection.current?.text();
    if (!text) return;
    void run("Copying PDF text…", async () => {
      if (window.desktop) await window.desktop.writeTextClipboard(text);
      else await navigator.clipboard.writeText(text);
      onCopySheets(null);
      setNotice(`${text.length} character(s) copied from PDF text.`);
    });
  };
  const pickTool = (t: Tool) => {
    if (tool === "snapshot") clearSnapshot();
    setDrawingLink(false);
    setActiveSaved(null);
    setWorkingDraft(null);
    setTool(t);
    setRegionToRedraw(null);
    setSelected([]);
  };
  const calibrateDrawing = (
    region?: ScaleRegion,
    axis: "both" | "horizontal" | "vertical" = "both",
  ) => {
    setScaleSession(null);
    pickTool("calibrate");
    setCalibrationTarget({ regionId: region?.id, axis });
    setNotice("Choose both ends of a known dimension. Press Escape to cancel.");
  };
  function setCurrentPage(p: number) {
    setDrawingLink(false);
    setActiveSaved(null);
    setPage(p);
    setScaleScopeValue("auto");
    setRegionToRedraw(null);
    setCalibrationTarget(null);
    setWorkingDraft(null);
    setSelected([]);
  }
  const switchPage = navigation.goPage;
  const inThumbnails = () =>
    !!document.activeElement?.closest(
      ".page-list,.page-actions:not(.page-tools)",
    );
  // Menu items take focus before dispatch. Keep the thumbnail intent until
  // the user moves to the drawing, rather than inspecting menu focus.
  const copyFromPages = !!doc && (thumbnailMode || inThumbnails());
  const copyContent = () =>
    copyFromPages
      ? copyPages()
      : tool === "text-select"
        ? copyPDFText()
        : copySelection();
  const requestPagePaste = (target = page) => {
    if (!sheetClip || busyRef.current) return;
    if (doc) {
      setPasteAt(target);
      return;
    }
    void run("Creating project from copied pages…", async () => {
      const next = structuredClone(sheetClip.edits);
      // A fresh desk owns the extracted PDF directly, with no source archive.
      delete next.documentDigest;
      await prepareImageAssets(next.imageAssets);
      await replace(sheetClip.bytes, next);
      setSaved("");
      setNotice("Created a new project from copied pages.");
    });
  };
  const pasteContent = () =>
    sheetClip ? requestPagePaste() : pasteSelection();
  const selectContent = () => {
    if (inThumbnails()) setThumbnailSelection(pages);
    else if (tool === "text-select") textSelection.current?.selectAll();
    else selectAll();
  };
  const handleNativeEdit = useEffectEvent<
    Parameters<NonNullable<Window["desktop"]>["onEditCommand"]>[0]
  >((command) => {
    if (busy) return;
    const focus = document.activeElement;
    const textInput =
      focus instanceof HTMLTextAreaElement ||
      (focus instanceof HTMLInputElement &&
        /^(text|search|number|email|password|tel|url)$/.test(focus.type));
    if (
      textInput ||
      (focus instanceof HTMLElement && focus.isContentEditable)
    ) {
      if (!textInput || !focus.readOnly || command === "select-all")
        void window.desktop?.editText(command).catch(reportError);
      return;
    }
    if (
      !doc ||
      document.querySelector('[role="dialog"]') ||
      focus?.closest("input,select,[contenteditable]")
    )
      return;
    if (command === "select-all") selectContent();
    else if (command === "undo") undo();
    else if (command === "redo") redo();
  });
  const handleEditorKey = useEffectEvent((e: KeyboardEvent) => {
    if (e.key === "Escape") setSnapGuide(null);
    if (
      e.key === "Shift" &&
      (snapToMarkup || snapToContent || snapGrid) &&
      ((draftRef.current && !fixedPlacement(tool)) ||
        (activeCutoutDraft?.kind === "polygon" &&
          activeCutoutDraft.points.length))
    ) {
      setSnapGuide(null);
      setHoverPoint(null);
    }
    const input =
      e.target instanceof Element &&
      e.target.closest("input,textarea,select,[contenteditable]");
    if (document.querySelector('[role="dialog"]')) {
      const key = e.key.toLowerCase();
      if (
        (e.metaKey || e.ctrlKey) &&
        (key === "s" || (!input && (key === "z" || key === "y")))
      )
        e.preventDefault();
      if (e.key === "Escape" && !busy) {
        setNavigationSession(null);
        setPendingInsert(null);
        setPasteAt(null);
        setPendingDuplicate(null);
        setRevisionSession(null);
        setBlankSession(null);
        setCropSession(null);
        setBatchCropSession(null);
        setScaleSession(null);
      }
      return;
    }
    if (
      (e.metaKey || e.ctrlKey) &&
      e.key.toLowerCase() === "f" &&
      doc &&
      !busy
    ) {
      e.preventDefault();
      openSearch();
      return;
    }
    if (e.key === "Escape" && tool === "snapshot" && !input) {
      e.preventDefault();
      cancelSnapshot();
      return;
    }
    if (e.key === "Escape" && activeArcDraft) {
      e.preventDefault();
      cancelArc();
      return;
    }
    if (input) return;
    // Cancel the interactive tool even while a save/copy/export is finishing.
    // This does not cancel that operation or change its captured document.
    if (e.key === "Escape") {
      e.preventDefault();
      if (activeCutoutDraft) {
        cancelCutout();
        return;
      }
      setDrawingLink(false);
      setActiveSaved(null);
      setOrganizerOpen(false);
      setSourcesOpen(false);
      setWorkingDraft(null);
      setSelected([]);
      setTool("select");
      if (tool === "calibrate") {
        setCalibrationTarget(null);
        setNotice("Calibration canceled.");
      }
      setRegionToRedraw(null);
      return;
    }
    if (busy) return;
    if (e.ctrlKey || e.metaKey) {
      const key = e.key.toLowerCase();
      if (key === "v" && sheetClip) {
        e.preventDefault();
        return requestPagePaste();
      }
      if (["a", "c", "x", "v", "d"].includes(key) && doc) {
        e.preventDefault();
        if (copyFromPages && key === "c") return copyPages();
        if (inThumbnails() && key === "a") return selectContent();
        if (tool === "text-select") {
          if (key === "a") selectContent();
          if (key === "c") copyPDFText();
          return;
        }
        if (key === "a") selectContent();
        if (key === "c") copySelection();
        if (key === "x") copySelection(true);
        if (key === "v") pasteSelection();
        if (key === "d") duplicate();
        return;
      }
    }
    if (!e.metaKey && !e.ctrlKey && !e.altKey && /^[1-9]$/.test(e.key) && doc) {
      const set = library.sets[0],
        saved = set.tools[Number(e.key) - 1];
      if (saved) {
        e.preventDefault();
        useSavedTool(saved, set, library.imageAssets);
      }
    }
    if ((e.metaKey || e.ctrlKey) && ["z", "y"].includes(e.key.toLowerCase())) {
      e.preventDefault();
      if (e.shiftKey || e.key.toLowerCase() === "y") redo();
      else undo();
      return;
    }
    // Tabs and menus own their own navigation keys.
    const widgetKey =
      e.defaultPrevented ||
      (e.target instanceof Element &&
        !!e.target.closest('[role="tablist"],[role="menubar"]'));
    if (!widgetKey && (e.ctrlKey || e.metaKey) && !e.altKey && doc) {
      const key = e.key.toLowerCase();
      const turn = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
      if (key === "g") {
        e.preventDefault();
        if (e.shiftKey) {
          if (selectedMarkups.some((m) => m.groupPath)) editGroups("ungroup");
        } else if (markupUnits(selectedMarkups).length > 1) editGroups("group");
        return;
      }
      if (e.shiftKey && e.key === "F9") {
        e.preventDefault();
        setSnapGrid((s) => !s);
        return;
      }
      if (e.shiftKey && e.key === "F8") {
        e.preventDefault();
        setSnapToContent((value) => !value);
        return;
      }
      if (e.shiftKey && e.key === "F7") {
        e.preventDefault();
        toggleSnap();
        return;
      }
      if (!e.shiftKey && !navigation.loading) {
        if (key === "8" || key === "9" || key === "0") {
          e.preventDefault();
          if (key === "8") setZoom(1);
          else if (key === "9") void fit();
          else void fitWidth();
          return;
        }
        if (turn && pages[pagePosition + turn] !== undefined) {
          e.preventDefault();
          switchPage(pages[pagePosition + turn]);
          return;
        }
      }
    }
    if (!widgetKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (doc && e.shiftKey && e.key === "F9") {
        e.preventDefault();
        setShowGrid((s) => !s);
        return;
      }
      if (e.key === "F8") {
        e.preventDefault();
        setPanels((value) => ({ ...value, status: !value.status }));
        return;
      }
      if (e.shiftKey && e.key === "F4") {
        e.preventDefault();
        togglePanels();
        return;
      }
      if (
        !e.shiftKey &&
        (e.key === "Home" || e.key === "End") &&
        pages.length &&
        !navigation.loading
      ) {
        e.preventDefault();
        switchPage(pages[e.key === "Home" ? 0 : pages.length - 1]);
        return;
      }
    }
    const chordPanel = widgetKey ? undefined : panelForKey(e);
    if (chordPanel) {
      e.preventDefault();
      showPanel(chordPanel);
      return;
    }
    const chordTool = widgetKey || !doc ? undefined : toolForKey(e);
    if (chordTool) {
      e.preventDefault();
      pickTool(chordTool);
      return;
    }
    if (tool === "text-select" || activeArcDraft) return;
    if (activeCutoutDraft) {
      if (
        e.key === "Enter" &&
        !(
          e.target instanceof Element &&
          e.target.closest("button,a[href],[role=button]")
        )
      ) {
        e.preventDefault();
        finishCutout();
      } else if (e.key === "Backspace") {
        e.preventDefault();
        setCutoutDraft({
          ...activeCutoutDraft,
          points: activeCutoutDraft.points.slice(0, -1),
        });
      }
      return;
    }
    if (e.key === "Enter" && draftRef.current && !fixedPlacement(tool)) {
      e.preventDefault();
      finish();
    }
    if (e.key === "Backspace" && draftRef.current && vertexTools.has(tool)) {
      e.preventDefault();
      const points = draftRef.current.points.slice(0, -1);
      setWorkingDraft(
        points.length ? withCalibration({ ...draftRef.current, points }) : null,
      );
      return;
    }
    if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      remove();
    }
  });
  const handleEditorClipboard = useEffectEvent((e: ClipboardEvent) => {
    if (
      (!doc && !(sheetClip && e.type === "paste")) ||
      busy ||
      document.querySelector('[role="dialog"]') ||
      (e.target instanceof Element &&
        e.target.closest("input,textarea,select,[contenteditable]"))
    )
      return;
    e.preventDefault();
    if (e.type === "copy" && copyFromPages) return copyPages();
    if (e.type === "paste" && sheetClip) return requestPagePaste();
    if (tool === "text-select") {
      if (e.type === "copy") copyPDFText();
      return;
    }
    if (e.type === "paste")
      pasteSelection(e.clipboardData?.getData("text/plain") || undefined);
    else copySelection(e.type === "cut");
  });
  // A drawing listener can flush a render during the same key dispatch.
  // Keep the subscriptions stable and read the latest committed editor state.
  useLayoutEffect(() => {
    if (!active || blocked) return;
    const removeEditCommand = window.desktop?.onEditCommand((command) =>
      handleNativeEdit(command),
    );
    const handler = (event: KeyboardEvent) => handleEditorKey(event);
    const clipboardHandler = (event: ClipboardEvent) =>
      handleEditorClipboard(event);
    const clipboardEvents = ["copy", "cut", "paste"] as const;
    window.addEventListener("keydown", handler);
    for (const event of clipboardEvents)
      window.addEventListener(event, clipboardHandler);
    return () => {
      removeEditCommand?.();
      window.removeEventListener("keydown", handler);
      for (const event of clipboardEvents)
        window.removeEventListener(event, clipboardHandler);
    };
  }, [active, blocked]);
  const duplicate = () =>
    void run("Duplicating markups…", async () => {
      if (!selectedMarkups.length) return;
      const copies = duplicateMarkups(
        project,
        selectedMarkups,
        await frameForPage(),
      );
      appendMarkups(copies);
    });
  const editSelection = (update: Partial<Markup>) => {
    try {
      change(
        applyMarkupEdits(
          project,
          new Map(selectedMarkups.map((m) => [m.id, update])),
        ),
      );
    } catch (error) {
      reportError(error);
    }
  };
  const editMarkup = (id: string, update: Partial<Markup>) => {
    if (!project.markups.some((m) => m.id === id)) return false;
    try {
      change(applyMarkupEdits(project, new Map([[id, update]])));
      return true;
    } catch (error) {
      reportError(error);
      return false;
    }
  };

  const edit = (update: Partial<Markup>) => {
    if (selectedMarkup) editMarkup(selectedMarkup.id, update);
  };
  const layers = [
    ...new Set(["General", layer, ...project.markups.map((m) => m.layer)]),
  ];
  const visibleRows = includedMarkups(project).filter((m) =>
    `${m.text} ${m.subject ?? ""} ${m.kind} ${m.status} ${m.author} ${m.layer}`
      .toLowerCase()
      .includes(filter.toLowerCase()),
  );
  const listRows = sortMarkups(project, visibleRows, listView.sort);
  const shownColumns = listColumns.filter(
    (c) => !listView.hidden.includes(c.id),
  );
  const drawingPreview =
    draft?.kind === "image"
      ? hoverPoint && placingImage && paperView
        ? {
            ...draft,
            points: placeImageFrame(
              draft.points[0],
              hoverPoint,
              placingImage.pixels.width / placingImage.pixels.height,
              paperView,
            ),
          }
        : null
      : draft?.kind === "arc"
        ? hoverPoint
          ? fitArcPlacement(draft, hoverPoint)
          : null
        : draft && isBoxedTextKind(draft.kind)
          ? hoverPoint &&
            draft.points.length === fixedVertexCounts[draft.kind]! - 1 &&
            paperView
            ? {
                ...draft,
                points: boxedTextFromCorners(
                  draft.kind,
                  draft.points,
                  hoverPoint,
                  paperView,
                ),
              }
            : null
          : draft && hoverPoint && vertexTools.has(tool)
            ? withCalibration({
                ...draft,
                points: [...draft.points, hoverPoint],
              })
            : draft;
  // Follows the transient pointer position only: the hover point of a clicked
  // draft or the moving end of a dragged one. It disappears with the draft, the
  // tool, the pointer leaving the sheet, or the session losing the view.
  const readoutAt =
    !showReadout ||
    !draft ||
    !measurementKinds.has(draft.kind) ||
    tool === "calibrate"
      ? null
      : vertexTools.has(tool)
        ? hoverPoint
        : (draft.points[1] ?? null);
  const cursorReadout =
    readoutAt && drawingPreview
      ? {
          at: readoutAt,
          lines: liveReadout(drawingPreview, project.scales[page]),
        }
      : undefined;
  const cutoutPreview = activeCutoutDraft && {
    kind: activeCutoutDraft.kind,
    points:
      hoverPoint &&
      activeCutoutDraft.points.length &&
      (activeCutoutDraft.kind === "polygon" ||
        activeCutoutDraft.points.length === 1)
        ? [...activeCutoutDraft.points, hoverPoint]
        : activeCutoutDraft.points,
  };
  const arcThrough = activeArcDraft
    ? (activeArcDraft.pinned ?? hoverPoint ?? undefined)
    : undefined;
  const displayedArc = activeArcDraft?.pinned
    ? pinnedArc
    : fitSelectedArc(hoverPoint ?? undefined);
  const arcPreview =
    activeArcDraft && displayedArc && selectedMarkup
      ? {
          ...selectedMarkup,
          segmentArcs: withSegmentArc(
            selectedMarkup,
            activeArcDraft.index,
            displayedArc,
          ),
        }
      : undefined;
  const radialTool = isRadialMeasurementKind(tool);
  const fit = () =>
    navigation.navigate({ kind: "page", page, view: { kind: "Fit" } });
  const fitWidth = () =>
    navigation.navigate({
      kind: "page",
      page,
      view: { kind: "FitH", top: null },
    });
  const toggleSnap = () => {
    setSnapToMarkup((value) => !value);
    setHoverPoint(null);
  };
  const rotatePage = () => {
    setWorkingDraft(null);
    change({
      ...project,
      rotations: {
        ...project.rotations,
        [page]: (((project.rotations[page] ?? 0) + 90) % 360) as
          0 | 90 | 180 | 270,
      },
    });
  };
  if (!active)
    return (
      <div
        id={`document-panel-${id}`}
        role="tabpanel"
        aria-labelledby={`document-tab-${id}`}
        hidden
      />
    );
  const idle = !busy,
    ready = !!doc && idle,
    viewReady = ready && !navigation.loading,
    hasSelection = ready && selected.length > 0;
  const menus: MenuDefinition[] = [
    {
      label: "File",
      items: [
        {
          label: "New Project…",
          shortcut: commandChord("N"),
          disabled: !idle,
          onSelect: onNew,
        },
        {
          label: "Open…",
          shortcut: commandChord("O"),
          disabled: !idle,
          onSelect: () => onOpen(),
        },
        {
          label: "Open Sample Drawing",
          disabled: !idle,
          onSelect: () => onSample(),
        },
        "separator",
        {
          label: "Insert PDFs…",
          disabled: !ready,
          onSelect: () => insertInput.current?.click(),
        },
        {
          label: "Blank Sheets…",
          disabled: !idle,
          onSelect: () => openBlankSheets(),
        },
        "separator",
        {
          label: "Save Project",
          shortcut: commandChord("S"),
          disabled: !ready,
          onSelect: () => save(),
        },
        {
          label:
            exportMode === "flattened"
              ? "Export Flattened PDF…"
              : "Export PDF with Editable Annotations…",
          disabled: !ready,
          onSelect: () => exportDocument(),
        },
        {
          label: "Export Markups CSV",
          disabled: !ready,
          onSelect: () => exportCSV(),
        },
        ...(window.desktop?.printSheets
          ? [
              "separator" as const,
              {
                label: "Print…",
                shortcut: commandChord("P"),
                disabled: !ready,
                onSelect: () => openPrint(),
              },
            ]
          : []),
      ],
    },
    {
      label: "Edit",
      items: [
        {
          label: "Undo",
          shortcut: commandChord("Z"),
          disabled: !idle || !past.current.length,
          onSelect: () => undo(),
        },
        {
          label: "Redo",
          shortcut: commandChord("Shift+Z"),
          disabled: !idle || !future.current.length,
          onSelect: () => redo(),
        },
        "separator",
        {
          label: "Cut",
          shortcut: commandChord("X"),
          disabled: !hasSelection || tool === "text-select",
          onSelect: () => copySelection(true),
        },
        {
          label: "Copy",
          shortcut: commandChord("C"),
          disabled:
            copyFromPages || tool === "text-select" ? !ready : !hasSelection,
          onSelect: copyContent,
        },
        {
          label: "Paste",
          shortcut: commandChord("V"),
          disabled: sheetClip ? !idle : !ready || tool === "text-select",
          onSelect: pasteContent,
        },
        {
          label: "Copy Pages",
          disabled: !ready,
          onSelect: () => copyPages(),
        },
        {
          label: "Paste Pages…",
          disabled: !idle || !sheetClip,
          onSelect: () => requestPagePaste(),
        },
        {
          label: "Duplicate",
          shortcut: commandChord("D"),
          disabled: !hasSelection || tool === "text-select",
          onSelect: () => duplicate(),
        },
        {
          label: "Delete",
          shortcut: "Delete",
          disabled: !hasSelection,
          onSelect: () => remove(),
        },
        "separator",
        {
          label: "Select All",
          shortcut: commandChord("A"),
          disabled: !ready,
          onSelect: () => selectContent(),
        },
        "separator",
        {
          label: "Group",
          shortcut: commandChord("G"),
          disabled: !ready || markupUnits(selectedMarkups).length < 2,
          onSelect: () => editGroups("group"),
        },
        {
          label: "Ungroup",
          shortcut: commandChord("Shift+G"),
          disabled: !ready || !selectedMarkups.some((m) => m.groupPath),
          onSelect: () => editGroups("ungroup"),
        },
      ],
    },
    {
      label: "View",
      items: [
        {
          label: "Zoom In",
          disabled: !viewReady,
          onSelect: () => setZoom(Math.min(maximumZoom, zoom + 0.1)),
        },
        {
          label: "Zoom Out",
          disabled: !viewReady,
          onSelect: () => setZoom(Math.max(minimumZoom, zoom - 0.1)),
        },
        {
          label: "Actual Size (100%)",
          shortcut: commandChord("8"),
          disabled: !viewReady,
          onSelect: () => setZoom(1),
        },
        {
          label: "Fit Page",
          shortcut: commandChord("9"),
          disabled: !viewReady,
          onSelect: () => void fit(),
        },
        {
          label: "Fit Width",
          shortcut: commandChord("0"),
          disabled: !viewReady,
          onSelect: () => void fitWidth(),
        },
        "separator",
        {
          label: "First Page",
          shortcut: "Home",
          disabled: !viewReady || pagePosition <= 0,
          onSelect: () => switchPage(pages[0]),
        },
        {
          label: "Previous Page",
          shortcut: commandChord("Left"),
          disabled: !viewReady || pagePosition <= 0,
          onSelect: () => switchPage(pages[pagePosition - 1]),
        },
        {
          label: "Next Page",
          shortcut: commandChord("Right"),
          disabled: !viewReady || pagePosition >= pages.length - 1,
          onSelect: () => switchPage(pages[pagePosition + 1]),
        },
        {
          label: "Last Page",
          shortcut: "End",
          disabled: !viewReady || pagePosition >= pages.length - 1,
          onSelect: () => switchPage(pages[pages.length - 1]),
        },
        {
          label: "Previous View",
          shortcut: "Alt+Left",
          disabled: !viewReady || !navigation.canBack,
          onSelect: () => navigation.back(),
        },
        {
          label: "Next View",
          shortcut: "Alt+Right",
          disabled: !viewReady || !navigation.canForward,
          onSelect: () => navigation.forward(),
        },
        "separator",
        ...(
          [
            ["pages", "Thumbnails"],
            ["bookmarks", "Bookmarks"],
            ["layers", "Layers"],
            ["tools", "Tool Chest"],
          ] as const
        ).map(([name, label]) => ({
          label,
          shortcut: `Alt+${panelChords[name]}`,
          checked: panelOpen(name),
          onSelect: () => showPanel(name),
        })),
        {
          label: "Properties",
          shortcut: `Alt+${panelChords.properties}`,
          checked: panelOpen("properties"),
          onSelect: () => showPanel("properties"),
        },
        {
          label: "Markups List",
          shortcut: `Alt+${panelChords.markups}`,
          checked: panelOpen("markups"),
          onSelect: () => showPanel("markups"),
        },
        {
          label: "Status Bar",
          shortcut: "F8",
          checked: panels.status,
          onSelect: () =>
            setPanels((value) => ({ ...value, status: !value.status })),
        },
        {
          label:
            panels.left || panels.right || panels.markups
              ? "Hide Panels"
              : "Show Panels",
          shortcut: "Shift+F4",
          onSelect: togglePanels,
        },
        { label: "Arrange Panels…", onSelect: () => setArrangeOpen(true) },
        "separator",
        {
          label: "Show Grid",
          shortcut: "Shift+F9",
          checked: showGrid,
          disabled: !doc,
          onSelect: () => setShowGrid((s) => !s),
        },
        {
          label: "Grid Spacing…",
          disabled: !doc,
          onSelect: () => setGridDialog(true),
        },
        {
          label: "Full Sheet Crosshair",
          checked: crosshair,
          disabled: !doc,
          onSelect: () => setCrosshair((s) => !s),
        },
        {
          label: "Snap to Grid",
          shortcut: commandChord("Shift+F9"),
          checked: snapGrid,
          disabled: !doc,
          onSelect: () => setSnapGrid((s) => !s),
        },
        {
          label: "Snap to Content",
          shortcut: commandChord("Shift+F8"),
          checked: snapToContent,
          disabled: !doc,
          onSelect: () => setSnapToContent((value) => !value),
        },
        {
          label: "Snap to Markup",
          shortcut: commandChord("Shift+F7"),
          checked: snapToMarkup,
          disabled: !doc,
          onSelect: toggleSnap,
        },
        {
          label: "Pointer Measurement Readout",
          checked: showReadout,
          onSelect: toggleReadout,
        },
        {
          label: "Follow PDF Links",
          checked: followLinks,
          disabled: !doc,
          onSelect: () => setFollowLinks((value) => !value),
        },
      ],
    },
    {
      label: "Document",
      items: [
        {
          label: "Organize Sheets…",
          disabled: !ready,
          onSelect: () => {
            setSelected([]);
            setWorkingDraft(null);
            setOrganizerOpen(true);
          },
        },
        {
          label: "Source Files…",
          disabled: !ready,
          onSelect: () => setSourcesOpen(true),
        },
        {
          label: "Crop Current Sheet…",
          disabled: !ready || !bytes,
          onSelect: () => {
            setWorkingDraft(null);
            setSelected([]);
            setCropSession({ base: capture(), page });
          },
        },
        {
          label: "Rotate Page Clockwise",
          disabled: !ready,
          onSelect: rotatePage,
        },
        "separator",
        {
          label: "Set Scale…",
          disabled: !ready,
          onSelect: () => openScaleEditor(),
        },
        {
          label: "Calibrate Drawing…",
          disabled: !viewReady,
          onSelect: () => calibrateDrawing(),
        },
        {
          label: "Quantities…",
          disabled: !ready,
          onSelect: () => setSummaryOpen(true),
        },
        "separator",
        {
          label: "Search…",
          shortcut: commandChord("F"),
          disabled: !ready,
          onSelect: openSearch,
        },
      ],
    },
    {
      label: "Tools",
      items: tools.flatMap(([toolId, name]) => [
        ...(toolId === "line" || toolId === "length"
          ? ["separator" as const]
          : []),
        {
          label: name,
          shortcut: toolShortcut(toolId),
          checked: tool === toolId,
          disabled: !ready,
          onSelect: () => pickTool(toolId),
        },
      ]),
    },
    {
      label: "Batch",
      items: [
        {
          label: "Crop All Sheets…",
          disabled: !ready || !bytes || !pages.length,
          onSelect: () => {
            setWorkingDraft(null);
            setSelected([]);
            openBatchCrop(pages);
          },
        },
        {
          label: "Automatic Links…",
          disabled: !ready || navigation.loading || !navigationSource.pageLinks,
          onSelect: () => openNavigationEditor("automatic"),
        },
      ],
    },
    {
      label: "Window",
      items: [
        ...windowMenu.commands,
        "separator",
        {
          label: "Workspace Profiles…",
          onSelect: () => setProfilesOpen(true),
        },
        ...profiles.map((profile) => ({
          label: `Apply Profile: ${profile.name}`,
          onSelect: () => applyProfile(profile),
        })),
        "separator",
        ...windowMenu.documents,
      ],
    },
    {
      label: "Help",
      items: [
        {
          label: "Keyboard Shortcuts…",
          onSelect: () => setShortcutsOpen(true),
        },
        {
          label: "About OpenPlan Studio",
          onSelect: () =>
            setNotice(
              `OpenPlan Studio ${__APP_VERSION__} — open source, Apache-2.0.`,
            ),
        },
      ],
    },
  ];
  // Each panel builds its content where it is docked, so only shown panels
  // are rendered. Content keeps its own classes on every side.
  const panelBody: Record<PanelName, () => ReactNode> = {
    tools: () => (
      <ToolChest
        library={library}
        error={libraryError}
        recent={recentTools}
        pending={libraryPending}
        repeat={repeatTool}
        busy={!!busy}
        canSave={!!selectedMarkups.length}
        activeId={activeSaved?.tool.id}
        onChange={updateLibrary}
        onSave={saveSelectionTool}
        onUse={useSavedTool}
        onRepeat={setRepeatTool}
        onClearRecent={() => setRecentTools({ tools: [] })}
        onBaseline={setToolBaseline}
        onExport={(name, content) =>
          void run("Exporting tools…", async () => {
            if (await saveFile(content, name, "application/json"))
              setNotice("Tool library exported.");
          })
        }
        onImport={importTools}
        onReset={resetTools}
        onRecover={() =>
          void run("Recovering stored library…", async () => {
            const raw = localStorage.getItem(toolLibraryKey);
            if (raw === null)
              throw new Error("No stored library is available to download.");
            await saveFile(
              raw,
              "OpenPlan-library-recovery.optools.json",
              "application/json",
            );
          })
        }
        onError={reportError}
      />
    ),
    pages: () => (
      <>
        <div className="panel-heading">
          DOCUMENT{" "}
          <span>
            {pages.length} {pages.length === 1 ? "page" : "pages"}
          </span>
        </div>
        {doc && bytes && (
          <div className="page-actions page-tools">
            <button
              aria-label="Organize sheets"
              title="Organize sheets"
              disabled={!!busy}
              onClick={() => {
                setSelected([]);
                setWorkingDraft(null);
                setOrganizerOpen(true);
              }}
            >
              Organize
            </button>
            <button
              aria-label="Source files"
              title="Source files"
              disabled={!!busy}
              onClick={() => setSourcesOpen(true)}
            >
              Sources
            </button>
            <button
              aria-label="Crop current sheet"
              title="Crop current sheet"
              disabled={!!busy}
              onClick={() => {
                setWorkingDraft(null);
                setSelected([]);
                setCropSession({ base: capture(), page });
              }}
            >
              Crop
            </button>
          </div>
        )}
        {doc && (
          <div className="page-actions">
            <button
              disabled={!!busy}
              title="Select multiple thumbnails with Shift or Cmd/Ctrl, then copy"
              aria-label="Copy pages"
              onClick={() => copyPages()}
            >
              Copy ({selectedPages.length})
            </button>
            <button
              disabled={!!busy || !sheetClip}
              aria-label="Paste pages"
              title={
                sheetClip
                  ? `Paste pages from ${sheetClip.sourceName}`
                  : "Copy pages from a document first"
              }
              onClick={() => requestPagePaste()}
            >
              Paste{sheetClip ? ` (${sheetClip.frames.length})` : ""}
            </button>
          </div>
        )}
        <div className="page-list">
          {doc ? (
            pages.map((i, position) => (
              <button
                key={i}
                aria-haspopup="menu"
                aria-pressed={selectedPages.includes(i)}
                onContextMenu={(event) => {
                  event.preventDefault();
                  if (busy || blocked) return;
                  const anchor = event.currentTarget;
                  anchor.focus({ preventScroll: true });
                  if (!selectedPages.includes(i)) {
                    thumbnailAnchor.current = i;
                    setThumbnailSelection([i]);
                  }
                  const rect = anchor.getBoundingClientRect();
                  setThumbnailMenu({
                    page: i,
                    anchor,
                    x: event.clientX || rect.left,
                    y: event.clientY || rect.top,
                  });
                }}
                aria-current={page === i ? "page" : undefined}
                title="Shift-click to select a range. Cmd/Ctrl-click to toggle a page."
                className={"page-card " + (page === i ? "selected" : "")}
                onClick={(event) => {
                  event.currentTarget.focus({ preventScroll: true });
                  if (event.shiftKey) {
                    const anchor = pages.indexOf(
                      thumbnailAnchor.current ?? page,
                    );
                    setThumbnailSelection(
                      pages.slice(
                        Math.min(anchor, position),
                        Math.max(anchor, position) + 1,
                      ),
                    );
                  } else if (event.ctrlKey || event.metaKey) {
                    thumbnailAnchor.current = i;
                    setThumbnailSelection(
                      selectedPages.includes(i)
                        ? selectedPages.filter((p) => p !== i)
                        : [...selectedPages, i],
                    );
                  } else {
                    thumbnailAnchor.current = i;
                    setThumbnailSelection([]);
                    switchPage(i);
                  }
                }}
              >
                <PageThumbnail
                  doc={doc}
                  index={i}
                  rotation={project.rotations[i] ?? 0}
                />
                <span>Sheet {String(position + 1).padStart(2, "0")}</span>
                {project.scales[i] && (
                  <small className="sheet-scale">
                    {project.scales[i].label}
                  </small>
                )}
                {project.sourceDocuments && (
                  <small
                    className="sheet-source"
                    title={sourcePageDescription(project, i)}
                  >
                    {sourcePageDescription(project, i)}
                  </small>
                )}
                <small>
                  {project.markups.filter((m) => m.page === i).length} markups
                </small>
              </button>
            ))
          ) : (
            <p className="empty-side">
              Your drawing sheets
              <br />
              will appear here.
            </p>
          )}
        </div>
        {doc && (
          <PDFSearchPanel
            doc={doc}
            pages={pages}
            onNavigate={switchPage}
            onHighlights={setSearchHighlights}
            focusRequest={searchFocus}
          />
        )}
      </>
    ),
    bookmarks: () =>
      bytes && doc ? (
        <BookmarkPanel
          inventory={navigationSource.bookmarks}
          error={navigationSource.error}
          project={project}
          page={page}
          onNavigate={followDestination}
          onEdit={() => openNavigationEditor("bookmark")}
          disabled={!!busy || navigation.loading}
        />
      ) : (
        <p className="empty-side">Open a PDF to view its bookmarks.</p>
      ),
    layers: () => (
      <div className="layer-list">
        <p>Visible layers appear in PDF exports.</p>
        {layers.map((l) => (
          <label key={l}>
            <input
              type="checkbox"
              checked={!project.hiddenLayers.includes(l)}
              onChange={(e) =>
                change({
                  ...project,
                  hiddenLayers: e.target.checked
                    ? project.hiddenLayers.filter((x) => x !== l)
                    : [...project.hiddenLayers, l],
                })
              }
            />
            {l}
            <small>{project.markups.filter((m) => m.layer === l).length}</small>
          </label>
        ))}
      </div>
    ),
    properties: () => (
      <>
        <div className="panel-title">
          {selected.length > 1
            ? `${selected.length} selected`
            : selectedMarkup
              ? "Markup properties"
              : "Tool properties"}
          <span>
            {selectedMarkup
              ? "Selected"
              : (tools.find((t) => t[0] === tool)?.[1] ?? "Calibrate")}
          </span>
        </div>
        {doc && tool === "image" && (
          <div className="properties">
            <button
              disabled={!!busy}
              onClick={() => imageInput.current?.click()}
            >
              {placingImage ? "Choose another image" : "Choose image"}
            </button>
            <input
              ref={imageInput}
              type="file"
              aria-label="Choose local PNG or JPEG"
              accept="image/png,image/jpeg,.png,.jpg,.jpeg"
              hidden
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = "";
                if (file) chooseImage(file);
              }}
            />
          </div>
        )}
        {doc && fixedPlacement(tool) && (tool !== "image" || placingImage) && (
          <output
            aria-label={`${tool === "arc" ? "Arc" : tool === "image" ? "Image" : boxedTextLabel[tool]} placement`}
            className="properties staged-placement"
          >
            <strong>
              {
                placementSteps[tool][
                  draft?.kind === tool ? draft.points.length : 0
                ]
              }
            </strong>
            {placementError && <span role="alert">{placementError}</span>}
          </output>
        )}
        {tool === "snapshot" ? (
          <SnapshotProperties
            options={snapshotOptions}
            area={activeSnapshot?.area}
            preparing={preparingSnapshot}
            placing={!!activeSnapshot?.placing}
            busy={!!busy}
            onOptions={(options) => {
              if (busyRef.current) return;
              setSnapshotOptions(options);
              setSnapshotRegion((region) =>
                region ? { owner: region.owner, area: region.area } : null,
              );
            }}
            onCopy={() => prepareSnapshot("copy")}
            onPlace={() => prepareSnapshot("place")}
            onCancel={cancelSnapshot}
          />
        ) : selectedMarkups.length > 1 ? (
          <MultiMarkupProperties
            marks={selectedMarkups}
            onEdit={editSelection}
          />
        ) : (
          <div className="properties">
            {selectedMarkup?.kind === "image" && (
              <button onClick={openImageEditor} disabled={!!busy || !paperView}>
                Edit image
              </button>
            )}
            {selectedMarkup?.kind !== "image" && tool !== "image" && (
              <>
                <label>Color</label>
                <div className="swatches">
                  {colors.map((c) => (
                    <button
                      key={c}
                      aria-label={`Color ${c}`}
                      className={
                        (selectedMarkup?.color ?? color) === c ? "chosen" : ""
                      }
                      style={{ background: c }}
                      onClick={() => {
                        setColor(c);
                        edit({ color: c });
                      }}
                    />
                  ))}
                </div>
              </>
            )}
            <div className="field-row">
              {selectedMarkup?.kind !== "image" && tool !== "image" && (
                <label>
                  Line weight
                  <select
                    aria-label="Line weight"
                    value={selectedMarkup?.width ?? width}
                    onChange={(e) => {
                      setWidth(Number(e.target.value));
                      edit({ width: Number(e.target.value) });
                    }}
                  >
                    {selectedMarkup &&
                      ![1, 2, 3, 4, 6].includes(selectedMarkup.width) && (
                        <option value={selectedMarkup.width}>
                          {selectedMarkup.width} pt
                        </option>
                      )}
                    {[1, 2, 3, 4, 6].map((n) => (
                      <option key={n} value={n}>
                        {n} pt
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label>
                Status
                <select
                  value={selectedMarkup?.status ?? "Open"}
                  disabled={!selectedMarkup}
                  onChange={(e) =>
                    edit({ status: e.target.value as Markup["status"] })
                  }
                >
                  {["Open", "Accepted", "Rejected", "Resolved"].map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </label>
            </div>
            <label>
              Subject
              <input
                value={selectedMarkup?.subject ?? subject}
                onChange={(e) => {
                  setSubject(e.target.value);
                  edit({ subject: e.target.value });
                }}
              />
            </label>
            {selectedBoxedText ? (
              <BoxedTextProperties
                entry={selectedBoxedText}
                view={paperView}
                disabled={!!busy || !paperView}
                onEdit={() => openBoxedTextDialog(selectedBoxedText, false)}
              />
            ) : (
              !isBoxedTextKind(tool) && (
                <label>
                  Label / comment
                  <textarea
                    aria-label="Label / comment"
                    value={selectedMarkup?.text ?? comment}
                    onChange={(e) => {
                      setComment(e.target.value);
                      edit({ text: e.target.value });
                    }}
                    rows={3}
                  />
                </label>
              )
            )}
            {selectedMarkup && hasMeasurementCaptions(selectedMarkup.kind) && (
              <MeasurementCaptionProperties
                markup={selectedMarkup}
                view={paperView}
                selection={
                  captionSelection?.id === selectedMarkup.id
                    ? captionSelection.target
                    : "total"
                }
                onSelect={(target) =>
                  setCaptionSelection({ id: selectedMarkup.id, target })
                }
                onEdit={edit}
              />
            )}
            {(selectedMarkup?.kind === "polyline" ||
              selectedMarkup?.kind === "arc") && (
              <CurvedPolylengthProperties
                key={`segments-${selectedMarkup.id}`}
                surface={drawingSurface}
                markup={selectedMarkup}
                pageScale={project.scales[page]}
                disabled={!!busy}
                segment={selectedSegment}
                drawing={
                  activeArcDraft
                    ? {
                        pinned: !!activeArcDraft.pinned,
                        valid: !!pinnedArc,
                        preview: arcPreview,
                      }
                    : undefined
                }
                onSelect={(index) =>
                  setSegmentSelection(
                    index === undefined
                      ? null
                      : { parent: selectedMarkup.id, index },
                  )
                }
                onBegin={beginArc}
                onApply={applyArc}
                onCancel={cancelArc}
                onRestore={restoreStraightSegment}
              />
            )}
            {selectedMarkup?.kind === "polyline" && (
              <RiseDropProperties
                key={selectedMarkup.id}
                markup={selectedMarkup}
                pageScale={project.scales[page]}
                disabled={!!busy}
                onApply={(meters) => {
                  if (busyRef.current) return false;
                  if (meters !== (selectedMarkup.riseDropMeters ?? 0))
                    edit({ riseDropMeters: meters || undefined });
                  return true;
                }}
              />
            )}
            {selectedMarkup?.kind === "wall-area" && (
              <WallAreaProperties
                markup={selectedMarkup}
                pageScale={project.scales[page]}
                disabled={!!busy || !!draft}
                onEdit={openWallDimensions}
              />
            )}
            {selectedMarkup && supportsCutouts(selectedMarkup.kind) && (
              <CutoutProperties
                key={selectedMarkup.id}
                markup={selectedMarkup}
                pageScale={project.scales[page]}
                disabled={!!busy}
                drawing={activeCutoutDraft ?? undefined}
                selected={selectedCutout}
                onBegin={(kind) => beginCutout(selectedMarkup, kind)}
                onFinish={finishCutout}
                onCancel={cancelCutout}
                onSelect={(index) =>
                  setCutoutSelection(
                    index === undefined
                      ? null
                      : { parent: selectedMarkup.id, index },
                  )
                }
                onRemove={() =>
                  selectedCutout !== undefined &&
                  removeCutout(selectedMarkup, selectedCutout)
                }
              />
            )}
            <label>
              Author
              <input
                value={selectedMarkup?.author ?? author}
                onChange={(e) => {
                  setAuthor(e.target.value);
                  edit({ author: e.target.value });
                }}
              />
            </label>
            <label>
              Layer
              <input
                value={selectedMarkup?.layer ?? layer}
                onChange={(e) => {
                  setLayer(e.target.value);
                  edit({ layer: e.target.value });
                }}
              />
            </label>
            {(tool === "volume" || selectedMarkup?.kind === "volume") && (
              <label>
                Depth units
                <select
                  aria-label="Depth units"
                  value={depthUnit}
                  onChange={(e) => setDepthUnit(e.target.value as Unit)}
                >
                  <option value="ft">Feet</option>
                  <option value="in">Inches</option>
                  <option value="m">Meters</option>
                  <option value="mm">Millimeters</option>
                </select>
              </label>
            )}
            {(tool === "volume" || selectedMarkup?.kind === "volume") && (
              <label>
                Depth ({depthUnit})
                <input
                  type="number"
                  min="0"
                  step="0.1"
                  value={
                    selectedMarkup
                      ? selectedMarkup.depthMeters / units[depthUnit]
                      : depth
                  }
                  onChange={(e) => {
                    const d = Number(e.target.value);
                    if (Number.isFinite(d) && d >= 0) {
                      setDepth(d);
                      edit({
                        depthMeters: d * units[depthUnit],
                      });
                    }
                  }}
                />
              </label>
            )}
            {selectedMarkup && (
              <button onClick={duplicate}>
                <Copy size={14} />
                Duplicate markup
              </button>
            )}
            {selectedMarkup && (
              <button className="danger-button" onClick={remove}>
                <Trash2 size={14} />
                Delete markup
              </button>
            )}
          </div>
        )}
        {tool !== "snapshot" && (
          <>
            <ScaleControls
              project={project}
              page={page}
              disabled={!doc || !!busy}
              scope={scaleScopeValue}
              onScope={setScaleScopeValue}
              onSelection={(policy) =>
                change({
                  ...project,
                  regionSelection: {
                    ...project.regionSelection,
                    [page]: policy,
                  },
                })
              }
              highlight={highlightRegions}
              onHighlight={setHighlightRegions}
              selected={selectedMarkup}
              onReassign={() => {
                if (selectedMarkup)
                  edit({
                    calibration: calibrationForMarkup(
                      project,
                      selectedMarkup,
                      scaleScope,
                    ),
                  });
              }}
              onUnit={(nextUnit) => {
                if (!selectedMarkup) return;
                const current = markupScale(
                  selectedMarkup,
                  project.scales[selectedMarkup.page],
                );
                if (!current) return;
                const calibration = selectedMarkup.calibration;
                edit({
                  calibration:
                    calibration && calibration.kind !== "unresolved"
                      ? {
                          ...calibration,
                          scale: { ...current, unit: nextUnit },
                        }
                      : {
                          kind: "page",
                          scale: { ...current, unit: nextUnit },
                        },
                });
              }}
              onAdd={() => {
                pickTool("region");
                setNotice(
                  "Drag a rectangle around the drawing area that uses a different scale.",
                );
              }}
              onEdit={(region) => openScaleEditor({ region })}
              onCalibrate={calibrateDrawing}
              onRedraw={(region) => {
                pickTool("region");
                setRegionToRedraw(region.id);
                setNotice(
                  `Drag a new rectangle for ${region.name}. Review and apply the change in the scale editor, or press Escape to cancel.`,
                );
              }}
              onDelete={(region) => {
                change({
                  ...project,
                  scaleRegions: project.scaleRegions.filter(
                    (r) => r.id !== region.id,
                  ),
                });
                if (scaleScopeValue === `region:${region.id}`)
                  setScaleScopeValue("auto");
                setNotice(
                  "Scale region removed. Existing measurement calibrations are retained.",
                );
              }}
            />
            <div className="tool-hint">
              <span>QUICK TIP</span>
              <p>
                {activeSaved?.tool.mode === "drawing"
                  ? `Click to place ${activeSaved.tool.name}. Escape cancels. ${repeatTool ? "Repeat placement is on." : "Place once, then select."}`
                  : radialTool
                    ? tool === "radius"
                      ? "Click the center, then the edge. Shift constrains the direction. Press Escape to cancel."
                      : "Click opposite edges through the center. Shift constrains the direction. Press Escape to cancel."
                    : tool === "arc"
                      ? "Click start, through, then end. Backspace removes the last point. Escape cancels."
                      : tool === "callout"
                        ? "Click the tip and two opposite box corners. Backspace removes the last point. Escape cancels."
                        : tool === "text-box"
                          ? "Click two opposite box corners, then enter the note. Backspace removes the first point. Escape cancels."
                          : vertexTools.has(tool)
                            ? "Click each vertex; double-click, Enter or Finish completes it. Backspace removes the last point. Shift snaps to 45°. Hold Space or the middle mouse button to pan. Escape cancels."
                            : tool === "hand"
                              ? "Drag to pan. H selects Hand; Space + drag or middle-button drag pans from other tools. Ctrl/Cmd toggles the mouse wheel mode."
                              : tool === "text"
                                ? "Enter your text in Label / comment, then click the drawing."
                                : tool === "select"
                                  ? "Shift-click or drag a box to select multiple markups. Drag a selection to move it; use Delete to remove it."
                                  : "Click and drag on the drawing. Escape returns to Select."}
              </p>
              <label>
                Mouse wheel
                <select
                  aria-label="Mouse wheel"
                  value={handNavigation.wheelMode}
                  onChange={(e) =>
                    handNavigation.setWheelMode(
                      e.target.value as "zoom" | "scroll",
                    )
                  }
                >
                  <option value="zoom">Zoom at cursor</option>
                  <option value="scroll">Scroll drawing</option>
                </select>
              </label>
              {draft &&
                vertexTools.has(tool) &&
                !radialTool &&
                !fixedPlacement(tool) && (
                  <button className="primary" onClick={finish}>
                    Finish markup <Check size={14} />
                  </button>
                )}
            </div>
          </>
        )}
      </>
    ),
    markups: () => (
      <>
        <div className="register-header">
          <div>
            <b>Markups</b>
            <span className="count-badge">
              {includedMarkups(project).length}
            </span>
            <span className="register-caption">
              Every detail, accounted for.
            </span>
          </div>
          <div>
            <div className="filter">
              <Search size={14} />
              <input
                aria-label="Filter markups"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="Filter markups…"
              />
            </div>
            <select
              className="list-status"
              aria-label="Set status of selected markups"
              title="Set status of selected markups"
              value=""
              disabled={!selectedMarkups.length || !!busy}
              onChange={(e) =>
                editSelection({ status: e.target.value as Markup["status"] })
              }
            >
              <option value="" disabled>
                Set status…
              </option>
              {["Open", "Accepted", "Rejected", "Resolved"].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
            <details className="column-chooser">
              <summary>Columns</summary>
              <div role="group" aria-label="Markups list columns">
                {listColumns.map((c) => (
                  <label className="checkbox-label" key={c.id}>
                    <input
                      type="checkbox"
                      aria-label={`Show ${c.name} column`}
                      checked={!listView.hidden.includes(c.id)}
                      disabled={
                        shownColumns.length === 1 && shownColumns[0].id === c.id
                      }
                      onChange={() => setListView(toggleColumn(listView, c.id))}
                    />
                    {c.name}
                  </label>
                ))}
              </div>
            </details>
            <button
              onClick={() => setSummaryOpen(true)}
              disabled={!doc || !!busy}
            >
              Quantities
            </button>
            <button onClick={exportCSV} disabled={!doc || !!busy}>
              <Download size={14} />
              CSV
            </button>
          </div>
        </div>
        <div className="table-scroll">
          <table className="markups-table">
            <thead>
              <tr>
                {shownColumns.map((c) => {
                  const sorted =
                    listView.sort?.column === c.id ? listView.sort : null;
                  return (
                    <th
                      key={c.id}
                      data-column={c.id}
                      aria-sort={
                        sorted
                          ? sorted.descending
                            ? "descending"
                            : "ascending"
                          : "none"
                      }
                    >
                      <button
                        className="sort-header"
                        title={`Sort by ${c.name.toLowerCase()}`}
                        onClick={() => setListView(cycleSort(listView, c.id))}
                      >
                        {c.title}
                        {sorted && (
                          <span aria-hidden="true">
                            {sorted.descending ? "▼" : "▲"}
                          </span>
                        )}
                      </button>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {listRows.map((m) => (
                <tr
                  key={m.id}
                  className={selected.includes(m.id) ? "selected" : ""}
                  aria-selected={selected.includes(m.id)}
                  onClick={(e) => {
                    if (project.hiddenLayers.includes(m.layer)) {
                      setNotice("Show the markup's layer before selecting it.");
                      return;
                    }
                    try {
                      const ids = selectMarkup(
                        project,
                        m,
                        m.page === page ? selected : [],
                        !!(e.shiftKey || e.metaKey || e.ctrlKey),
                        groupMembers,
                      );
                      if (m.page !== page) switchPage(m.page);
                      setSelected(ids);
                    } catch (error) {
                      reportError(error);
                      return;
                    }
                    setActiveSaved(null);
                    setTool("select");
                    setWorkingDraft(null);
                  }}
                >
                  {shownColumns.map((c) => (
                    <td key={c.id} data-column={c.id}>
                      {c.id === "subject" ? (
                        <>
                          <span
                            className="markup-dot"
                            style={{ background: m.color }}
                          />
                          {markupTypeLabel(m)}
                          {m.groupPath && (
                            <small className="group-label">
                              {m.groupPath.map((g) => g.name).join(" / ")}
                            </small>
                          )}
                        </>
                      ) : c.id === "page" ? (
                        pageNumber(project, m.page)
                      ) : c.id === "measurement" ? (
                        measurementText(project, m)
                      ) : c.id === "comment" ? (
                        m.text
                      ) : c.id === "author" ? (
                        m.author
                      ) : c.id === "date" ? (
                        m.created
                      ) : c.id === "status" ? (
                        <span
                          className={"status status-" + m.status.toLowerCase()}
                        >
                          {m.status}
                        </span>
                      ) : (
                        m.layer
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {!visibleRows.length && (
            <div className="empty-register">
              {includedMarkups(project).length
                ? "No markups match your filter."
                : "Your markups and measurements will appear here."}
            </div>
          )}
        </div>
      </>
    ),
  };
  // On its usual side a panel keeps the existing markup. Elsewhere a wrapper
  // supplies the scrolling and wrapping its own side gave it.
  const dockedBody = (side: PanelSide) => {
    const name = activePanel[side];
    if (!name) return null;
    const content = panelBody[name]();
    return defaultDock[name] === side ? (
      content
    ) : (
      <div className="dock-body" data-panel={name}>
        {content}
      </div>
    );
  };
  return (
    <div
      id={`document-panel-${id}`}
      role="tabpanel"
      aria-labelledby={`document-tab-${id}`}
      onFocusCapture={(event) => {
        if (
          event.target.closest(
            ".menubar,.thumbnail-menu,.document-tabs,.selection-toolbar,.modal-backdrop",
          )
        )
          return;
        setThumbnailMode(
          !!event.target.closest(".page-list,.page-actions:not(.page-tools)"),
        );
      }}
      className={
        "app" +
        (sideOpen("left") ? "" : " hide-left") +
        (sideOpen("right") ? "" : " hide-right") +
        (sideOpen("bottom") ? "" : " hide-markups") +
        (panels.status ? "" : " hide-status") +
        panelSides
          .filter((side) => panelSizes[side] !== defaultPanelSizes[side])
          .map((side) => ` size-${side}`)
          .join("")
      }
      style={
        {
          "--left-panel-width": `${panelSizes.left}px`,
          "--right-panel-width": `${panelSizes.right}px`,
          "--bottom-panel-height": `${panelSizes.bottom}px`,
        } as CSSProperties
      }
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        // A dragged panel button carries no files.
        const files = Array.from(e.dataTransfer.files);
        if (files.length && !busy && !blocked) onFiles(files);
      }}
    >
      <MenuBar menus={menus}>
        <div className="menubar-title">
          {doc ? project.name : "Your drawing desk"}
          {dirty && (
            <span className="dirty" title="Unsaved changes">
              ●
            </span>
          )}
        </div>
        <div className="menubar-meta">
          <span className="local-dot" /> Local · OpenPlan Studio
          <span className="alpha">ALPHA</span>
        </div>
      </MenuBar>
      {tabs}
      <div className="commandbar" role="toolbar" aria-label="File and edit">
        <div className="command-group">
          <button
            aria-label="Open"
            title={`Open PDFs or projects (${commandChord("O")})`}
            onClick={onOpen}
            disabled={!!busy}
          >
            <FolderOpen size={17} />
          </button>
          <button
            aria-label="Save project"
            title={`Save project (${commandChord("S")})`}
            onClick={save}
            disabled={!doc || !!busy}
          >
            <Save size={17} />
          </button>
          <button
            aria-label="Export PDF"
            title="Export PDF"
            onClick={() => exportDocument()}
            disabled={!doc || !!busy}
          >
            <Download size={17} />
          </button>
          <select
            className="export-mode"
            aria-label="PDF export mode"
            title="PDF export mode"
            value={exportMode}
            onChange={(e) =>
              setExportMode(e.target.value as "flattened" | "annotations")
            }
            disabled={!doc || !!busy}
          >
            <option value="flattened">Flattened</option>
            <option value="annotations">Editable annotations</option>
          </select>
          {window.desktop?.printSheets && (
            <button
              aria-label="Print sheets"
              title={`Print sheets (${commandChord("P")})`}
              onClick={openPrint}
              disabled={!doc || !!busy}
            >
              <Printer size={17} />
            </button>
          )}
        </div>
        <div className="command-group">
          <button
            aria-label="Insert PDFs"
            title="Insert PDFs"
            onClick={() => insertInput.current?.click()}
            disabled={!doc || !!busy}
          >
            <FileInput size={17} />
          </button>
          <button
            aria-label="Blank sheets"
            title="Blank sheets"
            onClick={openBlankSheets}
            disabled={!!busy}
          >
            <FilePlus2 size={17} />
          </button>
        </div>
        <div className="command-group">
          <button
            aria-label="Undo"
            title={`Undo (${commandChord("Z")})`}
            disabled={!past.current.length || !!busy}
            onClick={undo}
          >
            <Undo2 size={17} />
          </button>
          <button
            aria-label="Redo"
            title={`Redo (${commandChord("Shift+Z")})`}
            disabled={!future.current.length || !!busy}
            onClick={redo}
          >
            <Redo2 size={17} />
          </button>
        </div>
        <span className="command-caption" />
        <button className="sample-button" onClick={onSample} disabled={!!busy}>
          Open sample drawing <ArrowUpRight size={15} />
        </button>
      </div>
      <input
        ref={insertInput}
        aria-label="Insert PDF files"
        type="file"
        accept=".pdf"
        multiple
        hidden
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          if (files.length) prepareInsert(files);
          e.target.value = "";
        }}
      />
      <input
        ref={revisionInput}
        aria-label="Revised PDF files"
        type="file"
        accept=".pdf"
        multiple
        hidden
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          if (files.length) prepareRevisions(files);
          e.target.value = "";
        }}
      />
      <div className="workbench">
        <aside className="left-panel">
          <div
            className="panel-tabs"
            role="toolbar"
            aria-label="Panels"
            aria-orientation="vertical"
          >
            {(
              [
                ["pages", "Sheets", "Thumbnails", LayoutGrid],
                ["bookmarks", "Bookmarks", "Bookmarks", Bookmark],
                ["layers", "Layers", "Layers", Layers],
                ["tools", "Tools", "Tool Chest", Wrench],
                [
                  "properties",
                  "Properties panel",
                  "Properties",
                  SlidersHorizontal,
                ],
                ["markups", "Markups list", "Markups list", List],
              ] as const
            ).map(([name, label, hint, Icon]) => (
              <Fragment key={name}>
                {name === "properties" && (
                  <span className="panel-rail-spacer" />
                )}
                <button
                  className={panelOpen(name) ? "active" : ""}
                  aria-label={label}
                  aria-pressed={panelOpen(name)}
                  data-dock={dock[name]}
                  title={`${hint} (Alt+${panelChords[name]})`}
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.setData(panelDragType, name);
                    e.dataTransfer.effectAllowed = "move";
                    setDraggedPanel(name);
                  }}
                  onDragEnd={() => setDraggedPanel(undefined)}
                  onClick={() =>
                    showPanel(name, dockedPanels(dock, dock[name]).length === 1)
                  }
                >
                  <Icon size={17} />
                </button>
              </Fragment>
            ))}
          </div>
          <div className="left-panel-content">
            {dockedBody("left")}
            {annotationCoverage &&
              (project.markups.length > 0 ||
                annotationCoverage.preserved > 0 ||
                annotationCoverage.reasons.length > 0 ||
                annotationCoverage.incomplete) && (
                <div className="annotation-coverage">
                  <b>PDF annotations and scales</b>
                  {annotationCoverage.preserved > 0 && (
                    <button
                      onClick={() => setNativeConversionOpen(true)}
                      disabled={!!busy}
                    >
                      Convert supported markups
                    </button>
                  )}
                  <p>
                    {includedMarkups(project).length} editable on included
                    sheets ·{" "}
                    {annotationCoverage.incomplete
                      ? "Native annotation count unavailable"
                      : `${annotationCoverage.preserved} retained in original PDF`}
                  </p>
                  {annotationCoverage.preserved > 0 && (
                    <p>
                      Retained native annotations are shown by the PDF renderer
                      and are not editable in the markup register yet.
                    </p>
                  )}
                  {annotationCoverage.reasons.map((reason) => (
                    <p key={reason}>{reason}</p>
                  ))}
                </div>
              )}
            <div className="sidebar-footer">
              <span className="local-dot" />
              Files stay on your device
            </div>
          </div>
        </aside>
        <PanelResizer side="left" />
        <main className="center" ref={center}>
          {doc && (
            <div className="navigation-edit-toolbar">
              <button
                disabled={
                  !!busy || navigation.loading || !navigationSource.bookmarks
                }
                onClick={() => openNavigationEditor("link")}
              >
                Edit PDF links
              </button>
              <button
                disabled={!!busy || navigation.loading}
                aria-pressed={drawingLink}
                onClick={() => {
                  pickTool("select");
                  setDrawingLink(!drawingLink);
                }}
              >
                Draw PDF link
              </button>
              <button
                disabled={
                  !!busy || navigation.loading || !navigationSource.pageLinks
                }
                onClick={() => openNavigationEditor("automatic")}
              >
                Automatic links
              </button>
              {drawingLink && (
                <span>Drag a rectangle on the drawing. Escape cancels.</span>
              )}
            </div>
          )}
          <div className="drawing-toolbar">
            <div className="tools">
              {tools.map(([id, name, Icon]) => (
                <button
                  key={id}
                  className={
                    (tool === id ? "active " : "") +
                    (id === "text" ? "tool-divider" : "")
                  }
                  title={
                    toolShortcut(id) ? `${name} (${toolShortcut(id)})` : name
                  }
                  aria-label={name}
                  aria-pressed={tool === id}
                  disabled={!doc || !!busy}
                  onClick={() => pickTool(id)}
                >
                  <Icon size={18} />
                </button>
              ))}
            </div>
          </div>
          {doc && tool === "text-select" && (
            <div
              className="selection-toolbar text-selection-toolbar"
              aria-label="PDF text selection"
            >
              <span>{textState.selected} characters selected</span>
              <button
                disabled={!textState.ready || !!busy}
                onClick={() => textSelection.current?.selectAll()}
              >
                Select page text
              </button>
              <button
                disabled={
                  !textState.selected || !textState.copyAllowed || !!busy
                }
                onPointerDown={(e) => e.preventDefault()}
                onClick={copyPDFText}
              >
                Copy selected text
              </button>
              <button
                disabled={!textState.selected || !!busy}
                onClick={() => textSelection.current?.clear()}
              >
                Clear text selection
              </button>
              {textMarkupKinds.map((kind) => (
                <button
                  key={kind}
                  disabled={
                    !textState.selected || !textState.annotateAllowed || !!busy
                  }
                  onPointerDown={(e) => e.preventDefault()}
                  onClick={() => annotatePDFText(kind)}
                >
                  {
                    {
                      "text-highlight": "Highlight text",
                      underline: "Underline text",
                      strikeout: "Strike out text",
                      squiggle: "Squiggle text",
                    }[kind]
                  }
                </button>
              ))}
              <span role="status" className="text-selection-status">
                {textState.message}
              </span>
            </div>
          )}
          {doc && tool !== "text-select" && (
            <div className="selection-toolbar" aria-label="Markup selection">
              {tool === "calibrate" ? (
                <>
                  <strong className="calibrate-hint">
                    {draft
                      ? "Click the other endpoint"
                      : "Click the start of a known distance"}
                  </strong>
                  <button
                    onClick={() => {
                      pickTool("select");
                      setCalibrationTarget(null);
                      setNotice("Calibration canceled.");
                    }}
                  >
                    Cancel calibration
                  </button>
                </>
              ) : !project.scales[page] &&
                tool !== "count" &&
                measurementKinds.has(tool as Markup["kind"]) &&
                !project.scaleRegions.some((r) => r.page === page) ? (
                <button
                  className="calibrate-action"
                  disabled={!!busy || !!draft}
                  onClick={() => openScaleEditor()}
                >
                  Set scale to measure
                </button>
              ) : (
                <span>{selectedMarkups.length} selected</span>
              )}
              <button onClick={selectAll} disabled={!!busy}>
                Select sheet markups
              </button>
              <button
                onClick={() => setSelected([])}
                disabled={!selectedMarkups.length || !!busy}
              >
                Clear selection
              </button>
              <button
                onClick={copyContent}
                disabled={(!copyFromPages && !selectedMarkups.length) || !!busy}
              >
                Copy
              </button>
              <button
                onClick={() => copySelection(true)}
                disabled={!selectedMarkups.length || !!busy}
              >
                Cut
              </button>
              <button onClick={pasteContent} disabled={!!busy}>
                Paste
              </button>
              <label>
                <input
                  type="checkbox"
                  checked={groupMembers}
                  onChange={(e) => {
                    setGroupMembers(e.target.checked);
                    setSelected([]);
                  }}
                />
                Select group members
              </label>
              <button
                onClick={openTransform}
                disabled={!selectedMarkups.length || !!busy}
              >
                Resize / rotate
              </button>
              {selectedMarkups.length > 1 && (
                <>
                  <input
                    aria-label="Group name"
                    placeholder={selectedGroup?.name ?? "Group name"}
                    value={groupName}
                    onChange={(e) => setGroupName(e.target.value)}
                  />
                  <button
                    onClick={() => editGroups("group")}
                    disabled={!!busy || markupUnits(selectedMarkups).length < 2}
                  >
                    Group selection
                  </button>
                  <button
                    onClick={() => editGroups("ungroup")}
                    disabled={
                      !!busy || !selectedMarkups.some((m) => m.groupPath)
                    }
                  >
                    Ungroup selection
                  </button>
                  {selectedGroup && (
                    <button
                      onClick={() => editGroups("rename")}
                      disabled={!!busy || !groupName.trim()}
                    >
                      Rename group
                    </button>
                  )}
                  <button onClick={duplicate} disabled={!!busy}>
                    Duplicate selection
                  </button>
                  <button onClick={remove} disabled={!!busy}>
                    Delete selection
                  </button>
                  <select
                    aria-label="Align selection"
                    value=""
                    disabled={!!busy || selectionUnits.length < 2}
                    onChange={(e) =>
                      alignSelection(e.target.value as Alignment)
                    }
                  >
                    <option value="" disabled>
                      Align / distribute
                    </option>
                    <option value="left">Align left</option>
                    <option value="center">Align centers</option>
                    <option value="right">Align right</option>
                    <option value="top">Align top</option>
                    <option value="middle">Align middles</option>
                    <option value="bottom">Align bottom</option>
                    <option
                      value="horizontal"
                      disabled={selectionUnits.length < 3}
                    >
                      Distribute centers horizontally
                    </option>
                    <option
                      value="vertical"
                      disabled={selectionUnits.length < 3}
                    >
                      Distribute centers vertically
                    </option>
                  </select>
                </>
              )}
            </div>
          )}
          {draft &&
            vertexTools.has(tool) &&
            measurementKinds.has(draft.kind) &&
            (() => {
              const preview = drawingPreview!;
              return (
                <output
                  aria-label="Live measurement"
                  className="live-measurement"
                >
                  <strong>
                    {tool === "polyline"
                      ? "Polylength"
                      : tool === "radius"
                        ? "Radius"
                        : tool === "diameter"
                          ? "Diameter"
                          : tool === "wall-area"
                            ? "Wall area"
                            : "Measurement"}
                    {": "}
                    {radialTool && preview.points.length === 1
                      ? tool === "radius"
                        ? "Choose an edge point"
                        : "Choose the opposite edge"
                      : label(preview, project.scales[page])}
                  </strong>
                  {preview.kind === "wall-area" && (
                    <span>
                      Plan run{" "}
                      {wallAreaLabels(preview, project.scales[page])?.run}
                    </span>
                  )}
                  {!radialTool && preview.points.length > 1 && (
                    <span>
                      Segment:{" "}
                      {label(
                        {
                          ...preview,
                          kind: "length",
                          points: preview.points.slice(-2),
                        },
                        project.scales[page],
                      )}
                    </span>
                  )}
                  <span>{draft.points.length} placed point(s)</span>
                </output>
              );
            })()}
          <div
            className={`viewport ${handNavigation.className}`}
            ref={workspace}
            onPointerDownCapture={(event) => {
              handNavigation.onPointerDownCapture(event);
              if (event.isPropagationStopped()) {
                setHoverPoint(null);
                setSnapGuide(null);
              }
            }}
            onPointerMoveCapture={handNavigation.onPointerMoveCapture}
            onPointerUpCapture={handNavigation.onPointerUpCapture}
            onPointerCancelCapture={handNavigation.onPointerCancelCapture}
            onLostPointerCapture={handNavigation.onLostPointerCapture}
            onAuxClick={handNavigation.onAuxClick}
            onScroll={() => {
              navigation.onScroll();
              setHoverPoint(null);
              setSnapGuide(null);
            }}
          >
            {doc ? (
              <DocumentView
                surface={drawingSurface}
                onViewReady={onViewReady}
                links={followLinks ? navigationSource.links : []}
                onNavigate={followDestination}
                onLinkRectangle={
                  drawingLink
                    ? (rect) => openNavigationEditor("link", rect)
                    : undefined
                }
                snapshotRectangle={
                  tool === "snapshot" && !activeSnapshot?.placing
                    ? {
                        selection: activeSnapshot?.area,
                        onComplete: (area) => {
                          if (!busyRef.current)
                            setSnapshotRegion({
                              owner: placementContext,
                              area,
                            });
                        },
                      }
                    : undefined
                }
                doc={doc}
                page={page}
                rotation={pageRotation}
                zoom={zoom}
                project={project}
                paperGrid={showGrid ? gridSpacing : undefined}
                crosshair={crosshair}
                snapping={
                  snapToMarkup || snapToContent || snapGrid
                    ? {
                        grid: snapGrid ? gridSpacing : undefined,
                        markups: snapToMarkup,
                        content: content?.index,
                        workspace,
                        guide: snapGuide,
                        onGuide: setSnapGuide,
                        parentId:
                          activeArcDraft?.parent ?? activeCutoutDraft?.parent,
                      }
                    : undefined
                }
                tool={tool}
                draft={drawingPreview}
                draftImagePixels={placingImage?.pixels}
                stagedPlacementPoints={
                  draft && fixedPlacement(draft.kind) ? draft.points : undefined
                }
                cutoutDraft={cutoutPreview ?? undefined}
                selectedCutout={selectedCutout}
                selectedSegment={selectedSegment}
                arcEditing={
                  activeArcDraft
                    ? { through: arcThrough, preview: arcPreview }
                    : undefined
                }
                onHover={setHoverPoint}
                cursorReadout={cursorReadout}
                draftAnchor={
                  tool === "calibrate"
                    ? draft?.points[0]
                    : (activeCutoutDraft?.points.at(-1) ?? draft?.points.at(-1))
                }
                selected={selected}
                groupMembers={groupMembers}
                textSelectionRef={textSelection}
                onTextState={setTextState}
                searchHighlights={searchHighlights}
                onPlace={
                  activeSnapshot?.placing
                    ? placeSnapshot
                    : activeSaved?.tool.mode === "drawing"
                      ? placeSavedTool
                      : undefined
                }
                onPoint={
                  activeArcDraft
                    ? pinArc
                    : activeCutoutDraft
                      ? addCutoutPoint
                      : start
                }
                onDrag={drag}
                onFinish={activeCutoutDraft ? finishCutout : finish}
                onSelect={setSelected}
                onSelectCaption={(id, target) =>
                  setCaptionSelection({ id, target })
                }
                showRegions={highlightRegions}
                onError={navigation.onViewError}
                onCancel={
                  activeArcDraft
                    ? cancelArc
                    : activeCutoutDraft
                      ? cancelCutout
                      : () => setWorkingDraft(null)
                }
                onEdit={(updates) => {
                  if (busyRef.current) return;
                  try {
                    change(applyMarkupEdits(project, updates));
                  } catch (error) {
                    reportError(error);
                  }
                }}
              />
            ) : (
              <div className="welcome">
                <div className="welcome-art">
                  <FileText size={64} strokeWidth={1} />
                  <span className="art-ruler">
                    <Ruler size={30} />
                  </span>
                  <span className="art-check">
                    <Check size={18} />
                  </span>
                </div>
                <div className="eyebrow">A CLEARER VIEW OF EVERY DETAIL</div>
                <h1>
                  Your plans.
                  <br />
                  Your workspace.
                </h1>
                <p>
                  Review drawings, make your mark, and measure
                  <br />
                  with confidence. Open source. Yours to keep.
                </p>
                <div className="welcome-actions">
                  <button className="primary" onClick={onOpen}>
                    <FolderOpen size={17} />
                    Open a PDF
                  </button>
                  <button onClick={onNew} disabled={!!busy}>
                    <FilePlus2 size={17} /> New project
                  </button>
                </div>
                {sheetClip && (
                  <button
                    className="text-button"
                    onClick={() => requestPagePaste()}
                    disabled={!!busy}
                  >
                    Create project from {sheetClip.frames.length} copied{" "}
                    {sheetClip.frames.length === 1 ? "page" : "pages"}
                  </button>
                )}
                <button className="text-button" onClick={onSample}>
                  Explore a sample drawing <ArrowUpRight size={14} />
                </button>
                <div className="drop-hint">
                  or drop a PDF or .ops project anywhere
                </div>
              </div>
            )}
          </div>
          {doc && followLinks && navigationSource.warnings.length > 0 && (
            <p
              className="navigation-warning"
              role="status"
              aria-label="PDF link status"
            >
              {navigationSource.warnings.join(" ")}
            </p>
          )}
          {doc && (
            <div className="view-controls">
              <div>
                <button
                  aria-label="First page"
                  title="First page (Home)"
                  disabled={pagePosition <= 0}
                  onClick={() => switchPage(pages[0])}
                >
                  <ChevronsLeft size={16} />
                </button>
                <button
                  aria-label="Previous page"
                  title={`Previous page (${commandChord("Left")})`}
                  disabled={pagePosition === 0}
                  onClick={() => switchPage(pages[pagePosition - 1])}
                >
                  <ChevronLeft size={16} />
                </button>
                <span>
                  Page <b>{pagePosition + 1}</b> / {pages.length}
                </span>
                <button
                  aria-label="Next page"
                  title={`Next page (${commandChord("Right")})`}
                  disabled={pagePosition === pages.length - 1}
                  onClick={() => switchPage(pages[pagePosition + 1])}
                >
                  <ChevronRight size={16} />
                </button>
                <button
                  aria-label="Last page"
                  title="Last page (End)"
                  disabled={pagePosition >= pages.length - 1}
                  onClick={() => switchPage(pages[pages.length - 1])}
                >
                  <ChevronsRight size={16} />
                </button>
              </div>
              <div>
                <button
                  aria-label="Previous view"
                  disabled={!navigation.canBack || navigation.loading || !!busy}
                  onClick={navigation.back}
                >
                  Back
                </button>
                <button
                  aria-label="Next view"
                  disabled={
                    !navigation.canForward || navigation.loading || !!busy
                  }
                  onClick={navigation.forward}
                >
                  Forward
                </button>
                <label>
                  <input
                    type="checkbox"
                    checked={followLinks}
                    onChange={(e) => setFollowLinks(e.target.checked)}
                  />
                  Follow PDF links
                </label>
                <label title="Snap drawing points and handles to visible markup endpoints or midpoints">
                  <input
                    type="checkbox"
                    checked={snapToMarkup}
                    onChange={(event) => {
                      setSnapToMarkup(event.currentTarget.checked);
                      setHoverPoint(null);
                    }}
                  />
                  Snap to Markup
                </label>
              </div>
              <div>
                <button
                  aria-label="Zoom out"
                  disabled={navigation.loading || !!busy}
                  onClick={() => setZoom(Math.max(minimumZoom, zoom - 0.1))}
                >
                  <ZoomOut size={16} />
                </button>
                <span>{Math.round(zoom * 100)}%</span>
                <button
                  aria-label="Zoom in"
                  disabled={navigation.loading || !!busy}
                  onClick={() => setZoom(Math.min(maximumZoom, zoom + 0.1))}
                >
                  <ZoomIn size={16} />
                </button>
                <button
                  aria-label="Fit page"
                  title="Fit page"
                  onClick={() => void fit()}
                >
                  <Maximize size={16} />
                </button>
                <button
                  aria-label="Rotate page"
                  title="Rotate page clockwise"
                  onClick={rotatePage}
                >
                  <RotateCw size={16} />
                </button>
              </div>
            </div>
          )}
        </main>
        <PanelResizer side="right" />
        <aside className="right-panel">{dockedBody("right")}</aside>
      </div>
      <PanelResizer side="bottom" />
      <section className="register">{dockedBody("bottom")}</section>
      <footer className="statusbar">
        <span>
          {busy ||
            (navigation.loading
              ? "Opening PDF destination…"
              : notice || "Ready when you are")}
        </span>
        <span className="status-right">
          {doc && (
            <>
              <label
                className="status-cell content-snap"
                title={contentMessage}
              >
                <input
                  type="checkbox"
                  aria-label="Snap to Content"
                  checked={snapToContent}
                  onChange={(e) => setSnapToContent(e.target.checked)}
                />
                Snap to Content
                {snapToContent && (
                  <span
                    role="status"
                    aria-label="PDF snap status"
                    aria-live="polite"
                  >
                    {contentMessage}
                  </span>
                )}
              </label>
              <button
                className="status-cell"
                title="Set page scale"
                disabled={!!busy}
                onClick={() => openScaleEditor()}
              >
                {project.scales[page]
                  ? `Scale: ${project.scales[page].label}`
                  : "Scale not set"}
              </button>
              {paperView && (
                <span className="status-cell" title="Page size">
                  {(paperView.width / 72).toFixed(2)} x{" "}
                  {(paperView.height / 72).toFixed(2)} in
                </span>
              )}
              <CursorPosition target={center} paper={paperView} />
            </>
          )}
          <span className="status-cell">
            {dirty
              ? "Unsaved changes"
              : doc
                ? "Project up to date"
                : "Open source · Apache-2.0"}
            <span className="status-separator">|</span>OpenPlan Studio{" "}
            {__APP_VERSION__}
          </span>
        </span>
      </footer>
      {draggedPanel && (
        <DockTargets
          panel={draggedPanel}
          current={dock[draggedPanel]}
          onDock={(side) => dockPanel(draggedPanel, side)}
        />
      )}
      {arrangeOpen && (
        <ArrangePanelsDialog
          onMove={dockPanel}
          onClose={() => setArrangeOpen(false)}
        />
      )}
      {profilesOpen && (
        <WorkspaceProfilesDialog
          current={{
            panels,
            dock,
            shown: {
              left: activePanel.left ?? shownPanels.left,
              right: activePanel.right ?? shownPanels.right,
              bottom: activePanel.bottom ?? shownPanels.bottom,
            },
            sizes: panelSizes,
            list: listView,
          }}
          onApply={applyProfile}
          onClose={() => setProfilesOpen(false)}
        />
      )}
      {gridDialog && (
        <GridDialog
          spacing={gridSpacing}
          onApply={(points) => {
            setGridSpacing(points);
            setShowGrid(true);
            setGridDialog(false);
          }}
          onClose={() => setGridDialog(false)}
        />
      )}
      {shortcutsOpen && (
        <ShortcutsDialog
          groups={shortcutGroups(tools)}
          onClose={() => setShortcutsOpen(false)}
        />
      )}
      {navigationSession?.kind === "automatic" &&
        doc &&
        navigationSource.pageLinks && (
          <AutomaticLinks
            doc={doc}
            project={project}
            pages={pages}
            page={page}
            links={navigationSource.pageLinks}
            busy={!!busy}
            onApply={applyNavigationEdit}
            onClose={() => setNavigationSession(null)}
          />
        )}
      {navigationSession &&
        navigationSession.kind !== "automatic" &&
        navigationSource.bookmarks && (
          <NavigationEditor
            bookmarks={navigationSource.bookmarks}
            links={navigationSource.links}
            project={project}
            pages={pages}
            page={page}
            kind={navigationSession.kind}
            rect={navigationSession.rect}
            captured={navigationSession.captured}
            busy={!!busy}
            onApply={applyNavigationEdit}
            onClose={() => setNavigationSession(null)}
          />
        )}
      {printOpen && doc && (
        <PrintSheetsDialog
          doc={doc}
          project={project}
          currentPage={page}
          onClose={() => setPrintOpen(false)}
          onPrint={printSheets}
        />
      )}
      {wallMarkup && (
        <WallDimensionsDialog
          key={wallMarkup.id}
          markup={wallMarkup}
          pageScale={project.scales[page]}
          busy={!!busy}
          onApply={applyWallDimensions}
          onClose={() => setWallSession(null)}
        />
      )}
      {currentBoxedTextSession && (
        <BoxedTextDialog
          key={currentBoxedTextSession.entry.markup.id}
          entry={currentBoxedTextSession.entry}
          creating={currentBoxedTextSession.creating}
          view={currentBoxedTextSession.view}
          busy={!!busy}
          onApply={applyBoxedText}
          onClose={() => setBoxedTextSession(null)}
        />
      )}
      {currentImageEdit && (
        <ImageEditDialog
          key={currentImageEdit.markup.id}
          markup={currentImageEdit.markup}
          asset={currentImageEdit.asset}
          view={currentImageEdit.view}
          busy={!!busy}
          onApply={applyImageEdit}
          onClose={() => setImageEditSession(null)}
        />
      )}
      {transformDialogOpen && (
        <TransformDialog
          marks={selectedMarkups}
          busy={!!busy}
          onApply={transformSelection}
          onClose={() => setTransformOpen(false)}
        />
      )}
      {busy && (
        <div className="busy-shield" aria-label={busy}>
          {preparingSnapshot && (
            <div className="snapshot-progress">
              <span role="status">{busy}</span>
              <button onClick={cancelSnapshot}>Cancel snapshot</button>
            </div>
          )}
        </div>
      )}
      {error && (
        <div className="error-toast" role="alert">
          <span>{error}</span>
          <button aria-label="Dismiss error" onClick={() => setError("")}>
            <X size={16} />
          </button>
        </div>
      )}
      {thumbnailMenu && (
        <ThumbnailMenu
          target={thumbnailMenu}
          count={selectedPages.length}
          canPaste={!!sheetClip}
          onClose={closeThumbnailMenu}
          onCopy={() => copyPages()}
          onPaste={() => requestPagePaste(thumbnailMenu.page)}
          onAll={() => setThumbnailSelection(pages)}
          onDuplicate={() => prepareDuplicate(selectedPages)}
        />
      )}
      {pasteAt !== null && sheetClip && (
        <PastePagesDialog
          clip={sheetClip}
          destination={project.scales[pasteAt]}
          position={pages.indexOf(pasteAt) + 1}
          busy={!!busy}
          onCancel={() => setPasteAt(null)}
          onPaste={pastePages}
        />
      )}
      {blankSession && (
        <BlankSheetsDialog
          size={blankSession.size}
          afterSheet={blankSession.base ? pagePosition + 1 : undefined}
          busy={!!busy}
          onCancel={() => setBlankSession(null)}
          onCreate={createBlankSheets}
        />
      )}
      {pendingDuplicate && (
        <DuplicateSheetsReview
          result={pendingDuplicate.result}
          busy={!!busy}
          onCancel={() => {
            setPendingDuplicate(null);
            setOrganizerOpen(true);
          }}
          onConfirm={confirmDuplicate}
        />
      )}
      {revisionSession && (
        <SheetRevisionDialog
          prepared={revisionSession}
          busy={!!busy}
          onClose={() => setRevisionSession(null)}
          onApply={confirmRevisions}
        />
      )}
      {pendingInsert && (
        <InsertReview
          result={pendingInsert.result}
          busy={!!busy}
          afterSheet={pagePosition + 1}
          onCancel={() => setPendingInsert(null)}
          onConfirm={confirmInsert}
        />
      )}
      {sourcesOpen && doc && bytes && (
        <SourceLibrary
          project={project}
          pageCount={doc.numPages}
          busy={!!busy}
          onClose={() => setSourcesOpen(false)}
          onDownload={(id) =>
            void run("Saving original PDF…", async () => {
              const source = project.sourceDocuments?.find((s) => s.id === id);
              const data = source ? originals[source.id] : bytes;
              if (!data)
                throw new Error(
                  "This original PDF is missing from the project.",
                );
              const name = source?.name ?? project.name;
              await saveFile(
                data,
                /\.pdf$/i.test(name) ? name : name + ".pdf",
                "application/pdf",
              );
            })
          }
        />
      )}
      {organizerOpen && doc && (
        <SheetOrganizer
          project={project}
          pageCount={doc.numPages}
          busy={!!busy}
          onChange={(order) => change({ ...project, pageOrder: order })}
          onExtract={exportDocument}
          onCopy={copyPages}
          onDuplicate={prepareDuplicate}
          onReplace={chooseRevisions}
          onCrop={openBatchCrop}
          onClose={() => setOrganizerOpen(false)}
        />
      )}
      {batchCropSession && (
        <BatchCropDialog
          prepared={batchCropSession}
          busy={!!busy}
          onClose={() => setBatchCropSession(null)}
          onApply={confirmBatchCrop}
        />
      )}
      {cropSession && (
        <CropSheet
          bytes={cropSession.base.pdf}
          project={cropSession.base.project}
          page={cropSession.page}
          sheetNumber={pageNumber(cropSession.base.project, cropSession.page)}
          busy={!!busy}
          onApply={applyCrop}
          onClose={() => setCropSession(null)}
        />
      )}
      {nativeConversionOpen && (
        <div className="modal-backdrop">
          <section
            className="modal"
            role="dialog"
            aria-label="Convert native annotations"
          >
            <div className="modal-heading">
              <h2>Convert native markups</h2>
              <button
                aria-label="Close native conversion"
                onClick={() => setNativeConversionOpen(false)}
              >
                <X size={18} />
              </button>
            </div>
            <p>
              Supported lines, arrows, shapes, measurements and single-stroke
              ink will become editable OpenPlan markups. Their geometry, colors,
              opacity and dash styles are read from PDF fields; custom
              appearances may change.
            </p>
            <p>
              Measurement scales are fixed to their PDF values. Captions, line
              endings and leader lines use OpenPlan's appearance; the original
              caption is kept as a comment. Dimensions without an explicit scale
              need calibration before quantities are available.
            </p>
            <label>
              Closed polygon measurements
              <select
                value={polygonMeasurement}
                onChange={(e) =>
                  setPolygonMeasurement(
                    e.target.value as "preserve" | "area" | "perimeter",
                  )
                }
              >
                <option value="preserve">Keep in source PDF</option>
                <option value="area">Convert as area</option>
                <option value="perimeter">Convert as perimeter</option>
              </select>
            </label>
            <p>
              PDF polygon dimensions can represent different quantities. Choose
              area or perimeter only when that matches the original drawing;
              vendor-specific volumes and cutouts are not inferred.
            </p>
            <p>
              Unsupported annotations remain in the PDF. The original file is
              retained in your .ops project. You can undo the conversion or save
              an editable .ops project.
            </p>
            <button
              className="primary"
              onClick={convertNative}
              disabled={!!busy}
            >
              Convert supported annotations
            </button>
          </section>
        </div>
      )}
      {summaryOpen && (
        <QuantitySummary
          project={project}
          markups={visibleRows}
          onClose={() => setSummaryOpen(false)}
          onExport={() =>
            void run("Exporting quantities…", async () => {
              await saveFile(
                quantityCSV(project, visibleRows),
                "quantity-summary.csv",
                "text/csv",
              );
            })
          }
        />
      )}
      {scaleSession && (
        <ScaleEditor
          scale={
            scaleSession.region?.scale ??
            scaleSession.base.scales[scaleSession.page]
          }
          regionName={scaleSession.region?.name}
          userUnit={scaleSession.userUnit}
          rotation={scaleSession.rotation}
          points={scaleSession.points}
          axis={scaleSession.axis}
          pages={scaleSession.pages}
          currentPage={scaleSession.page}
          onApply={applyScale}
          onCalibrate={
            scaleSession.region ? undefined : () => calibrateDrawing()
          }
          onClose={() => setScaleSession(null)}
        />
      )}
    </div>
  );
}
