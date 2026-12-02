<script setup lang="ts">
/**
 * App.vue - MugenNewTab 新标签页根组件
 *
 * 整合壁纸层、顶部栏、侧边栏、主内容区、浮动菜单、各类模态框、
 * 个性化面板、确认对话框与 Toast 容器，完成完整的页面集成。
 */
import {
    computed,
    nextTick,
    onMounted,
    onUnmounted,
    ref,
    watch,
} from 'vue';
import type { AppItem, Category } from '@/types/app';
import { useDataManager } from '@/composables/useDataManager';
import { useTheme } from '@/composables/useTheme';
import { provideConfirm, MntConfirmHost } from '@/composables/useConfirm';
import { useToast } from '@/composables/useToast';
import { useUpdateCheck } from '@/composables/useUpdateCheck';
import { useAppCardDrag, type AppCardDragCommit } from '@/composables/useAppCardDrag';
import { useSiteActionMenu } from '@/composables/useSiteActionMenu';
import { useLayoutStore } from '@/stores/layout.store';
import { useCardStyleStore } from '@/stores/cardStyle.store';
import { storageManager } from '@/services/storage.service';
import { isJsonFile, readTextFile } from '@/utils/file.util';
import { openUrl } from '@/utils/navigation.util';
import { extractShareLink } from '@/utils/share.util';
import { STORAGE_KEYS } from '@/types/storage';

import WallpaperLayer from '@/components/layout/WallpaperLayer.vue';
import AppHeader from '@/components/layout/AppHeader.vue';
import Sidebar from '@/components/layout/Sidebar.vue';
import MainContent from '@/components/layout/MainContent.vue';
import MinimalHome from '@/components/layout/MinimalHome.vue';
import FabMenu from '@/components/layout/FabMenu.vue';
import SearchModal from '@/components/search/SearchModal.vue';
import AppEditModal from '@/components/appForm/AppEditModal.vue';
import ShareImportModal from '@/components/appForm/ShareImportModal.vue';
import CategoryEditModal from '@/components/category/CategoryEditModal.vue';
import SettingsCenter from '@/components/personalization/SettingsCenter.vue';
import type { SettingsTabId } from '@/components/personalization/SettingsCenter.vue';
import ToastContainer from '@/components/common/ToastContainer.vue';
import UpdateBanner from '@/components/common/UpdateBanner.vue';
import CategorySection from '@/components/app/CategorySection.vue';
import AppGrid from '@/components/app/AppGrid.vue';
import AppCardDragGhost from '@/components/app/AppCardDragGhost.vue';
import SiteActionMenu from '@/components/app/SiteActionMenu.vue';
import type { AppCardContextMenuPayload } from '@/components/app/AppCard.vue';
import IconSvg from '@/components/icon/IconSvg.vue';

// ==================== 初始化与全局能力 ====================
const dataManager = useDataManager({ autoInit: true });
useTheme({ autoInit: true });
const confirmManager = provideConfirm();
const toast = useToast();

// 应用内更新检查：Chromium 系不会自动更新商店外的扩展，只能靠界面提示
const {
    currentVersion: updateCurrentVersion,
    latestVersion: updateLatestVersion,
    visible: updateBannerVisible,
    check: checkForUpdate,
    dismiss: dismissUpdate,
    openDownload: openUpdateDownload,
} = useUpdateCheck();

// 卡片拖拽落下的统一提交入口
useAppCardDrag().onCommit((payload) => {
    void handleCardDragCommit(payload);
});

// ==================== 布局状态 ====================
/**
 * 侧边栏折叠状态：先同步读 localStorage 镜像，避免首帧按展开渲染、
 * 等异步存储返回后再收起（同样是一次可见的跳动）。
 */
const sidebarCollapsed = ref(!!storageManager.getSync(STORAGE_KEYS.SIDEBAR_COLLAPSED));
const mobileSidebarOpen = ref(false);
/** 设置中心：条目选择与激活栏目都由这里持有，FAB / 极简模式只是指定初始栏目 */
const settingsOpen = ref(false);
const settingsTab = ref<SettingsTabId>('appearance');
const searchOpen = ref(false);

