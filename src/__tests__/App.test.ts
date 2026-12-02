import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { nextTick, computed, ref } from 'vue';
import { createPinia, setActivePinia } from 'pinia';
import App from '@/App.vue';
import AppHeader from '@/components/layout/AppHeader.vue';
import Sidebar from '@/components/layout/Sidebar.vue';
import MainContent from '@/components/layout/MainContent.vue';
import FabMenu from '@/components/layout/FabMenu.vue';
import SearchModal from '@/components/search/SearchModal.vue';
import AppEditModal from '@/components/appForm/AppEditModal.vue';
import CategoryEditModal from '@/components/category/CategoryEditModal.vue';
import SettingsCenter from '@/components/personalization/SettingsCenter.vue';
import ShareImportModal from '@/components/appForm/ShareImportModal.vue';
import { useDataManager } from '@/composables/useDataManager';
import { useTheme } from '@/composables/useTheme';
import { useConfirm, provideConfirm } from '@/composables/useConfirm';
import { useToast } from '@/composables/useToast';
import { useLayoutStore } from '@/stores/layout.store';
import { storageManager } from '@/services/storage.service';
import { encodeShareLink } from '@/utils/share.util';
import { STORAGE_KEYS, type StorageValue, type StorageChangeListener } from '@/types/storage';

vi.mock('@/composables/useDataManager');
vi.mock('@/composables/useTheme');
vi.mock('@/composables/useConfirm');
vi.mock('@/composables/useToast');
vi.mock('@/services/storage.service');

const mockCategories = [
    { id: 'all', name: '全部应用', icon: './image/icons/menu.svg', monochrome: true },
    { id: 'dev', name: '开发工具', icon: './image/icons/code.svg', monochrome: true },
    { id: 'media', name: '娱乐媒体', icon: './image/icons/heart.svg', monochrome: true },
];

const mockApps = [
    { id: 'app_1', name: 'GitHub', url: 'https://github.com', category: 'dev', hidden: false },
    { id: 'app_2', name: 'Bilibili', url: 'https://www.bilibili.com', category: 'media', hidden: false },
    { id: 'app_3', name: 'Secret', url: 'https://example.com', category: 'dev', hidden: true },
];

function createMockDataManager() {
    const categories = ref(mockCategories);
    const apps = ref(mockApps);
    const visibleApps = computed(() => apps.value.filter((app) => !app.hidden));
    const hiddenApps = computed(() => apps.value.filter((app) => app.hidden));
    const userCategories = computed(() => categories.value.filter((c) => c.id !== 'all'));
    const initialized = ref(true);
    const isLoading = ref(false);

    return {
        categories,
        apps,
        visibleApps,
        hiddenApps,
        userCategories,
        allCategory: computed(() => categories.value.find((c) => c.id === 'all')),
        initialized,
        isLoading,
        init: vi.fn(async () => undefined),
        uiItems: computed(() => []),
        addApp: vi.fn(async (app) => ({ ...app, id: 'app_new' })),
        updateApp: vi.fn(),
        deleteApp: vi.fn(async () => true),
        updateAppsOrder: vi.fn(async () => undefined),
        addCategory: vi.fn(async (input) => ({ ...input, id: 'cat_new', icon: './image/icons/folder.svg' })),
        updateCategory: vi.fn(),
        deleteCategory: vi.fn(),
        updateCategoriesOrder: vi.fn(async () => undefined),
        exportData: vi.fn(async () => ({
            data: { categories: categories.value, apps: apps.value },
            userUiLib: { categories: [], items: [] },
            exportTime: new Date().toISOString(),
            version: '2.0',
        })),
        importData: vi.fn(async () => undefined),
        resetToDefault: vi.fn(),
        getAppsByCategory: (categoryId: string) =>
            apps.value.filter((app) => app.category === categoryId),
        getCategoryById: (id: string) => categories.value.find((c) => c.id === id),
        findAppByUrl: (url: string, excludeId?: string) =>
            apps.value.find((app) => app.id !== excludeId && app.url === url),
    };
}

