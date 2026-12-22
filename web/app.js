const state = {
  tabs: [],
  activeTabId: "",
  editingTabId: "",
  comparing: false,
  compareTabId: "",
  taskPresets: [],
  tabFilters: {
    preset: "",
    deviceTier: "",
    deviceModel: "",
    deviceSerial: "",
    feature: "",
    flow: "",
    forceLowMemoryMode: "",
    forceAllFlows: "",
    jobName: "",
  },
  views: {},
};

const activeTabStorageKey = "pprof-folder-browser.activeTabId";
const tabsSidebarWidthStorageKey = "pprof-folder-browser.tabsSidebarWidth";
const tabsSidebarLeftExtraStorageKey = "pprof-folder-browser.tabsSidebarLeftExtra";
const tabFiltersCollapsedStorageKey = "pprof-folder-browser.tabFiltersCollapsed";
const tabFiltersStorageKey = "pprof-folder-browser.tabFilters";
const sidebarWidthDefault = 220;
const sidebarWidthMin = 160;
const sidebarWidthMax = 420;
const sidebarLeftExtraMax = 260;
const browserDocument = typeof document === "undefined" ? null : document;
const browserWindow = typeof window === "undefined" ? null : window;
const shell = browserDocument?.querySelector(".shell");
const tabsPanel = browserDocument?.querySelector(".tabs-panel");
const sidebarResizeHandleLeft = browserDocument?.querySelector("#sidebarResizeHandleLeft");
const sidebarResizeHandleRight = browserDocument?.querySelector("#sidebarResizeHandleRight");
const tabList = browserDocument?.querySelector("#tabList");
const addTabBtn = browserDocument?.querySelector("#addTabBtn");
const taskPresetFilter = browserDocument?.querySelector("#taskPresetFilter");
const deviceTierFilter = browserDocument?.querySelector("#deviceTierFilter");
const deviceModelFilter = browserDocument?.querySelector("#deviceModelFilter");
const deviceSerialFilter = browserDocument?.querySelector("#deviceSerialFilter");
const featureFilter = browserDocument?.querySelector("#featureFilter");
const flowFilter = browserDocument?.querySelector("#flowFilter");
const forceLowMemoryModeFilter = browserDocument?.querySelector("#forceLowMemoryModeFilter");
const forceAllFlowsFilter = browserDocument?.querySelector("#forceAllFlowsFilter");
const jobNameFilter = browserDocument?.querySelector("#jobNameFilter");
const tabFilterSummary = browserDocument?.querySelector("#tabFilterSummary");
const clearTabFiltersBtn = browserDocument?.querySelector("#clearTabFiltersBtn");
const toggleTabFiltersBtn = browserDocument?.querySelector("#toggleTabFiltersBtn");
const tabFiltersContent = browserDocument?.querySelector("#tabFiltersContent");

// 页签筛选字段：与分析服任务参数一一对应，全部条件使用“且”关系。
const tabFilterFields = [
  {
    key: "deviceTier",
    selectId: "deviceTierFilter",
    field: "deviceTiers",
    allLabel: "全部档位",
    optionLabel: (value) => `${value} 档`,
    numeric: true,
  },
  { key: "deviceModel", selectId: "deviceModelFilter", field: "deviceModels", allLabel: "全部机型" },
  { key: "deviceSerial", selectId: "deviceSerialFilter", field: "deviceSerials", allLabel: "全部设备" },
  { key: "feature", selectId: "featureFilter", field: "features", allLabel: "全部 Feature" },
  { key: "flow", selectId: "flowFilter", field: "flows", allLabel: "全部 Flow" },
  {
    key: "forceLowMemoryMode",
    selectId: "forceLowMemoryModeFilter",
    field: "forceLowMemoryModes",
    allLabel: "全部",
    optionLabels: { true: "开", false: "关" },
    searchLabels: { true: "强制低内存", false: "默认检测" },
    valueOrder: ["true", "false"],
  },
  {
    key: "forceAllFlows",
    selectId: "forceAllFlowsFilter",
    field: "forceAllFlows",
    allLabel: "全部",
    optionLabels: { true: "是", false: "否" },
    searchLabels: { true: "强制所有 flow", false: "未强制所有 flow" },
    valueOrder: ["true", "false"],
  },
  { key: "jobName", selectId: "jobNameFilter", field: "jobNames", allLabel: "全部任务" },
];
const dirForm = browserDocument?.querySelector("#dirForm");
const dirInput = browserDocument?.querySelector("#dirInput");
const chooseDirBtn = browserDocument?.querySelector("#chooseDirBtn");
const dirList = browserDocument?.querySelector("#dirList");
const scanBtn = browserDocument?.querySelector("#scanBtn");
const compareTabSelect = browserDocument?.querySelector("#compareTabSelect");
const compareTabOptions = browserDocument?.querySelector("#compareTabOptions");
const compareBtn = browserDocument?.querySelector("#compareBtn");
const filterInput = browserDocument?.querySelector("#filterInput");
const profileTree = browserDocument?.querySelector("#profileTree");
const profileDetail = browserDocument?.querySelector("#profileDetail");
const summary = browserDocument?.querySelector("#summary");
const sortNameBtn = browserDocument?.querySelector("#sortNameBtn");
const sortSizeBtn = browserDocument?.querySelector("#sortSizeBtn");
const sessionList = browserDocument?.querySelector("#sessionList");
const clearSessionsBtn = browserDocument?.querySelector("#clearSessionsBtn");
const logBox = browserDocument?.querySelector("#logBox");
const manifestWarningsPanel = browserDocument?.querySelector("#manifestWarnings");
let activeCompareOptionIndex = -1;

function createView() {
  return {
    dirs: [],
    profiles: [],
    sessions: [],
    selectedProfileId: "",
    filter: "",
    sort: {
      field: "",
      direction: "asc",
    },
  };
}

function ensureTabView(tabId) {
  if (!state.views[tabId]) {
    state.views[tabId] = createView();
  }
  return state.views[tabId];
}

function currentView() {
  if (!state.activeTabId) {
    return createView();
  }
  return ensureTabView(state.activeTabId);
}

function activeTab() {
  return state.tabs.find((tab) => tab.id === state.activeTabId) || null;
}

function loadStoredActiveTabId() {
  try {
    if (typeof localStorage === "undefined") return "";
    return localStorage.getItem(activeTabStorageKey) || "";
  } catch {
    return "";
  }
}

function storeActiveTabId(tabId) {
  try {
    if (typeof localStorage === "undefined") return;
    if (tabId) {
      localStorage.setItem(activeTabStorageKey, tabId);
    } else {
      localStorage.removeItem(activeTabStorageKey);
    }
  } catch {
    // Some browsers disable localStorage in private or restricted contexts.
  }
}

function parseStoredTabFilters(raw, allowedKeys = Object.keys(state.tabFilters)) {
  if (!raw) return null;
  try {
    const data = JSON.parse(raw);
    if (!data || typeof data !== "object" || Array.isArray(data)) return null;
    const result = {};
    let hasValue = false;
    for (const key of allowedKeys) {
      if (typeof data[key] === "string") {
        result[key] = data[key];
        if (data[key]) hasValue = true;
      }
    }
    return hasValue ? result : null;
  } catch {
    return null;
  }
}

function loadStoredTabFilters() {
  try {
    if (typeof localStorage === "undefined") return null;
    return parseStoredTabFilters(localStorage.getItem(tabFiltersStorageKey));
  } catch {
    return null;
  }
}

function storeTabFilters() {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(tabFiltersStorageKey, JSON.stringify(state.tabFilters));
  } catch {
    // 浏览器禁用本地存储时仅保留当前页面状态。
  }
}

function parseStoredTabFiltersCollapsed(value) {
  return value === "1" || value === "true";
}

