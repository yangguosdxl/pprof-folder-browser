const test = require("node:test");
const assert = require("node:assert/strict");

const {
  buildProfileTree,
  clampSidebarLeftExtra,
  clampSidebarWidth,
  nextSort,
  nextTabIdAfterDelete,
  matchingCompareTabs,
  filterTabs,
  tabFilterSearchText,
  tabMatchesPreset,
  uniqueTabMetadataValues,
  parseStoredTabFilters,
  parseStoredTabFiltersCollapsed,
  pathWithTab,
  profileMatchesFilter,
  renderManifestWarnings,
  sortProfileList,
  tabDisplayName,
} = require("../web/app.js");

test("文件名排序按名称升序并使用路径兜底", () => {
  const profiles = [
    { name: "heap.pprof", path: "D:/b/heap.pprof", size: 30 },
    { name: "allocs.pprof", path: "D:/a/allocs.pprof", size: 10 },
    { name: "heap.pprof", path: "D:/a/heap.pprof", size: 20 },
  ];

  const sorted = sortProfileList(profiles, { field: "name", direction: "asc" });

  assert.deepEqual(
    sorted.map((profile) => profile.path),
    ["D:/a/allocs.pprof", "D:/a/heap.pprof", "D:/b/heap.pprof"],
  );
});

test("大小排序支持降序", () => {
  const profiles = [
    { name: "small.pprof", path: "D:/small.pprof", size: 10 },
    { name: "large.pprof", path: "D:/large.pprof", size: 100 },
    { name: "middle.pprof", path: "D:/middle.pprof", size: 50 },
  ];

  const sorted = sortProfileList(profiles, { field: "size", direction: "desc" });

  assert.deepEqual(
    sorted.map((profile) => profile.name),
    ["large.pprof", "middle.pprof", "small.pprof"],
  );
});

test("重复点击同一排序字段会切换方向", () => {
  assert.deepEqual(nextSort({ field: "", direction: "asc" }, "name"), {
    field: "name",
    direction: "asc",
  });
  assert.deepEqual(nextSort({ field: "name", direction: "asc" }, "name"), {
    field: "name",
    direction: "desc",
  });
  assert.deepEqual(nextSort({ field: "name", direction: "desc" }, "size"), {
    field: "size",
    direction: "asc",
  });
});

test("接口路径会追加当前页签 ID", () => {
  assert.equal(pathWithTab("/api/dirs", "tab-2"), "/api/dirs?tabId=tab-2");
  assert.equal(pathWithTab("/api/dirs?path=D%3A%2Fprofiles", "tab-2"), "/api/dirs?path=D%3A%2Fprofiles&tabId=tab-2");
});

test("删除页签后选择合理的活动页签", () => {
  const tabs = [{ id: "tab-1" }, { id: "tab-2" }, { id: "tab-3" }];

  assert.equal(nextTabIdAfterDelete(tabs, "tab-2", "tab-2"), "tab-3");
  assert.equal(nextTabIdAfterDelete(tabs, "tab-3", "tab-3"), "tab-2");
  assert.equal(nextTabIdAfterDelete(tabs, "tab-1", "tab-2"), "tab-1");
});

test("页签栏宽度会被限制在可用范围内", () => {
  assert.equal(clampSidebarWidth(80, 1000), 160);
  assert.equal(clampSidebarWidth(260, 1000), 260);
  assert.equal(clampSidebarWidth(500, 1000), 420);
  assert.equal(clampSidebarWidth(500, 700), 340);
  assert.equal(clampSidebarLeftExtra(-20, 200), 0);
  assert.equal(clampSidebarLeftExtra(120, 200), 120);
  assert.equal(clampSidebarLeftExtra(300, 200), 200);
  assert.equal(clampSidebarLeftExtra(300, 400), 260);
});

test("扫描结果会按目录层级构造成树", () => {
  const profiles = [
    {
      id: "cpu",
      name: "cpu.pprof",
      path: "D:\\profiles\\service-a\\cpu.pprof",
      dir: "D:\\profiles",
      size: 10,
    },
    {
      id: "heap",
      name: "heap.pprof",
      path: "D:\\profiles\\service-a\\nested\\heap.pprof",
      dir: "D:\\profiles",
      size: 20,
    },
  ];

  const tree = buildProfileTree(profiles, ["D:\\profiles"], { field: "name", direction: "asc" });

  assert.equal(tree.length, 1);
  assert.equal(tree[0].text, "profiles");
  assert.equal(tree[0].children[0].text, "service-a");
  assert.equal(tree[0].children[0].children[0].text, "nested");
  assert.equal(tree[0].children[0].children[1].text, "cpu.pprof");
  assert.equal(tree[0].children[0].children[1].data.profile.id, "cpu");
});

