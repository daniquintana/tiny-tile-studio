const STORAGE_KEY = "tiny-tile-studio-state-v1";
const MAX_GRID_SIZE = 4096;
const MAX_GRID_CELLS = 1_500_000;
const MIN_ZOOM = 1;
const MAX_ZOOM = 36;
const MAX_PREVIEW_SIZE = 1000;
// Largest on-screen size of the editing canvas, in CSS pixels per side.
const MAX_INTERACTIVE_PREVIEW_SIZE = 16384;
// Limits for the canvas bitmap itself. Past these it is stretched on screen instead.
const MAX_BITMAP_SIDE = 8192;
const MAX_BITMAP_AREA = 16_777_216;
const HISTORY_LIMIT = 80;
const MAX_LAYERS = 16;
const SNAP_SIZES = [1, 2, 4, 8, 16, 32];
const DEFAULT_PALETTE = [
  "#ff6f91",
  "#ff9671",
  "#ffc75f",
  "#f9f871",
  "#7bc043",
  "#00c2a8",
  "#0081cf",
  "#5f4b8b",
  "#2f4858",
  "#f4e9d8",
  "#c97b84",
  "#8f5f3f",
];

const elements = {
  canvas: document.querySelector("#pixel-canvas"),
  gridWidth: document.querySelector("#grid-width"),
  gridHeight: document.querySelector("#grid-height"),
  applyGrid: document.querySelector("#apply-grid"),
  zoomLevel: document.querySelector("#zoom-level"),
  zoomIn: document.querySelector("#zoom-in"),
  zoomOut: document.querySelector("#zoom-out"),
  zoomValue: document.querySelector("#zoom-value"),
  toolButtons: [...document.querySelectorAll("[data-tool]")],
  undoButton: document.querySelector("#undo-button"),
  redoButton: document.querySelector("#redo-button"),
  copySelectionButton: document.querySelector("#copy-selection-button"),
  pasteSelectionButton: document.querySelector("#paste-selection-button"),
  snapSize: document.querySelector("#snap-size"),
  colorPicker: document.querySelector("#color-picker"),
  hexInput: document.querySelector("#hex-input"),
  applyHex: document.querySelector("#apply-hex"),
  addPalette: document.querySelector("#add-palette"),
  useTransparent: document.querySelector("#use-transparent"),
  paletteSwatches: document.querySelector("#palette-swatches"),
  selectedColorLabel: document.querySelector("#selected-color-label"),
  selectedColorChip: document.querySelector("#selected-color-chip"),
  fileName: document.querySelector("#file-name"),
  exportScale: document.querySelector("#export-scale"),
  backgroundMode: document.querySelector("#background-mode"),
  backgroundColor: document.querySelector("#background-color"),
  backgroundColorField: document.querySelector("#background-color-field"),
  exportButtons: [...document.querySelectorAll("[data-export-type]")],
  importProjectButton: document.querySelector("#import-project-button"),
  importProjectInput: document.querySelector("#import-project-input"),
  newProject: document.querySelector("#new-project"),
  clearCanvas: document.querySelector("#clear-canvas"),
  toggleGrid: document.querySelector("#toggle-grid"),
  gridStatus: document.querySelector("#grid-status"),
  toolStatus: document.querySelector("#tool-status"),
  pointerStatus: document.querySelector("#pointer-status"),
  statusMessage: document.querySelector("#status-message"),
  presetButtons: [...document.querySelectorAll("[data-preset-size]")],
  documentTabList: document.querySelector("#document-tab-list"),
  addDocumentTab: document.querySelector("#add-document-tab"),
  layerList: document.querySelector("#layer-list"),
  addLayer: document.querySelector("#add-layer"),
  deleteLayer: document.querySelector("#delete-layer"),
  duplicateLayer: document.querySelector("#duplicate-layer"),
  renameLayer: document.querySelector("#rename-layer"),
  layerUp: document.querySelector("#layer-up"),
  layerDown: document.querySelector("#layer-down"),
  canvasWrap: document.querySelector(".canvas-wrap"),
  fitButton: document.querySelector("#fit-canvas"),
  previewCanvas: document.querySelector("#preview-canvas"),
  previewButtons: [...document.querySelectorAll("[data-preview-zoom]")],
  panelTabs: [...document.querySelectorAll("[data-open-panel]")],
  panels: [...document.querySelectorAll("[data-panel]")],
};

const ctx = elements.canvas.getContext("2d");

const state = {
  width: 16,
  height: 16,
  zoom: 22,
  showGrid: true,
  snapSize: 1,
  tool: "brush",
  selectedColor: "#ff6f91",
  palette: [...DEFAULT_PALETTE],
  // Ordered bottom to top. state.cells always refers to the active layer.
  layers: [],
  activeLayer: 0,
  get cells() {
    return this.layers[this.activeLayer].cells;
  },
  set cells(value) {
    this.layers[this.activeLayer].cells = value;
  },
  history: [],
  future: [],
  pointerDown: false,
  lastCellIndex: null,
  hoverCell: null,
  selection: null,
  selectionDraft: null,
  selectionDrag: null,
  selectionClipboard: null,
  fileName: "tiny-tile-art",
  documents: [],
  activeDocumentId: null,
  strokeRecorded: false,
  strokeFuture: [],
  drawPointerId: null,
  fittedKey: null,
  previewZoom: "fit",
  strokeErase: false,
  shapeDraft: null,
  autoSaveFailed: false,
};

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function isGridSizeAllowed(width, height) {
  return (
    width <= MAX_GRID_SIZE
    && height <= MAX_GRID_SIZE
    && width * height <= MAX_GRID_CELLS
  );
}

function gridLimitMessage(width, height, subject = "grid") {
  return `That ${subject} is ${width} x ${height} (${(
    width * height
  ).toLocaleString()} tiles). The limit is ${MAX_GRID_SIZE.toLocaleString()} px per side and ${MAX_GRID_CELLS.toLocaleString()} total tiles.`;
}

function getSafeZoom(width, height, requestedZoom) {
  const maxDimension = Math.max(width, height, 1);
  const maxSafeZoom = Math.max(
    MIN_ZOOM,
    Math.floor(MAX_PREVIEW_SIZE / maxDimension),
  );

  return clamp(requestedZoom, MIN_ZOOM, Math.min(MAX_ZOOM, maxSafeZoom));
}

function getMaxInteractiveZoom(width, height) {
  const maxDimension = Math.max(width, height, 1);

  return clamp(
    Math.floor(MAX_INTERACTIVE_PREVIEW_SIZE / maxDimension),
    MIN_ZOOM,
    MAX_ZOOM,
  );
}

function normalizeSnapSize(value) {
  const snapSize = Number(value);
  return SNAP_SIZES.includes(snapSize) ? snapSize : 1;
}

function inferPngSnapSize(width, height) {
  if (Math.max(width, height) < 128) {
    return 1;
  }

  return [16, 8, 4, 2].find(
    (snapSize) => width % snapSize === 0 && height % snapSize === 0,
  ) || 1;
}

function sanitizeFileName(value) {
  const cleaned = value.trim().replace(/[^a-z0-9-_]+/gi, "-");
  return cleaned || "tiny-tile-art";
}

function normalizeHex(value) {
  const trimmed = value.trim();
  const withHash = trimmed.startsWith("#") ? trimmed : `#${trimmed}`;

  if (/^#[\da-f]{3}$/i.test(withHash)) {
    const [, r, g, b] = withHash;
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }

  if (/^#[\da-f]{6}$/i.test(withHash)) {
    return withHash.toLowerCase();
  }

  return null;
}

function createEmptyCells(width, height) {
  return Array(width * height).fill(null);
}

function createLayer(cells, name = "Layer 1", visible = true) {
  return { id: createDocumentId(), name, visible, cells };
}

function copyLayers(layers) {
  return layers.map((layer) => ({ ...layer, cells: layer.cells.slice() }));
}

// Flattens the visible layers, with higher layers covering lower ones.
function getCompositeCells() {
  const composite = createEmptyCells(state.width, state.height);

  state.layers.forEach((layer) => {
    if (!layer.visible) {
      return;
    }

    layer.cells.forEach((color, index) => {
      if (color) {
        composite[index] = color;
      }
    });
  });

  return composite;
}

// Reads saved layers, or the single "cells" list used by older saves.
function readLayers(data, width, height) {
  const saved = Array.isArray(data.layers) && data.layers.length > 0
    ? data.layers.slice(0, MAX_LAYERS)
    : [{ cells: data.cells }];

  return saved.map((layer, position) => {
    const source = Array.isArray(layer?.cells) ? layer.cells : [];
    const cells = createEmptyCells(width, height).map(
      (_, index) => normalizeHex(source[index] || "") || null,
    );
    const name = typeof layer?.name === "string" && layer.name
      ? layer.name
      : `Layer ${position + 1}`;

    return createLayer(cells, name, layer?.visible !== false);
  });
}

function getIndex(x, y, width = state.width) {
  return y * width + x;
}

function getCoordinates(index, width = state.width) {
  return {
    x: index % width,
    y: Math.floor(index / width),
  };
}

function setStatus(message) {
  elements.statusMessage.textContent = state.autoSaveFailed
    ? `${message} Auto-save failed (too large for this browser). Export a Project file to keep your work.`
    : message;
}

function snapshotState() {
  return {
    width: state.width,
    height: state.height,
    layers: copyLayers(state.layers),
    activeLayer: state.activeLayer,
  };
}

function restoreSnapshot(snapshot) {
  state.width = snapshot.width;
  state.height = snapshot.height;
  // Showing or hiding a layer is not an undo step, so keep the current setting.
  const visibility = new Map(state.layers.map((layer) => [layer.id, layer.visible]));
  state.layers = copyLayers(snapshot.layers);
  state.layers.forEach((layer) => {
    layer.visible = visibility.get(layer.id) ?? layer.visible;
  });
  state.activeLayer = snapshot.activeLayer;
  state.pointerDown = false;
  state.lastCellIndex = null;
  state.hoverCell = null;
  clearSelection();
}

