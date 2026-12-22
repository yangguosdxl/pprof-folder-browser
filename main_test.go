package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

type selectDirResponse struct {
	Path     string `json:"path"`
	Canceled bool   `json:"canceled"`
}

func Test页签列表按加入时间倒序返回且全局清理跨页签生效(t *testing.T) {
	state := newAppState()
	older := state.tabs[0]
	older.CreatedAt = time.Now().Add(-time.Hour)
	newer := newBrowserTab("tab-2", "新页签")
	newer.CreatedAt = time.Now()
	state.tabs = append(state.tabs, newer)
	newer.Sessions["session"] = &pprofSession{ID: "session", Cmd: &exec.Cmd{}}

	list := httptest.NewRecorder()
	state.handleListTabs(list, httptest.NewRequest(http.MethodGet, "/api/tabs", nil))
	var response tabsResponse
	if err := json.NewDecoder(list.Body).Decode(&response); err != nil {
		t.Fatal(err)
	}
	if len(response.Tabs) != 2 || response.Tabs[0].ID != newer.ID {
		t.Fatalf("页签顺序 = %#v，期望最新页签在首位", response.Tabs)
	}
	if response.ActiveTabID != newer.ID {
		t.Fatalf("活动页签 = %q，期望 %q", response.ActiveTabID, newer.ID)
	}

	originalKillProcessTree := killProcessTree
	killProcessTree = func(*exec.Cmd) error { return nil }
	defer func() { killProcessTree = originalKillProcessTree }()
	clear := httptest.NewRecorder()
	state.handleClearSessions(clear, httptest.NewRequest(http.MethodDelete, "/api/sessions", nil))
	if clear.Code != http.StatusOK || len(newer.Sessions) != 0 {
		t.Fatalf("全局清理状态码 = %d，会话数 = %d", clear.Code, len(newer.Sessions))
	}
}

type clearSessionsResponse struct {
	Cleared int `json:"cleared"`
}

type tabsResponse struct {
	Tabs        []tabSummary `json:"tabs"`
	ActiveTabID string       `json:"activeTabId"`
}

type tabResponse struct {
	Tab tabSummary `json:"tab"`
}

type dirsResponse struct {
	Dirs []string `json:"dirs"`
}

type profilesResponse struct {
	Profiles []profileFile `json:"profiles"`
	Count    int           `json:"count"`
}

func Test默认会创建一个页签(t *testing.T) {
	state := newAppState()

	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodGet, "/api/tabs", nil)
	state.handleListTabs(recorder, request)

	if recorder.Code != http.StatusOK {
		t.Fatalf("状态码 = %d，期望 %d，响应：%s", recorder.Code, http.StatusOK, recorder.Body.String())
	}

	var response tabsResponse
	if err := json.NewDecoder(recorder.Body).Decode(&response); err != nil {
		t.Fatalf("解析页签列表响应失败：%v", err)
	}
	if len(response.Tabs) != 1 {
		t.Fatalf("页签数量 = %d，期望 1", len(response.Tabs))
	}
	if response.ActiveTabID != response.Tabs[0].ID {
		t.Fatalf("activeTabId = %q，期望 %q", response.ActiveTabID, response.Tabs[0].ID)
	}
	if response.Tabs[0].Name != "页签 1" {
		t.Fatalf("默认页签名称 = %q，期望 %q", response.Tabs[0].Name, "页签 1")
	}
}

func Test默认监听零地址(t *testing.T) {
	t.Setenv(listenAddrEnv, "")

	if listenAddr() != "0.0.0.0:18080" {
		t.Fatalf("listenAddr = %q，期望 %q", listenAddr(), "0.0.0.0:18080")
	}
}

func Test监听地址支持环境变量覆盖(t *testing.T) {
	t.Setenv(listenAddrEnv, "0.0.0.0:18081")

	if listenAddr() != "0.0.0.0:18081" {
		t.Fatalf("listenAddr = %q，期望 %q", listenAddr(), "0.0.0.0:18081")
	}
}

func Test可以新增页签并保存改名到服务器状态(t *testing.T) {
	state := newAppState()

	createRecorder := httptest.NewRecorder()
	createRequest := httptest.NewRequest(http.MethodPost, "/api/tabs", strings.NewReader(`{}`))
	state.handleCreateTab(createRecorder, createRequest)

	if createRecorder.Code != http.StatusCreated {
		t.Fatalf("创建页签状态码 = %d，期望 %d，响应：%s", createRecorder.Code, http.StatusCreated, createRecorder.Body.String())
	}

	var created tabResponse
	if err := json.NewDecoder(createRecorder.Body).Decode(&created); err != nil {
		t.Fatalf("解析创建页签响应失败：%v", err)
	}
	if created.Tab.Name != "页签 2" {
		t.Fatalf("新增页签名称 = %q，期望 %q", created.Tab.Name, "页签 2")
	}

	body, err := json.Marshal(renameTabRequest{ID: created.Tab.ID, Name: "线上 CPU"})
	if err != nil {
		t.Fatalf("序列化改名请求失败：%v", err)
	}
	renameRecorder := httptest.NewRecorder()
	renameRequest := httptest.NewRequest(http.MethodPatch, "/api/tabs", bytes.NewReader(body))
	state.handleRenameTab(renameRecorder, renameRequest)

	if renameRecorder.Code != http.StatusOK {
		t.Fatalf("改名状态码 = %d，期望 %d，响应：%s", renameRecorder.Code, http.StatusOK, renameRecorder.Body.String())
	}

	listRecorder := httptest.NewRecorder()
	listRequest := httptest.NewRequest(http.MethodGet, "/api/tabs", nil)
	state.handleListTabs(listRecorder, listRequest)

	var listed tabsResponse
	if err := json.NewDecoder(listRecorder.Body).Decode(&listed); err != nil {
		t.Fatalf("解析页签列表响应失败：%v", err)
	}
	if len(listed.Tabs) != 2 {
		t.Fatalf("页签数量 = %d，期望 2", len(listed.Tabs))
	}
	if listed.Tabs[0].ID != created.Tab.ID || listed.Tabs[0].Name != "线上 CPU" {
		t.Fatalf("服务端保存的页签名 = %q，期望 %q", listed.Tabs[1].Name, "线上 CPU")
	}
}