// ==================== 分类与应用状态 ====================
const activeCategoryId = ref<string>('all');
const showHiddenApps = ref(false);
const layoutStore = useLayoutStore();
// 在 setup 阶段就创建：store 构造时会按同步镜像把 --card-* 写到 :root，
// 必须早于首帧渲染，否则卡片会先按默认样式画一遍再变。
const cardStyleStore = useCardStyleStore();

// ==================== 模态框状态 ====================
const appEditOpen = ref(false);
const categoryEditOpen = ref(false);
const fabOpen = ref(false);
/** 导入分享链接弹窗（FAB / 极简控制区 / 页面粘贴都能打开） */
const shareImportOpen = ref(false);
const shareImportText = ref('');

const editingApp = ref<AppItem | null>(null);
const editingCategory = ref<Category | undefined>(undefined);
const appEditInitialCategoryId = ref('');

const fileInputRef = ref<HTMLInputElement | null>(null);
const headerRef = ref<InstanceType<typeof AppHeader> | null>(null);
const minimalHomeRef = ref<InstanceType<typeof MinimalHome> | null>(null);

// ==================== 派生状态 ====================
const currentCategory = computed<Category | undefined>(() =>
    dataManager.getCategoryById(activeCategoryId.value)
);

const pageTitle = computed(() => currentCategory.value?.name ?? '全部应用');

/**
 * 获取分类下用于展示的应用列表。
 * 默认不显示隐藏站点；揭示模式（双击 Logo / Alt+Shift+H）下混入显示。
 */
function getDisplayApps(categoryId: string): AppItem[] {
    const apps = dataManager.getAppsByCategory(categoryId);
    return showHiddenApps.value ? apps : apps.filter((app) => !app.hidden);
}

const displayedApps = computed<AppItem[]>(() => {
    if (activeCategoryId.value === 'all') {
        return showHiddenApps.value ? dataManager.apps.value : dataManager.visibleApps.value;
    }
    return getDisplayApps(activeCategoryId.value);
});

const hasApps = computed(() => displayedApps.value.length > 0);

const categoriesWithVisibleApps = computed(() =>
    dataManager.userCategories.value.filter(
        (category) => getDisplayApps(category.id).length > 0
    )
);

/** 传给侧栏的分类列表（关闭「显示全部应用」时只按分类显示） */
const visibleCategories = computed(() => {
    if (layoutStore.showAllCategory) {
        return dataManager.categories.value;
    }
    return dataManager.categories.value.filter((category) => category.id !== 'all');
});

/**
 * 「全部应用」分类被隐藏时的当前分类兜底（切换到首个用户分类）
 */
function ensureActiveCategory(): void {
    if (layoutStore.showAllCategory || activeCategoryId.value !== 'all') return;
    const firstCategory = dataManager.userCategories.value[0];
    if (firstCategory) {
        activeCategoryId.value = firstCategory.id;
    }
}

watch(
    () => layoutStore.showAllCategory,
    () => {
        ensureActiveCategory();
    }
);

// ==================== 生命周期与持久化 ====================
let storageUnsubscribe: (() => void) | null = null;

async function loadSettings(): Promise<void> {
    try {
        const collapsed = await storageManager.get(STORAGE_KEYS.SIDEBAR_COLLAPSED);
        sidebarCollapsed.value = !!collapsed;
        // 回填同步镜像，下次打开新标签页时首帧就是正确宽度，不会先展开再收起
        storageManager.writeSyncMirror(STORAGE_KEYS.SIDEBAR_COLLAPSED, !!collapsed);
    } catch (error) {
        console.error('[App] 加载设置失败:', error);
    }
}

async function saveSidebarCollapsed(value: boolean): Promise<void> {
    sidebarCollapsed.value = value;
    try {
        await storageManager.set(STORAGE_KEYS.SIDEBAR_COLLAPSED, value);
    } catch (error) {
        console.error('[App] 保存侧边栏状态失败:', error);
    }
}