function syncInputsFromState() {
  elements.gridWidth.value = String(state.width);
  elements.gridHeight.value = String(state.height);
  elements.zoomLevel.value = String(state.zoom);
  elements.zoomLevel.max = String(
    getMaxInteractiveZoom(state.width, state.height),
  );
  elements.zoomValue.textContent = `${state.zoom} px`;
  elements.snapSize.value = String(state.snapSize);
  elements.colorPicker.value = state.selectedColor;
  elements.hexInput.value = state.selectedColor;
  elements.fileName.value = state.fileName;
  elements.gridStatus.textContent = `${state.width} x ${state.height}`;
  elements.toolStatus.textContent = toolLabel(state.tool);
  elements.toggleGrid.textContent = state.showGrid ? "Hide Grid" : "Show Grid";
  elements.backgroundColorField.classList.toggle(
    "is-hidden",
    elements.backgroundMode.value !== "custom",
  );
}

function toolLabel(tool) {
  if (tool === "eraser") {
    return "Eraser";
  }

  if (tool === "eyedropper") {
    return "Eyedropper";
  }

  if (tool === "select") {
    return "Select";
  }

  if (tool === "fill") {
    return "Fill";
  }

  if (tool === "line") {
    return "Line";
  }

  if (tool === "rectangle") {
    return "Rectangle";
  }

  return "Brush";
}

// Picking a color keeps the current drawing tool, except where it cannot use one.
function useDrawingTool() {
  if (["eraser", "eyedropper", "select"].includes(state.tool)) {
    state.tool = "brush";
    clearSelection();
  }
}

function getCanvasCursor() {
  if (state.selectionDrag) {
    return "grabbing";
  }

  if (state.tool === "eyedropper") {
    return "copy";
  }

  if (state.tool === "select") {
    if (state.selection?.floating) {
      return "copy";
    }

    if (state.hoverCell !== null && state.selection) {
      const { x, y } = getCoordinates(state.hoverCell);

      if (isPointInsideSelection(x, y)) {
        return "grab";
      }
    }

    return "crosshair";
  }

  return "crosshair";
}

function renderSelectedColor() {
  const isTransparent = state.tool === "eraser";
  elements.selectedColorLabel.textContent = isTransparent
    ? "Transparent"
    : state.selectedColor.toUpperCase();
  elements.selectedColorChip.style.setProperty(
    "--swatch-color",
    isTransparent ? "transparent" : state.selectedColor,
  );
  elements.toolButtons.forEach((button) => {
    button.classList.toggle("is-active", button.dataset.tool === state.tool);
  });
}

function drawCheckerboard(context, width, height, size) {
  context.fillStyle = "#f8f3ec";
  context.fillRect(0, 0, width, height);

  context.fillStyle = "#ece3d8";

  for (let y = 0; y < height; y += size) {
    for (let x = 0; x < width; x += size) {
      const isOffset = ((x / size) + (y / size)) % 2 === 0;

      if (isOffset) {
        context.fillRect(x, y, size, size);
      }
    }
  }
}

function renderCanvas() {
  const viewWidth = state.width * state.zoom;
  const viewHeight = state.height * state.zoom;
  const renderZoom = Math.max(1, Math.min(
    state.zoom,
    Math.floor(MAX_BITMAP_SIDE / Math.max(state.width, state.height)),
    Math.floor(Math.sqrt(MAX_BITMAP_AREA / (state.width * state.height))),
  ));
  elements.canvas.width = state.width * renderZoom;
  elements.canvas.height = state.height * renderZoom;
  elements.canvas.style.width = `${viewWidth}px`;
  elements.canvas.style.height = `${viewHeight}px`;
  // Everything below draws in on-screen units.
  ctx.setTransform(renderZoom / state.zoom, 0, 0, renderZoom / state.zoom, 0, 0);
  elements.canvas.style.cursor = getCanvasCursor();
  ctx.clearRect(0, 0, viewWidth, viewHeight);
  drawCheckerboard(ctx, viewWidth, viewHeight, Math.max(6, Math.floor(state.zoom / 2)));

  const composite = getCompositeCells();
  composite.forEach((color, index) => {
    if (!color) {
      return;
    }

    const { x, y } = getCoordinates(index);
    ctx.fillStyle = color;
    ctx.fillRect(x * state.zoom, y * state.zoom, state.zoom, state.zoom);
  });
  renderPreview(composite);

  // Pixels being moved or pasted are not on the layer yet, so both views add them on top.
  if (state.selectionDrag && (state.selectionDrag.committed || state.selectionDrag.floating)) {
    drawSelectionCells(ctx, state.selectionDrag, state.selectionDrag.targetX, state.selectionDrag.targetY, 0.9);
  } else if (state.selection?.floating) {
    drawSelectionCells(ctx, state.selection, state.selection.x, state.selection.y, 0.9);
  }

  if (state.showGrid) {
    if (state.zoom >= 3) {
      ctx.strokeStyle = "rgba(23, 50, 68, 0.18)";
      const hairline = state.zoom / renderZoom;
      ctx.lineWidth = hairline;

      for (let x = 0; x <= state.width; x += 1) {
        const position = x * state.zoom + hairline / 2;
        ctx.beginPath();
        ctx.moveTo(position, 0);
        ctx.lineTo(position, viewHeight);
        ctx.stroke();
      }

      for (let y = 0; y <= state.height; y += 1) {
        const position = y * state.zoom + hairline / 2;
        ctx.beginPath();
        ctx.moveTo(0, position);
        ctx.lineTo(viewWidth, position);
        ctx.stroke();
      }
    }

    if (state.snapSize > 1) {
      ctx.strokeStyle = "rgba(12, 56, 76, 0.62)";
      ctx.lineWidth = Math.max(1, Math.min(3, state.zoom / 4));

      for (let x = 0; x <= state.width; x += state.snapSize) {
        const position = x * state.zoom + 0.5;
        ctx.beginPath();
        ctx.moveTo(position, 0);
        ctx.lineTo(position, viewHeight);
        ctx.stroke();
      }

      for (let y = 0; y <= state.height; y += state.snapSize) {
        const position = y * state.zoom + 0.5;
        ctx.beginPath();
        ctx.moveTo(0, position);
        ctx.lineTo(viewWidth, position);
        ctx.stroke();
      }
    }
  }

  if (state.shapeDraft) {
    getShapeCells(state.shapeDraft).forEach((index) => {
      const { x, y } = getCoordinates(index);
      ctx.fillStyle = state.strokeErase ? "rgba(255, 255, 255, 0.85)" : state.selectedColor;
      ctx.fillRect(x * state.zoom, y * state.zoom, state.zoom, state.zoom);
    });
  }

  if (state.selectionDraft) {
    drawSelectionFrame(getSelectionBounds(state.selectionDraft), false);
  } else if (state.selectionDrag) {
    drawSelectionFrame(
      {
        x: state.selectionDrag.committed ? state.selectionDrag.targetX : state.selectionDrag.originX,
        y: state.selectionDrag.committed ? state.selectionDrag.targetY : state.selectionDrag.originY,
        width: state.selectionDrag.width,
        height: state.selectionDrag.height,
      },
      true,
    );
  } else if (state.selection) {
    drawSelectionFrame(state.selection, !state.selection.floating);
  }

  if (state.hoverCell !== null && state.zoom >= 3) {
    const { x, y } = getCoordinates(state.hoverCell);
    ctx.strokeStyle = "rgba(255, 122, 89, 0.9)";
    ctx.lineWidth = Math.max(2, Math.floor(state.zoom / 10));
    ctx.strokeRect(
      x * state.zoom + 1,
      y * state.zoom + 1,
      state.zoom - 2,
      state.zoom - 2,
    );
  }
}

function renderPalette() {
  elements.paletteSwatches.innerHTML = "";

  state.palette.forEach((color, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "swatch-button";
    button.title = color.toUpperCase();
    button.style.setProperty("--swatch-color", color);
    button.classList.toggle(
      "is-active",
      state.tool !== "eraser" && state.selectedColor === color,
    );

    button.addEventListener("click", () => {
      state.selectedColor = color;
      useDrawingTool();
      renderAll();
      setStatus(`Selected ${color.toUpperCase()}.`);
      persistState();
    });

    button.addEventListener("dblclick", () => {
      if (DEFAULT_PALETTE.includes(color)) {
        setStatus("Starter palette colors stay pinned.");
        return;
      }

      state.palette.splice(index, 1);
      renderPalette();
      persistState();
      setStatus(`Removed ${color.toUpperCase()} from the saved palette.`);
    });

    elements.paletteSwatches.append(button);
  });
}

function renderPointerStatus() {
  if (state.hoverCell === null) {
    elements.pointerStatus.textContent = "Cell --";
    return;
  }

  const { x, y } = getCoordinates(state.hoverCell);
  elements.pointerStatus.textContent = `Cell ${x + 1}, ${y + 1}`;
}