func TestDeleteTabStopsItsPprofSessionsAndRemovesTab(t *testing.T) {
	state := newAppState()
	originalKillProcessTree := killProcessTree
	killed := 0
	killProcessTree = func(cmd *exec.Cmd) error {
		killed++
		return nil
	}
	defer func() {
		killProcessTree = originalKillProcessTree
	}()

	createRecorder := httptest.NewRecorder()
	state.handleCreateTab(createRecorder, httptest.NewRequest(http.MethodPost, "/api/tabs", strings.NewReader(`{}`)))
	if createRecorder.Code != http.StatusCreated {
		t.Fatalf("创建页签状态码 = %d，期望 %d，响应：%s", createRecorder.Code, http.StatusCreated, createRecorder.Body.String())
	}
	var created tabResponse
	if err := json.NewDecoder(createRecorder.Body).Decode(&created); err != nil {
		t.Fatalf("解析创建页签响应失败：%v", err)
	}

	tab, ok := state.findTabLocked(created.Tab.ID)
	if !ok {
		t.Fatalf("没有找到新建页签 %s", created.Tab.ID)
	}
	canceled := 0
	tab.Sessions["one"] = &pprofSession{
		ID:     "one",
		Cmd:    &exec.Cmd{},
		Cancel: func() { canceled++ },
	}
	tab.Sessions["two"] = &pprofSession{
		ID:     "two",
		Cmd:    &exec.Cmd{},
		Cancel: func() { canceled++ },
	}

	deleteRecorder := httptest.NewRecorder()
	state.handleDeleteTab(deleteRecorder, httptest.NewRequest(http.MethodDelete, "/api/tabs?tabId="+created.Tab.ID, nil))

	if deleteRecorder.Code != http.StatusOK {
		t.Fatalf("删除页签状态码 = %d，期望 %d，响应：%s", deleteRecorder.Code, http.StatusOK, deleteRecorder.Body.String())
	}

	var response struct {
		Tabs        []tabSummary `json:"tabs"`
		ActiveTabID string       `json:"activeTabId"`
		Cleared     int          `json:"cleared"`
	}
	if err := json.NewDecoder(deleteRecorder.Body).Decode(&response); err != nil {
		t.Fatalf("解析删除页签响应失败：%v", err)
	}
	if response.Cleared != 2 {
		t.Fatalf("cleared = %d，期望 2", response.Cleared)
	}
	if killed != 2 {
		t.Fatalf("结束进程树次数 = %d，期望 2", killed)
	}
	if canceled != 2 {
		t.Fatalf("取消次数 = %d，期望 2", canceled)
	}
	if len(response.Tabs) != 1 || response.Tabs[0].ID == created.Tab.ID {
		t.Fatalf("删除后的页签列表 = %#v，期望不包含 %q", response.Tabs, created.Tab.ID)
	}
	if response.ActiveTabID != response.Tabs[0].ID {
		t.Fatalf("activeTabId = %q，期望 %q", response.ActiveTabID, response.Tabs[0].ID)
	}
	if _, ok := state.findTabLocked(created.Tab.ID); ok {
		t.Fatalf("已删除页签 %s 仍存在", created.Tab.ID)
	}
}

func TestDeleteLastTabIsRejected(t *testing.T) {
	state := newAppState()

	recorder := httptest.NewRecorder()
	state.handleDeleteTab(recorder, httptest.NewRequest(http.MethodDelete, "/api/tabs?tabId=tab-1", nil))

	if recorder.Code != http.StatusBadRequest {
		t.Fatalf("删除最后一个页签状态码 = %d，期望 %d，响应：%s", recorder.Code, http.StatusBadRequest, recorder.Body.String())
	}
	if len(state.tabs) != 1 {
		t.Fatalf("页签数量 = %d，期望 1", len(state.tabs))
	}
}

func Test状态文件会在重启后恢复页签目录和扫描结果(t *testing.T) {
	storagePath := filepath.Join(t.TempDir(), "state.json")
	profileDir := t.TempDir()
	profilePath := filepath.Join(profileDir, "heap.pprof")
	if err := os.WriteFile(profilePath, []byte("profile"), 0o644); err != nil {
		t.Fatalf("创建测试 profile 文件失败：%v", err)
	}

	state, err := newAppStateWithStorage(storagePath)
	if err != nil {
		t.Fatalf("创建带持久化的状态失败：%v", err)
	}

	addBody, err := json.Marshal(addDirRequest{Path: profileDir})
	if err != nil {
		t.Fatalf("序列化添加目录请求失败：%v", err)
	}
	addRecorder := httptest.NewRecorder()
	state.handleAddDir(addRecorder, httptest.NewRequest(http.MethodPost, "/api/dirs", bytes.NewReader(addBody)))
	if addRecorder.Code != http.StatusCreated {
		t.Fatalf("添加目录状态码 = %d，期望 %d，响应：%s", addRecorder.Code, http.StatusCreated, addRecorder.Body.String())
	}

	scanRecorder := httptest.NewRecorder()
	state.handleScan(scanRecorder, httptest.NewRequest(http.MethodPost, "/api/scan", strings.NewReader(`{}`)))
	if scanRecorder.Code != http.StatusOK {
		t.Fatalf("扫描状态码 = %d，期望 %d，响应：%s", scanRecorder.Code, http.StatusOK, scanRecorder.Body.String())
	}

	createRecorder := httptest.NewRecorder()
	state.handleCreateTab(createRecorder, httptest.NewRequest(http.MethodPost, "/api/tabs", strings.NewReader(`{}`)))
	if createRecorder.Code != http.StatusCreated {
		t.Fatalf("创建页签状态码 = %d，期望 %d，响应：%s", createRecorder.Code, http.StatusCreated, createRecorder.Body.String())
	}
	var created tabResponse
	if err := json.NewDecoder(createRecorder.Body).Decode(&created); err != nil {
		t.Fatalf("解析创建页签响应失败：%v", err)
	}

	renameBody, err := json.Marshal(renameTabRequest{ID: created.Tab.ID, Name: "重启后保留"})
	if err != nil {
		t.Fatalf("序列化改名请求失败：%v", err)
	}
	renameRecorder := httptest.NewRecorder()
	state.handleRenameTab(renameRecorder, httptest.NewRequest(http.MethodPatch, "/api/tabs", bytes.NewReader(renameBody)))
	if renameRecorder.Code != http.StatusOK {
		t.Fatalf("改名状态码 = %d，期望 %d，响应：%s", renameRecorder.Code, http.StatusOK, renameRecorder.Body.String())
	}

	restored, err := newAppStateWithStorage(storagePath)
	if err != nil {
		t.Fatalf("读取持久化状态失败：%v", err)
	}

	listTabs := httptest.NewRecorder()
	restored.handleListTabs(listTabs, httptest.NewRequest(http.MethodGet, "/api/tabs", nil))
	var tabs tabsResponse
	if err := json.NewDecoder(listTabs.Body).Decode(&tabs); err != nil {
		t.Fatalf("解析恢复后的页签列表失败：%v", err)
	}
	if len(tabs.Tabs) != 2 {
		t.Fatalf("恢复后的页签数量 = %d，期望 2", len(tabs.Tabs))
	}
	if tabs.Tabs[0].Name != "重启后保留" {
		t.Fatalf("恢复后的第二个页签名 = %q，期望 %q", tabs.Tabs[1].Name, "重启后保留")
	}

	listDirs := httptest.NewRecorder()
	restored.handleListDirs(listDirs, httptest.NewRequest(http.MethodGet, "/api/dirs", nil))
	var dirs dirsResponse
	if err := json.NewDecoder(listDirs.Body).Decode(&dirs); err != nil {
		t.Fatalf("解析恢复后的目录列表失败：%v", err)
	}
	expectedDir, err := filepath.Abs(profileDir)
	if err != nil {
		t.Fatalf("计算测试目录绝对路径失败：%v", err)
	}
	if len(dirs.Dirs) != 1 || dirs.Dirs[0] != expectedDir {
		t.Fatalf("恢复后的目录 = %#v，期望只包含 %q", dirs.Dirs, expectedDir)
	}

	listProfiles := httptest.NewRecorder()
	restored.handleProfiles(listProfiles, httptest.NewRequest(http.MethodGet, "/api/profiles", nil))
	var profiles profilesResponse
	if err := json.NewDecoder(listProfiles.Body).Decode(&profiles); err != nil {
		t.Fatalf("解析恢复后的 profile 列表失败：%v", err)
	}
	expectedProfilePath, err := filepath.Abs(profilePath)
	if err != nil {
		t.Fatalf("计算测试 profile 绝对路径失败：%v", err)
	}
	if len(profiles.Profiles) != 1 || profiles.Profiles[0].Path != expectedProfilePath {
		t.Fatalf("恢复后的 profiles = %#v，期望只包含 %q", profiles.Profiles, expectedProfilePath)
	}

	nextTab := httptest.NewRecorder()
	restored.handleCreateTab(nextTab, httptest.NewRequest(http.MethodPost, "/api/tabs", strings.NewReader(`{}`)))
	var next tabResponse
	if err := json.NewDecoder(nextTab.Body).Decode(&next); err != nil {
		t.Fatalf("解析恢复后新建页签响应失败：%v", err)
	}
	if next.Tab.ID != "tab-3" {
		t.Fatalf("恢复后新建页签 ID = %q，期望 %q", next.Tab.ID, "tab-3")
	}
}