/**
 * 切换隐藏站点揭示模式。
 *
 * 只改内存状态，**不写存储**：揭示是「临时看一眼」的动作，
 * 刷新页面或重开新标签页就应该自动回到隐藏状态。
 * 若持久化，用户双击 Logo 看完忘记切回去，隐藏站点就会长期挂在首页上。
 */
function setShowHiddenApps(value: boolean): void {
    showHiddenApps.value = value;
}

onMounted(() => {
    loadSettings().catch((error) => {
        console.error('[App] 初始化设置失败:', error);
    });

    // 加载页面布局设置（列数 / 分页）
    useLayoutStore()
        .init()
        .catch((error) => {
            console.error('[App] 初始化布局设置失败:', error);
        });

    // 加载卡片样式设置（不透明度 / 磨砂 / 圆角 / 阴影 / 描边）。
    // 首屏兜底靠 store 创建时的同步镜像，这里只是用真实存储再校正一次。
    cardStyleStore
        .init()
        .catch((error) => {
            console.error('[App] 初始化卡片样式失败:', error);
        });

    // 监听外部存储变更，同步侧边栏折叠状态（跨标签页）
    // 揭示模式不参与同步：它是当前页面的临时视图状态
    storageUnsubscribe = storageManager.subscribe((changes) => {
        const collapsedChange = changes[STORAGE_KEYS.SIDEBAR_COLLAPSED];
        if (collapsedChange && typeof collapsedChange.newValue === 'boolean') {
            sidebarCollapsed.value = collapsedChange.newValue;
        }
    });

    // 全局快捷键 Ctrl+K / Cmd+K 打开搜索
    document.addEventListener('keydown', handleGlobalKeydown);
    // 页面级粘贴分享串：在非输入区域 Ctrl+V 直接打开导入弹窗
    document.addEventListener('paste', handleDocumentPaste);

    // 检查是否有新版本（内部按 6 小时节流，失败静默）
    void checkForUpdate();
});

onUnmounted(() => {
    storageUnsubscribe?.();
    document.removeEventListener('keydown', handleGlobalKeydown);
    document.removeEventListener('paste', handleDocumentPaste);
});

// ==================== 事件处理 ====================
function handleGlobalKeydown(event: KeyboardEvent): void {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        openSearch();
        return;
    }
    // Alt+Shift+H：切换隐藏站点揭示模式（与双击 Logo 等效）
    if (event.altKey && event.shiftKey && event.key.toLowerCase() === 'h') {
        event.preventDefault();
        toggleHiddenApps();
        return;
    }
    // Alt+Shift+M：切换极简约模式
    if (event.altKey && event.shiftKey && event.key.toLowerCase() === 'm') {
        event.preventDefault();
        void layoutStore.setMinimalMode(!layoutStore.minimalMode);
        return;
    }
}

// ==================== 分享链接导入 ====================

/** 打开导入分享链接弹窗 */
function openShareImport(text = ''): void {
    shareImportText.value = text;
    shareImportOpen.value = true;
}

/**
 * 页面级粘贴：直接 Ctrl+V 分享串即可导入
 *
 * 输入框 / 文本域 / 可编辑区域里的粘贴交给控件自己处理；
 * 已有浮层打开时也不拦，避免和表单粘贴抢事件。
 */
function handleDocumentPaste(event: ClipboardEvent): void {
    if (shareImportOpen.value) return;

    const target = event.target as HTMLElement | null;
    if (
        target &&
        (target.closest('input, textarea, [contenteditable="true"]') ||
            target.isContentEditable)
    ) {
        return;
    }
    if (settingsOpen.value || searchOpen.value || appEditOpen.value || categoryEditOpen.value) {
        return;
    }

    const text = event.clipboardData?.getData('text') ?? '';
    if (!text) return;

    let parsed: ReturnType<typeof extractShareLink>;
    try {
        parsed = extractShareLink(text);
    } catch {
        // 内容像分享串但不合法：不抢事件，留给用户自己粘贴查看
        return;
    }
    if (!parsed) return;

    event.preventDefault();
    openShareImport(text);
}