function createDocumentId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }

  return `canvas-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function captureCurrentDocument(id = createDocumentId()) {
  return {
    id,
    width: state.width,
    height: state.height,
    zoom: state.zoom,
    showGrid: state.showGrid,
    snapSize: state.snapSize,
    tool: state.tool,
    selectedColor: state.selectedColor,
    palette: state.palette,
    layers: state.layers,
    activeLayer: state.activeLayer,
    history: state.history,
    future: state.future,
    fileName: state.fileName,
  };
}

function syncActiveDocument() {
  const documentState = state.documents.find(
    (item) => item.id === state.activeDocumentId,
  );

  if (!documentState) {
    return;
  }

  Object.assign(documentState, captureCurrentDocument(documentState.id));
}

function loadDocument(documentState) {
  state.width = documentState.width;
  state.height = documentState.height;
  state.zoom = documentState.zoom;
  state.showGrid = documentState.showGrid;
  state.snapSize = documentState.snapSize;
  state.tool = documentState.tool;
  state.selectedColor = documentState.selectedColor;
  state.palette = documentState.palette;
  state.layers = documentState.layers;
  state.activeLayer = documentState.activeLayer;
  state.history = documentState.history;
  state.future = documentState.future;
  state.fileName = documentState.fileName;
  state.pointerDown = false;
  state.lastCellIndex = null;
  state.hoverCell = null;
  clearSelection();
}

function getNextDocumentFileName() {
  const usedNames = new Set(state.documents.map((item) => item.fileName));
  let number = state.documents.length + 1;
  let candidate = `artwork-${number}`;

  while (usedNames.has(candidate)) {
    number += 1;
    candidate = `artwork-${number}`;
  }

  return candidate;
}

function createBlankDocument() {
  return {
    id: createDocumentId(),
    width: 16,
    height: 16,
    zoom: 22,
    showGrid: true,
    snapSize: 1,
    tool: "brush",
    selectedColor: state.selectedColor,
    palette: state.palette.slice(),
    layers: [createLayer(createEmptyCells(16, 16))],
    activeLayer: 0,
    history: [],
    future: [],
    fileName: getNextDocumentFileName(),
  };
}

function renderDocumentTabs() {
  syncActiveDocument();
  elements.documentTabList.innerHTML = "";

  state.documents.forEach((documentState) => {
    const wrapper = document.createElement("div");
    const tabButton = document.createElement("button");
    const closeButton = document.createElement("button");
    const isActive = documentState.id === state.activeDocumentId;

    wrapper.className = `document-tab${isActive ? " is-active" : ""}`;
    wrapper.setAttribute("role", "presentation");

    tabButton.type = "button";
    tabButton.className = "document-tab-button";
    tabButton.dataset.documentId = documentState.id;
    tabButton.setAttribute("role", "tab");
    tabButton.setAttribute("aria-selected", String(isActive));
    tabButton.tabIndex = isActive ? 0 : -1;
    tabButton.title = `${documentState.fileName} — ${documentState.width} x ${documentState.height}`;
    tabButton.textContent = documentState.fileName;

    closeButton.type = "button";
    closeButton.className = "document-tab-close";
    closeButton.dataset.closeDocumentId = documentState.id;
    closeButton.setAttribute("aria-label", `Close ${documentState.fileName}`);
    closeButton.title = `Close ${documentState.fileName}`;
    closeButton.textContent = "×";
    closeButton.disabled = state.documents.length === 1;

    wrapper.append(tabButton, closeButton);
    elements.documentTabList.append(wrapper);
  });
}

function renderLayers() {
  elements.layerList.innerHTML = "";

  // Listed top layer first, like Aseprite's timeline.
  for (let index = state.layers.length - 1; index >= 0; index -= 1) {
    const layer = state.layers[index];
    const row = document.createElement("div");
    const eye = document.createElement("button");
    const name = document.createElement("button");

    row.className = "layer-row";

    eye.type = "button";
    eye.className = "tool-button layer-eye";
    eye.textContent = layer.visible ? "Shown" : "Hidden";
    eye.setAttribute("aria-label", `${layer.visible ? "Hide" : "Show"} ${layer.name}`);
    eye.addEventListener("click", () => toggleLayer(index));

    name.type = "button";
    name.className = `tool-button layer-name${index === state.activeLayer ? " is-active" : ""}`;
    name.textContent = layer.name;
    name.setAttribute("aria-pressed", String(index === state.activeLayer));
    name.addEventListener("click", () => selectLayer(index));

    row.append(eye, name);
    elements.layerList.append(row);
  }

  elements.addLayer.disabled = state.layers.length >= MAX_LAYERS;
  elements.deleteLayer.disabled = state.layers.length === 1;
  elements.duplicateLayer.disabled = state.layers.length >= MAX_LAYERS;
  elements.layerUp.disabled = state.activeLayer === state.layers.length - 1;
  elements.layerDown.disabled = state.activeLayer === 0;
}

function finishLayerChange(message) {
  clearSelection();
  persistState();
  renderAll();
  setStatus(message);
}

function selectLayer(index) {
  state.activeLayer = index;
  finishLayerChange(`Drawing on ${state.layers[index].name}.`);
}

function toggleLayer(index) {
  const layer = state.layers[index];
  layer.visible = !layer.visible;
  finishLayerChange(`${layer.name} is ${layer.visible ? "shown" : "hidden"}.`);
}

function addLayer() {
  if (state.layers.length >= MAX_LAYERS) {
    return;
  }

  let number = state.layers.length + 1;

  while (state.layers.some((layer) => layer.name === `Layer ${number}`)) {
    number += 1;
  }

  commitHistorySnapshot();
  const layer = createLayer(createEmptyCells(state.width, state.height), `Layer ${number}`);
  state.layers.splice(state.activeLayer + 1, 0, layer);
  state.activeLayer += 1;
  finishLayerChange(`Added ${layer.name}.`);
}

function duplicateLayer() {
  if (state.layers.length >= MAX_LAYERS) {
    return;
  }

  commitHistorySnapshot();
  const source = state.layers[state.activeLayer];
  const layer = createLayer([...source.cells], `${source.name} copy`, source.visible);
  state.layers.splice(state.activeLayer + 1, 0, layer);
  state.activeLayer += 1;
  finishLayerChange(`Copied ${source.name}.`);
}

function renameLayer() {
  const layer = state.layers[state.activeLayer];
  const name = window.prompt("Layer name", layer.name)?.trim().slice(0, 40);

  if (!name || name === layer.name) {
    return;
  }

  commitHistorySnapshot();
  state.layers[state.activeLayer].name = name;
  persistState();
  renderAll();
  setStatus(`Renamed to ${name}.`);
}

function deleteLayer() {
  if (state.layers.length === 1) {
    return;
  }

  commitHistorySnapshot();
  const [removed] = state.layers.splice(state.activeLayer, 1);
  state.activeLayer = Math.max(0, state.activeLayer - 1);
  finishLayerChange(`Deleted ${removed.name}. Undo brings it back.`);
}

function moveLayer(direction) {
  const target = state.activeLayer + direction;

  if (target < 0 || target >= state.layers.length) {
    return;
  }

  commitHistorySnapshot();
  const [layer] = state.layers.splice(state.activeLayer, 1);
  state.layers.splice(target, 0, layer);
  state.activeLayer = target;
  finishLayerChange(`Moved ${layer.name} ${direction > 0 ? "up" : "down"}.`);
}

const touchLayout = window.matchMedia(
  "(max-width: 860px), (max-height: 500px) and (pointer: coarse)",
);

function setZoom(zoom) {
  const next = clamp(Math.floor(zoom), MIN_ZOOM, getMaxInteractiveZoom(state.width, state.height));

  if (next === state.zoom) {
    return false;
  }

  state.zoom = next;
  elements.zoomLevel.value = String(next);
  elements.zoomValue.textContent = `${next} px`;
  renderCanvas();
  return true;
}

// Makes the whole canvas fit inside the visible editing area.
function fitCanvas() {
  const style = window.getComputedStyle(elements.canvasWrap);
  const width = elements.canvasWrap.clientWidth
    - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  const height = elements.canvasWrap.clientHeight
    - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);

  setZoom(Math.min(width / state.width, height / state.height));
}

function openPanel(name) {
  elements.panelTabs.forEach((tab) => {
    const isOpen = tab.dataset.openPanel === name && tab.getAttribute("aria-expanded") !== "true";
    tab.setAttribute("aria-expanded", String(isOpen));
  });
  const open = elements.panelTabs.find((tab) => tab.getAttribute("aria-expanded") === "true");
  elements.panels.forEach((panel) => {
    panel.classList.toggle("is-open", panel.dataset.panel === open?.dataset.openPanel);
  });
}

// A second finger means pinch or pan, so take back whatever the first one did.
function cancelStroke() {
  if (!state.pointerDown) {
    return;
  }

  if (state.selectionDrag) {
    const movedArtwork = state.selectionDrag.committed && !state.selectionDrag.floating;
    finishSelectionDrag(true);

    if (movedArtwork) {
      state.history.pop();
    }
  }

  state.selectionDraft = null;
  state.shapeDraft = null;

  if (state.strokeRecorded) {
    restoreSnapshot(state.history.pop());
    state.future = state.strokeFuture;
    state.strokeRecorded = false;
  }

  state.pointerDown = false;
  state.lastCellIndex = null;
  state.drawPointerId = null;
  renderAll();
}

function bindTouchGestures() {
  const touches = new Map();
  let pinch = null;

  const measure = () => {
    const [a, b] = [...touches.values()];
    return {
      x: (a.x + b.x) / 2,
      y: (a.y + b.y) / 2,
      distance: Math.hypot(a.x - b.x, a.y - b.y) || 1,
    };
  };

  elements.canvasWrap.addEventListener("pointerdown", (event) => {
    if (event.pointerType !== "touch") {
      return;
    }

    touches.set(event.pointerId, { x: event.clientX, y: event.clientY });

    if (touches.size < 2) {
      return;
    }

    event.stopPropagation();

    if (touches.size === 2) {
      cancelStroke();
      pinch = { ...measure(), zoom: state.zoom };
    }
  }, true);

  elements.canvasWrap.addEventListener("pointermove", (event) => {
    if (!touches.has(event.pointerId)) {
      return;
    }

    touches.set(event.pointerId, { x: event.clientX, y: event.clientY });

    if (!pinch) {
      return;
    }

    event.stopPropagation();

    if (touches.size < 2) {
      return;
    }

    const now = measure();
    const before = elements.canvas.getBoundingClientRect();
    const cellX = (pinch.x - before.left) / state.zoom;
    const cellY = (pinch.y - before.top) / state.zoom;
    setZoom(pinch.zoom * (now.distance / pinch.distance));
    const after = elements.canvas.getBoundingClientRect();
    elements.canvasWrap.scrollLeft += after.left + cellX * state.zoom - now.x;
    elements.canvasWrap.scrollTop += after.top + cellY * state.zoom - now.y;
    pinch.x = now.x;
    pinch.y = now.y;
  }, true);

  const release = (event) => {
    if (!touches.delete(event.pointerId) || !pinch) {
      return;
    }

    event.stopPropagation();

    if (touches.size === 0) {
      pinch = null;
      persistState();
    }
  };

  window.addEventListener("pointerup", release, true);
  window.addEventListener("pointercancel", release, true);
}

// The whole picture without grid lines, one canvas pixel per cell.
// The piece being moved or waiting to be placed, with where it currently sits.
function getMovingPiece() {
  const drag = state.selectionDrag;

  if (drag && (drag.committed || drag.floating)) {
    return { piece: drag, x: drag.targetX, y: drag.targetY };
  }

  const selection = state.selection;
  return selection?.floating ? { piece: selection, x: selection.x, y: selection.y } : null;
}

function renderPreview(composite) {
  const canvas = elements.previewCanvas;
  canvas.width = state.width;
  canvas.height = state.height;
  const ctx = canvas.getContext("2d");

  composite.forEach((color, index) => {
    if (color) {
      const { x, y } = getCoordinates(index);
      ctx.fillStyle = color;
      ctx.fillRect(x, y, 1, 1);
    }
  });

  const moving = getMovingPiece();

  if (moving) {
    moving.piece.cells.forEach((color, index) => {
      if (color) {
        ctx.fillStyle = color;
        ctx.fillRect(
          moving.x + (index % moving.piece.width),
          moving.y + Math.floor(index / moving.piece.width),
          1,
          1,
        );
      }
    });
  }

  canvas.style.width = state.previewZoom === "fit"
    ? "100%"
    : `${state.width * Number(state.previewZoom)}px`;
}

function setPreviewZoom(zoom) {
  state.previewZoom = zoom;
  elements.previewButtons.forEach((button) => {
    const isActive = button.dataset.previewZoom === zoom;
    button.classList.toggle("is-active", isActive);
    button.setAttribute("aria-pressed", String(isActive));
  });
  renderCanvas();
}

function renderAll() {
  renderDocumentTabs();
  syncInputsFromState();
  renderSelectedColor();
  renderPalette();
  renderLayers();
  renderPointerStatus();
  renderCanvas();
  elements.undoButton.disabled = state.history.length === 0;
  elements.redoButton.disabled = state.future.length === 0;
  elements.copySelectionButton.disabled = !state.selection;
  elements.pasteSelectionButton.disabled = !state.selectionClipboard;

  const key = `${state.activeDocumentId} ${state.width}x${state.height}`;

  if (touchLayout.matches && key !== state.fittedKey) {
    state.fittedKey = key;
    fitCanvas();
  }
}

function serializeDocument(documentState) {
  return {
    id: documentState.id,
    width: documentState.width,
    height: documentState.height,
    zoom: documentState.zoom,
    showGrid: documentState.showGrid,
    snapSize: documentState.snapSize,
    tool: documentState.tool,
    selectedColor: documentState.selectedColor,
    palette: documentState.palette,
    layers: documentState.layers,
    activeLayer: documentState.activeLayer,
    fileName: documentState.fileName,
  };
}

function persistState() {
  syncActiveDocument();
  const payload = {
    version: 2,
    activeDocumentId: state.activeDocumentId,
    documents: state.documents.map(serializeDocument),
  };

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    state.autoSaveFailed = false;
  } catch (error) {
    console.warn("Unable to persist project locally", error);
    state.autoSaveFailed = true;
    setStatus("Warning.");
  }
}

function normalizeStoredDocument(documentData, fallbackFileName) {
  const width = clamp(Number(documentData.width) || 16, 1, MAX_GRID_SIZE);
  const height = clamp(Number(documentData.height) || 16, 1, MAX_GRID_SIZE);

  if (!isGridSizeAllowed(width, height)) {
    throw new Error(gridLimitMessage(width, height));
  }

  const layers = readLayers(documentData, width, height);
  const storedPalette = Array.isArray(documentData.palette)
    ? [...new Set(documentData.palette
        .map((item) => normalizeHex(item || ""))
        .filter(Boolean))]
    : [...DEFAULT_PALETTE];

  return {
    id: typeof documentData.id === "string" && documentData.id
      ? documentData.id
      : createDocumentId(),
    width,
    height,
    zoom: getSafeZoom(width, height, Number(documentData.zoom) || 22),
    showGrid: documentData.showGrid !== false,
    snapSize: normalizeSnapSize(documentData.snapSize),
    tool: ["brush", "eraser", "eyedropper", "select", "fill", "line", "rectangle"].includes(documentData.tool)
      ? documentData.tool
      : "brush",
    selectedColor: normalizeHex(documentData.selectedColor || "") || "#ff6f91",
    palette: [
      ...DEFAULT_PALETTE,
      ...storedPalette.filter((color) => !DEFAULT_PALETTE.includes(color)),
    ],
    layers,
    activeLayer: clamp(Math.trunc(Number(documentData.activeLayer)) || 0, 0, layers.length - 1),
    history: [],
    future: [],
    fileName: sanitizeFileName(documentData.fileName || fallbackFileName),
  };
}

function restoreState() {
  let saved = null;

  try {
    saved = localStorage.getItem(STORAGE_KEY);
  } catch (error) {
    console.warn("Unable to access local storage", error);
    setStatus("Local auto-save is unavailable in this browser.");
  }

  try {
    if (!saved) {
      const initialDocument = captureCurrentDocument();
      state.documents = [initialDocument];
      state.activeDocumentId = initialDocument.id;
      return;
    }

    const parsed = JSON.parse(saved);
    const restoredDocuments = parsed.version === 2 && Array.isArray(parsed.documents)
      ? parsed.documents.map((item, index) => (
          normalizeStoredDocument(item, `artwork-${index + 1}`)
        ))
      : [normalizeStoredDocument(parsed, "tiny-tile-art")];

    if (restoredDocuments.length === 0) {
      throw new Error("No saved canvas tabs were found.");
    }

    const uniqueDocumentIds = new Set();
    restoredDocuments.forEach((documentState) => {
      if (uniqueDocumentIds.has(documentState.id)) {
        documentState.id = createDocumentId();
      }

      uniqueDocumentIds.add(documentState.id);
    });

    state.documents = restoredDocuments;
    state.activeDocumentId = restoredDocuments.some(
      (item) => item.id === parsed.activeDocumentId,
    )
      ? parsed.activeDocumentId
      : restoredDocuments[0].id;
    loadDocument(
      restoredDocuments.find((item) => item.id === state.activeDocumentId),
    );
  } catch (error) {
    console.warn("Unable to restore previous project", error);
    const initialDocument = captureCurrentDocument();
    state.documents = [initialDocument];
    state.activeDocumentId = initialDocument.id;
    setStatus("Could not restore the previous local draft.");
  }
}

function commitHistorySnapshot() {
  state.history.push(snapshotState());

  if (state.history.length > HISTORY_LIMIT) {
    state.history.shift();
  }

  state.future = [];
}

function clearSelection() {
  state.selection = null;
  state.selectionDraft = null;
  state.selectionDrag = null;
  state.shapeDraft = null;
}

function getSelectionBounds(draft) {
  const bounds = {
    x: Math.min(draft.startX, draft.endX),
    y: Math.min(draft.startY, draft.endY),
    width: Math.abs(draft.endX - draft.startX) + 1,
    height: Math.abs(draft.endY - draft.startY) + 1,
  };

  if (state.snapSize === 1) {
    return bounds;
  }

  const x = Math.floor(bounds.x / state.snapSize) * state.snapSize;
  const y = Math.floor(bounds.y / state.snapSize) * state.snapSize;
  const right = Math.min(
    state.width,
    Math.ceil((bounds.x + bounds.width) / state.snapSize) * state.snapSize,
  );
  const bottom = Math.min(
    state.height,
    Math.ceil((bounds.y + bounds.height) / state.snapSize) * state.snapSize,
  );

  return {
    x,
    y,
    width: right - x,
    height: bottom - y,
  };
}

function buildSelection(bounds) {
  const cells = [];

  for (let y = 0; y < bounds.height; y += 1) {
    for (let x = 0; x < bounds.width; x += 1) {
      cells.push(state.cells[getIndex(bounds.x + x, bounds.y + y)]);
    }
  }

  return {
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    cells,
  };
}

function isPointInsideSelection(x, y, selection = state.selection) {
  if (!selection) {
    return false;
  }

  return (
    x >= selection.x
    && x < selection.x + selection.width
    && y >= selection.y
    && y < selection.y + selection.height
  );
}

function drawSelectionCells(context, selection, baseX, baseY, opacity = 1) {
  context.save();
  context.globalAlpha = opacity;

  for (let y = 0; y < selection.height; y += 1) {
    for (let x = 0; x < selection.width; x += 1) {
      const color = selection.cells[y * selection.width + x];

      if (!color) {
        continue;
      }

      context.fillStyle = color;
      context.fillRect(
        (baseX + x) * state.zoom,
        (baseY + y) * state.zoom,
        state.zoom,
        state.zoom,
      );
    }
  }

  context.restore();
}

function drawSelectionFrame(rect, isCommittedSelection) {
  const x = rect.x * state.zoom;
  const y = rect.y * state.zoom;
  const width = rect.width * state.zoom;
  const height = rect.height * state.zoom;

  ctx.save();
  ctx.fillStyle = isCommittedSelection
    ? "rgba(78, 191, 169, 0.14)"
    : "rgba(255, 122, 89, 0.12)";
  ctx.fillRect(x, y, width, height);
  ctx.setLineDash([Math.max(4, Math.floor(state.zoom / 2)), Math.max(3, Math.floor(state.zoom / 3))]);
  ctx.lineWidth = Math.max(2, Math.floor(state.zoom / 9));
  ctx.strokeStyle = isCommittedSelection
    ? "rgba(24, 87, 80, 0.96)"
    : "rgba(239, 91, 57, 0.96)";
  const outerInset = Math.min(1, width / 4, height / 4);
  ctx.strokeRect(
    x + outerInset,
    y + outerInset,
    Math.max(0, width - outerInset * 2),
    Math.max(0, height - outerInset * 2),
  );

  if (width > 6 && height > 6) {
    ctx.strokeStyle = "rgba(255, 255, 255, 0.8)";
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 3, y + 3, width - 6, height - 6);
  }

  ctx.restore();
}

function clearSelectionArea(selection) {
  for (let y = 0; y < selection.height; y += 1) {
    for (let x = 0; x < selection.width; x += 1) {
      state.cells[getIndex(selection.x + x, selection.y + y)] = null;
    }
  }
}

function stampSelection(selection, targetX, targetY) {
  for (let y = 0; y < selection.height; y += 1) {
    for (let x = 0; x < selection.width; x += 1) {
      state.cells[getIndex(targetX + x, targetY + y)] = selection.cells[y * selection.width + x];
    }
  }
}

function clampSelectionTarget(targetX, targetY, selection) {
  return {
    x: clamp(targetX, 0, state.width - selection.width),
    y: clamp(targetY, 0, state.height - selection.height),
  };
}

function snapSelectionTarget(targetX, targetY, selection) {
  const snappedX = state.snapSize === 1
    ? targetX
    : Math.round(targetX / state.snapSize) * state.snapSize;
  const snappedY = state.snapSize === 1
    ? targetY
    : Math.round(targetY / state.snapSize) * state.snapSize;

  return clampSelectionTarget(snappedX, snappedY, selection);
}

function copySelection() {
  if (!state.selection || state.selectionDraft || state.selectionDrag) {
    setStatus("Select a finished region before copying.");
    return;
  }

  state.selectionClipboard = {
    width: state.selection.width,
    height: state.selection.height,
    cells: state.selection.cells.slice(),
    sourceX: state.selection.x,
    sourceY: state.selection.y,
    pasteCount: 0,
  };
  renderAll();
  setStatus(`Copied ${state.selection.width} x ${state.selection.height}. Paste it, then drag the copy into place.`);
}

function getPasteTarget(clipboard) {
  clipboard.pasteCount += 1;
  const step = Math.max(1, state.snapSize);
  const offset = step * clipboard.pasteCount;
  const forward = clampSelectionTarget(
    clipboard.sourceX + offset,
    clipboard.sourceY + offset,
    clipboard,
  );

  if (forward.x !== clipboard.sourceX || forward.y !== clipboard.sourceY) {
    return forward;
  }

  return clampSelectionTarget(
    clipboard.sourceX - offset,
    clipboard.sourceY - offset,
    clipboard,
  );
}

function pasteSelection() {
  const clipboard = state.selectionClipboard;

  if (!clipboard) {
    setStatus("Copy a selection before pasting.");
    return;
  }

  if (!state.layers[state.activeLayer].visible) {
    setStatus("This layer is hidden. Show it to paste on it.");
    return;
  }

  if (clipboard.width > state.width || clipboard.height > state.height) {
    setStatus(`The copied ${clipboard.width} x ${clipboard.height} block does not fit on this canvas.`);
    return;
  }

  if (state.selectionDrag?.committed) {
    finishSelectionDrag();
  }

  state.selectionDraft = null;
  state.selectionDrag = null;
  const hoverCoordinates = state.hoverCell === null
    ? null
    : getCoordinates(state.hoverCell);
  const target = hoverCoordinates
    ? snapSelectionTarget(hoverCoordinates.x, hoverCoordinates.y, clipboard)
    : getPasteTarget(clipboard);
  const pastedSelection = {
    x: target.x,
    y: target.y,
    width: clipboard.width,
    height: clipboard.height,
    cells: clipboard.cells.slice(),
    floating: true,
  };

  state.selection = pastedSelection;
  state.tool = "select";
  persistState();
  renderAll();
  setStatus(`Pasted a floating ${clipboard.width} x ${clipboard.height} copy. Move the outlined preview over the canvas and click to place it.`);
}

function applyGridResize(width, height) {
  const nextWidth = clamp(width, 1, MAX_GRID_SIZE);
  const nextHeight = clamp(height, 1, MAX_GRID_SIZE);

  if (!isGridSizeAllowed(nextWidth, nextHeight)) {
    syncInputsFromState();
    setStatus(gridLimitMessage(nextWidth, nextHeight));
    return;
  }

  if (nextWidth === state.width && nextHeight === state.height) {
    syncInputsFromState();
    return;
  }

  commitHistorySnapshot();
  state.layers.forEach((layer) => {
    const nextCells = createEmptyCells(nextWidth, nextHeight);

    for (let y = 0; y < Math.min(state.height, nextHeight); y += 1) {
      for (let x = 0; x < Math.min(state.width, nextWidth); x += 1) {
        nextCells[getIndex(x, y, nextWidth)] = layer.cells[getIndex(x, y, state.width)];
      }
    }

    layer.cells = nextCells;
  });

  state.width = nextWidth;
  state.height = nextHeight;
  state.zoom = getSafeZoom(nextWidth, nextHeight, state.zoom);
  state.hoverCell = null;
  clearSelection();
  persistState();
  renderAll();
  setStatus(`Grid resized to ${nextWidth} x ${nextHeight}.`);
}

function setTool(tool) {
  if (tool !== "select") {
    if (state.selectionDrag?.committed) {
      finishSelectionDrag(true);
    }

    clearSelection();
  }

  state.tool = tool;
  renderAll();
  persistState();

  if (tool === "eraser") {
    setStatus("Eraser selected. Painted cells will become transparent.");
    return;
  }

  if (tool === "eyedropper") {
    setStatus("Eyedropper selected. Click any tile to sample its color.");
    return;
  }

  if (tool === "select") {
    setStatus("Selection selected. Drag a box, then drag the box to move it.");
    return;
  }

  if (tool === "fill") {
    setStatus("Fill selected. Click an area to fill it.");
    return;
  }

  if (tool === "line" || tool === "rectangle") {
    setStatus(`${toolLabel(tool)} selected. Drag on the canvas and release to draw.`);
    return;
  }

  setStatus(`Brush selected with ${state.selectedColor.toUpperCase()}.`);
}

function writeCell(index, color) {
  if (state.cells[index] === color) {
    return false;
  }

  state.cells[index] = color;
  return true;
}

function sampleCell(index) {
  const color = getCompositeCells()[index];

  if (!color) {
    state.tool = "eraser";
    renderAll();
    persistState();
    setStatus("Picked transparency. You are now on the eraser.");
    return;
  }

  state.selectedColor = color;
  state.tool = "brush";
  renderAll();
  persistState();
  setStatus(`Picked ${color.toUpperCase()} from the grid.`);
}

function getLineCells(fromIndex, toIndex) {
  const from = getCoordinates(fromIndex);
  const to = getCoordinates(toIndex);
  const dx = Math.abs(to.x - from.x);
  const dy = -Math.abs(to.y - from.y);
  const stepX = from.x < to.x ? 1 : -1;
  const stepY = from.y < to.y ? 1 : -1;
  const indexes = [];
  let error = dx + dy;
  let { x, y } = from;

  while (true) {
    indexes.push(getIndex(x, y));

    if (x === to.x && y === to.y) {
      return indexes;
    }

    const doubled = 2 * error;

    if (doubled >= dy) {
      error += dy;
      x += stepX;
    }

    if (doubled <= dx) {
      error += dx;
      y += stepY;
    }
  }
}

function getRectangleCells(fromIndex, toIndex) {
  const from = getCoordinates(fromIndex);
  const to = getCoordinates(toIndex);
  const left = Math.min(from.x, to.x);
  const right = Math.max(from.x, to.x);
  const top = Math.min(from.y, to.y);
  const bottom = Math.max(from.y, to.y);
  const indexes = [];

  for (let x = left; x <= right; x += 1) {
    indexes.push(getIndex(x, top), getIndex(x, bottom));
  }

  for (let y = top + 1; y < bottom; y += 1) {
    indexes.push(getIndex(left, y), getIndex(right, y));
  }

  return indexes;
}

function getShapeCells(draft) {
  return draft.tool === "line"
    ? getLineCells(draft.start, draft.end)
    : getRectangleCells(draft.start, draft.end);
}

// Returns the connected area (up, down, left, right) that shares one color.
function getFillCells(startIndex) {
  const target = state.cells[startIndex];
  const seen = new Uint8Array(state.cells.length);
  const stack = [startIndex];
  const indexes = [];
  seen[startIndex] = 1;

  const visit = (index) => {
    if (!seen[index] && state.cells[index] === target) {
      seen[index] = 1;
      stack.push(index);
    }
  };

  while (stack.length > 0) {
    const index = stack.pop();
    const { x, y } = getCoordinates(index);
    indexes.push(index);

    if (x > 0) visit(index - 1);
    if (x < state.width - 1) visit(index + 1);
    if (y > 0) visit(index - state.width);
    if (y < state.height - 1) visit(index + state.width);
  }

  return indexes;
}

// One undo step per stroke, and only if the stroke changes something.
function applyColor(indexes, color) {
  let changed = false;

  indexes.forEach((index) => {
    if (state.cells[index] === color) {
      return;
    }

    if (!state.strokeRecorded) {
      state.strokeFuture = state.future;
      commitHistorySnapshot();
      state.strokeRecorded = true;
    }

    writeCell(index, color);
    changed = true;
  });

  return changed;
}

// Paints every cell on the line between two cells so fast drags leave no gaps.
function paintLine(fromIndex, toIndex, forceErase = false) {
  const color = forceErase || state.tool === "eraser" ? null : state.selectedColor;

  if (applyColor(getLineCells(fromIndex, toIndex), color)) {
    renderCanvas();
  }
}

function getCanvasCell(event) {
  const rect = elements.canvas.getBoundingClientRect();
  const relativeX = event.clientX - rect.left;
  const relativeY = event.clientY - rect.top;

  if (relativeX < 0 || relativeY < 0 || relativeX > rect.width || relativeY > rect.height) {
    return null;
  }

  const x = clamp(Math.floor(relativeX / state.zoom), 0, state.width - 1);
  const y = clamp(Math.floor(relativeY / state.zoom), 0, state.height - 1);
  return getIndex(x, y);
}

function handleSelectionStart(event, cellIndex) {
  if (event.button !== 0) {
    return;
  }

  const { x, y } = getCoordinates(cellIndex);
  state.pointerDown = true;
  state.drawPointerId = event.pointerId;
  state.lastCellIndex = cellIndex;
  elements.canvas.setPointerCapture(event.pointerId);

  if (event.pointerType === "touch" && state.selection?.floating && !isPointInsideSelection(x, y)) {
    Object.assign(state.selection, snapSelectionTarget(x, y, state.selection));
  }

  if (state.selection && isPointInsideSelection(x, y)) {
    state.selectionDraft = null;
    state.selectionDrag = {
      originX: state.selection.x,
      originY: state.selection.y,
      targetX: state.selection.x,
      targetY: state.selection.y,
      width: state.selection.width,
      height: state.selection.height,
      cells: state.selection.cells.slice(),
      offsetX: x - state.selection.x,
      offsetY: y - state.selection.y,
      committed: false,
      floating: state.selection.floating === true,
    };
    renderCanvas();
    setStatus("Drag to move the selected block.");
    return;
  }

  state.selection = null;
  state.selectionDrag = null;
  state.selectionDraft = {
    startX: x,
    startY: y,
    endX: x,
    endY: y,
  };
  renderCanvas();
}

function handleSelectionMove(cellIndex) {
  if (cellIndex === null) {
    renderCanvas();
    return;
  }

  const { x, y } = getCoordinates(cellIndex);

  if (state.selectionDraft) {
    state.selectionDraft.endX = x;
    state.selectionDraft.endY = y;
    renderCanvas();
    return;
  }

  if (!state.selectionDrag) {
    renderCanvas();
    return;
  }

  const nextTarget = snapSelectionTarget(
    x - state.selectionDrag.offsetX,
    y - state.selectionDrag.offsetY,
    state.selectionDrag,
  );

  if (
    !state.selectionDrag.committed
    && (
      nextTarget.x !== state.selectionDrag.originX
      || nextTarget.y !== state.selectionDrag.originY
    )
  ) {
    if (!state.selectionDrag.floating) {
      commitHistorySnapshot();
      clearSelectionArea(state.selection);
    }

    state.selectionDrag.committed = true;
  }

  state.selectionDrag.targetX = nextTarget.x;
  state.selectionDrag.targetY = nextTarget.y;
  renderCanvas();
}

function finishSelectionDrag(cancelMove = false) {
  const selectionDrag = state.selectionDrag;

  if (!selectionDrag) {
    return;
  }

  state.selectionDrag = null;

  if (selectionDrag.floating) {
    if (cancelMove) {
      state.selection = {
        x: selectionDrag.originX,
        y: selectionDrag.originY,
        width: selectionDrag.width,
        height: selectionDrag.height,
        cells: selectionDrag.cells.slice(),
        floating: true,
      };
      renderAll();
      setStatus("Floating paste move canceled. The canvas is unchanged.");
      return;
    }

    const targetX = selectionDrag.committed
      ? selectionDrag.targetX
      : selectionDrag.originX;
    const targetY = selectionDrag.committed
      ? selectionDrag.targetY
      : selectionDrag.originY;
    commitHistorySnapshot();
    stampSelection(selectionDrag, targetX, targetY);
    state.selection = {
      x: targetX,
      y: targetY,
      width: selectionDrag.width,
      height: selectionDrag.height,
      cells: selectionDrag.cells.slice(),
    };
    persistState();
    renderAll();
    setStatus(`Pasted copy placed at ${targetX + 1}, ${targetY + 1}.`);
    return;
  }

  if (selectionDrag.committed) {
    const targetX = cancelMove ? selectionDrag.originX : selectionDrag.targetX;
    const targetY = cancelMove ? selectionDrag.originY : selectionDrag.targetY;

    stampSelection(selectionDrag, targetX, targetY);
    state.selection = {
      x: targetX,
      y: targetY,
      width: selectionDrag.width,
      height: selectionDrag.height,
      cells: selectionDrag.cells.slice(),
    };
    persistState();
    renderAll();
    setStatus(cancelMove ? "Selection move canceled." : `Selection moved to ${targetX + 1}, ${targetY + 1}.`);
  } else {
    renderCanvas();
    setStatus("Selection ready. Drag inside it to move the block.");
  }
}

function finishSelectionDraft() {
  const bounds = getSelectionBounds(state.selectionDraft);
  state.selectionDraft = null;
  state.selection = buildSelection(bounds);
  renderAll();
  setStatus(
    `Selected ${bounds.width} x ${bounds.height} on the ${state.snapSize} px snap grid. Drag inside it to move it.`,
  );
}

function handlePaintStart(event) {
  const cellIndex = getCanvasCell(event);

  // Only the left and right buttons draw.
  if (cellIndex === null || (event.button !== 0 && event.button !== 2)) {
    return;
  }

  state.strokeErase = event.button === 2;

  if (state.tool === "select" && state.layers[state.activeLayer].visible) {
    if (!state.strokeErase) {
      handleSelectionStart(event, cellIndex);
      return;
    }

    clearSelection();
  }

  if (state.tool === "eyedropper" && !state.strokeErase) {
    sampleCell(cellIndex);
    return;
  }

  if (!state.layers[state.activeLayer].visible) {
    setStatus("This layer is hidden. Show it to draw on it.");
    return;
  }

  state.pointerDown = true;
  state.drawPointerId = event.pointerId;
  state.lastCellIndex = cellIndex;
  state.strokeRecorded = false;
  elements.canvas.setPointerCapture(event.pointerId);

  if (state.tool === "line" || state.tool === "rectangle") {
    state.shapeDraft = { tool: state.tool, start: cellIndex, end: cellIndex };
    renderCanvas();
    return;
  }

  if (state.tool === "fill") {
    applyColor(getFillCells(cellIndex), state.strokeErase ? null : state.selectedColor);
    renderCanvas();
    return;
  }

  paintLine(cellIndex, cellIndex, state.strokeErase);
}

function handlePaintMove(event) {
  if (state.pointerDown && event.pointerId !== state.drawPointerId) {
    return;
  }

  const cellIndex = getCanvasCell(event);
  state.hoverCell = cellIndex;
  renderPointerStatus();

  if (state.tool === "select" && !(state.pointerDown && state.strokeErase)) {
    if (!state.pointerDown) {
      if (state.selection?.floating && cellIndex !== null) {
        const { x, y } = getCoordinates(cellIndex);
        const target = snapSelectionTarget(x, y, state.selection);
        state.selection.x = target.x;
        state.selection.y = target.y;
      }

      renderCanvas();
      return;
    }

    handleSelectionMove(cellIndex);
    return;
  }

  if (cellIndex === null) {
    renderCanvas();
    return;
  }

  if (!state.pointerDown) {
    renderCanvas();
    return;
  }

  if (cellIndex === state.lastCellIndex) {
    renderCanvas();
    return;
  }

  if (state.shapeDraft) {
    state.lastCellIndex = cellIndex;
    state.shapeDraft.end = cellIndex;
    renderCanvas();
    return;
  }

  if (state.tool === "fill") {
    renderCanvas();
    return;
  }

  const previousIndex = state.lastCellIndex;
  state.lastCellIndex = cellIndex;
  paintLine(previousIndex, cellIndex, state.strokeErase);
}

function handlePaintEnd(event) {
  if (state.pointerDown && event.pointerId !== state.drawPointerId) {
    return;
  }

  if (state.shapeDraft) {
    applyColor(getShapeCells(state.shapeDraft), state.strokeErase ? null : state.selectedColor);
    state.shapeDraft = null;
    renderCanvas();
  }

  if (state.tool === "select") {
    if (state.selectionDraft) {
      finishSelectionDraft();
    } else if (state.selectionDrag) {
      finishSelectionDrag();
    }
  }

  if (state.pointerDown && state.strokeRecorded) {
    state.strokeRecorded = false;
    persistState();
    renderAll();
  }

  state.pointerDown = false;
  state.lastCellIndex = null;

  if (elements.canvas.hasPointerCapture(event.pointerId)) {
    elements.canvas.releasePointerCapture(event.pointerId);
  }
}

function handlePaintCancel(event) {
  state.shapeDraft = null;
  if (state.tool === "select") {
    if (state.selectionDraft) {
      state.selectionDraft = null;
    } else if (state.selectionDrag) {
      finishSelectionDrag(true);
    }
  }

  handlePaintEnd(event);
  state.hoverCell = null;
  renderPointerStatus();
  renderCanvas();
}

function downloadBlob(blob, extension) {
  const link = document.createElement("a");
  const url = URL.createObjectURL(blob);
  link.href = url;
  link.download = `${sanitizeFileName(state.fileName)}.${extension}`;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

function resolveBackgroundColor(requestedFormat) {
  const mode = elements.backgroundMode.value;

  if (mode === "custom") {
    return elements.backgroundColor.value;
  }

  if (mode === "white") {
    return "#ffffff";
  }

  if (requestedFormat === "jpeg") {
    setStatus("JPEG cannot keep transparency, so a white background was used.");
    return "#ffffff";
  }

  return null;
}

function buildRasterCanvas(format) {
  const scale = clamp(Number(elements.exportScale.value) || 1, 1, 64);
  const exportCanvas = document.createElement("canvas");
  exportCanvas.width = state.width * scale;
  exportCanvas.height = state.height * scale;
  const exportContext = exportCanvas.getContext("2d");
  const backgroundColor = resolveBackgroundColor(format);

  if (backgroundColor) {
    exportContext.fillStyle = backgroundColor;
    exportContext.fillRect(0, 0, exportCanvas.width, exportCanvas.height);
  }

  const composite = getCompositeCells();

  for (let index = 0; index < composite.length; index += 1) {
    const color = composite[index];

    if (!color) {
      continue;
    }

    const { x, y } = getCoordinates(index);
    exportContext.fillStyle = color;
    exportContext.fillRect(x * scale, y * scale, scale, scale);
  }

  return exportCanvas;
}

function exportRaster(format) {
  const mimeType = {
    png: "image/png",
    webp: "image/webp",
    jpeg: "image/jpeg",
  }[format];

  const canvas = buildRasterCanvas(format);
  canvas.toBlob((blob) => {
    if (!blob) {
      setStatus(`The ${format.toUpperCase()} export failed.`);
      return;
    }

    downloadBlob(blob, format === "jpeg" ? "jpg" : format);
    if (format === "jpeg" && elements.backgroundMode.value === "transparent") {
      setStatus("JPEG exported with a white background.");
      return;
    }

    setStatus(`${format.toUpperCase()} exported.`);
  }, mimeType);
}

function exportSvg() {
  const backgroundColor = resolveBackgroundColor("svg");
  const parts = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" width="${state.width}" height="${state.height}" viewBox="0 0 ${state.width} ${state.height}" shape-rendering="crispEdges">`,
  ];

  if (backgroundColor) {
    parts.push(`<rect width="${state.width}" height="${state.height}" fill="${backgroundColor}" />`);
  }

  getCompositeCells().forEach((color, index) => {
    if (!color) {
      return;
    }

    const { x, y } = getCoordinates(index);
    parts.push(`<rect x="${x}" y="${y}" width="1" height="1" fill="${color}" />`);
  });

  parts.push(`</svg>`);
  downloadBlob(new Blob([parts.join("")], { type: "image/svg+xml;charset=utf-8" }), "svg");
  setStatus("SVG exported.");
}