function loadStoredTabFiltersCollapsed() {
  try {
    if (typeof localStorage === "undefined") return false;
    return parseStoredTabFiltersCollapsed(localStorage.getItem(tabFiltersCollapsedStorageKey));
  } catch {
    return false;
  }
}

function storeTabFiltersCollapsed(collapsed) {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(tabFiltersCollapsedStorageKey, collapsed ? "1" : "0");
  } catch {
    // 浏览器禁用本地存储时仅保留当前页面状态。
  }
}

function applyTabFiltersCollapsed(collapsed) {
  const next = Boolean(collapsed);
  if (tabFiltersContent) {
    tabFiltersContent.hidden = next;
  }
  if (toggleTabFiltersBtn) {
    toggleTabFiltersBtn.setAttribute("aria-expanded", next ? "false" : "true");
    toggleTabFiltersBtn.classList.toggle("collapsed", next);
  }
  return next;
}

function clampSidebarWidth(width, containerWidth = 0) {
  const numericWidth = Number(width);
  const requestedWidth = Number.isFinite(numericWidth) ? numericWidth : sidebarWidthDefault;
  const containerMax = containerWidth > 0 ? Math.max(sidebarWidthMin, containerWidth - 360) : sidebarWidthMax;
  const maxWidth = Math.min(sidebarWidthMax, containerMax);
  return Math.round(Math.min(Math.max(requestedWidth, sidebarWidthMin), maxWidth));
}

function clampSidebarLeftExtra(extra, availableLeft = sidebarLeftExtraMax) {
  const numericExtra = Number(extra);
  const requestedExtra = Number.isFinite(numericExtra) ? numericExtra : 0;
  const maxExtra = Math.min(sidebarLeftExtraMax, Math.max(0, availableLeft));
  return Math.round(Math.min(Math.max(requestedExtra, 0), maxExtra));
}

function loadStoredSidebarWidth() {
  try {
    if (typeof localStorage === "undefined") return 0;
    return Number.parseInt(localStorage.getItem(tabsSidebarWidthStorageKey) || "", 10) || 0;
  } catch {
    return 0;
  }
}

function loadStoredSidebarLeftExtra() {
  try {
    if (typeof localStorage === "undefined") return 0;
    return Number.parseInt(localStorage.getItem(tabsSidebarLeftExtraStorageKey) || "", 10) || 0;
  } catch {
    return 0;
  }
}

function storeSidebarWidth(width) {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(tabsSidebarWidthStorageKey, String(Math.round(width)));
  } catch {
    // Some browsers disable localStorage in private or restricted contexts.
  }
}

function storeSidebarLeftExtra(extra) {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(tabsSidebarLeftExtraStorageKey, String(Math.round(extra)));
  } catch {
    // Some browsers disable localStorage in private or restricted contexts.
  }
}

function currentSidebarWidth() {
  if (!tabsPanel) return sidebarWidthDefault;
  const styledWidth = Number.parseInt(shell?.style.getPropertyValue("--tabs-sidebar-width") || "", 10);
  if (styledWidth > 0) return styledWidth;
  const width = tabsPanel.getBoundingClientRect().width - currentSidebarLeftExtra();
  return width > 0 ? width : sidebarWidthDefault;
}

function currentSidebarLeftExtra() {
  if (!shell) return 0;
  return Number.parseInt(shell.style.getPropertyValue("--tabs-sidebar-left-extra") || "", 10) || 0;
}

function availableSidebarLeftExtra() {
  if (!shell) return sidebarLeftExtraMax;
  return Math.max(0, shell.getBoundingClientRect().left - 8);
}

function applySidebarWidth(width) {
  if (!shell) return clampSidebarWidth(width);

  const clamped = clampSidebarWidth(width, shell.clientWidth);
  shell.style.setProperty("--tabs-sidebar-width", `${clamped}px`);
  if (sidebarResizeHandleRight) {
    sidebarResizeHandleRight.setAttribute("aria-valuenow", String(clamped));
  }
  return clamped;
}

function applySidebarLeftExtra(extra) {
  if (!shell) return clampSidebarLeftExtra(extra);

  const availableLeft = availableSidebarLeftExtra();
  const clamped = clampSidebarLeftExtra(extra, availableLeft);
  shell.style.setProperty("--tabs-sidebar-left-extra", `${clamped}px`);
  if (sidebarResizeHandleLeft) {
    sidebarResizeHandleLeft.setAttribute("aria-valuemax", String(clampSidebarLeftExtra(sidebarLeftExtraMax, availableLeft)));
    sidebarResizeHandleLeft.setAttribute("aria-valuenow", String(clamped));
  }
  return clamped;
}

function log(message) {
  if (!logBox) return;
  const line = `[${new Date().toLocaleTimeString()}] ${message}`;
  logBox.textContent = `${line}\n${logBox.textContent}`.slice(0, 4000);
}

async function api(path, options = {}) {
  const response = await fetch(path, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || `请求失败：${response.status}`);
  }
  return data;
}

function pathWithTab(path, tabId = state.activeTabId) {
  if (!tabId) {
    return path;
  }
  const separator = path.includes("?") ? "&" : "?";
  return `${path}${separator}tabId=${encodeURIComponent(tabId)}`;
}

function renderTabs() {
  if (!tabList) {
    renderCompareControls();
    return;
  }

  renderTabFilters();
  // 前端再次排序，确保接口数据或旧缓存顺序异常时左侧栏仍按加入时间倒序。
  const sortedTabs = [...state.tabs].sort((a, b) => {
    const timeDiff = Date.parse(b.createdAt || "") - Date.parse(a.createdAt || "");
    return Number.isNaN(timeDiff) || timeDiff === 0 ? b.id.localeCompare(a.id) : timeDiff;
  });
  const visibleTabs = filterTabs(sortedTabs, state.tabFilters, state.taskPresets);
  const tabItemsHtml = visibleTabs
    .map((tab) => {
      const active = tab.id === state.activeTabId;
      const editing = tab.id === state.editingTabId;
      const canDelete = state.tabs.length > 1;
      const displayName = tabDisplayName(tab);
      const tabClasses = ["tab-item"];
      if (active) tabClasses.push("active");
      if (editing) tabClasses.push("editing");
      return `
        <div class="${tabClasses.join(" ")}">
          ${
            editing
              ? `
                <form class="tab-edit-form" data-edit-tab-id="${escapeHtml(tab.id)}">
                  <input
                    class="tab-edit-input"
                    type="text"
                    value="${escapeHtml(tab.name)}"
                    aria-label="编辑页签名称"
                    autocomplete="off"
                  />
                </form>
              `
              : `
                <button
                  class="tab-button${active ? " active" : ""}"
                  type="button"
                  role="tab"
                  aria-selected="${active ? "true" : "false"}"
                  data-tab-id="${escapeHtml(tab.id)}"
                  title="${escapeHtml(displayName)}"
                >${escapeHtml(displayName)}</button>
                <div class="tab-action-buttons">
                  <button
                    class="tab-action-button tab-edit-button"
                    type="button"
                    data-edit-tab-button-id="${escapeHtml(tab.id)}"
                    aria-label="修改页签 ${escapeHtml(tab.name)}"
                    title="修改页签名称"
                  >&#9998;</button>
                  ${
                    canDelete
                      ? `
                        <button
                          class="tab-action-button tab-close-button"
                          type="button"
                          data-delete-tab-id="${escapeHtml(tab.id)}"
                          aria-label="删除页签 ${escapeHtml(tab.name)}"
                          title="删除页签"
                        >×</button>
                      `
                      : ""
                  }
                </div>
              `
          }
        </div>
      `;
    })
    .join("");
  tabList.innerHTML = tabItemsHtml || `<div class="tab-filter-empty">没有匹配的页签</div>`;

  updateTabFilterSummary(visibleTabs.length, sortedTabs.length);
  focusEditingTabInput();
  renderCompareControls();
  renderManifestWarningPanel();
}