func Test不同页签目录列表相互隔离(t *testing.T) {
	state := newAppState()
	firstDir := t.TempDir()
	secondDir := t.TempDir()

	createRecorder := httptest.NewRecorder()
	createRequest := httptest.NewRequest(http.MethodPost, "/api/tabs", strings.NewReader(`{}`))
	state.handleCreateTab(createRecorder, createRequest)
	var created tabResponse
	if err := json.NewDecoder(createRecorder.Body).Decode(&created); err != nil {
		t.Fatalf("解析创建页签响应失败：%v", err)
	}

	firstBody, err := json.Marshal(addDirRequest{Path: firstDir})
	if err != nil {
		t.Fatalf("序列化第一个目录请求失败：%v", err)
	}
	firstAdd := httptest.NewRecorder()
	state.handleAddDir(firstAdd, httptest.NewRequest(http.MethodPost, "/api/dirs", bytes.NewReader(firstBody)))
	if firstAdd.Code != http.StatusCreated {
		t.Fatalf("默认页签添加目录状态码 = %d，期望 %d，响应：%s", firstAdd.Code, http.StatusCreated, firstAdd.Body.String())
	}

	secondBody, err := json.Marshal(addDirRequest{Path: secondDir})
	if err != nil {
		t.Fatalf("序列化第二个目录请求失败：%v", err)
	}
	secondAdd := httptest.NewRecorder()
	secondRequest := httptest.NewRequest(http.MethodPost, "/api/dirs?tabId="+created.Tab.ID, bytes.NewReader(secondBody))
	state.handleAddDir(secondAdd, secondRequest)
	if secondAdd.Code != http.StatusCreated {
		t.Fatalf("第二页签添加目录状态码 = %d，期望 %d，响应：%s", secondAdd.Code, http.StatusCreated, secondAdd.Body.String())
	}

	defaultList := httptest.NewRecorder()
	state.handleListDirs(defaultList, httptest.NewRequest(http.MethodGet, "/api/dirs", nil))
	var defaultDirs struct {
		Dirs []string `json:"dirs"`
	}
	if err := json.NewDecoder(defaultList.Body).Decode(&defaultDirs); err != nil {
		t.Fatalf("解析默认页签目录响应失败：%v", err)
	}

	secondList := httptest.NewRecorder()
	state.handleListDirs(secondList, httptest.NewRequest(http.MethodGet, "/api/dirs?tabId="+created.Tab.ID, nil))
	var secondDirs struct {
		Dirs []string `json:"dirs"`
	}
	if err := json.NewDecoder(secondList.Body).Decode(&secondDirs); err != nil {
		t.Fatalf("解析第二页签目录响应失败：%v", err)
	}

	expectedFirst, err := filepath.Abs(firstDir)
	if err != nil {
		t.Fatalf("计算第一个目录绝对路径失败：%v", err)
	}
	expectedSecond, err := filepath.Abs(secondDir)
	if err != nil {
		t.Fatalf("计算第二个目录绝对路径失败：%v", err)
	}
	if len(defaultDirs.Dirs) != 1 || defaultDirs.Dirs[0] != expectedFirst {
		t.Fatalf("默认页签目录 = %#v，期望只包含 %q", defaultDirs.Dirs, expectedFirst)
	}
	if len(secondDirs.Dirs) != 1 || secondDirs.Dirs[0] != expectedSecond {
		t.Fatalf("第二页签目录 = %#v，期望只包含 %q", secondDirs.Dirs, expectedSecond)
	}
}

func Test选择目录接口成功返回规范化路径(t *testing.T) {
	dir := t.TempDir()
	state := newAppState()
	state.selectDir = func(context.Context) (string, error) {
		return dir, nil
	}

	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodPost, "/api/select-dir", nil)
	state.handleSelectDir(recorder, request)

	if recorder.Code != http.StatusOK {
		t.Fatalf("状态码 = %d，期望 %d，响应：%s", recorder.Code, http.StatusOK, recorder.Body.String())
	}

	var response selectDirResponse
	if err := json.NewDecoder(recorder.Body).Decode(&response); err != nil {
		t.Fatalf("解析响应失败：%v", err)
	}

	expected, err := filepath.Abs(dir)
	if err != nil {
		t.Fatalf("计算期望路径失败：%v", err)
	}
	if response.Path != expected {
		t.Fatalf("path = %q，期望 %q", response.Path, expected)
	}
	if response.Canceled {
		t.Fatal("canceled = true，期望 false")
	}
}

func Test选择目录接口取消选择不会报错(t *testing.T) {
	state := newAppState()
	state.selectDir = func(context.Context) (string, error) {
		return "", errDirSelectionCanceled
	}

	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodPost, "/api/select-dir", nil)
	state.handleSelectDir(recorder, request)

	if recorder.Code != http.StatusOK {
		t.Fatalf("状态码 = %d，期望 %d，响应：%s", recorder.Code, http.StatusOK, recorder.Body.String())
	}

	var response selectDirResponse
	if err := json.NewDecoder(recorder.Body).Decode(&response); err != nil {
		t.Fatalf("解析响应失败：%v", err)
	}
	if response.Path != "" {
		t.Fatalf("path = %q，期望空字符串", response.Path)
	}
	if !response.Canceled {
		t.Fatal("canceled = false，期望 true")
	}
}