function exportProject() {
  const payload = {
    app: "Tiny Tile Studio",
    version: 1,
    width: state.width,
    height: state.height,
    zoom: state.zoom,
    showGrid: state.showGrid,
    snapSize: state.snapSize,
    selectedColor: state.selectedColor,
    palette: state.palette,
    fileName: state.fileName,
    layers: state.layers,
    activeLayer: state.activeLayer,
  };

  downloadBlob(
    new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json;charset=utf-8",
    }),
    "json",
  );
  setStatus("Project exported.");
}

function loadImageFile(file) {
  return new Promise((resolve, reject) => {
    const imageUrl = URL.createObjectURL(file);
    const image = new Image();

    image.addEventListener(
      "load",
      () => {
        URL.revokeObjectURL(imageUrl);
        resolve(image);
      },
      { once: true },
    );
    image.addEventListener(
      "error",
      () => {
        URL.revokeObjectURL(imageUrl);
        reject(new Error("Unable to decode PNG image."));
      },
      { once: true },
    );
    image.src = imageUrl;
  });
}

function rgbToHex(red, green, blue) {
  return `#${[red, green, blue]
    .map((channel) => channel.toString(16).padStart(2, "0"))
    .join("")}`;
}

async function importPng(file) {
  try {
    const image = await loadImageFile(file);
    const width = image.naturalWidth;
    const height = image.naturalHeight;

    if (width < 1 || height < 1) {
      setStatus("That PNG does not contain a valid image.");
      return;
    }

    if (!isGridSizeAllowed(width, height)) {
      setStatus(gridLimitMessage(width, height, "PNG"));
      return;
    }

    const importCanvas = document.createElement("canvas");
    importCanvas.width = width;
    importCanvas.height = height;
    const importContext = importCanvas.getContext("2d", {
      willReadFrequently: true,
    });

    if (!importContext) {
      throw new Error("Unable to create an image import canvas.");
    }

    importContext.drawImage(image, 0, 0);
    const pixelData = importContext.getImageData(0, 0, width, height).data;
    const nextCells = createEmptyCells(width, height);
    let semiTransparentPixels = 0;

    for (let index = 0; index < nextCells.length; index += 1) {
      const offset = index * 4;
      const alpha = pixelData[offset + 3];

      if (alpha === 0) {
        continue;
      }

      if (alpha < 255) {
        semiTransparentPixels += 1;
      }

      nextCells[index] = rgbToHex(
        pixelData[offset],
        pixelData[offset + 1],
        pixelData[offset + 2],
      );
    }

    commitHistorySnapshot();
    state.width = width;
    state.height = height;
    state.zoom = getSafeZoom(width, height, state.zoom);
    state.snapSize = inferPngSnapSize(width, height);
    state.layers = [createLayer(nextCells)];
    state.activeLayer = 0;
    state.fileName = sanitizeFileName(file.name.replace(/\.png$/i, ""));
    state.hoverCell = null;
    clearSelection();
    persistState();
    renderAll();
    const zoomMessage = ` Preview zoom set to ${state.zoom} px per tile.`;
    const snapMessage = state.snapSize > 1
      ? ` A ${state.snapSize} x ${state.snapSize} px snap grid was detected.`
      : "";

    if (semiTransparentPixels > 0) {
      setStatus(
        `Loaded ${file.name} as a ${width} x ${height} grid.${zoomMessage}${snapMessage} Semi-transparent pixels were imported as solid colors.`,
      );
      return;
    }

    setStatus(
      `Loaded ${file.name} as a ${width} x ${height} grid.${zoomMessage}${snapMessage}`,
    );
  } catch (error) {
    console.error(error);
    setStatus("That PNG could not be loaded by Tiny Tile Studio.");
  }
}