/** 导入成功：切到目标分类，保证用户能看到刚加进来的站点 */
function handleShareImported(app: AppItem): void {
    showHiddenApps.value = false;
    activeCategoryId.value = app.category;
}

function toggleSidebar(): void {
    void saveSidebarCollapsed(!sidebarCollapsed.value);
}

function openMobileSidebar(): void {
    mobileSidebarOpen.value = true;
}

function closeMobileSidebar(): void {
    mobileSidebarOpen.value = false;
}

function openSearch(): void {
    searchOpen.value = true;
}

function toggleHiddenApps(): void {
    const next = !showHiddenApps.value;
    setShowHiddenApps(next);
    // 给出反馈：当前分类没有隐藏站点时，画面不会有任何变化，容易误以为没生效
    toast.success(next ? '已显示隐藏站点（仅本次）' : '已恢复隐藏站点');
}

function handleSelectCategory(categoryId: string): void {
    activeCategoryId.value = categoryId;
    setShowHiddenApps(false);
    closeMobileSidebar();
}

function handleCategoryOrderChange(orderedIds: string[]): void {
    dataManager
        .updateCategoriesOrder(orderedIds)
        .then(() => {
            toast.success('分类排序已保存');
        })
        .catch((error) => {
            toast.error(error instanceof Error ? error.message : '分类排序失败');
        });
}

/**
 * 卡片拖拽落下后的统一提交（同分类排序 / 跨分类移动）
 */
async function handleCardDragCommit(payload: AppCardDragCommit): Promise<void> {
    const { appId, sourceCategoryId, targetCategoryId, orderedIds } = payload;
    try {
        if (sourceCategoryId !== targetCategoryId) {
            const updated = await dataManager.updateApp(appId, { category: targetCategoryId });
            if (!updated) {
                throw new Error('应用不存在');
            }
        }

        if (targetCategoryId === 'all') {
            // 「全部应用」平铺视图：直接按可见顺序全局重排，
            // 未出现的应用（如隐藏站点）保持相对顺序跟在后面
            const currentIds = dataManager.apps.value.map((app) => app.id);
            if (orderedIds.join('\0') !== currentIds.join('\0')) {
                await dataManager.updateAppsOrder(orderedIds);
            }
            toast.success('应用排序已保存');
            return;
        }

        // 与原项目一致：把目标分类的可见顺序合并回全局顺序，
        // 未出现在列表中的应用（如未显示的隐藏站点）保持原相对位置
        const orderedSet = new Set(orderedIds);
        let cursor = 0;
        const mergedIds = dataManager.apps.value.map((app) => {
            if (app.category !== targetCategoryId || !orderedSet.has(app.id)) {
                return app.id;
            }
            return orderedIds[cursor++];
        });

        const currentIds = dataManager.apps.value.map((app) => app.id);
        if (mergedIds.join('\0') !== currentIds.join('\0')) {
            await dataManager.updateAppsOrder(mergedIds);
        }

        toast.success(sourceCategoryId !== targetCategoryId ? '应用已移动到新分类' : '应用排序已保存');
    } catch (error) {
        toast.error(error instanceof Error ? error.message : '拖拽排序失败');
    }
}

function handleAppClick(app: AppItem): void {
    if (!app.url) return;
    openUrl(app.url, layoutStore.openMode);
}

function openAddApp(categoryId?: string): void {
    editingApp.value = null;
    appEditInitialCategoryId.value = categoryId ?? activeCategoryId.value ?? '';
    if (appEditInitialCategoryId.value === 'all') {
        appEditInitialCategoryId.value = '';
    }
    appEditOpen.value = true;
}

function openEditApp(app: AppItem): void {
    editingApp.value = app;
    appEditOpen.value = true;
}

async function handleDeleteApp(app: AppItem): Promise<void> {
    const confirmed = await confirmManager.confirm(
        `确定要删除网站"${app.name}"吗？`,
        { isDanger: true, title: '删除网站' }
    );
    if (!confirmed) return;

    try {
        const deleted = await dataManager.deleteApp(app.id);
        if (!deleted) {
            throw new Error('网站不存在或已删除');
        }
        toast.success('网站已删除');
    } catch (error) {
        toast.error(error instanceof Error ? error.message : '删除失败');
    }
}