func Test选择目录接口返回选择器错误(t *testing.T) {
	state := newAppState()
	state.selectDir = func(context.Context) (string, error) {
		return "", errors.New("窗口创建失败")
	}

	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodPost, "/api/select-dir", nil)
	state.handleSelectDir(recorder, request)

	if recorder.Code != http.StatusInternalServerError {
		t.Fatalf("状态码 = %d，期望 %d，响应：%s", recorder.Code, http.StatusInternalServerError, recorder.Body.String())
	}
	if !strings.Contains(recorder.Body.String(), "打开目录选择窗口失败") {
		t.Fatalf("错误响应未包含期望提示：%s", recorder.Body.String())
	}
}

func Test选择目录后可以继续添加目录(t *testing.T) {
	chosenDir := t.TempDir()
	state := newAppState()
	state.selectDir = func(context.Context) (string, error) {
		return chosenDir, nil
	}
	mux := http.NewServeMux()
	mux.HandleFunc("POST /api/select-dir", state.handleSelectDir)
	mux.HandleFunc("POST /api/dirs", state.handleAddDir)
	server := httptest.NewServer(mux)
	defer server.Close()

	selectResponse, err := http.Post(server.URL+"/api/select-dir", "application/json", nil)
	if err != nil {
		t.Fatalf("请求选择目录接口失败：%v", err)
	}
	defer selectResponse.Body.Close()
	if selectResponse.StatusCode != http.StatusOK {
		t.Fatalf("选择目录状态码 = %d，期望 %d", selectResponse.StatusCode, http.StatusOK)
	}

	var selected selectDirResponse
	if err := json.NewDecoder(selectResponse.Body).Decode(&selected); err != nil {
		t.Fatalf("解析选择目录响应失败：%v", err)
	}

	body, err := json.Marshal(addDirRequest{Path: selected.Path})
	if err != nil {
		t.Fatalf("序列化添加目录请求失败：%v", err)
	}
	addResponse, err := http.Post(server.URL+"/api/dirs", "application/json", bytes.NewReader(body))
	if err != nil {
		t.Fatalf("请求添加目录接口失败：%v", err)
	}
	defer addResponse.Body.Close()
	if addResponse.StatusCode != http.StatusCreated {
		t.Fatalf("添加目录状态码 = %d，期望 %d", addResponse.StatusCode, http.StatusCreated)
	}

	var added struct {
		Dirs []string `json:"dirs"`
	}
	if err := json.NewDecoder(addResponse.Body).Decode(&added); err != nil {
		t.Fatalf("解析添加目录响应失败：%v", err)
	}
	if len(added.Dirs) != 1 || added.Dirs[0] != selected.Path {
		t.Fatalf("目录列表 = %#v，期望只包含 %q", added.Dirs, selected.Path)
	}
}

func Test清除所有Pprof会话会取消进程并清空列表(t *testing.T) {
	state := newAppState()
	originalKillProcessTree := killProcessTree
	killed := 0
	killProcessTree = func(cmd *exec.Cmd) error {
		killed++
		return nil
	}
	defer func() {
		killProcessTree = originalKillProcessTree
	}()
	canceled := 0
	state.tabs[0].Sessions["one"] = &pprofSession{
		ID:     "one",
		Cmd:    &exec.Cmd{},
		Cancel: func() { canceled++ },
	}
	state.tabs[0].Sessions["two"] = &pprofSession{
		ID:     "two",
		Cmd:    &exec.Cmd{},
		Cancel: func() { canceled++ },
	}

	recorder := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodDelete, "/api/sessions", nil)
	state.handleClearSessions(recorder, request)

	if recorder.Code != http.StatusOK {
		t.Fatalf("状态码 = %d，期望 %d，响应：%s", recorder.Code, http.StatusOK, recorder.Body.String())
	}

	var response clearSessionsResponse
	if err := json.NewDecoder(recorder.Body).Decode(&response); err != nil {
		t.Fatalf("解析清除会话响应失败：%v", err)
	}
	if response.Cleared != 2 {
		t.Fatalf("cleared = %d，期望 2", response.Cleared)
	}
	if killed != 2 {
		t.Fatalf("结束进程树次数 = %d，期望 2", killed)
	}
	if canceled != 2 {
		t.Fatalf("取消次数 = %d，期望 2", canceled)
	}
	if len(state.tabs[0].Sessions) != 0 {
		t.Fatalf("剩余会话数 = %d，期望 0", len(state.tabs[0].Sessions))
	}
}

func TestStopPprofSessionKillsProcessTreeBeforeCancel(t *testing.T) {
	originalKillProcessTree := killProcessTree
	calls := make([]string, 0, 2)
	killProcessTree = func(cmd *exec.Cmd) error {
		calls = append(calls, "kill")
		return nil
	}
	defer func() {
		killProcessTree = originalKillProcessTree
	}()

	stopPprofSession(&pprofSession{
		Cmd: &exec.Cmd{},
		Cancel: func() {
			calls = append(calls, "cancel")
		},
	})

	if got := strings.Join(calls, ","); got != "kill,cancel" {
		t.Fatalf("调用顺序 = %s，期望 kill,cancel", got)
	}
}

func Test清除Pprof会话接口链路可刷新为空列表(t *testing.T) {
	state := newAppState()
	state.tabs[0].Sessions["active"] = &pprofSession{
		ID:     "active",
		URL:    "http://127.0.0.1:12345",
		Cmd:    &exec.Cmd{},
		Cancel: func() {},
	}

	mux := http.NewServeMux()
	mux.HandleFunc("DELETE /api/sessions", state.handleClearSessions)
	mux.HandleFunc("GET /api/sessions", state.handleSessions)
	server := httptest.NewServer(mux)
	defer server.Close()

	request, err := http.NewRequest(http.MethodDelete, server.URL+"/api/sessions", nil)
	if err != nil {
		t.Fatalf("创建清除会话请求失败：%v", err)
	}
	clearResponse, err := http.DefaultClient.Do(request)
	if err != nil {
		t.Fatalf("请求清除会话接口失败：%v", err)
	}
	defer clearResponse.Body.Close()
	if clearResponse.StatusCode != http.StatusOK {
		t.Fatalf("清除会话状态码 = %d，期望 %d", clearResponse.StatusCode, http.StatusOK)
	}

	var cleared clearSessionsResponse
	if err := json.NewDecoder(clearResponse.Body).Decode(&cleared); err != nil {
		t.Fatalf("解析清除会话响应失败：%v", err)
	}
	if cleared.Cleared != 1 {
		t.Fatalf("cleared = %d，期望 1", cleared.Cleared)
	}

	listResponse, err := http.Get(server.URL + "/api/sessions")
	if err != nil {
		t.Fatalf("请求会话列表接口失败：%v", err)
	}
	defer listResponse.Body.Close()
	if listResponse.StatusCode != http.StatusOK {
		t.Fatalf("会话列表状态码 = %d，期望 %d", listResponse.StatusCode, http.StatusOK)
	}

	var listed struct {
		Sessions []pprofSession `json:"sessions"`
	}
	if err := json.NewDecoder(listResponse.Body).Decode(&listed); err != nil {
		t.Fatalf("解析会话列表响应失败：%v", err)
	}
	if len(listed.Sessions) != 0 {
		t.Fatalf("会话列表数量 = %d，期望 0", len(listed.Sessions))
	}
}