function renderTabFilters() {
  if (taskPresetFilter) {
    const presetNames = (Array.isArray(state.taskPresets) ? state.taskPresets : [])
      .map((preset) => preset.name)
      .filter(Boolean);
    taskPresetFilter.innerHTML = [
      `<option value="">全部预设</option>`,
      ...presetNames.map((name) => `<option value="${escapeHtml(name)}">${escapeHtml(name)}</option>`),
    ].join("");
    taskPresetFilter.value = presetNames.includes(state.tabFilters.preset) ? state.tabFilters.preset : "";
    state.tabFilters.preset = taskPresetFilter.value;
  }

  for (const definition of tabFilterFields) {
    const select = browserDocument?.querySelector(`#${definition.selectId}`);
    if (!select) continue;
    state.tabFilters[definition.key] = renderTabFilterOptions(
      select,
      definition,
      uniqueTabMetadataValues(state.tabs, definition),
      state.tabFilters[definition.key] || "",
    );
  }
}

function renderTabFilterOptions(select, definition, values, selectedValue) {
  const effectiveValue = values.includes(selectedValue) ? selectedValue : "";
  select.innerHTML = [
    `<option value="">${escapeHtml(definition.allLabel)}</option>`,
    ...values.map(
      (value) => `<option value="${escapeHtml(value)}">${escapeHtml(filterOptionLabel(definition, value))}</option>`,
    ),
  ].join("");
  select.value = effectiveValue;
  return effectiveValue;
}

function filterOptionLabel(definition, value) {
  if (definition.optionLabels && Object.prototype.hasOwnProperty.call(definition.optionLabels, value)) {
    return definition.optionLabels[value];
  }
  return definition.optionLabel ? definition.optionLabel(value) : value;
}

function uniqueTabMetadataValues(tabs, definition) {
  const valueSet = new Set(tabs.flatMap((tab) => (Array.isArray(tab[definition.field]) ? tab[definition.field] : [])));
  // 开关类参数固定提供两个选项，不能因为当前历史页签只出现一种值而缺少另一项。
  if (definition.valueOrder) {
    for (const value of definition.valueOrder) valueSet.add(value);
  }
  const values = [...valueSet];
  if (definition.numeric) {
    return values.sort((left, right) => Number(left) - Number(right));
  }
  if (definition.valueOrder) {
    return values.sort((left, right) => definition.valueOrder.indexOf(left) - definition.valueOrder.indexOf(right));
  }
  return values.sort((left, right) => left.localeCompare(right, "zh-CN", { sensitivity: "base" }));
}

function filterTabs(tabs, filters = {}, taskPresets = []) {
  const activeFilters = filters || {};
  const activePreset = (Array.isArray(taskPresets) ? taskPresets : []).find(
    (preset) => preset.name === (activeFilters.preset || ""),
  );
  return tabs.filter((tab) => {
    if (activePreset && !tabMatchesPreset(tab, activePreset)) return false;
    return tabFilterFields.every((definition) => {
      const selected = activeFilters[definition.key] || "";
      return !selected || tabHasValue(tab, definition.field, selected);
    });
  });
}

function tabHasValue(tab, field, expected) {
  const values = Array.isArray(tab?.[field]) ? tab[field] : [];
  const needle = String(expected).toLocaleLowerCase("zh-CN");
  return values.some((value) => String(value).toLocaleLowerCase("zh-CN") === needle);
}

function tabMatchesPreset(tab, preset) {
  if (!preset) return true;
  const checks = [];
  if (preset.deviceTier) checks.push(tabHasValue(tab, "deviceTiers", String(preset.deviceTier)));
  if (preset.deviceModel) checks.push(tabHasValue(tab, "deviceModels", preset.deviceModel));
  if (preset.deviceSerial) checks.push(tabHasValue(tab, "deviceSerials", preset.deviceSerial));
  if (preset.feature) checks.push(tabHasValue(tab, "features", preset.feature));
  if (preset.flow) checks.push(tabHasValue(tab, "flows", preset.flow));
  checks.push(tabHasValue(tab, "forceLowMemoryModes", String(preset.forceLowMemoryMode !== false)));
  checks.push(tabHasValue(tab, "forceAllFlows", String(Boolean(preset.forceAllFlows))));
  checks.push(tabHasValue(tab, "runAnalysis", String(preset.runAnalysis !== false)));
  return checks.every(Boolean);
}

function tabFilterSearchText(tab, taskPresets = []) {
  if (!tab) return "";
  const parts = [tab.name];
  for (const definition of tabFilterFields) {
    const values = Array.isArray(tab[definition.field]) ? tab[definition.field] : [];
    for (const value of values) {
      parts.push(value, filterOptionLabel(definition, value));
      if (definition.searchLabels?.[value]) {
        parts.push(definition.searchLabels[value]);
      }
    }
  }
  const matchedPresetNames = (Array.isArray(taskPresets) ? taskPresets : [])
    .filter((preset) => tabMatchesPreset(tab, preset))
    .map((preset) => preset.name);
  parts.push(...matchedPresetNames);
  return parts.filter(Boolean).join(" ");
}

function updateTabFilterSummary(visibleCount, totalCount) {
  if (!tabFilterSummary) return;
  tabFilterSummary.textContent = visibleCount === totalCount
    ? `共 ${totalCount} 个页签`
    : `显示 ${visibleCount} / ${totalCount} 个页签`;
}

function clearTabFilters() {
  for (const key of Object.keys(state.tabFilters)) {
    state.tabFilters[key] = "";
  }
  storeTabFilters();
  renderTabs();
}

function tabDisplayName(tab) {
  return `${tabHasManifestWarnings(tab) ? "*" : ""}${tab.name}`;
}

function tabHasManifestWarnings(tab) {
  return Array.isArray(tab?.manifestWarnings) && tab.manifestWarnings.length > 0;
}

function renderCompareControls() {
  if (!compareTabSelect || !compareTabOptions || !compareBtn) return;

  const candidates = state.tabs.filter((tab) => tab.id !== state.activeTabId);
  const selectedTab = candidates.find((tab) => tab.id === state.compareTabId) || candidates[0] || null;
  state.compareTabId = selectedTab?.id || "";
  compareTabSelect.value = selectedTab?.name || "";
  compareTabSelect.placeholder = candidates.length === 0 ? "没有可对比的页签" : "搜索对比页签";
  compareTabSelect.disabled = state.comparing || candidates.length === 0;
  renderCompareOptions(candidates);
  closeCompareOptions();
  updateCompareAvailability();
}

function matchingCompareTabs(tabs, activeTabId, keyword) {
  const normalizedKeyword = String(keyword || "").trim().toLocaleLowerCase("zh-CN");
  return tabs.filter((tab) => {
    if (tab.id === activeTabId) return false;
    return !normalizedKeyword || tab.name.toLocaleLowerCase("zh-CN").includes(normalizedKeyword);
  });
}

function renderCompareOptions(candidates) {
  if (!compareTabOptions) return;
  activeCompareOptionIndex = candidates.length > 0 ? 0 : -1;
  compareTabOptions.innerHTML = candidates.length
    ? candidates
        .map(
          (tab, index) => `
            <button
              id="compare-option-${index}"
              class="compare-option${index === activeCompareOptionIndex ? " active" : ""}"
              type="button"
              role="option"
              aria-selected="${tab.id === state.compareTabId ? "true" : "false"}"
              data-compare-tab-id="${escapeHtml(tab.id)}"
            >${escapeHtml(tab.name)}</button>
          `,
        )
        .join("")
    : `<div class="compare-empty">没有匹配的页签</div>`;
  syncActiveCompareOption();
}

function openCompareOptions(candidates) {
  if (!compareTabSelect || !compareTabOptions || compareTabSelect.disabled) return;
  renderCompareOptions(candidates);
  compareTabOptions.hidden = false;
  compareTabSelect.setAttribute("aria-expanded", "true");
}