function importProject(file) {
  if (!file) {
    return;
  }

  const reader = new FileReader();
  reader.addEventListener("load", () => {
    try {
      const parsed = JSON.parse(String(reader.result));
      const width = clamp(Number(parsed.width) || 16, 1, MAX_GRID_SIZE);
      const height = clamp(Number(parsed.height) || 16, 1, MAX_GRID_SIZE);

      if (!isGridSizeAllowed(width, height)) {
        setStatus(gridLimitMessage(width, height, "project"));
        return;
      }

      const layers = readLayers(parsed, width, height);

      state.width = width;
      state.height = height;
      state.zoom = getSafeZoom(
        width,
        height,
        Number(parsed.zoom) || state.zoom,
      );
      state.showGrid = parsed.showGrid !== false;
      state.snapSize = normalizeSnapSize(parsed.snapSize);
      state.selectedColor = normalizeHex(parsed.selectedColor || "") || state.selectedColor;
      state.palette = Array.isArray(parsed.palette)
        ? [...DEFAULT_PALETTE, ...parsed.palette
            .map((item) => normalizeHex(item || ""))
            .filter((color) => color && !DEFAULT_PALETTE.includes(color))]
        : [...DEFAULT_PALETTE];
      state.fileName = sanitizeFileName(parsed.fileName || state.fileName);
      state.layers = layers;
      state.activeLayer = clamp(Math.trunc(Number(parsed.activeLayer)) || 0, 0, layers.length - 1);
      state.history = [];
      state.future = [];
      state.hoverCell = null;
      clearSelection();
      persistState();
      renderAll();
      setStatus(`Loaded ${file.name}.`);
    } catch (error) {
      console.error(error);
      setStatus("That file could not be loaded as a Tiny Tile Studio project.");
    }
  });

  reader.readAsText(file);
}