func TestPprof启动参数禁用自动打开浏览器(t *testing.T) {
	args := pprofCommandArgs(38080, `D:\profiles\heap.pprof`)

	expected := []string{
		"tool",
		"pprof",
		"-http=0.0.0.0:38080",
		"-no_browser",
		`D:\profiles\heap.pprof`,
	}
	if strings.Join(args, "\n") != strings.Join(expected, "\n") {
		t.Fatalf("pprof 启动参数 = %#v，期望 %#v", args, expected)
	}
}

func TestLooksLikeProfile识别gzip产物(t *testing.T) {
	for _, name := range []string{
		"summary.pprof.gz", "managed_alloc.pprof.gz",
		"unityobjects_root_memory.pprof.gz", "heap_analyze/summary.pprof.gz",
	} {
		if !looksLikeProfile(filepath.FromSlash(name)) {
			t.Fatalf("%s 应识别为 profile", name)
		}
	}
}

func TestUnityObjects新版与历史Profile均使用原始栈和默认指标(t *testing.T) {
	for _, name := range []string{
		"unityobjects_root_memory.pprof.gz", "unityobjects_root_count.pprof.gz", "unityobjects_assetlog.pprof.gz",
		"unityobjects_root_memory.pprof", "unityobjects_root_count.pprof", "unityobjects_assetlog.pprof",
		"unityobjects_instance_memory.pprof", "unityobjects_instance_count.pprof", "unityobjects_resources.pprof",
	} {
		t.Run(name, func(t *testing.T) {
			path := filepath.Join(t.TempDir(), name)
			args := pprofCommandArgs(38080, path)
			expected := []string{"tool", "pprof", "-http=0.0.0.0:38080", "-no_browser", path}
			if strings.Join(args, "\n") != strings.Join(expected, "\n") {
				t.Fatalf("浏览器不得覆盖 profile 的栈或默认指标：%#v", args)
			}
		})
	}
}

func TestPprof页面URL使用当前请求Host(t *testing.T) {
	request := httptest.NewRequest(http.MethodGet, "http://192.168.1.10:18080/api/sessions", nil)
	url := pprofWebURL(publicHostFromRequest(request), 38080)

	if url != "http://192.168.1.10:38080" {
		t.Fatalf("pprof URL = %q，期望 %q", url, "http://192.168.1.10:38080")
	}
}

func TestPprof页面URL遇到零地址时回退本机地址(t *testing.T) {
	request := httptest.NewRequest(http.MethodGet, "/api/sessions", nil)
	request.Host = "0.0.0.0:18080"
	url := pprofWebURL(publicHostFromRequest(request), 38080)

	if url != "http://127.0.0.1:38080" {
		t.Fatalf("pprof URL = %q，期望 %q", url, "http://127.0.0.1:38080")
	}
}

func useWorkingDirectory(t *testing.T, dir string) {
	t.Helper()
	current, err := os.Getwd()
	if err != nil {
		t.Fatalf("get working directory: %v", err)
	}
	if err := os.Chdir(dir); err != nil {
		t.Fatalf("change working directory: %v", err)
	}
	t.Cleanup(func() {
		if err := os.Chdir(current); err != nil {
			t.Errorf("restore working directory: %v", err)
		}
	})
}

func TestCompareTabsWritesDiffsOverExistingResultAndCreatesResultTab(t *testing.T) {
	workDir := t.TempDir()
	useWorkingDirectory(t, workDir)

	state := newAppState()
	state.tabs[0].Name = "baseline"
	state.tabs[0].Profiles = []profileFile{
		{Name: "cpu.pprof", Path: filepath.Join(workDir, "baseline", "cpu.pprof")},
		{Name: "heap.pprof", Path: filepath.Join(workDir, "baseline", "heap.pprof")},
	}
	second := newBrowserTab("tab-2", "candidate")
	second.Profiles = []profileFile{
		{Name: "cpu.pprof", Path: filepath.Join(workDir, "candidate", "cpu.pprof")},
		{Name: "heap.pprof", Path: filepath.Join(workDir, "candidate", "heap.pprof")},
	}
	state.tabs = append(state.tabs, second)
	state.nextTabNumber = 3

	expectedOutputDir := filepath.Join(workDir, diffResultDirName, "baseline vs candidate")
	if err := os.MkdirAll(expectedOutputDir, 0o755); err != nil {
		t.Fatalf("create existing result directory: %v", err)
	}
	oldFile := filepath.Join(expectedOutputDir, "old.pprof")
	if err := os.WriteFile(oldFile, []byte("old"), 0o644); err != nil {
		t.Fatalf("write old result: %v", err)
	}

	originalRunPprofDiff := runPprofDiff
	t.Cleanup(func() { runPprofDiff = originalRunPprofDiff })
	type call struct {
		base   string
		target string
	}
	calls := make([]call, 0)
	runPprofDiff = func(_ context.Context, base string, target string, output string) error {
		calls = append(calls, call{base: base, target: target})
		return os.WriteFile(output, []byte(base+"->"+target), 0o644)
	}

	body, err := json.Marshal(compareProfilesRequest{FirstTabID: "tab-1", SecondTabID: "tab-2"})
	if err != nil {
		t.Fatalf("marshal compare request: %v", err)
	}
	recorder := httptest.NewRecorder()
	state.handleCompareProfiles(recorder, httptest.NewRequest(http.MethodPost, "/api/compare", bytes.NewReader(body)))

	if recorder.Code != http.StatusCreated {
		t.Fatalf("compare status = %d, want %d: %s", recorder.Code, http.StatusCreated, recorder.Body.String())
	}
	var response compareProfilesResponse
	if err := json.NewDecoder(recorder.Body).Decode(&response); err != nil {
		t.Fatalf("decode compare response: %v", err)
	}
	if response.OutputDir != expectedOutputDir {
		t.Fatalf("output directory = %q, want %q", response.OutputDir, expectedOutputDir)
	}
	if response.Compared != 2 {
		t.Fatalf("compared = %d, want 2", response.Compared)
	}
	if len(response.Warnings) != 0 {
		t.Fatalf("warnings = %#v, want none", response.Warnings)
	}
	if response.Tab.ID != "tab-3" || response.Tab.Name != "baseline vs candidate" {
		t.Fatalf("result tab = %#v", response.Tab)
	}
	if len(response.Profiles) != 2 {
		t.Fatalf("result profiles = %#v, want 2", response.Profiles)
	}
	if len(calls) != 2 {
		t.Fatalf("diff command calls = %#v, want 2", calls)
	}
	if calls[0].base != state.tabs[0].Profiles[0].Path || calls[0].target != second.Profiles[0].Path {
		t.Fatalf("first diff call = %#v", calls[0])
	}
	if calls[1].base != state.tabs[0].Profiles[1].Path || calls[1].target != second.Profiles[1].Path {
		t.Fatalf("second diff call = %#v", calls[1])
	}
	if _, err := os.Stat(oldFile); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("old result was not replaced: %v", err)
	}
	for _, name := range []string{"cpu.pprof", "heap.pprof"} {
		if _, err := os.Stat(filepath.Join(expectedOutputDir, name)); err != nil {
			t.Fatalf("missing diff output %q: %v", name, err)
		}
	}
	if len(state.tabs) != 3 || len(state.tabs[2].Dirs) != 1 || state.tabs[2].Dirs[0] != expectedOutputDir {
		t.Fatalf("result tab state = %#v", state.tabs)
	}
}