function closeCompareOptions() {
  if (!compareTabSelect || !compareTabOptions) return;
  compareTabOptions.hidden = true;
  compareTabSelect.setAttribute("aria-expanded", "false");
  compareTabSelect.removeAttribute("aria-activedescendant");
}

function syncActiveCompareOption() {
  if (!compareTabSelect || !compareTabOptions) return;
  const options = Array.from(compareTabOptions.querySelectorAll("[role='option']"));
  options.forEach((option, index) => option.classList.toggle("active", index === activeCompareOptionIndex));
  const activeOption = options[activeCompareOptionIndex];
  if (activeOption) {
    compareTabSelect.setAttribute("aria-activedescendant", activeOption.id);
    activeOption.scrollIntoView({ block: "nearest" });
  } else {
    compareTabSelect.removeAttribute("aria-activedescendant");
  }
}

function selectCompareTab(tabId) {
  const tab = state.tabs.find((candidate) => candidate.id === tabId && candidate.id !== state.activeTabId);
  if (!tab || !compareTabSelect) return;
  state.compareTabId = tab.id;
  compareTabSelect.value = tab.name;
  closeCompareOptions();
  updateCompareAvailability();
}

function updateCompareAvailability() {
  if (!compareBtn) return;
  const selectedTabExists = state.tabs.some(
    (tab) => tab.id === state.compareTabId && tab.id !== state.activeTabId,
  );
  compareBtn.disabled = state.comparing || !activeTab() || !selectedTabExists;
}

function renderDirs() {
  const view = currentView();
  if (view.dirs.length === 0) {
    dirList.innerHTML = `<div class="empty">还没有添加目录</div>`;
    return;
  }
  dirList.innerHTML = view.dirs
    .map(
      (dir) => `
        <div class="dir-item">
          <span title="${escapeHtml(dir)}">${escapeHtml(dir)}</span>
          <button data-remove-dir="${escapeHtml(dir)}">移除</button>
        </div>
      `,
    )
    .join("");
}

function renderProfiles() {
  const view = currentView();
  syncSelectedProfile(view);
  updateSummary();
  renderSortControls();
  renderProfileTree(buildProfileTree(view.profiles, view.dirs, view.sort));
  renderProfileDetail();
  applyProfileSearch();
}

function renderProfileTree(treeData) {
  if (!profileTree) return;

  destroyProfileTree();
  if (currentView().profiles.length === 0) {
    profileTree.innerHTML = `<div class="empty-cell">没有匹配的 profile 文件</div>`;
    return;
  }

  if (!hasJsTree()) {
    renderFallbackTree(treeData);
    return;
  }

  const tree = window.jQuery(profileTree);
  tree
    .jstree({
      core: {
        data: treeData,
        force_text: true,
        multiple: false,
        themes: {
          dots: true,
          icons: true,
        },
      },
      plugins: ["search", "types", "wholerow"],
      search: {
        case_sensitive: false,
        show_only_matches: true,
        show_only_matches_children: true,
        search_callback(search, node) {
          const value = search.trim().toLowerCase();
          if (!value) return true;
          return String(node.data?.searchText || node.text).toLowerCase().includes(value);
        },
      },
      types: {
        folder: { icon: "jstree-folder" },
        profile: { icon: "jstree-file" },
      },
    })
    .off(".profileTree")
    .on("ready.jstree.profileTree", () => {
      const selected = currentView().selectedProfileId;
      if (selected) {
        tree.jstree(true).select_node(profileNodeId(selected), true, true);
      }
      applyProfileSearch();
    })
    .on("select_node.jstree.profileTree", (_event, data) => {
      if (data.node.data?.kind === "profile") {
        currentView().selectedProfileId = data.node.data.profile.id;
        renderProfileDetail();
        return;
      }
      tree.jstree(true).toggle_node(data.node);
    })
    .on("dblclick.jstree.profileTree", ".jstree-anchor", (event) => {
      const node = tree.jstree(true).get_node(event.currentTarget);
      if (node?.data?.kind === "profile") {
        openProfile(node.data.profile.id);
      }
    });
}

function destroyProfileTree() {
  if (!hasJsTree() || !profileTree) return;
  const tree = window.jQuery(profileTree);
  if (tree.data("jstree")) {
    tree.off(".profileTree");
    tree.jstree("destroy");
  }
}

function hasJsTree() {
  return Boolean(window.jQuery?.fn?.jstree);
}

function renderFallbackTree(treeData) {
  profileTree.innerHTML = `<div class="tree-fallback">${renderFallbackNodes(treeData)}</div>`;
}

function renderFallbackNodes(nodes) {
  if (nodes.length === 0) {
    return `<div class="empty-cell">没有匹配的 profile 文件</div>`;
  }

  return `<ul>${nodes
    .map((node) => {
      const profile = node.data?.profile;
      if (profile) {
        return `
          <li>
            <button class="fallback-profile" type="button" data-select-id="${escapeHtml(profile.id)}" title="${escapeHtml(profile.path)}">
              ${escapeHtml(profile.name)}
            </button>
          </li>
        `;
      }
      return `
        <li>
          <span class="fallback-folder">${escapeHtml(node.text)}</span>
          ${renderFallbackNodes(node.children || [])}
        </li>
      `;
    })
    .join("")}</ul>`;
}

function applyProfileSearch() {
  if (!profileTree) return;
  updateSummary();
  if (hasJsTree() && window.jQuery(profileTree).data("jstree")) {
    const tree = window.jQuery(profileTree).jstree(true);
    const keyword = currentView().filter.trim();
    if (keyword) {
      tree.search(keyword);
    } else {
      tree.clear_search();
    }
  } else if (currentView().profiles.length > 0) {
    renderFallbackTree(buildProfileTree(filteredProfiles(), currentView().dirs, currentView().sort));
  }
}

function updateSummary() {
  const view = currentView();
  summary.textContent = `共 ${view.profiles.length} 个文件，当前显示 ${filteredProfiles().length} 个`;
}

function filteredProfiles() {
  const view = currentView();
  const keyword = view.filter.trim().toLowerCase();
  if (!keyword) {
    return view.profiles;
  }
  // 右侧文件过滤同时匹配当前页签的任务参数和预设名，左右两侧筛选口径一致。
  const context = tabFilterSearchText(activeTab(), state.taskPresets);
  return view.profiles.filter((profile) => profileMatchesFilter(profile, keyword, context));
}

function profileMatchesFilter(profile, keyword, extraText = "") {
  return `${profile.name} ${profile.path} ${profile.dir} ${extraText}`.toLowerCase().includes(keyword);
}

function renderProfileDetail() {
  if (!profileDetail) return;
  const profile = selectedProfile();
  if (!profile) {
    profileDetail.innerHTML = `<div class="empty">请选择一个 profile 文件</div>`;
    return;
  }

  profileDetail.innerHTML = `
    <div class="detail-name">${escapeHtml(profile.name)}</div>
    <dl>
      <dt>大小</dt>
      <dd>${formatSize(profile.size)}</dd>
      <dt>修改时间</dt>
      <dd>${formatTime(profile.modified)}</dd>
      <dt>目录</dt>
      <dd title="${escapeHtml(profile.dir)}">${escapeHtml(profile.dir)}</dd>
      <dt>路径</dt>
      <dd title="${escapeHtml(profile.path)}">
        <button
          class="copy-path-button"
          type="button"
          data-copy-path="${escapeHtml(profile.path)}"
          title="点击复制"
        >${escapeHtml(profile.path)}</button>
      </dd>
    </dl>
    <button class="open-btn detail-open-btn" type="button" data-open-id="${escapeHtml(profile.id)}">打开</button>
  `;
}

function renderManifestWarningPanel() {
  if (!manifestWarningsPanel) return;
  const warnings = renderManifestWarnings(activeTab());
  manifestWarningsPanel.innerHTML = warnings;
  manifestWarningsPanel.hidden = warnings === "";
}