function createMockTheme() {
    return {
        themes: computed(() => []),
        currentTheme: computed(() => undefined),
        selectedThemeId: computed(() => null),
        defaultThemeId: computed(() => 'material-rose'),
        isDark: computed(() => false),
        isReady: computed(() => true),
        isInitializing: ref(false),
        initError: ref(null),
        isFollowingSystem: computed(() => false),
        systemPrefersDark: computed(() => false),
        themeOptions: computed(() => []),
        availableThemeIds: computed(() => []),
        storeError: computed(() => null),
        // 设置中心「外观」栏目会渲染 ThemeSelector，它读这三项
        themeFamilies: computed(() => []),
        currentFamilyId: computed(() => 'material-rose'),
        currentMode: computed(() => 'light'),
        initialize: vi.fn(async () => undefined),
        setTheme: vi.fn(),
        setMode: vi.fn(),
        followSystemTheme: vi.fn(),
        toggleFollowSystem: vi.fn(),
        cycleTheme: vi.fn(),
        nextTheme: vi.fn(),
        previousTheme: vi.fn(),
        refreshThemes: vi.fn(),
        resolveDefaultThemeId: vi.fn(() => 'material-rose'),
    };
}

function createMockConfirm() {
    return {
        requests: ref([]),
        confirm: vi.fn(async () => true),
        prompt: vi.fn(async () => null),
        resolve: vi.fn(),
        cancel: vi.fn(),
        updateValue: vi.fn(),
        closeAll: vi.fn(),
    };
}

function createMockToast() {
    return {
        toasts: { value: [] },
        count: computed(() => 0),
        show: vi.fn(),
        success: vi.fn(),
        error: vi.fn(),
        warning: vi.fn(),
        info: vi.fn(),
        dismiss: vi.fn(),
        dismissAll: vi.fn(),
        getIconPath: vi.fn(),
        createIconSvg: vi.fn(),
    };
}

function createMockStorage() {
    const store: Record<string, StorageValue> = {};
    return {
        get: vi.fn(async (key: string): Promise<StorageValue | null> => store[key] ?? null),
        set: vi.fn(async (key: string, value: StorageValue): Promise<void> => {
            store[key] = value;
        }),
        setMany: vi.fn(async (items: Record<string, StorageValue>): Promise<void> => {
            Object.assign(store, items);
        }),
        remove: vi.fn(),
        subscribe: vi.fn((_listener: StorageChangeListener) => vi.fn()),
    };
}

let mockStorage: ReturnType<typeof createMockStorage>;