func TestCompareTabsSkipsDuplicateNamesAndReportsWarnings(t *testing.T) {
	workDir := t.TempDir()
	useWorkingDirectory(t, workDir)

	state := newAppState()
	state.tabs[0].Name = "baseline"
	state.tabs[0].Profiles = []profileFile{
		{Name: "cpu.pprof", Path: filepath.Join(workDir, "baseline", "one", "cpu.pprof")},
		{Name: "cpu.pprof", Path: filepath.Join(workDir, "baseline", "two", "cpu.pprof")},
		{Name: "heap.pprof", Path: filepath.Join(workDir, "baseline", "heap.pprof")},
	}
	second := newBrowserTab("tab-2", "candidate")
	second.Profiles = []profileFile{
		{Name: "cpu.pprof", Path: filepath.Join(workDir, "candidate", "cpu.pprof")},
		{Name: "heap.pprof", Path: filepath.Join(workDir, "candidate", "heap.pprof")},
	}
	state.tabs = append(state.tabs, second)
	state.nextTabNumber = 3

	originalRunPprofDiff := runPprofDiff
	t.Cleanup(func() { runPprofDiff = originalRunPprofDiff })
	calls := 0
	runPprofDiff = func(_ context.Context, _ string, _ string, output string) error {
		calls++
		return os.WriteFile(output, []byte("diff"), 0o644)
	}

	body, err := json.Marshal(compareProfilesRequest{FirstTabID: "tab-1", SecondTabID: "tab-2"})
	if err != nil {
		t.Fatalf("marshal compare request: %v", err)
	}
	recorder := httptest.NewRecorder()
	state.handleCompareProfiles(recorder, httptest.NewRequest(http.MethodPost, "/api/compare", bytes.NewReader(body)))

	if recorder.Code != http.StatusCreated {
		t.Fatalf("compare status = %d, want %d: %s", recorder.Code, http.StatusCreated, recorder.Body.String())
	}
	var response compareProfilesResponse
	if err := json.NewDecoder(recorder.Body).Decode(&response); err != nil {
		t.Fatalf("decode compare response: %v", err)
	}
	if response.Compared != 1 || calls != 1 {
		t.Fatalf("compared = %d, calls = %d, want 1", response.Compared, calls)
	}
	if len(response.Warnings) != 1 || !strings.Contains(response.Warnings[0], "cpu.pprof") {
		t.Fatalf("warnings = %#v", response.Warnings)
	}
	if _, err := os.Stat(filepath.Join(response.OutputDir, "heap.pprof")); err != nil {
		t.Fatalf("missing unique diff output: %v", err)
	}
	if _, err := os.Stat(filepath.Join(response.OutputDir, "cpu.pprof")); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("duplicate diff output should not exist: %v", err)
	}
}

func TestPprofDiffCommandArgs(t *testing.T) {
	args := pprofDiffCommandArgs(`D:\profiles\baseline.pprof`, `D:\profiles\candidate.pprof`)
	expected := []string{
		"tool",
		"pprof",
		"-proto",
		`-diff_base=D:\profiles\baseline.pprof`,
		`D:\profiles\candidate.pprof`,
	}
	if strings.Join(args, "\n") != strings.Join(expected, "\n") {
		t.Fatalf("diff args = %#v, want %#v", args, expected)
	}
}

func TestComparisonFolderNameSanitizesInvalidPathCharacters(t *testing.T) {
	if got := comparisonFolderName(`baseline: 1`, `candidate/2`); got != "baseline_ 1 vs candidate_2" {
		t.Fatalf("comparison folder = %q", got)
	}
}

func TestStaticPageIncludesCompareControls(t *testing.T) {
	recorder := httptest.NewRecorder()
	staticHandler().ServeHTTP(recorder, httptest.NewRequest(http.MethodGet, "/", nil))

	if recorder.Code != http.StatusOK {
		t.Fatalf("static page status = %d, want %d", recorder.Code, http.StatusOK)
	}
	body := recorder.Body.String()
	if !strings.Contains(body, `id="compareTabSelect"`) || !strings.Contains(body, `id="compareTabOptions"`) ||
		!strings.Contains(body, `role="combobox"`) || !strings.Contains(body, `id="compareBtn"`) {
		t.Fatalf("static page does not include compare controls")
	}
}

func Test静态页面包含页签机型和任务筛选栏(t *testing.T) {
	recorder := httptest.NewRecorder()
	staticHandler().ServeHTTP(recorder, httptest.NewRequest(http.MethodGet, "/", nil))

	if recorder.Code != http.StatusOK {
		t.Fatalf("静态页面状态码 = %d，期望 %d", recorder.Code, http.StatusOK)
	}
	body := recorder.Body.String()
	for _, id := range []string{
		`id="taskPresetFilter"`, `id="deviceTierFilter"`, `id="deviceModelFilter"`,
		`id="deviceSerialFilter"`, `id="featureFilter"`, `id="flowFilter"`,
		`id="forceLowMemoryModeFilter"`, `id="forceAllFlowsFilter"`,
		`id="jobNameFilter"`, `id="clearTabFiltersBtn"`,
		`id="toggleTabFiltersBtn"`, `id="tabFiltersContent"`,
	} {
		if !strings.Contains(body, id) {
			t.Fatalf("静态页面缺少筛选控件 %s", id)
		}
	}
}

func Test清单警告位于已打开区域和日志之间(t *testing.T) {
	recorder := httptest.NewRecorder()
	staticHandler().ServeHTTP(recorder, httptest.NewRequest(http.MethodGet, "/", nil))

	body := recorder.Body.String()
	sessionsIndex := strings.Index(body, `class="sessions"`)
	warningsIndex := strings.Index(body, `id="manifestWarnings"`)
	logIndex := strings.Index(body, `id="logBox"`)
	if sessionsIndex < 0 || warningsIndex < 0 || logIndex < 0 {
		t.Fatalf("页面区域不完整：已打开=%d，警告=%d，日志=%d", sessionsIndex, warningsIndex, logIndex)
	}
	if !(sessionsIndex < warningsIndex && warningsIndex < logIndex) {
		t.Fatalf("页面区域顺序错误：已打开=%d，警告=%d，日志=%d", sessionsIndex, warningsIndex, logIndex)
	}
}