function renderManifestWarnings(tab) {
  if (!tabHasManifestWarnings(tab)) return "";
  return `
    <div class="manifest-warnings-title">清单警告</div>
    <ul>${tab.manifestWarnings.map((warning) => `<li>${escapeHtml(warning)}</li>`).join("")}</ul>
  `;
}

function selectedProfile() {
  const view = currentView();
  return view.profiles.find((profile) => profile.id === view.selectedProfileId) || null;
}

function syncSelectedProfile(view) {
  if (!view.profiles.some((profile) => profile.id === view.selectedProfileId)) {
    view.selectedProfileId = view.profiles[0]?.id || "";
  }
}

function renderSessions() {
  const view = currentView();
  // 这是跨页签的全局操作，不能依据当前页签的会话数量禁用。
  clearSessionsBtn.disabled = false;

  if (view.sessions.length === 0) {
    sessionList.innerHTML = `<div class="empty">尚未打开任何 pprof 页面</div>`;
    return;
  }

  sessionList.innerHTML = view.sessions
    .map(
      (session) => `
        <a class="session-item" href="${escapeHtml(session.url)}" target="_blank" rel="noreferrer">
          <span>${escapeHtml(session.url)}</span>
          <small>${escapeHtml(session.path)}</small>
        </a>
      `,
    )
    .join("");
}

function renderSortControls() {
  const view = currentView();
  sortNameBtn.textContent = sortButtonText(view.sort, "name", "文件名");
  sortSizeBtn.textContent = sortButtonText(view.sort, "size", "大小");
}

function renderAll() {
  if (filterInput) {
    filterInput.value = currentView().filter;
  }
  renderTabs();
  renderDirs();
  renderProfiles();
  renderSessions();
}

function sortButtonText(sort, field, label) {
  if (sort.field !== field) {
    return label;
  }
  return `${label} ${sort.direction === "asc" ? "↑" : "↓"}`;
}

function sortProfiles(profiles) {
  return sortProfileList(profiles, currentView().sort);
}

function sortProfileList(profiles, sort) {
  if (!sort.field) {
    return profiles;
  }

  const direction = sort.direction === "asc" ? 1 : -1;
  return [...profiles].sort((left, right) => {
    let result = 0;
    if (sort.field === "name") {
      result = left.name.localeCompare(right.name, "zh-CN", { sensitivity: "base" });
    } else if (sort.field === "size") {
      result = left.size - right.size;
    }

    if (result === 0) {
      result = left.path.localeCompare(right.path, "zh-CN", { sensitivity: "base" });
    }
    return result * direction;
  });
}

function buildProfileTree(profiles, dirs, sort = { field: "", direction: "asc" }) {
  const roots = [];
  const rootMap = new Map();
  const rootDirs = dirs.length > 0 ? dirs : uniqueProfileDirs(profiles);

  for (const dir of rootDirs) {
    const key = normalizePath(dir).toLowerCase();
    if (!rootMap.has(key)) {
      const root = directoryNode(baseName(dir) || dir, dir, true);
      root.data.searchText = dir;
      rootMap.set(key, root);
      roots.push(root);
    }
  }

  for (const profile of profiles) {
    const root = findProfileRoot(profile, rootMap, roots);
    addProfileToTree(root, profile);
  }

  for (const root of roots) {
    sortTreeChildren(root.children, sort);
  }
  return roots.filter((root) => root.children.length > 0 || rootDirs.includes(root.data.path));
}

function uniqueProfileDirs(profiles) {
  const seen = new Set();
  const dirs = [];
  for (const profile of profiles) {
    const key = normalizePath(profile.dir).toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      dirs.push(profile.dir);
    }
  }
  return dirs;
}

function findProfileRoot(profile, rootMap, roots) {
  const key = normalizePath(profile.dir).toLowerCase();
  if (rootMap.has(key)) {
    return rootMap.get(key);
  }

  const root = directoryNode(baseName(profile.dir) || profile.dir, profile.dir, true);
  root.data.searchText = profile.dir;
  rootMap.set(key, root);
  roots.push(root);
  return root;
}

function addProfileToTree(root, profile) {
  const parts = relativePathParts(profile);
  let parent = root;
  for (const part of parts.slice(0, -1)) {
    parent = ensureChildDirectory(parent, part);
  }
  parent.children.push(profileNode(profile));
}

function relativePathParts(profile) {
  const fullPath = normalizePath(profile.path);
  const rootPath = normalizePath(profile.dir);
  let relative = fullPath;
  if (fullPath.toLowerCase().startsWith(rootPath.toLowerCase())) {
    relative = fullPath.slice(rootPath.length).replace(/^\/+/, "");
  }
  const parts = relative.split("/").filter(Boolean);
  return parts.length > 0 ? parts : [profile.name];
}

function ensureChildDirectory(parent, name) {
  const key = name.toLowerCase();
  let child = parent.children.find((node) => node.data?.kind === "folder" && node.data.key === key);
  if (!child) {
    child = directoryNode(name, `${parent.data.path}/${name}`, false);
    parent.children.push(child);
  }
  return child;
}

function directoryNode(name, path, opened) {
  return {
    text: name,
    type: "folder",
    state: { opened },
    children: [],
    data: {
      kind: "folder",
      key: name.toLowerCase(),
      path,
      searchText: `${name} ${path}`,
    },
  };
}

function profileNode(profile) {
  return {
    id: profileNodeId(profile.id),
    text: profile.name,
    type: "profile",
    // 使用浏览器原生悬浮提示展示完整路径，选中不会改变省略或移开后的行为。
    a_attr: { title: profile.path },
    data: {
      kind: "profile",
      profile,
      searchText: `${profile.name} ${profile.path} ${profile.dir}`,
    },
  };
}

function profileNodeId(id) {
  return `profile-${id}`;
}

function sortTreeChildren(children, sort) {
  for (const child of children) {
    if (child.children) {
      sortTreeChildren(child.children, sort);
    }
  }

  children.sort((left, right) => {
    const leftIsFolder = left.data?.kind === "folder";
    const rightIsFolder = right.data?.kind === "folder";
    if (leftIsFolder !== rightIsFolder) {
      return leftIsFolder ? -1 : 1;
    }
    if (!leftIsFolder && !rightIsFolder) {
      return compareProfiles(left.data.profile, right.data.profile, sort);
    }
    return left.text.localeCompare(right.text, "zh-CN", { sensitivity: "base" });
  });
}

function compareProfiles(left, right, sort) {
  if (!sort.field) {
    return left.path.localeCompare(right.path, "zh-CN", { sensitivity: "base" });
  }
  return sortProfileList([left, right], sort)[0] === left ? -1 : 1;
}

function normalizePath(path) {
  return String(path || "").replaceAll("\\", "/").replace(/\/+$/, "");
}

function baseName(path) {
  const parts = normalizePath(path).split("/").filter(Boolean);
  return parts.at(-1) || path;
}

function toggleSort(field) {
  const view = currentView();
  view.sort = nextSort(view.sort, field);
  renderProfiles();
}

function nextSort(currentSort, field) {
  if (currentSort.field === field) {
    return {
      field,
      direction: currentSort.direction === "asc" ? "desc" : "asc",
    };
  }
  return { field, direction: "asc" };
}

async function loadTabs() {
  const data = await api("/api/tabs");
  if (Array.isArray(data.taskPresets)) state.taskPresets = data.taskPresets;
  if (data.taskPresetsWarning) log(data.taskPresetsWarning);
  const storedActiveTabId = loadStoredActiveTabId();
  state.tabs = data.tabs || [];
  if (!state.tabs.some((tab) => tab.id === state.editingTabId)) {
    state.editingTabId = "";
  }
  for (const tab of state.tabs) {
    ensureTabView(tab.id);
  }
  if (!state.tabs.some((tab) => tab.id === state.activeTabId)) {
    state.activeTabId = state.tabs.some((tab) => tab.id === storedActiveTabId)
      ? storedActiveTabId
      : data.activeTabId || state.tabs[0]?.id || "";
  }
  storeActiveTabId(state.activeTabId);
  renderTabs();
}