function importFile(file) {
  if (!file) {
    return;
  }

  const lowerName = file.name.toLowerCase();

  if (file.type === "image/png" || lowerName.endsWith(".png")) {
    importPng(file);
    return;
  }

  if (file.type === "application/json" || lowerName.endsWith(".json")) {
    importProject(file);
    return;
  }

  setStatus("Choose a PNG image or a Tiny Tile Studio project JSON file.");
}

function switchDocument(documentId) {
  if (documentId === state.activeDocumentId) {
    return;
  }

  syncActiveDocument();
  const nextDocument = state.documents.find((item) => item.id === documentId);

  if (!nextDocument) {
    return;
  }

  state.activeDocumentId = documentId;
  loadDocument(nextDocument);
  persistState();
  renderAll();
  setStatus(`Switched to ${nextDocument.fileName}. The copy clipboard is shared across tabs.`);
}

function addDocument() {
  syncActiveDocument();
  const nextDocument = createBlankDocument();
  state.documents.push(nextDocument);
  state.activeDocumentId = nextDocument.id;
  loadDocument(nextDocument);
  persistState();
  renderAll();
  setStatus(`Opened ${nextDocument.fileName}. Copy from any tab and paste here.`);
}

function closeDocument(documentId) {
  if (state.documents.length === 1) {
    setStatus("Keep at least one canvas tab open.");
    return;
  }

  syncActiveDocument();
  const closingIndex = state.documents.findIndex((item) => item.id === documentId);

  if (closingIndex === -1) {
    return;
  }

  const closingDocument = state.documents[closingIndex];

  if (!window.confirm(`Close ${closingDocument.fileName}? This removes its locally saved canvas tab.`)) {
    return;
  }

  state.documents.splice(closingIndex, 1);

  if (documentId === state.activeDocumentId) {
    const nextDocument = state.documents[Math.min(closingIndex, state.documents.length - 1)];
    state.activeDocumentId = nextDocument.id;
    loadDocument(nextDocument);
  }

  persistState();
  renderAll();
  setStatus(`Closed ${closingDocument.fileName}.`);
}