// ==================== 站点操作菜单（卡片右键） ====================

const {
    menuApp: cardMenuApp,
    menuPoint: cardMenuPoint,
    openMenu: openCardMenu,
    closeMenu: closeCardMenu,
    handleMenuOpen: handleCardMenuOpen,
    handleMenuCopyLink: handleCardMenuCopyLink,
    handleMenuCopyShareLink: handleCardMenuCopyShareLink,
    handleMenuEdit: handleCardMenuEdit,
    handleMenuDelete: handleCardMenuDelete,
    handleMenuToggleHidden: handleCardMenuToggleHidden,
    handleMenuMove: handleCardMenuMove
} = useSiteActionMenu({
    updateApp: (id, patch) => dataManager.updateApp(id, patch),
    getCategoryById: (id) => dataManager.getCategoryById(id),
    openUrl: (url) => openUrl(url, layoutStore.openMode),
    onEdit: openEditApp,
    onDelete: (app) => void handleDeleteApp(app)
});

/** 卡片右键 / 键盘菜单键 → 打开操作菜单 */
function handleCardContextMenu(payload: AppCardContextMenuPayload): void {
    openCardMenu(payload.app, payload.point);
}

function handleSavedCategory(category: Category): void {
    if (!editingCategory.value) {
        activeCategoryId.value = category.id;
    }
}

/** 退出极简约模式，回到标准三栏布局 */
function handleExitMinimal(): void {
    void layoutStore.setMinimalMode(false);
}

/** 打开设置中心并定位到指定栏目 */
function openSettings(tab: SettingsTabId = 'appearance'): void {
    settingsTab.value = tab;
    settingsOpen.value = true;
}

function handleFabSelect(action: string): void {
    switch (action) {
        case 'add-app':
            openAddApp();
            break;
        case 'manage-categories':
            // 分类管理已并入设置中心
            openSettings('categories');
            break;
        case 'ui-lib':
            // 图标库已并入设置中心
            openSettings('icons');
            break;
        case 'personalize':
            openSettings('appearance');
            break;
        case 'cloud-sync':
            // 云同步已并入设置中心「数据与同步」，入口保留并直接定位过去
            openSettings('data');
            break;
        case 'import-share':
            openShareImport();
            break;
        case 'export':
            void handleExport();
            break;
        case 'import':
            triggerImport();
            break;
    }
}

/**
 * 从设置中心进入分类编辑
 *
 * 分类编辑是独立表单弹窗，而设置中心是整屏浮层，两者叠在一起会撞 z-index
 * 与 Esc 处理，所以先关掉设置中心，等一帧后再打开编辑弹窗。
 */
function handleCategoryManagerEdit(category: Category): void {
    settingsOpen.value = false;
    nextTick(() => {
        editingCategory.value = category;
        categoryEditOpen.value = true;
    });
}

function handleCategoryManagerAdd(): void {
    settingsOpen.value = false;
    nextTick(() => {
        editingCategory.value = undefined;
        categoryEditOpen.value = true;
    });
}

// ==================== 导入导出 ====================
async function handleExport(): Promise<void> {
    try {
        const backup = await dataManager.exportData();
        const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `mugen_newtab_backup_${new Date().toISOString().slice(0, 10)}.json`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
        toast.success('数据已导出');
    } catch (error) {
        toast.error(error instanceof Error ? error.message : '导出失败');
    }
}

function triggerImport(): void {
    fileInputRef.value?.click();
}

async function handleImportFile(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;

    if (!isJsonFile(file)) {
        toast.error('请选择 JSON 备份文件');
        return;
    }

    try {
        const text = await readTextFile(file);
        const backup = JSON.parse(text) as Record<string, unknown>;
        await dataManager.importData(backup);
        toast.success('数据已导入');
        if (layoutStore.showAllCategory) {
            activeCategoryId.value = 'all';
        } else {
            activeCategoryId.value = dataManager.userCategories.value[0]?.id ?? 'all';
        }
        setShowHiddenApps(false);
    } catch (error) {
        toast.error(error instanceof Error ? error.message : '导入失败');
    }
}