func TestStaticPageUsesEmbeddedBrowserDependencies(t *testing.T) {
	handler := staticHandler()
	indexRecorder := httptest.NewRecorder()
	handler.ServeHTTP(indexRecorder, httptest.NewRequest(http.MethodGet, "/", nil))

	if indexRecorder.Code != http.StatusOK {
		t.Fatalf("static page status = %d, want %d", indexRecorder.Code, http.StatusOK)
	}
	index := indexRecorder.Body.String()
	if strings.Contains(index, `src="http://`) || strings.Contains(index, `src="https://`) ||
		strings.Contains(index, `href="http://`) || strings.Contains(index, `href="https://`) {
		t.Fatal("static page references a remote browser dependency")
	}

	assets := []string{
		"/vendor/jquery/jquery-3.7.1.min.js",
		"/vendor/jstree/jstree.min.js",
		"/vendor/jstree/themes/default/style.min.css",
		"/vendor/jstree/themes/default/32px.png",
		"/vendor/jstree/themes/default/40px.png",
		"/vendor/jstree/themes/default/throbber.gif",
	}
	for _, asset := range assets {
		if (strings.HasSuffix(asset, ".js") || strings.HasSuffix(asset, ".css")) &&
			!strings.Contains(index, asset) {
			t.Errorf("static page does not reference local asset %q", asset)
		}

		recorder := httptest.NewRecorder()
		handler.ServeHTTP(recorder, httptest.NewRequest(http.MethodGet, asset, nil))
		if recorder.Code != http.StatusOK {
			t.Errorf("embedded asset %q status = %d, want %d", asset, recorder.Code, http.StatusOK)
		}
		if recorder.Body.Len() == 0 {
			t.Errorf("embedded asset %q is empty", asset)
		}
	}
}

func Test从加载目录向上两层读取清单筛选字段(t *testing.T) {
	runDir := t.TempDir()
	loadDir := filepath.Join(runDir, "malloc", "send_battle_record_gm")
	if err := os.MkdirAll(loadDir, 0o755); err != nil {
		t.Fatalf("创建加载目录失败：%v", err)
	}
	manifestPath := filepath.Join(runDir, "run_manifest.json")
	manifest := `{"device_model":"Pixel 6","jobName":"DR2-Trunk-Android-Profiler","jobname":"不应读取"}`
	if err := os.WriteFile(manifestPath, []byte(manifest), 0o644); err != nil {
		t.Fatalf("写入清单失败：%v", err)
	}

	metadata := readManifestMetadata([]string{loadDir})
	if strings.Join(metadata.DeviceModels, ",") != "Pixel 6" {
		t.Fatalf("机型 = %#v，期望只包含 Pixel 6", metadata.DeviceModels)
	}
	if strings.Join(metadata.JobNames, ",") != "DR2-Trunk-Android-Profiler" {
		t.Fatalf("任务名 = %#v，期望只读取 jobName", metadata.JobNames)
	}
	if len(metadata.Warnings) != 0 {
		t.Fatalf("完整清单不应产生警告：%#v", metadata.Warnings)
	}
}

func Test清单任务字段严格区分大小写(t *testing.T) {
	runDir := t.TempDir()
	loadDir := filepath.Join(runDir, "managed", "flow")
	if err := os.MkdirAll(loadDir, 0o755); err != nil {
		t.Fatalf("创建加载目录失败：%v", err)
	}
	manifestPath := filepath.Join(runDir, "run_manifest.json")
	if err := os.WriteFile(manifestPath, []byte(`{"device_model":"Pixel 6","jobname":"错误拼写"}`), 0o644); err != nil {
		t.Fatalf("写入清单失败：%v", err)
	}

	metadata := readManifestMetadata([]string{loadDir})
	if len(metadata.JobNames) != 0 {
		t.Fatalf("不应读取 jobname：%#v", metadata.JobNames)
	}
	if len(metadata.Warnings) != 1 || !strings.Contains(metadata.Warnings[0], "缺少字段 jobName") {
		t.Fatalf("警告 = %#v，期望明确提示缺少 jobName", metadata.Warnings)
	}
}

func Test清单异常会返回包含具体路径的警告(t *testing.T) {
	t.Run("文件不存在", func(t *testing.T) {
		runDir := t.TempDir()
		loadDir := filepath.Join(runDir, "mmap", "flow")
		metadata := readManifestMetadata([]string{loadDir})
		manifestPath := filepath.Join(runDir, "run_manifest.json")
		if len(metadata.Warnings) != 1 || !strings.Contains(metadata.Warnings[0], manifestPath) ||
			!strings.Contains(metadata.Warnings[0], loadDir) {
			t.Fatalf("缺失文件警告不具体：%#v", metadata.Warnings)
		}
	})

	t.Run("JSON 无效", func(t *testing.T) {
		runDir := t.TempDir()
		loadDir := filepath.Join(runDir, "mmap", "flow")
		if err := os.WriteFile(filepath.Join(runDir, "run_manifest.json"), []byte(`{"device_model":`), 0o644); err != nil {
			t.Fatalf("写入损坏清单失败：%v", err)
		}
		metadata := readManifestMetadata([]string{loadDir})
		if len(metadata.Warnings) != 1 || !strings.Contains(metadata.Warnings[0], "JSON 无效") {
			t.Fatalf("JSON 警告 = %#v", metadata.Warnings)
		}
	})

	t.Run("字段类型和空值错误", func(t *testing.T) {
		runDir := t.TempDir()
		loadDir := filepath.Join(runDir, "managed", "flow")
		manifest := `{"device_model":123,"jobName":"  "}`
		if err := os.WriteFile(filepath.Join(runDir, "run_manifest.json"), []byte(manifest), 0o644); err != nil {
			t.Fatalf("写入字段异常清单失败：%v", err)
		}
		metadata := readManifestMetadata([]string{loadDir})
		warnings := strings.Join(metadata.Warnings, "\n")
		if !strings.Contains(warnings, "device_model 不是字符串") || !strings.Contains(warnings, "jobName 为空") {
			t.Fatalf("字段警告 = %#v", metadata.Warnings)
		}
	})
}

func Test筛选栏收起时显式隐藏(t *testing.T) {
	recorder := httptest.NewRecorder()
	staticHandler().ServeHTTP(recorder, httptest.NewRequest(http.MethodGet, "/style.css", nil))
	if recorder.Code != http.StatusOK {
		t.Fatalf("style.css 状态码 = %d", recorder.Code)
	}
	if !strings.Contains(recorder.Body.String(), ".tab-filters[hidden]") {
		t.Fatal("style.css 缺少 .tab-filters[hidden] 隐藏规则，作者样式会覆盖 hidden 属性")
	}
}