test("过滤会匹配文件名和路径", () => {
  const profile = {
    name: "heap.pprof",
    path: "D:/profiles/service-a/heap.pprof",
    dir: "D:/profiles",
  };

  assert.equal(profileMatchesFilter(profile, "service-a"), true);
  assert.equal(profileMatchesFilter(profile, "mutex"), false);
});

test("对比页签支持忽略大小写的关键字包含匹配", () => {
  const tabs = [
    { id: "tab-1", name: "当前页签" },
    { id: "tab-2", name: "Baseline CPU" },
    { id: "tab-3", name: "候选 Heap" },
  ];

  assert.deepEqual(
    matchingCompareTabs(tabs, "tab-1", "LINE").map((tab) => tab.id),
    ["tab-2"],
  );
  assert.deepEqual(
    matchingCompareTabs(tabs, "tab-1", "候选").map((tab) => tab.id),
    ["tab-3"],
  );
  assert.deepEqual(
    matchingCompareTabs(tabs, "tab-1", "").map((tab) => tab.id),
    ["tab-2", "tab-3"],
  );
});

test("全部任务参数筛选使用且关系", () => {
  const tabs = [
    {
      id: "tab-1",
      deviceModels: ["Pixel 6"],
      deviceTiers: ["2"],
      deviceSerials: ["SER-A"],
      features: ["managed"],
      flows: ["enter_game"],
      forceAllFlows: ["false"],
      forceLowMemoryModes: ["true"],
      runAnalysis: ["true"],
      jobNames: ["每日任务"],
    },
    { id: "tab-2", deviceModels: ["Pixel 6"], jobNames: ["手动任务"] },
    { id: "tab-3", deviceModels: ["Mate 60"], jobNames: ["每日任务"] },
    { id: "tab-4", deviceModels: [], jobNames: [], manifestWarnings: ["缺少清单"] },
  ];

  assert.deepEqual(
    filterTabs(tabs, { deviceModel: "Pixel 6", jobName: "每日任务" }, []).map((tab) => tab.id),
    ["tab-1"],
  );
  assert.deepEqual(
    filterTabs(
      tabs,
      {
        deviceTier: "2",
        deviceSerial: "SER-A",
        feature: "managed",
        flow: "enter_game",
        forceLowMemoryMode: "true",
        forceAllFlows: "false",
      },
      [],
    ).map((tab) => tab.id),
    ["tab-1"],
  );
  assert.deepEqual(
    filterTabs(tabs, {}, []).map((tab) => tab.id),
    ["tab-1", "tab-2", "tab-3", "tab-4"],
  );
  // 字段缺失的页签在选中具体条件后自然不匹配。
  assert.deepEqual(filterTabs(tabs, { deviceTier: "3" }, []).map((tab) => tab.id), []);
});

test("预设筛选按预设参数匹配任务页签", () => {
  const preset = {
    name: "OnePlus9 低内存",
    deviceTier: 3,
    deviceModel: "OnePlus9",
    deviceSerial: "",
    feature: "performance",
    flow: "enter_game",
    forceLowMemoryMode: true,
    forceAllFlows: false,
    runAnalysis: true,
  };
  const tabs = [
    {
      id: "tab-1",
      deviceTiers: ["3"],
      deviceModels: ["LE2117", "OnePlus9"],
      features: ["performance"],
      flows: ["enter_game"],
      forceLowMemoryModes: ["true"],
      forceAllFlows: ["false"],
      runAnalysis: ["true"],
    },
    {
      id: "tab-2",
      deviceTiers: ["3"],
      deviceModels: ["OnePlus9"],
      features: ["performance"],
      flows: ["enter_game"],
      forceLowMemoryModes: ["false"],
      forceAllFlows: ["false"],
      runAnalysis: ["true"],
    },
  ];

  assert.equal(tabMatchesPreset(tabs[0], preset), true);
  assert.equal(tabMatchesPreset(tabs[1], preset), false);
  assert.deepEqual(
    filterTabs(tabs, { preset: preset.name }, [preset]).map((tab) => tab.id),
    ["tab-1"],
  );
});