// ==================== FAB 菜单配置 ====================
const fabItems = [
    { action: 'add-app', label: '添加网站', icon: 'plus' },
    { action: 'manage-categories', label: '管理分类', icon: 'setting' },
    { action: 'ui-lib', label: '图标库', icon: 'picture' },
    // 个性化入口：顶栏不再放药丸，统一收进 FAB 菜单
    { action: 'personalize', label: '个性化', icon: 'palette' },
    { divider: true },
    { section: '数据' },
    { action: 'cloud-sync', label: '云同步', icon: 'cloud' },
    { action: 'import-share', label: '导入分享链接', icon: 'share' },
    { action: 'export', label: '导出数据', icon: 'download' },
    { action: 'import', label: '导入数据', icon: 'upload' },
];
</script>

<template>
    <div id="app-root" class="app-root" :class="{ 'minimal-mode': layoutStore.minimalMode }">
        <WallpaperLayer />

        <!-- ============ 极简约模式：居中搜索框 + 站点磁贴 ============ -->
        <MinimalHome
            v-if="layoutStore.minimalMode"
            ref="minimalHomeRef"
            :show-hidden="showHiddenApps"
            @open-personalization="openSettings('appearance')"
            @add-app="openAddApp(activeCategoryId)"
            @edit-app="openEditApp"
            @delete-app="handleDeleteApp"
            @toggle-hidden-reveal="toggleHiddenApps"
            @open-full-search="openSearch"
            @open-cloud-sync="openSettings('data')"
            @open-share-import="openShareImport()"
            @exit-minimal="handleExitMinimal"
        />

        <template v-else>
        <div class="header-wrapper">
            <AppHeader
                ref="headerRef"
                :sidebar-collapsed="sidebarCollapsed"
                @toggle-sidebar="toggleSidebar"
                @menu-click="openMobileSidebar"
                @brand-dblclick="toggleHiddenApps"
            />
        </div>

        <Sidebar
            :categories="visibleCategories"
            :active-category-id="activeCategoryId"
            :collapsed="sidebarCollapsed"
            :mobile-open="mobileSidebarOpen"
            @select-category="handleSelectCategory"
            @update:mobile-open="mobileSidebarOpen = $event"
            @open-search="openSearch"
            @order-change="handleCategoryOrderChange"
        />

        <MainContent :title="pageTitle" :collapsed="sidebarCollapsed">
            <template #header-extra>
                <button
                    v-if="activeCategoryId !== 'all'"
                    type="button"
                    class="content-action-btn"
                    @click="openAddApp(activeCategoryId)"
                >
                    <IconSvg name="plus" :size="16" />
                    添加网站
                </button>
            </template>

            <div v-if="dataManager.isLoading.value" class="app-loading">
                <IconSvg name="refresh" :size="32" />
                <p>数据加载中…</p>
            </div>

            <div v-else-if="!hasApps" class="app-empty">
                <IconSvg name="folder" :size="64" />
                <p>该分类下暂无应用</p>
                <button
                    type="button"
                    class="content-action-btn"
                    @click="openAddApp(activeCategoryId)"
                >
                    添加网站
                </button>
            </div>

            <template v-else-if="activeCategoryId === 'all' && layoutStore.allViewFlat">
                <AppGrid
                    :apps="displayedApps"
                    :category-id="'all'"
                    :draggable="true"
                    @app-click="handleAppClick"
                    @contextmenu-app="handleCardContextMenu"
                    @open-menu-app="handleCardContextMenu"
                />
            </template>

            <template v-else-if="activeCategoryId === 'all'">
                <CategorySection
                    v-for="(category, index) in categoriesWithVisibleApps"
                    :key="category.id"
                    :category="category"
                    :apps="getDisplayApps(category.id)"
                    :draggable="true"
                    :animation-delay="index * 0.05"
                    @app-click="handleAppClick"
                    @contextmenu-app="handleCardContextMenu"
                    @open-menu-app="handleCardContextMenu"
                />
            </template>

            <template v-else>
                <CategorySection
                    :category="currentCategory!"
                    :apps="displayedApps"
                    :show-title="false"
                    :draggable="true"
                    @app-click="handleAppClick"
                    @contextmenu-app="handleCardContextMenu"
                    @open-menu-app="handleCardContextMenu"
                />
            </template>
        </MainContent>

        <FabMenu
            :items="fabItems"
            :active="fabOpen"
            @update:active="fabOpen = $event"
            @select="handleFabSelect"
        />
        </template>

        <SearchModal v-model="searchOpen" />

        <AppEditModal
            v-model="appEditOpen"
            :app="editingApp"
            :initial-category-id="appEditInitialCategoryId"
        />

        <ShareImportModal
            v-model="shareImportOpen"
            :initial-text="shareImportText"
            @imported="handleShareImported"
        />

        <CategoryEditModal
            v-model="categoryEditOpen"
            :category="editingCategory"
            @saved="handleSavedCategory"
        />

        <SettingsCenter
            v-model="settingsOpen"
            v-model:tab="settingsTab"
            @export-data="handleExport"
            @import-data="triggerImport"
            @edit-category="handleCategoryManagerEdit"
            @add-category="handleCategoryManagerAdd"
        />

        <MntConfirmHost />
        <ToastContainer position="top-right" />

        <UpdateBanner
            v-if="updateBannerVisible"
            :current-version="updateCurrentVersion ?? ''"
            :latest-version="updateLatestVersion ?? ''"
            @update="openUpdateDownload"
            @close="dismissUpdate"
        />

        <AppCardDragGhost />

        <!-- ============ 站点操作菜单（卡片右键 / ContextMenu 键触发） ============ -->
        <SiteActionMenu
            v-if="cardMenuApp && !layoutStore.minimalMode"
            :app="cardMenuApp"
            :categories="dataManager.userCategories.value"
            :x="cardMenuPoint.x"
            :y="cardMenuPoint.y"
            @close="closeCardMenu"
            @open="handleCardMenuOpen"
            @copy-link="handleCardMenuCopyLink"
            @copy-share-link="handleCardMenuCopyShareLink"
            @edit="handleCardMenuEdit"
            @delete="handleCardMenuDelete"
            @toggle-hidden="handleCardMenuToggleHidden"
            @move="handleCardMenuMove"
        />

        <input
            ref="fileInputRef"
            type="file"
            accept="application/json,.json"
            class="visually-hidden"
            @change="handleImportFile"
        />
    </div>