async function loadTaskPresets() {
  try {
    const data = await api("/api/task-presets");
    if (Array.isArray(data.taskPresets)) state.taskPresets = data.taskPresets;
    if (data.warning) log(data.warning);
    if (state.editingTabId) {
      renderTabFilters();
    } else {
      renderTabs();
    }
  } catch (error) {
    log(`读取分析任务预设失败：${error.message}`);
  }
}

async function createTab() {
  addTabBtn.disabled = true;
  try {
    const data = await api("/api/tabs", { method: "POST", body: "{}" });
    if (!data.tab) return;
    state.editingTabId = "";
    state.tabs = [...state.tabs, data.tab];
    state.activeTabId = data.tab.id;
    storeActiveTabId(state.activeTabId);
    ensureTabView(data.tab.id);
    renderAll();
    await loadActiveTabData();
    log(`已新增页签：${data.tab.name}`);
  } catch (error) {
    log(error.message);
    alert(error.message);
  } finally {
    addTabBtn.disabled = false;
  }
}

async function renameTab(tabId, name) {
  const trimmed = name.trim();
  if (!trimmed || !tabId) return null;

  try {
    const data = await api("/api/tabs", {
      method: "PATCH",
      body: JSON.stringify({ id: tabId, name: trimmed }),
    });
    if (!data.tab) return null;
    state.tabs = state.tabs.map((tab) => (tab.id === data.tab.id ? data.tab : tab));
    return data.tab;
  } catch (error) {
    log(error.message);
    alert(error.message);
    return null;
  }
}

function mergeTabSummary(tab) {
  if (!tab?.id) return;
  state.tabs = state.tabs.map((existing) => (existing.id === tab.id ? tab : existing));
}

function startEditTab(tabId) {
  if (!state.tabs.some((tab) => tab.id === tabId)) return;
  state.editingTabId = tabId;
  renderTabs();
}

function cancelEditTab() {
  if (!state.editingTabId) return;
  state.editingTabId = "";
  renderTabs();
}

async function finishEditTab(tabId, name) {
  const tab = state.tabs.find((item) => item.id === tabId);
  if (!tab) return;

  const trimmed = name.trim();
  if (!trimmed || trimmed === tab.name) {
    state.editingTabId = "";
    renderTabs();
    return;
  }

  const renamed = await renameTab(tabId, trimmed);
  if (!renamed) {
    focusEditingTabInput();
    return;
  }
  state.editingTabId = "";
  renderTabs();
  log(`已保存页签名称：${renamed.name}`);
}

function focusEditingTabInput() {
  if (!state.editingTabId || !browserDocument) return;
  const focusInput = () => {
    const form = Array.from(browserDocument.querySelectorAll("[data-edit-tab-id]")).find(
      (item) => item.dataset.editTabId === state.editingTabId,
    );
    const input = form?.querySelector(".tab-edit-input");
    if (!input) return;
    input.focus();
    input.select();
  };

  if (typeof requestAnimationFrame === "function") {
    requestAnimationFrame(focusInput);
    return;
  }
  setTimeout(focusInput, 0);
}

function nextTabIdAfterDelete(tabs, activeTabId, deletedTabId) {
  if (activeTabId !== deletedTabId) return activeTabId;
  const index = tabs.findIndex((tab) => tab.id === deletedTabId);
  if (index < 0) return activeTabId;
  return tabs[index + 1]?.id || tabs[index - 1]?.id || "";
}

function fallbackTabIdAfterDelete(tabId) {
  return nextTabIdAfterDelete(state.tabs, state.activeTabId, tabId);
}

async function deleteTab(tabId) {
  if (!tabId || state.tabs.length <= 1) return;
  const tab = state.tabs.find((item) => item.id === tabId);
  if (!tab) return;

  const confirmed = window.confirm(`删除页签「${tab.name}」？该页签已打开的 pprof 进程会全部结束。`);
  if (!confirmed) return;

  const fallbackTabId = tabId === state.activeTabId ? fallbackTabIdAfterDelete(tabId) : state.activeTabId;
  try {
    const data = await api(pathWithTab("/api/tabs", tabId), { method: "DELETE" });
    state.tabs = data.tabs || state.tabs.filter((item) => item.id !== tabId);
    delete state.views[tabId];
    if (state.editingTabId === tabId) {
      state.editingTabId = "";
    }

    if (!state.tabs.some((item) => item.id === state.activeTabId)) {
      state.activeTabId = state.tabs.some((item) => item.id === fallbackTabId)
        ? fallbackTabId
        : data.activeTabId || state.tabs[0]?.id || "";
    }
    storeActiveTabId(state.activeTabId);
    renderAll();
    await loadActiveTabData();
    log(`已删除页签：${tab.name}，结束 ${data.cleared || 0} 个 pprof 进程`);
  } catch (error) {
    log(error.message);
    alert(error.message);
  }
}

async function copyPathToClipboard(path) {
  if (!path) return;
  try {
    await writeClipboardText(path);
    showCopyPathSuccess();
  } catch (error) {
    log(`复制路径失败：${error.message}`);
    alert(`复制路径失败：${error.message}`);
  }
}

function showCopyPathSuccess() {
  const message = "已复制路径到剪切板";
  log(message);
  if (!browserDocument) return;

  const status = browserDocument.createElement("div");
  status.className = "toast";
  status.textContent = message;
  browserDocument.body.appendChild(status);
  setTimeout(() => status.remove(), 1600);
}

async function writeClipboardText(text) {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch {
      fallbackCopyText(text);
      return;
    }
  }
  fallbackCopyText(text);
}

function fallbackCopyText(text) {
  if (!browserDocument?.body) {
    throw new Error("当前环境不支持剪切板");
  }

  const textarea = browserDocument.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.left = "-9999px";
  textarea.style.top = "0";
  browserDocument.body.appendChild(textarea);
  textarea.select();
  if (typeof browserDocument.execCommand !== "function") {
    textarea.remove();
    throw new Error("当前环境不支持剪切板");
  }
  const copied = browserDocument.execCommand("copy");
  textarea.remove();
  if (!copied) {
    throw new Error("浏览器拒绝复制");
  }
}

async function switchTab(tabId) {
  if (!tabId || tabId === state.activeTabId) return;
  state.editingTabId = "";
  state.activeTabId = tabId;
  storeActiveTabId(state.activeTabId);
  renderAll();
  try {
    await loadActiveTabData();
  } catch (error) {
    log(error.message);
    alert(error.message);
  }
}

async function loadActiveTabData() {
  if (!state.activeTabId) return;
  await Promise.all([loadDirs(), loadProfiles(), loadSessions()]);
}

async function loadDirs() {
  const tabId = state.activeTabId;
  const data = await api(pathWithTab("/api/dirs", tabId));
  ensureTabView(tabId).dirs = data.dirs || [];
  if (tabId === state.activeTabId) {
    renderDirs();
  }
}

async function loadProfiles() {
  const tabId = state.activeTabId;
  const data = await api(pathWithTab("/api/profiles", tabId));
  ensureTabView(tabId).profiles = data.profiles || [];
  if (tabId === state.activeTabId) {
    renderProfiles();
  }
}