describe('App.vue', () => {
    beforeEach(() => {
        document.body.innerHTML = '';
        setActivePinia(createPinia());
        mockStorage = createMockStorage();
        vi.mocked(useDataManager).mockReturnValue(createMockDataManager() as unknown as ReturnType<typeof useDataManager>);
        vi.mocked(useTheme).mockReturnValue(createMockTheme() as unknown as ReturnType<typeof useTheme>);
        vi.mocked(useConfirm).mockReturnValue(createMockConfirm() as unknown as ReturnType<typeof useConfirm>);
        vi.mocked(provideConfirm).mockReturnValue(createMockConfirm() as unknown as ReturnType<typeof provideConfirm>);
        vi.mocked(useToast).mockReturnValue(createMockToast() as unknown as ReturnType<typeof useToast>);
        vi.spyOn(storageManager, 'get').mockImplementation(mockStorage.get);
        vi.spyOn(storageManager, 'set').mockImplementation(mockStorage.set);
        vi.spyOn(storageManager, 'setMany').mockImplementation(mockStorage.setMany);
        vi.spyOn(storageManager, 'subscribe').mockImplementation(mockStorage.subscribe);
    });

    afterEach(() => {
        document.body.innerHTML = '';
        vi.clearAllMocks();
        vi.restoreAllMocks();
    });

    function mountApp() {
        return mount(App, {
            attachTo: document.body,
            global: {
                stubs: {
                    Teleport: true,
                },
            },
        });
    }

    it('渲染应用根结构', async () => {
        const wrapper = mountApp();
        await flushPromises();

        expect(wrapper.find('.app-root').exists()).toBe(true);
        expect(wrapper.findComponent(AppHeader).exists()).toBe(true);
        expect(wrapper.findComponent(Sidebar).exists()).toBe(true);
        expect(wrapper.findComponent(MainContent).exists()).toBe(true);
    });

    it('默认选中"全部应用"分类', async () => {
        const wrapper = mountApp();
        await flushPromises();

        const sidebar = wrapper.findComponent(Sidebar);
        expect(sidebar.props('activeCategoryId')).toBe('all');
        expect(wrapper.find('.content-title').text()).toBe('全部应用');
    });

    it('点击分类切换当前分类', async () => {
        const wrapper = mountApp();
        await flushPromises();

        const sidebar = wrapper.findComponent(Sidebar);
        await sidebar.vm.$emit('select-category', 'dev');
        await flushPromises();

        expect(sidebar.props('activeCategoryId')).toBe('dev');
        expect(wrapper.find('.content-title').text()).toBe('开发工具');
    });

    it('点击顶部栏折叠按钮切换侧边栏状态', async () => {
        const wrapper = mountApp();
        await flushPromises();

        const header = wrapper.findComponent(AppHeader);
        await header.vm.$emit('toggle-sidebar');
        await flushPromises();

        expect(header.props('sidebarCollapsed')).toBe(true);
        expect(mockStorage.set).toHaveBeenCalledWith(STORAGE_KEYS.SIDEBAR_COLLAPSED, true);
    });

    it('点击搜索入口打开搜索模态框', async () => {
        const wrapper = mountApp();
        await flushPromises();

        const sidebar = wrapper.findComponent(Sidebar);
        await sidebar.vm.$emit('open-search');
        await flushPromises();

        expect(wrapper.findComponent(SearchModal).props('modelValue')).toBe(true);
    });

    it('双击 Logo 切换隐藏站点揭示模式', async () => {
        const wrapper = mountApp();
        await flushPromises();

        // 默认普通视图不渲染隐藏卡片，标题为当前分类名
        expect(wrapper.text()).not.toContain('Secret');
        expect(wrapper.find('.content-title').text()).toBe('全部应用');

        const header = wrapper.findComponent(AppHeader);
        const brand = header.find('.brand');
        expect(brand.exists()).toBe(true);

        // 双击 Logo：隐藏卡片混入显示，标题保持不变
        await brand.trigger('dblclick');
        await flushPromises();

        expect(wrapper.find('.content-title').text()).toBe('全部应用');
        expect(wrapper.text()).toContain('Secret');

        // 再次双击：恢复只显示未隐藏站点
        await brand.trigger('dblclick');
        await flushPromises();

        expect(wrapper.text()).not.toContain('Secret');
    });

    it('揭示状态只对当前会话有效，不写入存储', async () => {
        const wrapper = mountApp();
        await flushPromises();

        await wrapper.findComponent(AppHeader).find('.brand').trigger('dblclick');
        await flushPromises();

        expect(wrapper.text()).toContain('Secret');
        expect(mockStorage.set).not.toHaveBeenCalledWith(
            STORAGE_KEYS.SHOW_HIDDEN_APPS,
            expect.anything()
        );

        wrapper.unmount();

        // 模拟刷新：即使存储里残留旧版本写入的 true，重新挂载后也应恢复隐藏
        await mockStorage.set(STORAGE_KEYS.SHOW_HIDDEN_APPS, true);

        const reopened = mountApp();
        await flushPromises();

        expect(reopened.text()).not.toContain('Secret');
    });

    it('Alt+Shift+H 切换隐藏站点揭示模式', async () => {
        const wrapper = mountApp();
        await flushPromises();

        expect(wrapper.text()).not.toContain('Secret');

        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'H', altKey: true, shiftKey: true }));
        await flushPromises();

        expect(wrapper.text()).toContain('Secret');

        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'H', altKey: true, shiftKey: true }));
        await flushPromises();

        expect(wrapper.text()).not.toContain('Secret');
    });

    it('分类排序改变时调用 updateCategoriesOrder', async () => {
        const wrapper = mountApp();
        await flushPromises();

        const dataManagerMock = vi.mocked(useDataManager).mock.results[0]?.value as ReturnType<typeof useDataManager>;
        const sidebar = wrapper.findComponent(Sidebar);
        await sidebar.vm.$emit('order-change', ['media', 'dev']);
        await flushPromises();

        expect(dataManagerMock.updateCategoriesOrder).toHaveBeenCalledWith(['media', 'dev']);
    });

    it('FAB 菜单点击"添加网站"打开应用编辑模态框', async () => {
        const wrapper = mountApp();
        await flushPromises();

        const fab = wrapper.findComponent(FabMenu);
        await fab.vm.$emit('select', 'add-app');
        await flushPromises();

        const modal = wrapper.findComponent(AppEditModal);
        expect(modal.props('modelValue')).toBe(true);
        expect(modal.props('app')).toBeNull();
    });

    it('FAB 菜单点击"管理分类"打开设置中心的分类管理栏目', async () => {
        const wrapper = mountApp();
        await flushPromises();

        const fab = wrapper.findComponent(FabMenu);
        await fab.vm.$emit('select', 'manage-categories');
        await flushPromises();

        // 分类管理已并入设置中心
        const settings = wrapper.findComponent(SettingsCenter);
        expect(settings.props('modelValue')).toBe(true);
        expect(settings.props('tab')).toBe('categories');
    });

    it('分类管理触发 add 后关闭设置中心并打开分类编辑弹窗', async () => {
        const wrapper = mountApp();
        await flushPromises();

        const fab = wrapper.findComponent(FabMenu);
        await fab.vm.$emit('select', 'manage-categories');
        await flushPromises();

        // 新建/编辑分类是独立表单弹窗，两者不叠在一起：先关设置中心再开弹窗
        const settings = wrapper.findComponent(SettingsCenter);
        await settings.vm.$emit('add-category');
        await flushPromises();

        expect(settings.props('modelValue')).toBe(false);
        const modal = wrapper.findComponent(CategoryEditModal);
        expect(modal.props('modelValue')).toBe(true);
        expect(modal.props('category')).toBeUndefined();
    });

    it('FAB 菜单点击"云同步"打开设置中心的数据栏目', async () => {
        const wrapper = mountApp();
        await flushPromises();

        const fab = wrapper.findComponent(FabMenu);
        await fab.vm.$emit('select', 'cloud-sync');
        await flushPromises();

        // 云同步已并入设置中心，通过整高设置面板承载
        const settings = wrapper.findComponent(SettingsCenter);
        expect(settings.props('modelValue')).toBe(true);
        expect(settings.props('tab')).toBe('data');
    });

    it('FAB 菜单点击"个性化"打开设置中心的外观栏目', async () => {
        const wrapper = mountApp();
        await flushPromises();

        const fab = wrapper.findComponent(FabMenu);
        await fab.vm.$emit('select', 'personalize');
        await flushPromises();

        const settings = wrapper.findComponent(SettingsCenter);
        expect(settings.props('modelValue')).toBe(true);
        expect(settings.props('tab')).toBe('appearance');
    });

    it('FAB 菜单点击"导入分享链接"打开导入弹窗', async () => {
        const wrapper = mountApp();
        await flushPromises();

        const fab = wrapper.findComponent(FabMenu);
        await fab.vm.$emit('select', 'import-share');
        await flushPromises();

        const modal = wrapper.findComponent(ShareImportModal);
        expect(modal.props('modelValue')).toBe(true);
        // 从菜单进入时没有预填内容，由用户自己粘贴
        expect(modal.props('initialText')).toBe('');
    });

    it('页面粘贴分享串时打开导入弹窗并预填', async () => {
        const wrapper = mountApp();
        await flushPromises();

        const link = encodeShareLink({ name: 'Bilibili', url: 'https://www.bilibili.com' });
        const event = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent;
        Object.defineProperty(event, 'clipboardData', {
            value: { getData: () => link, types: ['text/plain'] },
        });
        document.body.dispatchEvent(event);
        await flushPromises();

        const modal = wrapper.findComponent(ShareImportModal);
        expect(modal.props('modelValue')).toBe(true);
        expect(modal.props('initialText')).toBe(link);
        expect(event.defaultPrevented).toBe(true);
    });

    it('非分享内容的粘贴不拦截', async () => {
        const wrapper = mountApp();
        await flushPromises();

        const event = new Event('paste', { bubbles: true, cancelable: true }) as ClipboardEvent;
        Object.defineProperty(event, 'clipboardData', {
            value: { getData: () => 'https://github.com', types: ['text/plain'] },
        });
        document.body.dispatchEvent(event);
        await flushPromises();

        expect(wrapper.findComponent(ShareImportModal).props('modelValue')).toBe(false);
        expect(event.defaultPrevented).toBe(false);
    });

    it('关闭「显示全部应用」后侧栏过滤该分类并切换当前分类', async () => {
        const wrapper = mountApp();
        await flushPromises();

        const layoutStore = useLayoutStore();
        layoutStore.showAllCategory = false;
        await nextTick();

        const sidebar = wrapper.findComponent(Sidebar);
        const categoryIds = (sidebar.props('categories') as Array<{ id: string }>).map((c) => c.id);
        expect(categoryIds).not.toContain('all');
        expect(categoryIds).toEqual(['dev', 'media']);

        // 当前分类自动切换到首个用户分类
        expect(sidebar.props('activeCategoryId')).toBe('dev');
        expect(wrapper.find('.content-title').text()).toBe('开发工具');
    });

    it('平铺模式渲染单个网格而非分类分组', async () => {
        const wrapper = mountApp();
        await flushPromises();

        const layoutStore = useLayoutStore();
        layoutStore.allViewFlat = true;
        await nextTick();

        // 无分类分组区块，仅一个网格，含全部可见应用（2 张卡片）
        expect(wrapper.findAll('.category-section')).toHaveLength(0);
        expect(wrapper.findAll('.app-grid')).toHaveLength(1);
        expect(wrapper.findAll('.app-card')).toHaveLength(2);
    });

    it('点击应用卡片在新标签页打开链接', async () => {
        const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);
        const wrapper = mountApp();
        await flushPromises();

        // 默认 all 分类会渲染 CategorySection，等待 DOM 更新
        await nextTick();
        const cards = wrapper.findAll('.app-card');
        expect(cards.length).toBeGreaterThan(0);

        await cards[0].trigger('click');
        expect(openSpy).toHaveBeenCalledWith('https://github.com', '_blank');

        openSpy.mockRestore();
    });

    it('双击品牌区可显示 / 恢复隐藏站点', async () => {
        const wrapper = mountApp();
        await flushPromises();
        await nextTick();

        // 默认不显示隐藏站点
        expect(wrapper.text()).not.toContain('Secret');

        await wrapper.find('.brand').trigger('dblclick');
        await flushPromises();
        await nextTick();
        expect(wrapper.text()).toContain('Secret');

        await wrapper.find('.brand').trigger('dblclick');
        await flushPromises();
        await nextTick();
        expect(wrapper.text()).not.toContain('Secret');
    });

    it('揭示隐藏站点后会给出提示（当前分类无隐藏站点时也能确认已生效）', async () => {
        const wrapper = mountApp();
        await flushPromises();

        const toast = vi.mocked(useToast).mock.results[0]?.value as ReturnType<typeof useToast>;

        await wrapper.find('.brand').trigger('dblclick');
        await flushPromises();
        expect(toast.success).toHaveBeenCalledWith('已显示隐藏站点（仅本次）');

        await wrapper.find('.brand').trigger('dblclick');
        await flushPromises();
        expect(toast.success).toHaveBeenCalledWith('已恢复隐藏站点');
    });

    it('切换分类后自动退出隐藏站点揭示模式', async () => {
        const wrapper = mountApp();
        await flushPromises();
        await nextTick();

        await wrapper.find('.brand').trigger('dblclick');
        await flushPromises();
        await nextTick();
        expect(wrapper.text()).toContain('Secret');

        const sidebar = wrapper.findComponent(Sidebar);
        sidebar.vm.$emit('select-category', 'media');
        await flushPromises();
        sidebar.vm.$emit('select-category', 'all');
        await flushPromises();
        await nextTick();

        expect(wrapper.text()).not.toContain('Secret');
    });
});