function clearGrid() {
  if (!window.confirm("Clear every painted tile and leave the grid transparent?")) {
    return;
  }

  commitHistorySnapshot();
  state.layers.forEach((layer) => {
    layer.cells = createEmptyCells(state.width, state.height);
  });
  clearSelection();
  persistState();
  renderAll();
  setStatus("Grid cleared.");
}

function resetProject() {
  if (!window.confirm(`Reset ${state.fileName} and remove its drawing? Your other tabs will stay open.`)) {
    return;
  }

  const currentFileName = state.fileName;

  state.width = 16;
  state.height = 16;
  state.zoom = 22;
  state.showGrid = true;
  state.snapSize = 1;
  state.tool = "brush";
  state.selectedColor = "#ff6f91";
  state.palette = [...DEFAULT_PALETTE];
  state.layers = [createLayer(createEmptyCells(16, 16))];
  state.activeLayer = 0;
  state.history = [];
  state.future = [];
  state.hoverCell = null;
  clearSelection();
  state.fileName = currentFileName;
  persistState();
  renderAll();
  setStatus(`${currentFileName} was reset. Your other tabs are unchanged.`);
}

function undo() {
  if (state.history.length === 0) {
    return;
  }

  state.future.push(snapshotState());
  restoreSnapshot(state.history.pop());
  persistState();
  renderAll();
  setStatus("Undid the last change.");
}