async function compareTabs() {
  const firstTab = activeTab();
  const secondTabId = state.compareTabId;
  const secondTab = state.tabs.find((tab) => tab.id === secondTabId);
  if (!firstTab || !secondTab || state.comparing) return;

  state.comparing = true;
  compareBtn.textContent = "对比中";
  renderCompareControls();
  try {
    const data = await api("/api/compare", {
      method: "POST",
      body: JSON.stringify({ firstTabId: firstTab.id, secondTabId: secondTab.id }),
    });
    for (const warning of data.warnings || []) {
      log(`警告：${warning}`);
    }
    log(`已完成 ${data.compared || 0} 个同名 pprof 的差分：${data.outputDir}`);

    if (data.tab?.id) {
      state.tabs = state.tabs.some((tab) => tab.id === data.tab.id)
        ? state.tabs.map((tab) => (tab.id === data.tab.id ? data.tab : tab))
        : [...state.tabs, data.tab];
      state.activeTabId = data.tab.id;
      storeActiveTabId(state.activeTabId);
      const view = ensureTabView(data.tab.id);
      view.dirs = data.outputDir ? [data.outputDir] : [];
      view.profiles = data.profiles || [];
      view.sessions = [];
      view.selectedProfileId = view.profiles[0]?.id || "";
      renderAll();
      await loadActiveTabData();
    }
  } catch (error) {
    log(error.message);
    alert(error.message);
  } finally {
    state.comparing = false;
    compareBtn.textContent = "对比";
    renderCompareControls();
  }
}

async function scanProfiles() {
  const tabId = state.activeTabId;
  scanBtn.disabled = true;
  scanBtn.textContent = "扫描中";
  try {
    const data = await api(pathWithTab("/api/scan", tabId), { method: "POST", body: "{}" });
    mergeTabSummary(data.tab);
    const view = ensureTabView(tabId);
    view.profiles = data.profiles || [];
    if (tabId === state.activeTabId) {
      renderTabs();
      renderProfiles();
    }
    log(`扫描完成：找到 ${view.profiles.length} 个 profile 文件`);
  } catch (error) {
    log(error.message);
    alert(error.message);
  } finally {
    scanBtn.disabled = false;
    scanBtn.textContent = "扫描";
  }
}

async function loadSessions() {
  const tabId = state.activeTabId;
  const data = await api(pathWithTab("/api/sessions", tabId));
  ensureTabView(tabId).sessions = data.sessions || [];
  if (tabId === state.activeTabId) {
    renderSessions();
  }
}

async function clearSessions() {
  const tabId = state.activeTabId;
  clearSessionsBtn.disabled = true;
  clearSessionsBtn.textContent = "清除中";
  try {
    const data = await api("/api/sessions", { method: "DELETE" });
    log(`已清除 ${data.cleared || 0} 个 pprof 进程`);
    await loadSessions();
  } catch (error) {
    log(error.message);
    alert(error.message);
  } finally {
    clearSessionsBtn.textContent = "清除全部";
    clearSessionsBtn.disabled = false;
  }
}

async function openProfile(id) {
  const tabId = state.activeTabId;
  try {
    const data = await api(pathWithTab("/api/open", tabId), {
      method: "POST",
      body: JSON.stringify({ id }),
    });
    log(`${data.reused ? "复用" : "启动"} pprof 页面：${data.url}`);
    window.open(data.url, "_blank", "noopener,noreferrer");
    await loadSessions();
  } catch (error) {
    log(error.message);
    alert(error.message);
  }
}

async function addDir(path) {
  const tabId = state.activeTabId;
  const data = await api(pathWithTab("/api/dirs", tabId), {
    method: "POST",
    body: JSON.stringify({ path }),
  });
  mergeTabSummary(data.tab);
  ensureTabView(tabId).dirs = data.dirs || [];
  dirInput.value = "";
  if (tabId === state.activeTabId) {
    renderTabs();
    renderDirs();
    renderProfileDetail();
  }
  log(`已添加目录：${path}`);
}

async function chooseDir() {
  chooseDirBtn.disabled = true;
  chooseDirBtn.textContent = "选择中";
  log("正在打开目录选择窗口");
  try {
    const data = await api("/api/select-dir", { method: "POST", body: "{}" });
    if (data.canceled) {
      log("已取消选择目录");
      return;
    }
    if (!data.path) {
      log("目录选择窗口没有返回路径");
      return;
    }
    dirInput.value = data.path;
    // 系统弹窗只负责选路径，添加目录仍复用手动输入的校验和刷新逻辑。
    await addDir(data.path);
  } catch (error) {
    log(error.message);
    alert(error.message);
  } finally {
    chooseDirBtn.disabled = false;
    chooseDirBtn.textContent = "选择目录";
  }
}

async function removeDir(path) {
  const tabId = state.activeTabId;
  const data = await api(pathWithTab(`/api/dirs?path=${encodeURIComponent(path)}`, tabId), {
    method: "DELETE",
  });
  mergeTabSummary(data.tab);
  const view = ensureTabView(tabId);
  view.dirs = data.dirs || [];
  view.profiles = view.profiles.filter((profile) => profile.dir !== path);
  if (tabId === state.activeTabId) {
    renderTabs();
    renderDirs();
    renderProfiles();
  }
  log(`已移除目录：${path}`);
}

function boot() {
  // 刷新页面时恢复上次筛选值，再由页签元数据校验是否仍然有效。
  const storedTabFilters = loadStoredTabFilters();
  if (storedTabFilters) {
    Object.assign(state.tabFilters, storedTabFilters);
  }

  let tabFiltersCollapsed = applyTabFiltersCollapsed(loadStoredTabFiltersCollapsed());
  toggleTabFiltersBtn?.addEventListener("click", () => {
    tabFiltersCollapsed = applyTabFiltersCollapsed(!tabFiltersCollapsed);
    storeTabFiltersCollapsed(tabFiltersCollapsed);
  });

  initSidebarResize();

  tabList.addEventListener("click", (event) => {
    const deleteButton = event.target.closest("[data-delete-tab-id]");
    if (deleteButton) {
      deleteTab(deleteButton.dataset.deleteTabId);
      return;
    }

    const editButton = event.target.closest("[data-edit-tab-button-id]");
    if (editButton) {
      startEditTab(editButton.dataset.editTabButtonId);
      return;
    }

    const button = event.target.closest("[data-tab-id]");
    if (!button) return;
    switchTab(button.dataset.tabId);
  });

  tabList.addEventListener("submit", async (event) => {
    const form = event.target.closest("[data-edit-tab-id]");
    if (!form) return;
    event.preventDefault();
    const input = form.querySelector(".tab-edit-input");
    await finishEditTab(form.dataset.editTabId, input?.value || "");
  });

  tabList.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    if (!event.target.closest("[data-edit-tab-id]")) return;
    cancelEditTab();
  });

  addTabBtn.addEventListener("click", createTab);

  dirForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const path = dirInput.value.trim();
    if (!path) return;
    try {
      await addDir(path);
    } catch (error) {
      log(error.message);
      alert(error.message);
    }
  });

  dirList.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-remove-dir]");
    if (!button) return;
    try {
      await removeDir(button.dataset.removeDir);
    } catch (error) {
      log(error.message);
      alert(error.message);
    }
  });

  profileTree.addEventListener("click", (event) => {
    const button = event.target.closest("[data-select-id]");
    if (!button) return;
    currentView().selectedProfileId = button.dataset.selectId;
    renderProfileDetail();
  });

  profileDetail.addEventListener("click", (event) => {
    const copyButton = event.target.closest("[data-copy-path]");
    if (copyButton) {
      copyPathToClipboard(copyButton.dataset.copyPath);
      return;
    }

    const button = event.target.closest("[data-open-id]");
    if (!button) return;
    openProfile(button.dataset.openId);
  });

  scanBtn.addEventListener("click", scanProfiles);
  compareBtn.addEventListener("click", compareTabs);
  compareTabSelect.addEventListener("focus", () => {
    openCompareOptions(matchingCompareTabs(state.tabs, state.activeTabId, ""));
  });
  compareTabSelect.addEventListener("input", () => {
    // 文本变化后必须重新选择候选项，避免沿用与当前文字不一致的页签 ID。
    state.compareTabId = "";
    updateCompareAvailability();
    openCompareOptions(matchingCompareTabs(state.tabs, state.activeTabId, compareTabSelect.value));
  });
  compareTabSelect.addEventListener("keydown", (event) => {
    const options = Array.from(compareTabOptions.querySelectorAll("[role='option']"));
    if (event.key === "Escape") {
      closeCompareOptions();
      return;
    }
    if (event.key === "Enter") {
      if (compareTabOptions.hidden || activeCompareOptionIndex < 0) return;
      event.preventDefault();
      selectCompareTab(options[activeCompareOptionIndex]?.dataset.compareTabId || "");
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    if (compareTabOptions.hidden) {
      openCompareOptions(matchingCompareTabs(state.tabs, state.activeTabId, compareTabSelect.value));
      return;
    }
    if (options.length === 0) return;
    const direction = event.key === "ArrowDown" ? 1 : -1;
    activeCompareOptionIndex = (activeCompareOptionIndex + direction + options.length) % options.length;
    syncActiveCompareOption();
  });
  compareTabOptions.addEventListener("mousedown", (event) => event.preventDefault());
  compareTabOptions.addEventListener("click", (event) => {
    const option = event.target.closest("[data-compare-tab-id]");
    if (!option) return;
    selectCompareTab(option.dataset.compareTabId);
  });
  browserDocument.addEventListener("click", (event) => {
    if (!event.target.closest(".compare-combobox")) closeCompareOptions();
  });
  chooseDirBtn.addEventListener("click", chooseDir);
  for (const definition of tabFilterFields) {
    const select = browserDocument?.querySelector(`#${definition.selectId}`);
    if (!select) continue;
    select.addEventListener("change", () => {
      state.tabFilters[definition.key] = select.value;
      storeTabFilters();
      renderTabs();
    });
  }
  taskPresetFilter?.addEventListener("change", () => {
    state.tabFilters.preset = taskPresetFilter.value;
    storeTabFilters();
    renderTabs();
  });
  clearTabFiltersBtn?.addEventListener("click", clearTabFilters);
  clearSessionsBtn.addEventListener("click", clearSessions);
  sortNameBtn.addEventListener("click", () => toggleSort("name"));
  sortSizeBtn.addEventListener("click", () => toggleSort("size"));
  filterInput.addEventListener("input", () => {
    currentView().filter = filterInput.value;
    applyProfileSearch();
  });

  // 从分析服务页面切回时刷新预设列表，新增预设无需刷新整个页面。
  let lastPresetRefreshAt = 0;
  browserWindow?.addEventListener("focus", () => {
    if (Date.now() - lastPresetRefreshAt < 5000) return;
    lastPresetRefreshAt = Date.now();
    loadTaskPresets();
  });

  loadTabs()
    .then(loadActiveTabData)
    .catch((error) => log(error.message));
  renderProfiles();
  renderSessions();
}