test("右侧过滤文本包含任务参数、开关标签和匹配的预设名", () => {
  const preset = {
    name: "低内存任务",
    deviceTier: 3,
    deviceModel: "OnePlus9",
    feature: "performance",
    flow: "enter_game",
    forceLowMemoryMode: true,
    forceAllFlows: false,
    runAnalysis: true,
  };
  const tab = {
    name: "12.22 managed",
    deviceTiers: ["3"],
    deviceModels: ["LE2117", "OnePlus9"],
    deviceSerials: ["SER-A"],
    features: ["performance"],
    flows: ["enter_game"],
    forceLowMemoryModes: ["true"],
    forceAllFlows: ["false"],
    runAnalysis: ["true"],
    jobNames: ["Profiler"],
  };
  const text = tabFilterSearchText(tab, [preset]);

  assert.match(text, /3 档/);
  assert.match(text, /OnePlus9/);
  assert.match(text, /SER-A/);
  assert.match(text, /performance/);
  assert.match(text, /强制低内存/);
  assert.match(text, /低内存任务/);

  const profile = { name: "heap.pprof", path: "D:/profiles/heap.pprof", dir: "D:/profiles" };
  assert.equal(profileMatchesFilter(profile, "低内存任务", text), true);
  assert.equal(profileMatchesFilter(profile, "不存在的参数", text), false);
});

test("开关类筛选固定提供两个选项且强制低内存使用开关标签", () => {
  const tabs = [
    { id: "tab-1", forceLowMemoryModes: ["false"], forceAllFlows: ["false"] },
  ];
  const lowMemory = {
    key: "forceLowMemoryMode",
    field: "forceLowMemoryModes",
    optionLabels: { true: "开", false: "关" },
    valueOrder: ["true", "false"],
  };
  const forceAll = { key: "forceAllFlows", field: "forceAllFlows", valueOrder: ["true", "false"] };

  const lowMemoryValues = uniqueTabMetadataValues(tabs, lowMemory);
  assert.deepEqual(lowMemoryValues, ["true", "false"]);
  assert.equal(lowMemory.optionLabels[lowMemoryValues[0]], "开");
  assert.equal(lowMemory.optionLabels[lowMemoryValues[1]], "关");
  assert.deepEqual(uniqueTabMetadataValues(tabs, forceAll), ["true", "false"]);
});

test("刷新页面时可恢复有效筛选值并忽略非法存储", () => {
  const restored = parseStoredTabFilters(
    JSON.stringify({ preset: "OnePlus9 低内存", deviceModel: "OnePlus9", forceLowMemoryMode: "true", ignored: "x" }),
    ["preset", "deviceModel", "forceLowMemoryMode", "deviceTier"],
  );
  assert.deepEqual(restored, {
    preset: "OnePlus9 低内存",
    deviceModel: "OnePlus9",
    forceLowMemoryMode: "true",
  });
  assert.equal(parseStoredTabFilters("", ["deviceModel"]), null);
  assert.equal(parseStoredTabFilters("{bad-json", ["deviceModel"]), null);
  assert.equal(parseStoredTabFilters("[]", ["deviceModel"]), null);
  assert.equal(parseStoredTabFilters(JSON.stringify({ deviceModel: "", preset: "" }), ["deviceModel", "preset"]), null);
});

test("筛选栏收起状态可从本地存储恢复", () => {
  assert.equal(parseStoredTabFiltersCollapsed("1"), true);
  assert.equal(parseStoredTabFiltersCollapsed("true"), true);
  assert.equal(parseStoredTabFiltersCollapsed("0"), false);
  assert.equal(parseStoredTabFiltersCollapsed(null), false);
});

test("存在清单警告时页签名前显示星号并生成右侧警告", () => {
  const warnedTab = {
    name: "登录性能",
    manifestWarnings: ["清单缺少字段 jobName：D:/run/run_manifest.json"],
  };

  assert.equal(tabDisplayName(warnedTab), "*登录性能");
  assert.equal(tabDisplayName({ name: "正常页签", manifestWarnings: [] }), "正常页签");
  assert.match(renderManifestWarnings(warnedTab), /清单警告/);
  assert.match(renderManifestWarnings(warnedTab), /清单缺少字段 jobName/);
  assert.equal(renderManifestWarnings({ manifestWarnings: [] }), "");
});