function redo() {
  if (state.future.length === 0) {
    return;
  }

  state.history.push(snapshotState());
  restoreSnapshot(state.future.pop());
  persistState();
  renderAll();
  setStatus("Redid the change.");
}

function handleHexApply() {
  const normalized = normalizeHex(elements.hexInput.value);

  if (!normalized) {
    setStatus("Enter a valid 3-digit or 6-digit hex color.");
    elements.hexInput.value = state.selectedColor;
    return;
  }

  state.selectedColor = normalized;
  useDrawingTool();
  renderAll();
  persistState();
  setStatus(`Color changed to ${normalized.toUpperCase()}.`);
}

function addCurrentColorToPalette() {
  if (state.palette.includes(state.selectedColor)) {
    setStatus(`${state.selectedColor.toUpperCase()} is already saved in the palette.`);
    return;
  }

  state.palette.push(state.selectedColor);
  renderPalette();
  elements.paletteSwatches.scrollTop = elements.paletteSwatches.scrollHeight;
  persistState();
  setStatus(`Saved ${state.selectedColor.toUpperCase()} to the palette.`);
}

function handleExport(type) {
  state.fileName = sanitizeFileName(elements.fileName.value);
  persistState();
  renderAll();

  if (type === "svg") {
    exportSvg();
    return;
  }

  if (type === "json") {
    exportProject();
    return;
  }

  exportRaster(type);
}

function bindEvents() {
  elements.addDocumentTab.addEventListener("click", addDocument);
  elements.documentTabList.addEventListener("click", (event) => {
    if (!(event.target instanceof Element)) {
      return;
    }

    const closeButton = event.target.closest("[data-close-document-id]");

    if (closeButton) {
      closeDocument(closeButton.dataset.closeDocumentId);
      return;
    }

    const tabButton = event.target.closest("[data-document-id]");

    if (tabButton) {
      switchDocument(tabButton.dataset.documentId);
    }
  });
  elements.documentTabList.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") {
      return;
    }

    const activeIndex = state.documents.findIndex(
      (item) => item.id === state.activeDocumentId,
    );
    const direction = event.key === "ArrowRight" ? 1 : -1;
    const nextIndex = (
      activeIndex + direction + state.documents.length
    ) % state.documents.length;
    const nextDocument = state.documents[nextIndex];

    event.preventDefault();
    switchDocument(nextDocument.id);
    window.requestAnimationFrame(() => {
      const nextTabButton = [...elements.documentTabList.querySelectorAll("[data-document-id]")]
        .find((button) => button.dataset.documentId === nextDocument.id);
      nextTabButton?.focus();
    });
  });

  elements.addLayer.addEventListener("click", addLayer);
  elements.deleteLayer.addEventListener("click", deleteLayer);
  elements.duplicateLayer.addEventListener("click", duplicateLayer);
  elements.renameLayer.addEventListener("click", renameLayer);
  elements.layerUp.addEventListener("click", () => moveLayer(1));
  elements.layerDown.addEventListener("click", () => moveLayer(-1));

  bindTouchGestures();
  elements.previewButtons.forEach((button) => {
    button.addEventListener("click", () => setPreviewZoom(button.dataset.previewZoom));
  });
  elements.fitButton.addEventListener("click", () => {
    fitCanvas();
    persistState();
  });
  elements.panelTabs.forEach((tab) => {
    tab.addEventListener("click", () => openPanel(tab.dataset.openPanel));
  });
  elements.canvas.addEventListener("pointerdown", () => openPanel(null));
  window.addEventListener("orientationchange", () => window.setTimeout(fitCanvas, 250));

  elements.applyGrid.addEventListener("click", () => {
    const width = clamp(Number(elements.gridWidth.value) || state.width, 1, MAX_GRID_SIZE);
    const height = clamp(Number(elements.gridHeight.value) || state.height, 1, MAX_GRID_SIZE);
    applyGridResize(width, height);
  });

  [[elements.zoomOut, -1], [elements.zoomIn, 1]].forEach(([button, step]) => {
    button.addEventListener("click", () => {
      if (setZoom(state.zoom + step)) {
        persistState();
      }
    });
  });

  elements.zoomLevel.addEventListener("input", () => {
    state.zoom = clamp(
      Number(elements.zoomLevel.value) || 22,
      MIN_ZOOM,
      getMaxInteractiveZoom(state.width, state.height),
    );
    persistState();
    renderAll();
  });

  elements.toolButtons.forEach((button) => {
    button.addEventListener("click", () => {
      setTool(button.dataset.tool);
    });
  });

  elements.undoButton.addEventListener("click", undo);
  elements.redoButton.addEventListener("click", redo);
  elements.copySelectionButton.addEventListener("click", copySelection);
  elements.pasteSelectionButton.addEventListener("click", pasteSelection);
  elements.snapSize.addEventListener("change", () => {
    state.snapSize = normalizeSnapSize(elements.snapSize.value);
    state.showGrid = true;
    clearSelection();
    persistState();
    renderAll();
    setStatus(
      state.snapSize === 1
        ? "Selection snapping is off. Moves use individual pixels."
        : `Selections and moves now snap to a ${state.snapSize} x ${state.snapSize} px grid.`,
    );
  });

  elements.colorPicker.addEventListener("input", () => {
    state.selectedColor = elements.colorPicker.value.toLowerCase();
    useDrawingTool();
    renderAll();
    persistState();
  });

  elements.hexInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      handleHexApply();
    }
  });
  elements.applyHex.addEventListener("click", handleHexApply);
  elements.addPalette.addEventListener("click", addCurrentColorToPalette);
  elements.useTransparent.addEventListener("click", () => setTool("eraser"));

  elements.backgroundMode.addEventListener("change", () => {
    renderAll();
  });

  elements.exportButtons.forEach((button) => {
    button.addEventListener("click", () => {
      handleExport(button.dataset.exportType);
    });
  });

  elements.importProjectButton.addEventListener("click", () => {
    elements.importProjectInput.click();
  });

  elements.importProjectInput.addEventListener("change", (event) => {
    importFile(event.target.files?.[0]);
    event.target.value = "";
  });

  elements.newProject.addEventListener("click", resetProject);
  elements.clearCanvas.addEventListener("click", clearGrid);
  elements.toggleGrid.addEventListener("click", () => {
    state.showGrid = !state.showGrid;
    persistState();
    renderAll();
    setStatus(state.showGrid ? "Grid lines are visible." : "Grid lines are hidden.");
  });

  elements.fileName.addEventListener("input", () => {
    state.fileName = sanitizeFileName(elements.fileName.value);
    renderDocumentTabs();
  });
  elements.fileName.addEventListener("change", () => {
    state.fileName = sanitizeFileName(elements.fileName.value);
    persistState();
    renderAll();
  });

  elements.presetButtons.forEach((button) => {
    button.addEventListener("click", () => {
      const size = clamp(Number(button.dataset.presetSize) || 16, 1, MAX_GRID_SIZE);
      applyGridResize(size, size);
    });
  });

  elements.canvas.addEventListener("contextmenu", (event) => {
    event.preventDefault();
  });
  elements.canvas.addEventListener("pointerdown", handlePaintStart);
  elements.canvas.addEventListener("pointermove", handlePaintMove);
  elements.canvas.addEventListener("pointerup", handlePaintEnd);
  elements.canvas.addEventListener("pointercancel", handlePaintCancel);
  elements.canvas.addEventListener("pointerleave", () => {
    state.hoverCell = null;
    renderPointerStatus();
    renderCanvas();
  });

  window.addEventListener("keydown", (event) => {
    const metaOrCtrl = event.metaKey || event.ctrlKey;
    const isTyping = event.target instanceof HTMLInputElement
      && ["text", "number"].includes(event.target.type);

    // Leave the browser's own undo, copy and paste alone inside text fields.
    if (isTyping && metaOrCtrl) {
      return;
    }

    if (metaOrCtrl && event.key.toLowerCase() === "z" && event.shiftKey) {
      event.preventDefault();
      redo();
      return;
    }

    if (metaOrCtrl && event.key.toLowerCase() === "z") {
      event.preventDefault();
      undo();
      return;
    }

    if (metaOrCtrl && event.key.toLowerCase() === "c") {
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) {
        return;
      }

      event.preventDefault();
      copySelection();
      return;
    }

    if (metaOrCtrl && event.key.toLowerCase() === "v") {
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) {
        return;
      }

      event.preventDefault();
      pasteSelection();
      return;
    }

    if (
      metaOrCtrl
      || event.altKey
      || isTyping
      || event.target instanceof HTMLSelectElement
    ) {
      return;
    }

    if (event.key.toLowerCase() === "b") {
      setTool("brush");
    } else if (event.key.toLowerCase() === "e") {
      setTool("eraser");
    } else if (event.key.toLowerCase() === "i") {
      setTool("eyedropper");
    } else if (event.key.toLowerCase() === "s") {
      setTool("select");
    } else if (event.key.toLowerCase() === "g") {
      setTool("fill");
    } else if (event.key.toLowerCase() === "l") {
      setTool("line");
    } else if (event.key.toLowerCase() === "u") {
      setTool("rectangle");
    } else if (event.key === "Escape" && state.shapeDraft) {
      state.shapeDraft = null;
      renderCanvas();
    } else if (event.key === "Escape" && (state.selection || state.selectionDraft || state.selectionDrag)) {
      if (state.selectionDrag?.committed) {
        finishSelectionDrag(true);
      }

      clearSelection();
      renderAll();
      setStatus("Selection cleared.");
    }
  });
}

state.layers = [createLayer(createEmptyCells(state.width, state.height))];
restoreState();
bindEvents();
renderAll();