function initSidebarResize() {
  if (!shell || !tabsPanel) return;

  let latestWidth = applySidebarWidth(loadStoredSidebarWidth() || currentSidebarWidth());
  let latestLeftExtra = applySidebarLeftExtra(loadStoredSidebarLeftExtra());

  if (sidebarResizeHandleRight) {
    sidebarResizeHandleRight.setAttribute("aria-valuemin", String(sidebarWidthMin));
    sidebarResizeHandleRight.setAttribute("aria-valuemax", String(sidebarWidthMax));
    let draggingRight = false;
    let startX = 0;
    let startWidth = latestWidth;

    sidebarResizeHandleRight.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      draggingRight = true;
      startX = event.clientX;
      startWidth = currentSidebarWidth();
      latestWidth = startWidth;
      browserDocument.body.classList.add("resizing-sidebar");
      sidebarResizeHandleRight.setPointerCapture?.(event.pointerId);
    });

    sidebarResizeHandleRight.addEventListener("pointermove", (event) => {
      if (!draggingRight) return;
      latestWidth = applySidebarWidth(startWidth + event.clientX - startX);
    });

    const finishRightDrag = (event) => {
      if (!draggingRight) return;
      draggingRight = false;
      browserDocument.body.classList.remove("resizing-sidebar");
      sidebarResizeHandleRight.releasePointerCapture?.(event.pointerId);
      latestWidth = applySidebarWidth(latestWidth);
      storeSidebarWidth(latestWidth);
    };

    sidebarResizeHandleRight.addEventListener("pointerup", finishRightDrag);
    sidebarResizeHandleRight.addEventListener("pointercancel", finishRightDrag);
    sidebarResizeHandleRight.addEventListener("keydown", (event) => {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      event.preventDefault();
      const delta = event.shiftKey ? 30 : 10;
      const direction = event.key === "ArrowRight" ? 1 : -1;
      latestWidth = applySidebarWidth(currentSidebarWidth() + direction * delta);
      storeSidebarWidth(latestWidth);
    });
  }

  if (sidebarResizeHandleLeft) {
    sidebarResizeHandleLeft.setAttribute("aria-valuemin", "0");
    sidebarResizeHandleLeft.setAttribute("aria-valuemax", String(sidebarLeftExtraMax));
    let draggingLeft = false;
    let startX = 0;
    let startLeftExtra = latestLeftExtra;

    sidebarResizeHandleLeft.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      draggingLeft = true;
      startX = event.clientX;
      startLeftExtra = currentSidebarLeftExtra();
      latestLeftExtra = startLeftExtra;
      browserDocument.body.classList.add("resizing-sidebar");
      sidebarResizeHandleLeft.setPointerCapture?.(event.pointerId);
    });

    sidebarResizeHandleLeft.addEventListener("pointermove", (event) => {
      if (!draggingLeft) return;
      latestLeftExtra = applySidebarLeftExtra(startLeftExtra + startX - event.clientX);
    });

    const finishLeftDrag = (event) => {
      if (!draggingLeft) return;
      draggingLeft = false;
      browserDocument.body.classList.remove("resizing-sidebar");
      sidebarResizeHandleLeft.releasePointerCapture?.(event.pointerId);
      latestLeftExtra = applySidebarLeftExtra(latestLeftExtra);
      storeSidebarLeftExtra(latestLeftExtra);
    };

    sidebarResizeHandleLeft.addEventListener("pointerup", finishLeftDrag);
    sidebarResizeHandleLeft.addEventListener("pointercancel", finishLeftDrag);
    sidebarResizeHandleLeft.addEventListener("keydown", (event) => {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      event.preventDefault();
      const delta = event.shiftKey ? 30 : 10;
      const direction = event.key === "ArrowLeft" ? 1 : -1;
      latestLeftExtra = applySidebarLeftExtra(currentSidebarLeftExtra() + direction * delta);
      storeSidebarLeftExtra(latestLeftExtra);
    });
  }

  browserWindow?.addEventListener("resize", () => {
    latestWidth = applySidebarWidth(loadStoredSidebarWidth() || currentSidebarWidth());
    latestLeftExtra = applySidebarLeftExtra(loadStoredSidebarLeftExtra());
  });
}

function formatSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB"];
  let value = bytes / 1024;
  for (const unit of units) {
    if (value < 1024) return `${value.toFixed(1)} ${unit}`;
    value /= 1024;
  }
  return `${value.toFixed(1)} TB`;
}

function formatTime(value) {
  if (!value) return "-";
  return new Date(value).toLocaleString();
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

if (browserDocument) {
  boot();
}

if (typeof module !== "undefined") {
  module.exports = {
    buildProfileTree,
    clampSidebarLeftExtra,
    clampSidebarWidth,
    nextTabIdAfterDelete,
    nextSort,
    pathWithTab,
    profileMatchesFilter,
    matchingCompareTabs,
    filterTabs,
    tabFilterSearchText,
    tabMatchesPreset,
    uniqueTabMetadataValues,
    parseStoredTabFilters,
    parseStoredTabFiltersCollapsed,
    renderManifestWarnings,
    sortProfileList,
    tabDisplayName,
  };
}