func Test清单读取分析任务参数并按目录归入Feature和Flow(t *testing.T) {
	runDir := t.TempDir()
	firstDir := filepath.Join(runDir, "managed", "flow-a")
	secondDir := filepath.Join(runDir, "malloc", "flow-b")
	if err := os.MkdirAll(firstDir, 0o755); err != nil {
		t.Fatalf("创建第一个加载目录失败：%v", err)
	}
	if err := os.MkdirAll(secondDir, 0o755); err != nil {
		t.Fatalf("创建第二个加载目录失败：%v", err)
	}
	manifest := `{
		"device_model":"LE2117",
		"device_id":"3897367a",
		"device_tier":3,
		"requested_device_model":"OnePlus9",
		"jobName":"DR2-Trunk-Android-Profiler",
		"force_all_flows":true,
		"force_low_memory_mode":false,
		"run_analysis":false,
		"selected_feature":"managed",
		"selected_flow":"flow-a",
		"features":[{"name":"managed","flow":"flow-a"},{"name":"malloc","flow":"flow-b"}]
	}`
	if err := os.WriteFile(filepath.Join(runDir, "run_manifest.json"), []byte(manifest), 0o644); err != nil {
		t.Fatalf("写入清单失败：%v", err)
	}

	first := readManifestMetadata([]string{firstDir})
	if strings.Join(first.DeviceModels, ",") != "LE2117,OnePlus9" {
		t.Fatalf("机型 = %#v，期望包含实际机型和指定机型", first.DeviceModels)
	}
	if strings.Join(first.DeviceTiers, ",") != "3" {
		t.Fatalf("档位 = %#v，期望 3", first.DeviceTiers)
	}
	if strings.Join(first.DeviceSerials, ",") != "3897367a" {
		t.Fatalf("设备 = %#v，期望 3897367a", first.DeviceSerials)
	}
	if strings.Join(first.JobNames, ",") != "DR2-Trunk-Android-Profiler" {
		t.Fatalf("任务名 = %#v", first.JobNames)
	}
	if strings.Join(first.ForceAllFlows, ",") != "true" || strings.Join(first.ForceLowMemoryModes, ",") != "false" ||
		strings.Join(first.RunAnalysis, ",") != "false" {
		t.Fatalf("任务开关 = %#v / %#v / %#v", first.ForceAllFlows, first.ForceLowMemoryModes, first.RunAnalysis)
	}
	if strings.Join(first.Features, ",") != "managed" || strings.Join(first.Flows, ",") != "flow-a" {
		t.Fatalf("第一个目录的 feature/flow = %#v / %#v", first.Features, first.Flows)
	}
	if len(first.Warnings) != 0 {
		t.Fatalf("完整清单不应产生警告：%#v", first.Warnings)
	}

	second := readManifestMetadata([]string{secondDir})
	if strings.Join(second.Features, ",") != "malloc" || strings.Join(second.Flows, ",") != "flow-b" {
		t.Fatalf("第二个目录的 feature/flow = %#v / %#v", second.Features, second.Flows)
	}
}

func Test清单缺少低内存开关时按内存模式回填筛选值(t *testing.T) {
	runDir := t.TempDir()
	loadDir := filepath.Join(runDir, "managed", "flow")
	if err := os.MkdirAll(loadDir, 0o755); err != nil {
		t.Fatalf("创建加载目录失败：%v", err)
	}
	manifest := `{"device_model":"Pixel 6","jobName":"Job","memory_mode":"default_detection"}`
	if err := os.WriteFile(filepath.Join(runDir, "run_manifest.json"), []byte(manifest), 0o644); err != nil {
		t.Fatalf("写入清单失败：%v", err)
	}

	metadata := readManifestMetadata([]string{loadDir})
	if strings.Join(metadata.ForceLowMemoryModes, ",") != "false" {
		t.Fatalf("低内存筛选值 = %#v，期望按 default_detection 回填 false", metadata.ForceLowMemoryModes)
	}
}

func Test任务预设接口从分析服务读取并缓存(t *testing.T) {
	requests := 0
	presetServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/api/admin/task-presets" {
			http.NotFound(w, r)
			return
		}
		requests++
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`[{"name":"低内存","forceAllFlows":false,"forceLowMemoryMode":true,` +
			`"deviceSerial":"","deviceTier":3,"deviceModel":"OnePlus9","feature":"performance","flow":"enter_game","runAnalysis":true}]`))
	}))
	defer presetServer.Close()

	state := newAppState()
	state.analysisURL = presetServer.URL
	recorder := httptest.NewRecorder()
	state.handleTaskPresets(recorder, httptest.NewRequest(http.MethodGet, "/api/task-presets", nil))
	if recorder.Code != http.StatusOK {
		t.Fatalf("预设接口状态码 = %d，响应：%s", recorder.Code, recorder.Body.String())
	}
	var response struct {
		TaskPresets []taskPreset `json:"taskPresets"`
		Warning     string       `json:"warning"`
	}
	if err := json.NewDecoder(recorder.Body).Decode(&response); err != nil {
		t.Fatalf("解析预设响应失败：%v", err)
	}
	if response.Warning != "" || len(response.TaskPresets) != 1 || response.TaskPresets[0].Name != "低内存" {
		t.Fatalf("预设响应 = %#v", response)
	}
	if response.TaskPresets[0].DeviceTier == nil || *response.TaskPresets[0].DeviceTier != 3 {
		t.Fatalf("预设档位 = %#v，期望 3", response.TaskPresets[0].DeviceTier)
	}

	second := httptest.NewRecorder()
	state.handleTaskPresets(second, httptest.NewRequest(http.MethodGet, "/api/task-presets", nil))
	if requests != 1 {
		t.Fatalf("缓存期内请求次数 = %d，期望 1", requests)
	}
}

func Test任务预设接口在分析服务不可用时返回警告(t *testing.T) {
	presetServer := httptest.NewServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) {}))
	unavailableURL := presetServer.URL
	presetServer.Close()

	state := newAppState()
	state.analysisURL = unavailableURL
	recorder := httptest.NewRecorder()
	state.handleTaskPresets(recorder, httptest.NewRequest(http.MethodGet, "/api/task-presets", nil))
	if recorder.Code != http.StatusOK {
		t.Fatalf("预设接口状态码 = %d，响应：%s", recorder.Code, recorder.Body.String())
	}
	var response struct {
		TaskPresets []taskPreset `json:"taskPresets"`
		Warning     string       `json:"warning"`
	}
	if err := json.NewDecoder(recorder.Body).Decode(&response); err != nil {
		t.Fatalf("解析预设响应失败：%v", err)
	}
	if response.Warning == "" || len(response.TaskPresets) != 0 {
		t.Fatalf("分析服务不可用时应返回警告且预设为空：%#v", response)
	}
}

func Test多个加载目录会去重相同清单的筛选值和警告(t *testing.T) {
	runDir := t.TempDir()
	firstDir := filepath.Join(runDir, "malloc", "flow-a")
	secondDir := filepath.Join(runDir, "mmap", "flow-b")
	manifestPath := filepath.Join(runDir, "run_manifest.json")
	if err := os.WriteFile(manifestPath, []byte(`{"device_model":"Pixel 6"}`), 0o644); err != nil {
		t.Fatalf("写入清单失败：%v", err)
	}

	metadata := readManifestMetadata([]string{firstDir, secondDir})
	if len(metadata.DeviceModels) != 1 || metadata.DeviceModels[0] != "Pixel 6" {
		t.Fatalf("机型没有去重：%#v", metadata.DeviceModels)
	}
	if len(metadata.Warnings) != 1 || !strings.Contains(metadata.Warnings[0], "jobName") {
		t.Fatalf("相同清单警告没有去重：%#v", metadata.Warnings)
	}
}