</template>

<style scoped lang="scss">
@use '@/styles/variables' as *;
@use '@/styles/mixins' as *;

.app-root {
    min-height: 100vh;
    position: relative;
}

.content-action-btn {
    @include button-reset;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 32px;
    padding: 0 14px;
    border-radius: var(--ui-radius-md);
    background: var(--ui-accent);
    color: var(--ui-on-accent);
    font-size: var(--ui-font-small);
    font-weight: 500;
    letter-spacing: var(--ui-track-tight);
    @include ui-transition(background-color);
    @include ui-focus-ring;

    &:hover {
        background: var(--ui-accent-hover);
    }

    :deep(.icon-svg) {
        color: var(--ui-on-accent);
    }
}

.app-loading,
.app-empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 16px;
    padding: 80px 20px;
    color: var(--md-sys-color-on-surface-variant);
    text-align: center;
}

.app-loading :deep(.icon-svg) {
    animation: spin 1s linear infinite;
}

// 卡片拖拽期间禁止文本选择并显示抓取光标
:global(body.is-dragging-cards) {
    user-select: none;
    cursor: grabbing;
}

.visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    white-space: nowrap;
    border: 0;
}

@keyframes spin {
    from {
        transform: rotate(0deg);
    }

    to {
        transform: rotate(360deg);
    }
}
</style>
